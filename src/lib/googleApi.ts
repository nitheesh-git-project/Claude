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

function pemToPkcs8(pem: string): ArrayBuffer {
  const body = pem
    .replace(/\\n/g, "\n")
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "")
    .replace(/-----END [A-Z ]*PRIVATE KEY-----/, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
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

async function fetchJson(url: string, init: RequestInit, timeoutMs?: number): Promise<{ status: number; ok: boolean; body: unknown }> {
  let res: Response;
  try {
    res = await fetch(url, timeoutMs ? { ...init, signal: AbortSignal.timeout(timeoutMs) } : init);
  } catch (err) {
    const name = (err as { name?: string })?.name;
    const message =
      name === "TimeoutError" || name === "AbortError"
        ? `Google request timed out after ${timeoutMs} ms`
        : `Google request failed: ${err instanceof Error ? err.message : String(err)}`;
    throw new GoogleApiError(message, 0);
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
    timeoutMs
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
 */
export async function googleRequest<T = unknown>(creds: GoogleCredentials, req: GoogleRequest): Promise<T> {
  const token = await getGoogleAccessToken(creds, req.timeout);
  const url = new URL(req.url);
  for (const [name, value] of Object.entries(req.params ?? {})) {
    if (value !== undefined) url.searchParams.set(name, String(value));
  }
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (req.data !== undefined) headers["Content-Type"] = "application/json";
  const { ok, status, body } = await fetchJson(
    url.toString(),
    {
      method: req.method ?? "GET",
      headers,
      ...(req.data !== undefined ? { body: JSON.stringify(req.data) } : {}),
    },
    req.timeout
  );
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
