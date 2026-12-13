import { describe, expect, it } from "vitest";
import { shareCardCopy } from "./shareCard";

describe("shareCardCopy", () => {
  it("offers home visits only while they can be booked", () => {
    expect(shareCardCopy({ homeVisitOn: true }).accent).toBe("by video, or at your home");
    expect(shareCardCopy({ homeVisitOn: false }).accent).toBe("by video, wherever you are");
  });

  it("drops the home-visit badge when visits are off", () => {
    const off = shareCardCopy({ homeVisitOn: false });
    expect(off.badges.map((b) => b.icon)).not.toContain("home");
    expect(off.badges.some((b) => /home/i.test(b.label))).toBe(false);
    expect(shareCardCopy({ homeVisitOn: true }).badges.map((b) => b.icon)).toContain("home");
  });

  it("names the same first step as the home page's hero", () => {
    expect(shareCardCopy({ homeVisitOn: true }).cta).toBe("Book a video session");
  });
});
