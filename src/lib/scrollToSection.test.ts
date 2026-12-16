import { describe, expect, it } from "vitest";
import { pickNextSection } from "@/lib/scrollToSection";

const sections = [
  { id: "hero", top: -900 },
  { id: "two-ways", top: 41 },
  { id: "book", top: 980 },
  { id: "how", top: 1900 },
];

describe("pickNextSection", () => {
  it("is the nearest section starting below the top of the screen", () => {
    expect(pickNextSection(sections)).toBe("two-ways");
  });

  it("skips a section already at the top, within rounding", () => {
    expect(pickNextSection([{ id: "here", top: 3.6 }, { id: "next", top: 700 }])).toBe("next");
  });

  it("moves past the section a glide is still heading for", () => {
    // Mid-glide the page has not reached "two-ways" yet; a second tap means the one after it.
    expect(pickNextSection(sections, 41)).toBe("book");
    expect(pickNextSection(sections, 980)).toBe("how");
  });

  it("is nothing once no section starts below", () => {
    expect(pickNextSection(sections, 1900)).toBeNull();
    expect(pickNextSection([])).toBeNull();
  });
});
