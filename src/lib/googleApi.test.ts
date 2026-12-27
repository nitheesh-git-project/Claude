import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateKeyPairSync, createVerify } from "node:crypto";
import {
  GoogleApiError,
  clearGoogleTokenCache,
  getGoogleAccessToken,
  googleRequest,
  serviceAccountAssertion,
  setGoogleRetryDelayForTests,
  type GoogleCredentials,
} from "@/lib/googleApi";

const OAUTH: GoogleCredentials = { kind: "oauth", clientId: "cid", clientSecret: "secret", refreshToken: "rt" };

type Call = { url: string; init: RequestInit };
let calls: Call[];

function json(status: number, body: unknown): Response {
  return new Response(body === null ? null : JSON.stringify(body), { status });
}

/** Answers the token endpoint with a token and hands everything else to `api`. */
function mockFetch(api: (call: Call) => Response, token: () => Response = () => json(200, { access_token: "tok", expires_in: 3600 })) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL, init: RequestInit = {}) => {
      const call = { url: String(url), init };
      calls.push(call);
      return call.url === "https://oauth2.googleapis.com/token" ? token() : api(call);
    })
  );
}

/** The error a promise rejects with; fails the test if it resolves. */
async function rejection(promise: Promise<unknown>): Promise<GoogleApiError> {
  try {
    await promise;
  } catch (e) {
    return e as GoogleApiError;
  }
  throw new Error("expected a rejection");
}

beforeEach(() => {
  calls = [];
  clearGoogleTokenCache();
  setGoogleRetryDelayForTests(0);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("getGoogleAccessToken", () => {
  it("trades the refresh token for an access token, as a form post", async () => {
    mockFetch(() => json(500, {}));
    await expect(getGoogleAccessToken(OAUTH)).resolves.toBe("tok");
    const body = new URLSearchParams(String(calls[0].init.body));
    expect(calls[0].init.method).toBe("POST");
    expect(Object.fromEntries(body)).toEqual({
      client_id: "cid",
      client_secret: "secret",
      refresh_token: "rt",
      grant_type: "refresh_token",
    });
  });

  it("reuses a token until shortly before it expires", async () => {
    mockFetch(() => json(500, {}));
    await getGoogleAccessToken(OAUTH);
    await getGoogleAccessToken(OAUTH);
    expect(calls).toHaveLength(1);
  });

  it("asks again once the token is within a minute of expiring", async () => {
    mockFetch(() => json(500, {}), () => json(200, { access_token: "short", expires_in: 30 }));
    await getGoogleAccessToken(OAUTH);
    await getGoogleAccessToken(OAUTH);
    expect(calls).toHaveLength(2);
  });

  // googleCalendar's dead-token log line and googleErrorWords both look for
  // this word, so it has to lead the message.
  it("puts invalid_grant first in the message for a dead refresh token", async () => {
    mockFetch(() => json(500, {}), () => json(400, { error: "invalid_grant", error_description: "Token has been expired or revoked." }));
    const err = await rejection(getGoogleAccessToken(OAUTH));
    expect(err).toBeInstanceOf(GoogleApiError);
    expect(err.message).toBe("invalid_grant: Token has been expired or revoked.");
    expect(err.status).toBe(400);
  });
});

describe("serviceAccountAssertion", () => {
  it("is an RS256 JWT for the token endpoint, signed with the account's key", async () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const jwt = await serviceAccountAssertion(
      { kind: "service-account", email: "sa@example.iam.gserviceaccount.com", key: pem, scopes: ["a", "b"] },
      1_700_000_000_000
    );
    const [header, claims, signature] = jwt.split(".");
    const decode = (s: string) => JSON.parse(Buffer.from(s, "base64url").toString("utf8"));
    expect(decode(header)).toEqual({ alg: "RS256", typ: "JWT" });
    expect(decode(claims)).toEqual({
      iss: "sa@example.iam.gserviceaccount.com",
      scope: "a b",
      aud: "https://oauth2.googleapis.com/token",
      iat: 1_700_000_000,
      exp: 1_700_003_600,
    });
    const verify = createVerify("RSA-SHA256");
    verify.update(`${header}.${claims}`);
    expect(verify.verify(publicKey, Buffer.from(signature, "base64url"))).toBe(true);
  });

  it("accepts a key whose newlines arrived escaped, as env vars often have them", async () => {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const escaped = privateKey.export({ type: "pkcs8", format: "pem" }).toString().replace(/\n/g, "\\n");
    await expect(
      serviceAccountAssertion({ kind: "service-account", email: "x", key: escaped, scopes: ["s"] })
    ).resolves.toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);
  });
});

describe("googleRequest", () => {
  it("sends the bearer token, the query and a JSON body, and returns the parsed answer", async () => {
    mockFetch(() => json(200, { id: "evt1" }));
    const answer = await googleRequest(OAUTH, {
      url: "https://example.googleapis.com/v1/things",
      method: "POST",
      params: { a: 1, b: "x y", skip: undefined },
      data: { hello: "world" },
    });
    expect(answer).toEqual({ id: "evt1" });
    const api = calls[1];
    expect(api.url).toBe("https://example.googleapis.com/v1/things?a=1&b=x+y");
    expect(api.init.method).toBe("POST");
    expect((api.init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
    expect((api.init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
    expect(JSON.parse(String(api.init.body))).toEqual({ hello: "world" });
  });

  it("resolves to null for an empty answer, such as a DELETE's 204", async () => {
    mockFetch(() => json(204, null));
    await expect(googleRequest(OAUTH, { url: "https://example.googleapis.com/x", method: "DELETE" })).resolves.toBeNull();
  });

  it("throws Google's own message with the HTTP status", async () => {
    mockFetch(() => json(403, { error: { code: 403, message: "Request had insufficient authentication scopes." } }));
    const err = await rejection(googleRequest(OAUTH, { url: "https://example.googleapis.com/x" }));
    expect(err).toBeInstanceOf(GoogleApiError);
    expect(err.message).toBe("Request had insufficient authentication scopes.");
    expect(err.status).toBe(403);
    expect(err.code).toBe(403);
  });

  it("reports a network failure as status 0, never as a refusal", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      })
    );
    const err = await rejection(googleRequest(OAUTH, { url: "https://example.googleapis.com/x" }));
    expect(err).toBeInstanceOf(GoogleApiError);
    expect(err.status).toBe(0);
    expect(err.message).toContain("fetch failed");
  });
});

describe("retries, as the replaced library made them", () => {
  it("retries the token call on a 5xx and on 429", async () => {
    const tokenAnswers = [json(503, {}), json(429, {}), json(200, { access_token: "tok", expires_in: 3600 })];
    mockFetch(() => json(500, {}), () => tokenAnswers.shift()!);
    await expect(getGoogleAccessToken(OAUTH)).resolves.toBe("tok");
    expect(calls).toHaveLength(3);
  });

  it("gives up after three retries", async () => {
    mockFetch(() => json(500, {}), () => json(503, { error: "backendError" }));
    const err = await rejection(getGoogleAccessToken(OAUTH));
    expect(err.status).toBe(503);
    expect(calls).toHaveLength(4);
  });

  it("never retries a refusal such as invalid_grant", async () => {
    mockFetch(() => json(500, {}), () => json(400, { error: "invalid_grant" }));
    await rejection(getGoogleAccessToken(OAUTH));
    expect(calls).toHaveLength(1);
  });

  it("retries a GET or DELETE that got a 5xx", async () => {
    const apiAnswers = [json(500, {}), json(502, {}), json(200, { ok: 1 })];
    mockFetch(() => apiAnswers.shift()!);
    await expect(googleRequest(OAUTH, { url: "https://example.googleapis.com/x" })).resolves.toEqual({ ok: 1 });
    const deleteAnswers = [json(503, {}), json(204, null)];
    mockFetch(() => deleteAnswers.shift()!);
    await expect(googleRequest(OAUTH, { url: "https://example.googleapis.com/x", method: "DELETE" })).resolves.toBeNull();
  });

  // A POST that failed on Google's side may still have created the event;
  // sending it again could create a second one, with a second invite email.
  it.each(["POST", "PATCH"] as const)("never sends a %s twice", async (method) => {
    mockFetch(() => json(500, { error: { message: "Backend Error" } }));
    const err = await rejection(googleRequest(OAUTH, { url: "https://example.googleapis.com/x", method, data: {} }));
    expect(err.status).toBe(500);
    expect(calls.filter((c) => c.url.startsWith("https://example"))).toHaveLength(1);
  });

  it("retries a GET with no answer at most twice", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push({ url, init: {} });
        if (url === "https://oauth2.googleapis.com/token") return json(200, { access_token: "tok", expires_in: 3600 });
        throw new TypeError("fetch failed");
      })
    );
    await rejection(googleRequest(OAUTH, { url: "https://example.googleapis.com/x" }));
    expect(calls.filter((c) => c.url.startsWith("https://example"))).toHaveLength(3);
  });

  it("does not retry a timeout", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push({ url, init: {} });
        if (url === "https://oauth2.googleapis.com/token") return json(200, { access_token: "tok", expires_in: 3600 });
        throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
      })
    );
    const err = await rejection(googleRequest(OAUTH, { url: "https://example.googleapis.com/x", timeout: 8000 }));
    expect(err.message).toBe("Google request timed out after 8000 ms");
    expect(calls.filter((c) => c.url.startsWith("https://example"))).toHaveLength(1);
  });

  it("drops a token Google stopped accepting and tries once more with a fresh one", async () => {
    const tokens = ["old", "new"];
    mockFetch(
      (call) =>
        (call.init.headers as Record<string, string>).Authorization === "Bearer new" ? json(200, { ok: 1 }) : json(401, { error: { message: "Invalid Credentials" } }),
      () => json(200, { access_token: tokens.shift(), expires_in: 3600 })
    );
    await expect(googleRequest(OAUTH, { url: "https://example.googleapis.com/x", method: "POST", data: {} })).resolves.toEqual({ ok: 1 });
    expect(calls.map((c) => c.url.startsWith("https://example"))).toEqual([false, true, false, true]);
  });
});

describe("service-account keys in the older PKCS#1 form", () => {
  it("signs with a BEGIN RSA PRIVATE KEY exactly as with the PKCS#8 form", async () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const pkcs1 = privateKey.export({ type: "pkcs1", format: "pem" }).toString();
    expect(pkcs1).toContain("BEGIN RSA PRIVATE KEY");
    const jwt = await serviceAccountAssertion({ kind: "service-account", email: "x", key: pkcs1, scopes: ["s"] });
    const [header, claims, signature] = jwt.split(".");
    const verify = createVerify("RSA-SHA256");
    verify.update(`${header}.${claims}`);
    expect(verify.verify(publicKey, Buffer.from(signature, "base64url"))).toBe(true);
  });
});
