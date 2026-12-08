import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { normalizeRoutePathname } from "./routePathname";

describe("normalizeRoutePathname", () => {
  it("reads the prerendered home page's internal /index as /", () => {
    expect(normalizeRoutePathname("/index")).toBe("/");
    expect(normalizeRoutePathname("/index/")).toBe("/");
  });

  it("leaves every other path alone", () => {
    for (const p of ["/", "/faq", "/mission", "/patient/dashboard", "/indexes", "/index/more", "/team/index"]) {
      expect(normalizeRoutePathname(p)).toBe(p);
    }
    expect(normalizeRoutePathname(null)).toBeNull();
  });
});

describe("components read the path through useRoutePathname", () => {
  // A direct usePathname() on the prerendered home page returns "/index" on
  // the server and "/" in the browser: a hydration mismatch (React #418).
  it("has no direct usePathname import outside the hook", () => {
    const root = path.resolve(__dirname, "..");
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(entry.name) && !full.endsWith(path.join("lib", "useRoutePathname.ts"))) {
          const src = fs.readFileSync(full, "utf8");
          if (/import\s*\{[^}]*\busePathname\b[^}]*\}\s*from\s*["']next\/navigation["']/.test(src)) offenders.push(path.relative(root, full));
        }
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });
});
