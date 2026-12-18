import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GEO_COOKIE } from "@/lib/countryGeo";
import { HOME_PREVIEW_COOKIE } from "@/lib/homeVariant";

// The proxy's matcher must be literals (Next reads it at build time), so it
// spells out cookie names that live as constants elsewhere. Renaming a
// constant without the matcher would silently run the proxy on every public
// page view again (geo) or break the admin's home preview. Read as text so
// the test does not load the proxy's Supabase imports.
const source = readFileSync(join(__dirname, "proxy.ts"), "utf8");
const matcherBlock = source.slice(source.indexOf("export const config"));

describe("proxy matcher", () => {
  it("skips public pages once the country cookie is set", () => {
    expect(matcherBlock).toContain(`missing: [{ type: "cookie", key: "${GEO_COOKIE}" }]`);
  });

  it("runs on / only for the admin's home preview cookie", () => {
    expect(matcherBlock).toContain(
      `{ source: "/", has: [{ type: "cookie", key: "${HOME_PREVIEW_COOKIE}", value: "1" }] }`
    );
  });

  it("no longer matches every public page unconditionally", () => {
    expect(matcherBlock).not.toMatch(/^\s*"\/\(\(\?!_next/m);
  });
});
