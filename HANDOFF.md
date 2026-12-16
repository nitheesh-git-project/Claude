# HANDOFF: full security audit, paused (2026-12-16)

The owner paused the audit until their usage limit resets next week. Resume only
when they say continue. Plan and decisions: `docs/audit/SECURITY-AUDIT-RUNBOOK.md`.

## State

- Audited commit `5c31d0c`, skill copy pinned from `.claude/skills/security-audit`.
- Done: unit review (188/188), second check, cross-unit round 1 + its check,
  dependency scan (OSV) + reachability, interim `FINAL-REPORT.md`.
- Not run: cross-unit round 2, lifecycle pass, entry-point pass, history lens,
  dependency parsers, variant search, chain step, final report. Their prompts were
  written but every agent hit the usage limit with no reply.
- Findings live only in the owner's PRIVATE artifact "MoveRestore security audit
  (interim)", slug `dd995e2b-c788-4ce6-ae8f-dfa47a8b971d`: `FINAL-REPORT.md` and
  `audit-state.json` (every saved reply and merge output, path -> text). Never commit
  findings here: this repository is public.

## Fixed on this branch (2026-12-16, from the interim report)

- Admin detail overlays (`@modal`) and their content components refuse a
  session `getAdminContext` does not accept (report items 6, 9, 10).
- Email links use `emailOrigin()` (allow-listed domains), not the request Host
  (item 13).
- graphify pinned in `.github/workflows/graphify.yml` (item 15).
- Rate limiter trusts `x-real-ip` only on Vercel, dev servers, or with
  `RATE_LIMIT_TRUST_X_REAL_IP=true` (item 12).
- Phone code verify capped per number too, `phoneCodeVerifyNumber` (item 7).
- Password change ends the account's other sessions (item 8).
- Impersonation marker cookie outlives the window so expiry always fires (item 4).
- A therapist change on a video session creates a new Meet conference (item 11).
- Onboard: a same-type rewrite of an existing record needs the access grant (item 3).
- Admin RLS on money tables uses `is_money_admin()`, on log/risk tables
  `is_master_admin()`; promo codes no longer writable by every scope (items 5,
  14). Applied to staging twice, checked per scope with staging's admins.
  People/session/clinical tables still use `is_admin()` (service-role reads).
- Risk tab sends a desk only its own signals, no evidence trails or thresholds
  (item 2); Sessions rows redacted via `moneyFor` for scopes without Money
  (item 1). New spec S-010 in `e2e/admin-scoped-dashboard.spec.ts`.
- All 15 medium items fixed. Lint + 4351 unit tests + tsc clean. Not yet run:
  `npm run test:a11y`, the build (`npm run verify`) and the e2e specs (no test
  Supabase here; CI runs them). Run before any merge to `staging`. The 40 low
  findings are untouched.

## Resume

1. Read `audit-state.json` from the artifact (`read_file`) and write each entry under
   `~/security-audit-skill/moverestore/` (a fresh container has nothing).
2. `git checkout 5c31d0c` in a worktree; `cp -rL .claude/skills/security-audit
   ~/security-audit-skill/moverestore/skill`.
3. Regenerate the dropped parts (deterministic, no agents): `plan-units.cjs --repo
   <worktree> --out run-1/plan --exclude .claude` (packets), and `scan-deps.cjs
   --advisories --fetch-sources run-1/deps/src --fetch-package @supabase/auth-js --yes`.
4. Re-run the already-written prompt dirs with `delegate/run-agents.cjs --harness
   claude --effort high --yes` (saved replies are skipped): `cross-unit-r2`
   (`--read run-1/deps/src`), `lifecycle-map` (LIFECYCLE marker), `history`, `entry-map`
   (ENTRY marker). Then the steps the merges print as `next:`.
5. Republish the artifact with the final report.

## Next step

Wait for the owner's "continue", then step 1. Back up to a private repo
`moverestore-security-audits` once the owner creates it (the integration cannot).
`git rm HANDOFF.md` before this branch merges to `staging`.
