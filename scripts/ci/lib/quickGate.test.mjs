import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { evaluateGate } from "./gate.mjs";
import { planRunner } from "./runner.mjs";
import { assignShards, runnerSpecs } from "./shards.mjs";
import {
  SMOKE,
  WHOLE_PAGE,
  decideMode,
  importersOf,
  parseOnly,
  quickMatrix,
  quickSelection,
  reverseImports,
} from "./quickGate.mjs";

const read = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), "utf8"));
const realManifest = read("../../../e2e/coverage-manifest.json");
const realConfig = read("../runner-shards.json");
const e2eDir = new URL("../../../e2e/", import.meta.url);
const realSpecs = Object.fromEntries(
  readdirSync(e2eDir)
    .filter((f) => f.endsWith(".spec.ts"))
    .map((f) => [f, readFileSync(new URL(f, e2eDir), "utf8")])
);

describe("decideMode", () => {
  const pr = (changed, baseRef = "staging") => decideMode({ event: "pull_request", baseRef, changed });

  it("gives a pull request into staging the quick tier", () => {
    expect(pr(["src/app/stats/StatsDoor.tsx"]).mode).toBe("quick");
  });

  it("gives the release into main, every push and a manual run the full suite", () => {
    expect(pr(["src/app/stats/StatsDoor.tsx"], "main").mode).toBe("full");
    expect(decideMode({ event: "push", changed: null }).mode).toBe("full");
    expect(decideMode({ event: "workflow_dispatch", changed: null }).mode).toBe("full");
  });

  it("runs a manual quick run only when the changed files are known", () => {
    expect(decideMode({ event: "workflow_dispatch", requested: "quick", changed: ["src/a.ts"] }).mode).toBe("quick");
    expect(decideMode({ event: "workflow_dispatch", requested: "quick", changed: null }).mode).toBe("full");
  });

  it("answers what cannot be traced by file with the full suite", () => {
    for (const file of [
      "supabase/schema.sql",
      "scripts/append-only-sql-checks.sql",
      "scripts/ci/lib/gate.mjs",
      "scripts/seed-qa-accounts.mjs",
      ".github/workflows/quality-gate.yml",
      "e2e/helpers.ts",
      "e2e/fake-razorpay.mjs",
      "e2e/coverage-manifest.json",
      "package.json",
      "package-lock.json",
      "next.config.ts",
      "playwright.config.ts",
      "src/proxy.ts",
      "src/lib/supabase/server.ts",
    ]) {
      expect(pr(["src/app/page.tsx", file]).mode, file).toBe("full");
    }
  });

  it("is full when the changed files could not be listed", () => {
    expect(pr(null).mode).toBe("full");
  });

  it("never lets docs, markdown or unit tests force the full suite", () => {
    expect(pr(["docs/rules/booking.md", "e2e/README.md", "src/lib/pricing.test.ts", "HANDOFF.md"]).mode).toBe("quick");
  });
});

describe("the import graph", () => {
  const app = {
    "src/components/Card.tsx": "export default function Card() {}",
    "src/components/Grid.tsx": 'import Card from "./Card";',
    "src/app/conditions/page.tsx": 'import Grid from "@/components/Grid";',
    "src/app/book/page.tsx": 'const W = dynamic(() => import("@/components/Card"));',
    "src/app/layout.tsx": 'import "./globals.css";',
    "src/app/globals.css": "",
  };

  it("follows static, relative and dynamic imports up to the pages", () => {
    const up = importersOf("src/components/Card.tsx", reverseImports(app));
    expect([...up].sort()).toEqual([
      "src/app/book/page.tsx",
      "src/app/conditions/page.tsx",
      "src/components/Card.tsx",
      "src/components/Grid.tsx",
    ]);
  });

  it("picks the specs that visit a page a changed component renders on", () => {
    const specs = {
      "conditions.spec.ts": 'await page.goto(`${BASE}/conditions`);',
      "faq.spec.ts": 'await page.goto(`${BASE}/faq`);',
      ...Object.fromEntries(SMOKE.map((s) => [s, ""])),
    };
    const sel = quickSelection(["src/components/Grid.tsx"], specs, app);
    expect(sel.specs).toContain("conditions.spec.ts");
    expect(sel.specs).not.toContain("faq.spec.ts");
    expect(sel.reasons["conditions.spec.ts"][0]).toMatch(/Grid\.tsx -> src\/app\/conditions\/page\.tsx/);
  });

  it("answers a change every page sees with the layout audit and the phone walk", () => {
    const specs = Object.fromEntries([...SMOKE, ...WHOLE_PAGE].map((s) => [s, ""]));
    const sel = quickSelection(["src/app/globals.css"], specs, app);
    for (const s of WHOLE_PAGE) expect(sel.specs).toContain(s);
  });
});

describe("quickSelection on the real suite", () => {
  it("always carries the smoke set, which exists and is owned", () => {
    for (const s of SMOKE) {
      expect(realSpecs[s], s).toBeTypeOf("string");
      expect(realManifest.specs[s], s).toBeTruthy();
    }
    const sel = quickSelection(["docs/PRODUCT-GUIDE.md"], realSpecs, {});
    expect(sel.specs).toEqual([...SMOKE].sort());
  });

  it("picks the stats door's own specs for a stats door change", () => {
    const sel = quickSelection(["src/app/stats/StatsDoor.tsx"], realSpecs, {
      "src/app/stats/StatsDoor.tsx": "",
      "src/app/stats/page.tsx": 'import StatsDoor from "./StatsDoor";',
    });
    expect(sel.specs).toContain("stats-door.spec.ts");
  });
});

describe("quickMatrix", () => {
  it("shards for about two minutes of spec time, one job per runner at least", () => {
    const m = quickMatrix(SMOKE, realManifest, realConfig);
    const runners = new Set(SMOKE.map((s) => realManifest.specs[s].runner));
    expect(new Set(m.include.map((e) => e.runner))).toEqual(runners);
    expect(m.include.length).toBeLessThanOrEqual(realConfig.maxRunnerJobs);
  });

  it("never plans an empty shard, and the runner shards its files the same way", () => {
    const all = Object.keys(realManifest.specs);
    const m = quickMatrix(all, realManifest, realConfig);
    expect(m.include.length).toBeLessThanOrEqual(realConfig.maxRunnerJobs);
    for (const e of m.include) {
      const plan = planRunner(realManifest, e.runner, { index: e.shard, total: e.total, config: realConfig, only: parseOnly(e.only) });
      expect(plan.total, e.label).toBeGreaterThan(0);
      expect(plan.tier).toBe("quick");
    }
  });

  it("gives the runner's shards between them every selected file", () => {
    const selected = ["layout-audit.spec.ts", "admin-login.spec.ts", "admin-authz.spec.ts"];
    const m = quickMatrix(selected, realManifest, realConfig);
    const only = parseOnly(m.include[0].only);
    const pool = runnerSpecs(realManifest, "admin").filter((s) => only.has(s.file));
    const given = new Set(assignShards(pool, m.include[0].total, realConfig).flat().map((s) => s.file));
    for (const s of selected) expect(given.has(s), s).toBe(true);
  });
});

describe("planRunner in the quick tier", () => {
  it("runs only the selected files and no integrity script", () => {
    const owner = (realManifest.flows ?? []).find((f) => (f.scripts ?? []).length > 0)?.runner;
    expect(owner).toBeTruthy();
    const file = Object.keys(realManifest.specs).find((f) => realManifest.specs[f].runner === owner);
    const quick = planRunner(realManifest, owner, { config: realConfig, only: new Set([file]) });
    expect(quick.specs).toEqual([file]);
    expect(quick.scriptsBeforeSpecs.length + quick.scriptsAfterSpecs.length).toBe(0);
    const full = planRunner(realManifest, owner, { config: realConfig });
    expect(full.tier).toBe("full");
    expect(full.scriptsBeforeSpecs.length + full.scriptsAfterSpecs.length).toBeGreaterThan(0);
  });
});

describe("evaluateGate in the quick tier", () => {
  const needs = Object.fromEntries(["context-budget", "coverage-manifest", "verify", "plan", "runner"].map((j) => [j, { result: "success" }]));
  const manifest = { specs: { "a.spec.ts": { runner: "admin" }, "b.spec.ts": { runner: "admin" } } };
  const shard = { runner: "admin", shard: 1, total: 1, label: "admin" };
  const summary = (specs) => ({ admin: { runner: "admin", status: "passed", passed: true, counts: { total: 3 }, specs } });

  it("passes when the selected specs ran, though the runner owns more", () => {
    const v = evaluateGate(needs, summary(["a.spec.ts"]), { requiredShards: [shard], requiredSpecs: { admin: ["a.spec.ts"] }, manifest });
    expect(v.ok).toBe(true);
  });

  it("fails when a selected spec ran in no shard", () => {
    const v = evaluateGate(needs, summary(["b.spec.ts"]), { requiredShards: [shard], requiredSpecs: { admin: ["a.spec.ts"] }, manifest });
    expect(v.ok).toBe(false);
  });

  it("still holds a run without requiredSpecs to every owned spec", () => {
    const v = evaluateGate(needs, summary(["a.spec.ts"]), { requiredShards: [shard], manifest });
    expect(v.ok).toBe(false);
  });
});
