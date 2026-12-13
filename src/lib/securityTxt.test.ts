import { describe, expect, it } from "vitest";
import { SECURITY_TXT_VALID_DAYS, securityTxt } from "./securityTxt";

const now = new Date("2026-12-13T10:00:00.000Z");

describe("securityTxt", () => {
  it("names the clinic's email and contact page, with a future expiry", () => {
    const body = securityTxt({ origin: "https://moverestorephysio.com/", contactEmail: "hello@moverestorephysio.com", now });
    expect(body).toBe(
      [
        "Contact: mailto:hello@moverestorephysio.com",
        "Contact: https://moverestorephysio.com/contact",
        "Expires: 2027-06-11T10:00:00Z",
        "Preferred-Languages: en",
        "Canonical: https://moverestorephysio.com/.well-known/security.txt",
        "",
      ].join("\n")
    );
  });

  it("never names a missing email, and always has a Contact line", () => {
    const body = securityTxt({ origin: "https://moverestorephysio.com", contactEmail: "", now });
    expect(body).not.toContain("mailto:");
    expect(body).toMatch(/^Contact: https:\/\/moverestorephysio\.com\/contact$/m);
  });

  it("expires in under a year, as RFC 9116 requires", () => {
    expect(SECURITY_TXT_VALID_DAYS).toBeLessThan(365);
  });
});
