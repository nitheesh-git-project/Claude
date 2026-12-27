// A small Google REST client: an access token from a refresh token or a
// service-account key, then a JSON request with it. Replaces `googleapis` /
// `google-auth-library`, which were more than half of the server bundle for
// the handful of calls this app makes (Calendar, Meet, Analytics, Search
// Console) and leaned on Node-only modules. Web APIs only (fetch, Web
// Crypto), so it runs unchanged on Node and on Cloudflare Workers.
//
// Server-only: the credentials it takes are secrets. No database in here.

export type GoogleCredentials =
  | { kind: "oauth"; clientId: string; clientSecret: string; refreshToken: string }
  | { kind: "service-account"; email: string; key: string; scopes: string[] };

/**
 * A failed Google call. `message` is Google's own words -- the token
 * endpoint's `error` code ("invalid_grant") followed by its description, or
 * an API's `error.message` -- because googleErrorWords and the
 * invalid_grant log line in googleCalendar read it. `status` and `code` are
 * both the HTTP status (0 for a network failure or timeout): the callers
 * written against the old client read either.
 */
export class GoogleApiError extends Error {
  readonly status: number;
  readonly code: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "GoogleApiError";
    this.status = status;
    this.code = status;
  }
}

const TOKEN_URL = "https://oauth2.googleapis.com/token";
// Tokens live an hour; drop one a minute early so a request never starts
// with a token that dies mid-flight.
const EXPIRY_MARGIN_MS = 60_000;

type CachedToken = { token: string; expiresAt: number };
const tokenCache = new Map<string, CachedToken>();

function cacheKey(creds: GoogleCredentials): string {
  return creds.kind === "oauth"
    ? `oauth:${creds.clientId}:${creds.refreshToken}`
    : `sa:${creds.email}:${[...creds.scopes].sort().join(" ")}`;
}

/** Test hook: forget every cached access token. */
export function clearGoogleTokenCache(): void {
  tokenCache.clear();
}

function base64Url(bytes: Uint8Array | string): string {
  const raw = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  let binary = "";
  for (const b of raw) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function derLength(length: number): number[] {
  if (length < 0x80) return [length];
  const bytes: number[] = [];
  for (let n = length; n > 0; n >>= 8) bytes.unshift(n & 0xff);
  return [0x80 | bytes.length, ...bytes];
}

// AlgorithmIdentifier for rsaEncryption (1.2.840.113549.1.1.1) with NULL
// parameters, as PKCS#8 wraps an RSA key.
const RSA_ALGORITHM = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];

/**
 * The key as PKCS#8 DER, which is what Web Crypto imports. Google's
 * service-account JSON gives "BEGIN PRIVATE KEY" (already PKCS#8); an older
 * "BEGIN RSA PRIVATE KEY" (PKCS#1) is wrapped, since the Node library this
 * replaced accepted both.
 */
export function pemToPkcs8(pem: string): ArrayBuffer {
  const text = pem.replace(/\\n/g, "\n");
  const pkcs1 = /-----BEGIN RSA PRIVATE KEY-----/.test(text);
  const body = text
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "")
    .replace(/-----END [A-Z ]*PRIVATE KEY-----/, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  let der: number[] = new Array(binary.length);
  for (let i = 0; i < binary.length; i++) der[i] = binary.charCodeAt(i);
  if (pkcs1) {
    const octet = [0x04, ...derLength(der.length), ...der];
    const inner = [0x02, 0x01, 0x00, ...RSA_ALGORITHM, ...octet];
    der = [0x30, ...derLength(inner.length), ...inner];
  }
  return new Uint8Array(der).buffer;
}

/** The signed RS256 assertion a service account trades for a token. */
export async function serviceAccountAssertion(
  creds: Extract<GoogleCredentials, { kind: "service-account" }>,
  nowMs: number = Date.now()
): Promise<string> {
  const iat = Math.floor(nowMs / 1000);
  const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64Url(
    JSON.stringify({ iss: creds.email, scope: creds.scopes.join(" "), aud: TOKEN_URL, iat, exp: iat + 3600 })
  );
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToPkcs8(creds.key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${header}.${claims}`));
  return `${header}.${claims}.${base64Url(new Uint8Array(signature))}`;
}

// Retry rules carried over from the library this replaced (gaxios, as
// googleapis and google-auth-library configured it): a request that got
// 408, 429 or a 5xx is retried up to 3 times, one that got no answer at all
// (a network failure) up to 2, waiting 100 ms and doubling. The token call
// always retries; an API call only for GET and DELETE, the methods
// googleapis retried -- a POST or PATCH is never sent twice, so a retry can
// never create a second event. A timeout is not retried: the callers that
// set one are page renders that would rather say "couldn't read" than wait
// three times as long.
const MAX_RETRIES = 3;
const MAX_NO_RESPONSE_RETRIES = 2;
let firstRetryDelayMs = 100;

/** Test hook: the first retry's delay (each later one doubles it). */
export function setGoogleRetryDelayForTests(ms: number): void {
  firstRetryDelayMs = ms;
}

function retryableStatus(status: number): boolean {
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

type JsonAnswer = { status: number; ok: boolean; body: unknown };

async function fetchJsonOnce(url: string, init: RequestInit, timeoutMs?: number): Promise<JsonAnswer> {
  let res: Response;
  try {
    res = await fetch(url, timeoutMs ? { ...init, signal: AbortSignal.timeout(timeoutMs) } : init);
  } catch (err) {
    const name = (err as { name?: string })?.name;
    const timedOut = name === "TimeoutError" || name === "AbortError";
    const message = timedOut
      ? `Google request timed out after ${timeoutMs} ms`
      : `Google request failed: ${err instanceof Error ? err.message : String(err)}`;
    throw Object.assign(new GoogleApiError(message, 0), { timedOut });
  }
  const text = await res.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return { status: res.status, ok: res.ok, body };
}

async function fetchJson(url: string, init: RequestInit, timeoutMs: number | undefined, mayRetry: boolean): Promise<JsonAnswer> {
  let retries = 0;
  let noResponseRetries = 0;
  for (;;) {
    const delay = firstRetryDelayMs * 2 ** retries;
    try {
      const answer = await fetchJsonOnce(url, init, timeoutMs);
      if (!answer.ok && mayRetry && retryableStatus(answer.status) && retries < MAX_RETRIES) {
        retries++;
        await new Promise((resolve) => setTimeout(resolve, delay));
        continue;
      }
      return answer;
    } catch (err) {
      const timedOut = (err as { timedOut?: boolean }).timedOut === true;
      if (!mayRetry || timedOut || retries >= MAX_RETRIES || noResponseRetries >= MAX_NO_RESPONSE_RETRIES) throw err;
      retries++;
      noResponseRetries++;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

/**
 * A current access token for these credentials, cached per server instance
 * until a minute before it expires. Throws GoogleApiError on refusal: for a
 * dead refresh token the message starts with "invalid_grant".
 */
export async function getGoogleAccessToken(creds: GoogleCredentials, timeoutMs?: number): Promise<string> {
  const key = cacheKey(creds);
  const cached = tokenCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.token;

  const form =
    creds.kind === "oauth"
      ? new URLSearchParams({
          client_id: creds.clientId,
          client_secret: creds.clientSecret,
          refresh_token: creds.refreshToken,
          grant_type: "refresh_token",
        })
      : new URLSearchParams({
          grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
          assertion: await serviceAccountAssertion(creds),
        });

  const { ok, status, body } = await fetchJson(
    TOKEN_URL,
    { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form },
    timeoutMs,
    true
  );
  const answer = (body ?? {}) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!ok || !answer.access_token) {
    const words = [answer.error, answer.error_description].filter(Boolean).join(": ");
    throw new GoogleApiError(words || `Google token request failed (HTTP ${status})`, status);
  }
  const lifetimeMs = (answer.expires_in ?? 3600) * 1000;
  tokenCache.set(key, { token: answer.access_token, expiresAt: Date.now() + lifetimeMs - EXPIRY_MARGIN_MS });
  return answer.access_token;
}

export type GoogleRequest = {
  url: string;
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  /** Query parameters; undefined values are left out. */
  params?: Record<string, string | number | undefined>;
  /** JSON body. */
  data?: unknown;
  /** Milliseconds for the token call and the request each. None by default. */
  timeout?: number;
};

/**
 * One authorized JSON request. Resolves to Google's parsed answer (null for
 * an empty body, such as a DELETE's 204); throws GoogleApiError for any
 * non-2xx, a network failure or a timeout.
 *
 * A 401 means the cached token was revoked before its expiry: it is dropped
 * and the request made once more with a fresh one. (The old client fetched a
 * fresh token for every call, so it never met a stale one.)
 */
export async function googleRequest<T = unknown>(creds: GoogleCredentials, req: GoogleRequest): Promise<T> {
  const url = new URL(req.url);
  for (const [name, value] of Object.entries(req.params ?? {})) {
    if (value !== undefined) url.searchParams.set(name, String(value));
  }
  const method = req.method ?? "GET";
  const mayRetry = method === "GET" || method === "DELETE";

  const send = async () => {
    const token = await getGoogleAccessToken(creds, req.timeout);
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (req.data !== undefined) headers["Content-Type"] = "application/json";
    return fetchJson(
      url.toString(),
      { method, headers, ...(req.data !== undefined ? { body: JSON.stringify(req.data) } : {}) },
      req.timeout,
      mayRetry
    );
  };

  let answer = await send();
  if (answer.status === 401) {
    tokenCache.delete(cacheKey(creds));
    answer = await send();
  }
  const { ok, status, body } = answer;
  if (!ok) {
    const apiError = (body as { error?: { message?: string } | string } | null)?.error;
    const message =
      typeof apiError === "string"
        ? apiError
        : apiError?.message ?? (typeof body === "string" && body ? body : `Google API request failed (HTTP ${status})`);
    throw new GoogleApiError(message, status);
  }
  return body as T;
}
