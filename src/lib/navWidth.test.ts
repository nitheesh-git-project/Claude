import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NAV_MINI_BY_DEFAULT_QUERY, NAV_WIDTH_BOOT_SCRIPT, NAV_WIDTH_KEY, navWidthInForce } from "@/lib/navWidth";

describe("the side menu's width", () => {
  it("is the person's choice at any window width", () => {
    expect(navWidthInForce("mini", false)).toBe("mini");
    expect(navWidthInForce("wide", true)).toBe("wide");
  });

  it("falls back to the window's width when nobody chose, or the value is not ours", () => {
    for (const chosen of [undefined, null, "", "huge"]) {
      expect(navWidthInForce(chosen, true)).toBe("mini");
      expect(navWidthInForce(chosen, false)).toBe("wide");
    }
  });

  it("is on <html> before the first paint, and only ever one of two words", () => {
    const run = (stored: string | null) => {
      const dataset: Record<string, string> = {};
      new Function("localStorage", "document", NAV_WIDTH_BOOT_SCRIPT)(
        { getItem: (k: string) => (k === NAV_WIDTH_KEY ? stored : null) },
        { documentElement: { dataset } }
      );
      return dataset.nav;
    };
    expect(run("mini")).toBe("mini");
    expect(run("wide")).toBe("wide");
    expect(run("<script>")).toBeUndefined();
    expect(run(null)).toBeUndefined();
  });

  it("uses the same window width as the stylesheet", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toContain(`@media ${NAV_MINI_BY_DEFAULT_QUERY} {\n  html:not([data-nav="wide"])`);
  });
});
