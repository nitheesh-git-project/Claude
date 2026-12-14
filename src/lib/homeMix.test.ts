import { describe, expect, it } from "vitest";
import { homeFigures, pickHeroConditions, quickStartHref } from "./homeMix";

const label = (n: number) => `from ${n} ratings`;

describe("pickHeroConditions", () => {
  const row = (id: string, featured = false, image_url: string | null = null) => ({ id, featured, image_url });

  it("leads with featured rows, then pictured, then the rest", () => {
    const rows = [row("a"), row("b", false, "x.jpg"), row("c", true), row("d", false, "y.jpg"), row("e", true, "z.jpg")];
    expect(pickHeroConditions(rows).shown.map((r) => r.id)).toEqual(["c", "e", "b", "d", "a"]);
  });

  it("fills up to the limit instead of stopping at the featured ones", () => {
    const rows = [row("a", true), ...Array.from({ length: 9 }, (_, i) => row(`r${i}`))];
    const { shown, hasMore } = pickHeroConditions(rows, 8);
    expect(shown).toHaveLength(8);
    expect(hasMore).toBe(true);
  });

  it("says nothing is hidden when everything fits", () => {
    expect(pickHeroConditions([row("a"), row("b")]).hasMore).toBe(false);
  });
});

describe("homeFigures", () => {
  const base = { rating: null, minRatings: 3, teamCount: null, conditionCount: 0, sessionLength: null, ratingLabel: label };

  it("draws nothing when no figure is real", () => {
    expect(homeFigures(base)).toEqual([]);
  });

  it("waits for enough ratings before quoting one", () => {
    expect(homeFigures({ ...base, rating: { avg: 4.9, count: 2 } })).toEqual([]);
    const [f] = homeFigures({ ...base, rating: { avg: 4.86, count: 12 } });
    expect(f).toMatchObject({ key: "rating", value: 4.9, decimals: 1, label: "from 12 ratings" });
  });

  it("leaves out an unknown or empty team, and counts conditions and length when known", () => {
    expect(homeFigures({ ...base, teamCount: 0 })).toEqual([]);
    const keys = homeFigures({ ...base, teamCount: 1, conditionCount: 8, sessionLength: "30-60 min" }).map((f) => [f.key, f.label]);
    expect(keys).toEqual([
      ["team", "licensed physiotherapist"],
      ["conditions", "conditions we treat"],
      ["length", "each session, one-to-one"],
    ]);
  });
});

describe("quickStartHref", () => {
  it("opens the right wizard on the condition", () => {
    expect(quickStartHref("video", "back pain")).toBe("/book?category=back+pain");
    expect(new URL(quickStartHref("video", "back pain"), "https://x").searchParams.get("category")).toBe("back pain");
    expect(quickStartHref("home", "spine")).toBe("/book-home-visit?category=spine");
    expect(quickStartHref("video", null)).toBe("/book");
  });

  it("hands a checked pincode to the home-visit wizard only", () => {
    expect(quickStartHref("home", "spine", "574201")).toBe("/book-home-visit?category=spine&pincode=574201");
    expect(quickStartHref("home", null, "574201")).toBe("/book-home-visit?pincode=574201");
    expect(quickStartHref("video", "spine", "574201")).toBe("/book?category=spine");
    expect(quickStartHref("home", "spine", "12ab")).toBe("/book-home-visit?category=spine");
    expect(quickStartHref("home", "spine", "012345")).toBe("/book-home-visit?category=spine");
  });
});
