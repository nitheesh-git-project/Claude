# Security audit runbook

How Claude runs the full security audit of this repository with the vendored
Cloudflare skill (`.claude/skills/security-audit/`, see its `VENDORED.md`). Nothing
here runs until the owner says go.

## Trigger

The owner says "run the security audit" (or "audit completely"). That is the
approval for everything under Decisions. Claude still shows the `advise.cjs` output
and the agent count before it starts, then proceeds without further questions unless
a step needs something not decided here.

## Decisions (owner, 2026-12-13)

| Question | Answer |
|----------|--------|
| Workflow | Full unit review and every pass `advise.cjs` lists, in its order |
| Effort and model | `high`, the session's model, the same for the driver and every agent |
| Second unit pass | No (ask again only if the owner calls this high-stakes later) |
| Dependency check (OSV, npm registry) and dependency-source fetches | Allowed: public package names and versions only, sources the merge recommends |
| Context repositories | None. Supabase Auth and Razorpay are external services; their behaviour stays a fact for the owners |
| Scope | Whole repository, `--exclude .claude` (vendored tooling, 40 units of noise) |
| Threat model | `THREAT-MODEL.md` at the root (draft: owners confirm the `(assumed)` entries) |
| Report | Private claude.ai artifact page; files also attached in the session |

## Never

- Commit any audit output to this repository: it is **public**, and the report lists
  unfixed defects. Output lives outside the checkout; `.gitignore` also blocks the
  usual file names.
- Execute target code, run `scripts/` or `e2e/`, or touch Supabase, Razorpay or a
  deployed site. The unit review reads source only.
- Edit a reply, verdict, merge output or `FINAL-REPORT.md` by hand (`UNIT-REVIEW.md`,
  "When a script has a defect").
- Fix findings in the same session without the owner's go: fixes follow the normal
  rules in `CLAUDE.md` and go through PRs into `staging`.

## Steps

```bash
SKILL_DIR=~/security-audit-skill/moverestore/skill
OUT=~/security-audit-skill/moverestore/run-1        # next unused run-N
mkdir -p "$(dirname "$SKILL_DIR")" && rm -rf "$SKILL_DIR" && cp -rL .claude/skills/security-audit "$SKILL_DIR"
node "$SKILL_DIR/advise.cjs" --repo "$PWD"
node "$SKILL_DIR/unit-review/plan-units.cjs" --repo "$PWD" --out "$OUT/plan" --exclude .claude
```

1. Copy the skill outside the checkout (above) so one version runs every step.
2. `advise.cjs`: show the steps, estimate and warnings. Check the planner reports
   `threat model THREAT-MODEL.md` with no unmatched paths.
3. Reviewers. Try `delegate/run-agents.cjs --harness claude --self-test` first (one
   short agent; headless `claude -p` with Read, Grep and Glob only). If it passes, run
   the packets through it at `--effort high`: no context limit in the driver. If it
   fails, use `general-purpose` subagents with an explicit model and effort `high`, in
   groups of 10, each reply saved unchanged to `$OUT/results/` (`UNIT-REVIEW.md`, "In
   an agent session"). Never `Explore`.
4. Merge with `--model` and `--effort high`; re-run any unit under `Not reviewed`.
5. Second check of every finding (`--check-severity low`).
6. Every pass in `advise.cjs` order: cross-unit round 1, dependency check, round 2,
   lifecycle, entry-point, dependency parsers, history lens, variant search, then the
   chain step if 2+ primitives. Second check of each pass's new findings.
7. `unit-review/final-report.cjs --out "$OUT"` after round 1 and after each later pass,
   so an interrupted run still leaves a report.
8. Publish `FINAL-REPORT.md` as a private artifact; attach `final.json`, `findings.json`
   and `baseline.json` in the session. Keep `baseline.json`: the next incremental audit
   and every diff review use it.

The cloud container is temporary: a long audit must stay in one live session, and the
results must be published before it ends.

## Status and resume (2026-12-16)

The first audit is paused partway, waiting for the account's usage limit to reset.
Audited commit `5c31d0c`. Done: unit review (188/188), second check, cross-unit
round 1 and its check, dependency scan and reachability, an interim report. Not run:
cross-unit round 2, lifecycle, entry-point, history lens, dependency parsers, variant
search, chain step, final report (their prompts were written; no replies yet).

The findings and all saved state live only in the owner's private artifact "MoveRestore
security audit (interim)" (`FINAL-REPORT.md` and `audit-state.json`, path -> text),
never in this public repository. The 15 medium findings were fixed in
nitheesh-git-project/Claude#241; the low ones are open.

To resume, on a fresh branch from `staging`:

1. Read `audit-state.json` from the artifact and write each entry under
   `~/security-audit-skill/moverestore/` (a new container has nothing).
2. `git worktree add <dir> 5c31d0c`; `cp -rL .claude/skills/security-audit
   ~/security-audit-skill/moverestore/skill`.
3. Regenerate what was dropped (deterministic, no agents): `plan-units.cjs --repo
   <worktree> --out run-1/plan --exclude .claude`, and `scan-deps.cjs --advisories
   --fetch-sources run-1/deps/src --fetch-package @supabase/auth-js --yes`.
4. Re-run the written prompt dirs with `delegate/run-agents.cjs --harness claude
   --effort high --yes` (saved replies are skipped): `cross-unit-r2` (`--read
   run-1/deps/src`), `lifecycle-map`, `history`, `entry-map`; then each merge's `next:`.
5. Republish the artifact with the final report.

## After the audit

- Owners answer "Facts for the owners" and confirm or correct the `(assumed)` entries
  in `THREAT-MODEL.md`; add `Not wanted` entries for closed classes.
- Each fix: its own PR into `staging`, with the usual tests.
- Later: `security review of this branch against staging` per PR (diff review, one
  agent, uses the baseline), and an incremental audit (`--baseline` with
  `--stale-only`) after large changes.
