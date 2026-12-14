import { describe, expect, it } from "vitest";
import {
  BOOK_CONNECTOR,
  PARTNER_SIGN_IN_CONNECTOR,
  PRIMARY_CONNECTOR_KEYS,
  exploreConnectors,
  hospitalConnectors,
} from "./marketingNav";

describe("hospitalConnectors", () => {
  it("offers a hospital its four links and ends on the partner portal, not patient booking", () => {
    const rows = hospitalConnectors(true);
    expect(rows.map((r) => r.href)).toEqual(["/how-it-works", "/team", "/faq#faq-getting-started", "/hospital/login"]);
    expect(rows.at(-1)).toBe(PARTNER_SIGN_IN_CONNECTOR);
    expect(rows.some((r) => r.key === BOOK_CONNECTOR.key)).toBe(false);
  });

  it("drops the team row while nobody is published", () => {
    expect(hospitalConnectors(false).map((r) => r.href)).not.toContain("/team");
  });
});

describe("exploreConnectors", () => {
  it("still ends every patient page's band on booking, and never links a page to itself", () => {
    const rows = exploreConnectors("faq", true, true);
    expect(rows.at(-1)).toBe(BOOK_CONNECTOR);
    expect(rows.map((r) => r.key)).not.toContain("faq");
  });

  it("treats only the band's last action as primary", () => {
    expect([...PRIMARY_CONNECTOR_KEYS].sort()).toEqual(["book", "partner-sign-in"]);
  });
});
