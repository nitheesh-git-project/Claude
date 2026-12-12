import { describe, expect, it } from "vitest";
import { NO_RECOVERY_ARRIVAL, codeWasExchanged, readRecoveryArrival } from "./recoveryArrival";

const base = "https://example.test/reset-password";

describe("readRecoveryArrival", () => {
  it("treats a typed-in address as not from a link", () => {
    expect(readRecoveryArrival(base, "")).toEqual(NO_RECOVERY_ARRIVAL);
  });

  it("recognises a PKCE code", () => {
    const a = readRecoveryArrival(`${base}?code=abc`, "");
    expect(a.code).toBe("abc");
    expect(a.viaLink).toBe(true);
  });

  it("recognises an admin-issued token hash", () => {
    const a = readRecoveryArrival(`${base}?token_hash=h&type=recovery`, "");
    expect(a.tokenHash).toBe("h");
    expect(a.viaLink).toBe(true);
  });

  it("recognises an implicit-flow recovery fragment", () => {
    const a = readRecoveryArrival(base, "#access_token=x&type=recovery");
    expect(a.hashSaysRecovery).toBe(true);
    expect(a.viaLink).toBe(true);
  });

  it("ignores other fragments and empty values", () => {
    expect(readRecoveryArrival(`${base}?code=`, "#type=signup").viaLink).toBe(false);
  });

  it("survives a malformed address", () => {
    expect(readRecoveryArrival("not a url", "")).toEqual(NO_RECOVERY_ARRIVAL);
  });
});

describe("codeWasExchanged", () => {
  it("is true once the client has stripped the code it arrived with", () => {
    expect(codeWasExchanged("abc", base)).toBe(true);
  });

  it("is false while the code is still in the address (no verifier, or a made-up code)", () => {
    expect(codeWasExchanged("abc", `${base}?code=abc`)).toBe(false);
  });

  it("is false when the page never had a code", () => {
    expect(codeWasExchanged(null, base)).toBe(false);
  });
});
