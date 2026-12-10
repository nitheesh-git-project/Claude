# Handoff

## Goal
The stats page door at `/stats`, design 1 "Editorial" from the design canvas (artifact JCjB1ggwsaS8qPxa3eH7uN, page "Login · 5 directions"). One field, "Type in your identity"; `123456` until an admin sets their own; every word, the tries and the pause editable in Settings -> Sign-in & security -> Stats page door. The owner chose: door + admin now, with a "coming soon" page behind it; the real stats page (Final 4 Bento) is the next PR.

## Current state
Built and pushed on `claude/epic-volta-kwvfxm`. Schema applied to staging twice (ok). lint, 4119 unit tests and the build are green. SD-001..005, the pause, axe on /stats and the 403/400 answers checked locally against staging with a standalone Playwright script (all pass). SD-006..008 need the QA password, so CI's gate runs them.

## Files involved
- `supabase/schema.sql` (last block: `stats_door_controls`, `stats_door_attempts` + append-only trigger)
- `src/lib/statsDoor.ts` (browser-safe rules), `statsDoorSecret.ts` (scrypt, HMAC pass), `statsDoorServer.ts` (reads), tests in `statsDoor.test.ts`
- `src/app/stats/` (page, `StatsDoor`, `StatsComingSoon`, css), `src/app/api/stats-door/route.ts`, `src/app/api/admin/stats-door/route.ts`
- `src/components/admin/StatsDoorSettings.tsx` + `StatsDoorForm.tsx`, mounted in the admin page's security tab
- `e2e/stats-door.spec.ts`, `/stats` in `e2e/accessibility.spec.ts`, coverage manifest + `docs/ci/COVERAGE.md`
- Docs: `docs/rules/ops-security.md` "The stats page door", `00-index.md`, `PRODUCT-GUIDE.md`, `e2e/README.md`

## What failed and why (do not repeat)
- Importing `node:crypto` from `statsDoor.ts` broke the client bundle path: hashing lives in `statsDoorSecret.ts`.
- `import "server-only"` breaks vitest; `statsDoorSecret.ts` goes without it, like `joinLink.ts`.
- No `E2E_QA_PASSWORD` here: SD-006..008 sign in, so they run in CI's gate, not locally.

## Next step
Watch the PR's CI gate and fix any red. Before merge: `git rm HANDOFF.md`. Then the next PR: the real stats page (Final 4 Bento) behind the door, and pointing stats.moverestorephysio.com at /stats.
