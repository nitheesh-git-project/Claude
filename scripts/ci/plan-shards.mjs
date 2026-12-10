#!/usr/bin/env node
// The quality gate's `plan` job: decides the tier (lib/quickGate.mjs,
// tier.mjs) and turns it into the runner job matrix.
//
//   full   scripts/ci/runner-shards.json's every runner x shard
//   quick  only the runners that own a spec the change can reach, or one in
//          the smoke set, sharded for about two minutes of spec time each
//
//   node scripts/ci/plan-shards.mjs                         the full matrix
//   node scripts/ci/plan-shards.mjs --quick <base-sha>      what a PR into staging gets
//   (in Actions it reads the event from the environment and writes
//   `matrix` and `tier` to $GITHUB_OUTPUT)
//
// It refuses a config that validateShardConfig rejects -- an unknown runner,
// a split runner that owns SQL checks, more jobs than the plan allows, an
// empty shard -- so a bad edit fails here, before eighteen machines start.

import { appendFileSync } from "node:fs";
import { estimateShardSeconds, validateShardConfig } from "./lib/shards.mjs";
import { eventFromEnv, planTier, readJson, specSources } from "./tier.mjs";

const config = readJson("scripts/ci/runner-shards.json");
const manifest = readJson("e2e/coverage-manifest.json");
const specs = specSources();

const check = validateShardConfig(config, manifest, specs);
if (!check.ok) {
  for (const e of check.errors) console.log(`::error title=runner-shards.json::${e}`);
  process.exit(1);
}

const quickAt = process.argv.indexOf("--quick");
const event = process.env.GITHUB_ACTIONS
  ? eventFromEnv()
  : quickAt > 0
    ? { event: "pull_request", baseRef: "staging", baseSha: process.argv[quickAt + 1] }
    : { event: "workflow_dispatch" };
const plan = planTier({ ...event, config, manifest, specs });

console.log(`${plan.mode === "quick" ? "Quick" : "Full"} tier: ${plan.reason}.`);
if (plan.mode === "quick") {
  console.log(`${plan.changed.length} file(s) changed; ${plan.selected.length} spec file(s) selected:`);
  for (const spec of plan.selected) console.log(`  ${spec.padEnd(44)} <- ${plan.reasons[spec].join("; ")}`);
}
console.log(`${plan.matrix.include.length} runner jobs`);
const estimates = new Map(estimateShardSeconds(manifest, config).map((e) => [e.label, e]));
for (const e of plan.matrix.include) {
  const est = plan.mode === "full" ? estimates.get(e.label) : null;
  console.log(`  ${e.label.padEnd(16)}${est ? ` ${String(est.files).padStart(3)} spec file(s)  ~${est.seconds}s of spec time (measured)` : ""}`);
}

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `matrix=${JSON.stringify(plan.matrix)}\ntier=${plan.mode}\n`);
}
if (process.env.GITHUB_STEP_SUMMARY) {
  const list = plan.mode === "quick" ? `\n${plan.selected.length} spec file(s) on ${plan.matrix.include.length} job(s): ${plan.selected.join(", ")}\n` : "";
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Gate tier: ${plan.mode}\n\n${plan.reason}.\n${list}\n`);
}
