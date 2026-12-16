import { describe, expect, it } from "vitest";
import { emailOrigin } from "./emailOrigin";

describe("emailOrigin", () => {
  it("keeps the clinic's own domains", () => {
    expect(emailOrigin("moverestorephysio.com", "https", {})).toBe("https://moverestorephysio.com");
    expect(emailOrigin("staging.moverestorephysio.com", "http", {})).toBe(
      "https://staging.moverestorephysio.com"
    );
  });

  it("refuses a host the caller chose and falls back to the deployment's domain", () => {
    expect(emailOrigin("evil.example", "https", { VERCEL_ENV: "production" })).toBe(
      "https://moverestorephysio.com"
    );
    expect(emailOrigin("moverestorephysio.com.evil.example", "https", { VERCEL_ENV: "preview" })).toBe(
      "https://staging.moverestorephysio.com"
    );
  });

  it("allows a local dev server", () => {
    expect(emailOrigin("localhost:3000", null, {})).toBe("http://localhost:3000");
    expect(emailOrigin("127.0.0.1:3000", "http", {})).toBe("http://127.0.0.1:3000");
  });

  it("falls back when there is no host", () => {
    expect(emailOrigin(null, null, {})).toBe("https://moverestorephysio.com");
  });
});
