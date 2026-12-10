// The quality gate's two tiers, as pure functions.
//
//   quick  a pull request into `staging`: only the specs the change can
//          reach, plus a fixed smoke set that guards sign-in, booking,
//          payment and access. Sharded so each job carries about
//          QUICK_SHARD_SECONDS of spec time; the aim is a gate in about five
//          minutes.
//   full   everything else: a pull request into `main` (the owner's
//          release), a push to `staging` (every merge, after the fact), a
//          manual run, and any pull request that touches something whose
//          reach cannot be traced by file -- the schema, the gate itself,
//          dependencies, the shared test helpers.
//
// The quick tier is a fast first answer, not the proof. A spec it did not
// pick can still break; the full run on every merge to `staging` is what
// catches that, and the release PR into `main` cannot pass without a full
// run. docs/ci/QUALITY-GATE.md, "Two tiers".
//
// Selection reuses lib/affectedSpecs.mjs (specs that name a changed file's
// URL or module) and adds the import graph: a changed module is followed up
// through everything that imports it to the pages and routes that serve it,
// and those URLs pick specs too. A component no spec names is still reached
// through the page it renders on.

import { selectSpecs, urlForAppFile } from "./affectedSpecs.mjs";
import { assignShards, runnerSpecs, secondsFor, shardLabel } from "./shards.mjs";
import { RUNNERS } from "./manifest.mjs";

/** Spec time each quick job aims to carry. A job also spends about three
 *  minutes on setup (stack, install, dev server, warm-up), so two minutes of
 *  specs keeps the gate near five. */
export const QUICK_SHARD_SECONDS = 120;

/** Run on every quick gate, whatever changed: the paths that must never
 *  break. Sign-in and the back-office guard, one patient's data kept from
 *  another, booking rules, a payment capture and a resumed checkout, and a
 *  phone-sized walk through the public site. About four minutes of spec
 *  time, spread over five runners. */
export const SMOKE = [
  "admin-login.spec.ts",
  "admin-authz.spec.ts",
  "admin-multi-admin.spec.ts",
  "patient-isolation.spec.ts",
  "hospital-isolation.spec.ts",
  "booking-rules.spec.ts",
  "gateway-payment-capture.spec.ts",
  "checkout-resume.spec.ts",
  "mobile-smoke.spec.ts",
];

/** Specs a whole-page change (the root layout, global CSS, the shared
 *  header) is answered with in the quick tier: the overlap/clipping audit
 *  and the phone walk, on top of the smoke set. */
export const WHOLE_PAGE = ["layout-audit.spec.ts", "mobile-smoke.spec.ts"];

/** Changes whose reach cannot be traced by file: these always get the full
 *  suite, on the pull request itself. */
export const FULL_PATHS = [
  [/^supabase\//, "the schema changed"],
  [/^scripts\/[^/]+\.sql$/, "a SQL check changed"],
  [/^scripts\/ci\//, "the gate itself changed"],
  [/^scripts\/[^/]+\.mjs$/, "a test or integrity script changed"],
  [/^\.github\/workflows\//, "a workflow changed"],
  [/^e2e\/(?!.*\.spec\.ts$)/, "the e2e harness changed"],
  [/^package(-lock)?\.json$/, "dependencies changed"],
  [/^(next|playwright|vitest)\.config\.[cm]?[jt]s$/, "build or test config changed"],
  [/^tsconfig\.json$/, "build or test config changed"],
  [/^postcss\.config\.mjs$/, "build or test config changed"],
  [/^src\/proxy\.ts$/, "the auth proxy changed"],
  [/^src\/lib\/supabase\//, "the Supabase clients or auth guards changed"],
  [/^src\/middleware\.ts$/, "the middleware changed"],
];

/** Files that change nothing a browser can see: they never pick a spec. */
const INERT = [/^docs\//, /\.md$/, /^\.claude\//, /^HANDOFF\.md$/, /^LICENSE$/, /\.test\.(ts|tsx|mjs)$/];

/**
 * Which tier this run is.
 *
 * @param {{event: string, baseRef?: string, changed?: string[] | null,
 *          requested?: string}} input
 *        `requested` is a manual run's choice; `changed` null means the
 *        changed files could not be listed, which is answered with full.
 * @returns {{mode: "quick" | "full", reason: string}}
 */
export function decideMode({ event, baseRef, changed, requested }) {
  if (event === "workflow_dispatch") {
    return requested === "quick" && Array.isArray(changed)
      ? { mode: "quick", reason: "requested by hand" }
      : { mode: "full", reason: "a manual run" };
  }
  if (event !== "pull_request") return { mode: "full", reason: `a ${event} (every merge to staging runs everything)` };
  if (baseRef === "main") return { mode: "full", reason: "a release into main always runs everything" };
  if (!Array.isArray(changed)) return { mode: "full", reason: "the changed files could not be listed" };
  for (const file of changed) {
    if (INERT.some((re) => re.test(file))) continue;
    for (const [re, why] of FULL_PATHS) if (re.test(file)) return { mode: "full", reason: `${why} (${file})` };
  }
  if (selectSpecs(changed, {}).wholeSuite) return { mode: "full", reason: "a file every spec depends on changed" };
  return { mode: "quick", reason: "a pull request into staging" };
}

const EXTENSIONS = ["", ".ts", ".tsx", ".mjs", ".js", "/index.ts", "/index.tsx"];
const IMPORT_RE = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g;

function resolveImport(fromFile, spec, files) {
  let base;
  if (spec.startsWith("@/")) base = `src/${spec.slice(2)}`;
  else if (spec.startsWith("./") || spec.startsWith("../")) {
    const parts = fromFile.split("/").slice(0, -1);
    for (const seg of spec.split("/")) {
      if (seg === "..") parts.pop();
      else if (seg !== ".") parts.push(seg);
    }
    base = parts.join("/");
  } else return null;
  for (const ext of EXTENSIONS) if (files.has(base + ext)) return base + ext;
  return null;
}

/** importee -> the files that import it, over `sources` (path -> text). */
export function reverseImports(sources) {
  const files = new Set(Object.keys(sources));
  const rev = new Map();
  for (const [file, text] of Object.entries(sources)) {
    for (const m of text.matchAll(IMPORT_RE)) {
      const target = resolveImport(file, m[1], files);
      if (!target || target === file) continue;
      if (!rev.has(target)) rev.set(target, new Set());
      rev.get(target).add(file);
    }
  }
  return rev;
}

/** Every file that reaches `file` through imports, `file` included. */
export function importersOf(file, rev) {
  const seen = new Set([file]);
  const queue = [file];
  while (queue.length) {
    for (const up of rev.get(queue.shift()) ?? []) {
      if (!seen.has(up)) {
        seen.add(up);
        queue.push(up);
      }
    }
  }
  return seen;
}

const ROOT_LEVEL = /^src\/app\/(layout|template|not-found|error|global-error)\.tsx?$|^src\/app\/.*\.css$/;

/**
 * The specs a quick gate runs for these changed files.
 *
 * @param {string[]} changed      repo-relative paths changed since the base
 * @param {Record<string,string>} specSources  spec file name -> source
 * @param {Record<string,string>} appSources   src/** path -> source
 * @returns {{specs: string[], reasons: Record<string, string[]>}}
 */
export function quickSelection(changed, specSources, appSources) {
  const reasons = {};
  const add = (spec, why) => {
    if (!(spec in specSources)) return;
    const list = (reasons[spec] ??= []);
    if (!list.includes(why) && list.length < 5) list.push(why);
  };
  const live = changed.filter((f) => !INERT.some((re) => re.test(f)));

  // What lib/affectedSpecs.mjs picks by name (its always-run pair only when
  // something a browser sees changed).
  if (live.length > 0) {
    const named = selectSpecs(live, specSources);
    for (const spec of named.specs) for (const why of named.reasons[spec] ?? []) add(spec, why);
  }

  // And what the import graph reaches: the URLs of every page or route a
  // changed component ends up in, matched as lib/affectedSpecs.mjs matches
  // one. Only components and app files are followed: src/lib holds the
  // business logic, which the project keeps dependency-free precisely so
  // its unit tests (always run, in verify) cover it -- and a shared helper
  // there reaches every page, which would turn every pull request into the
  // full suite. A src/lib change still picks the specs that name it.
  const rev = reverseImports(appSources);
  for (const file of live) {
    if (!/^src\/(components|app)\//.test(file)) continue;
    for (const up of importersOf(file, rev)) {
      if (up.startsWith("src/lib/")) continue;
      if (ROOT_LEVEL.test(up)) {
        for (const spec of WHOLE_PAGE) add(spec, `${file} (reaches every page)`);
        continue;
      }
      if (!urlForAppFile(up)) continue;
      const hits = selectSpecs([up], specSources);
      for (const spec of hits.specs) if ((hits.reasons[spec] ?? []).includes(up)) add(spec, `${file} -> ${up}`);
    }
    if (ROOT_LEVEL.test(file)) for (const spec of WHOLE_PAGE) add(spec, file);
  }

  for (const spec of SMOKE) add(spec, "smoke");
  return { specs: Object.keys(reasons).sort(), reasons };
}

/**
 * The quick tier's job matrix: each runner that owns a selected spec gets
 * enough shards for about `budget` seconds of spec time each, never more
 * shards than it has files, and all runners together never more than
 * `maxJobs`. Each entry carries `only`, the runner's selected files, which
 * run-runner.mjs shards exactly as this does.
 *
 * @returns {{include: {runner: string, shard: number, total: number,
 *            label: string, only: string}[]}}
 */
export function quickMatrix(selected, manifest, config, { budget = QUICK_SHARD_SECONDS, maxJobs } = {}) {
  const want = new Set(selected);
  const per = [];
  for (const runner of RUNNERS) {
    const specs = runnerSpecs(manifest, runner).filter((s) => want.has(s.file));
    if (specs.length === 0) continue;
    const files = [...new Set(specs.map((s) => s.file))].sort();
    const seconds = files.reduce((t, f) => t + secondsFor(config, f), 0);
    per.push({ runner, specs, files, seconds, total: Math.max(1, Math.min(files.length, Math.ceil(seconds / budget))) });
  }
  const cap = Number.isInteger(maxJobs) ? maxJobs : Number.isInteger(config?.maxRunnerJobs) ? config.maxRunnerJobs : 19;
  // Over the cap: take a shard from whichever runner would carry the least
  // per shard after losing it.
  while (per.reduce((n, r) => n + r.total, 0) > cap) {
    const candidates = per.filter((r) => r.total > 1);
    if (candidates.length === 0) break;
    candidates.sort((a, b) => a.seconds / (a.total - 1) - b.seconds / (b.total - 1));
    candidates[0].total -= 1;
  }
  // Never an empty shard: fewer shards until every one has a file.
  for (const r of per) {
    while (r.total > 1 && assignShards(r.specs, r.total, config).some((s) => s.length === 0)) r.total -= 1;
  }
  const include = [];
  for (const r of per) {
    for (let i = 1; i <= r.total; i++) {
      include.push({ runner: r.runner, shard: i, total: r.total, label: shardLabel(r.runner, i, r.total), only: r.files.join(",") });
    }
  }
  return { include };
}

/** Parses a matrix entry's `only` back into a set; null when absent. */
export function parseOnly(value) {
  const files = String(value ?? "")
    .split(",")
    .map((f) => f.trim())
    .filter(Boolean);
  return files.length ? new Set(files) : null;
}
