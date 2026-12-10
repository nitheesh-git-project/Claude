// The I/O half of lib/quickGate.mjs: reads the event, the changed files and
// the sources, and returns the tier and its job matrix. The plan job builds
// the matrix from it and the gate's verdict re-derives the same answer from
// the same commit, so a matrix that lost a job cannot pass for a smaller one.

import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildMatrix } from "./lib/shards.mjs";
import { decideMode, quickMatrix, quickSelection } from "./lib/quickGate.mjs";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

export function readJson(file) {
  return JSON.parse(readFileSync(path.join(root, file), "utf8"));
}

export function specSources() {
  const dir = path.join(root, "e2e");
  return Object.fromEntries(
    readdirSync(dir)
      .filter((f) => f.endsWith(".spec.ts"))
      .map((f) => [f, readFileSync(path.join(dir, f), "utf8")])
  );
}

function appSources() {
  const out = {};
  const walk = (dir) => {
    for (const name of readdirSync(path.join(root, dir))) {
      const rel = `${dir}/${name}`;
      if (statSync(path.join(root, rel)).isDirectory()) walk(rel);
      else if (/\.(ts|tsx|mjs|js|css)$/.test(name)) out[rel] = readFileSync(path.join(root, rel), "utf8");
    }
  };
  walk("src");
  return out;
}

/** Files changed between `baseSha` and HEAD, or null if git cannot say. */
export function changedFiles(baseSha) {
  if (!baseSha) return null;
  const out = spawnSync("git", ["diff", "--name-only", `${baseSha}...HEAD`], { cwd: root, encoding: "utf8" });
  if (out.status !== 0) return null;
  return out.stdout
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

/**
 * @param {{event: string, baseRef?: string, baseSha?: string, requested?: string,
 *          config: object, manifest: object, specs?: Record<string,string>}} input
 */
export function planTier({ event, baseRef, baseSha, requested, config, manifest, specs }) {
  const wantsQuick = event === "pull_request" || requested === "quick";
  const changed = wantsQuick ? changedFiles(baseSha) : null;
  const { mode, reason } = decideMode({ event, baseRef, changed, requested });
  if (mode !== "quick") return { mode, reason, changed, selected: [], reasons: {}, matrix: buildMatrix(config, manifest) };
  const selection = quickSelection(changed, specs ?? specSources(), appSources());
  return {
    mode,
    reason,
    changed,
    selected: selection.specs,
    reasons: selection.reasons,
    matrix: quickMatrix(selection.specs, manifest, config),
  };
}

/** The event as the workflow describes it (see quality-gate.yml's env). */
export function eventFromEnv(env = process.env) {
  return {
    event: env.GITHUB_EVENT_NAME,
    baseRef: env.GATE_BASE_REF,
    baseSha: env.GATE_BASE_SHA,
    requested: env.GATE_REQUESTED_TIER,
  };
}
