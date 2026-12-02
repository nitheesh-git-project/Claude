# Handoff

## Goal
Test "A. Getting in" (sign-up, approval, therapist hours/leave, hospital partners, dashboard access) thoroughly incl. edge cases; fix bugs; regress.

## Current state
Branch `claude/eloquent-planck-bftx4w` restarted from staging (after PR #174 merged). Four bugs fixed, new spec `e2e/getting-in-edge-cases.spec.ts` (GI-001..008, integrity runner) passing locally; 86 existing Getting-in tests passed. Lint clean, 3,874 unit tests green. Not yet: final regression run result, build, all-runners run, PR.

## Bugs fixed
1. Signup via auth API stored unbounded name/phone -> newest `handle_new_user()` caps name 100, phone 30, credentials 300 (therapist only); forms use `MAX_NAME_LENGTH`.
2. 7 admin account routes 500 on a malformed id (one leaked Postgres text) -> `isUuid` (`src/lib/uuid.ts`) 400.
3. Leave already ended was accepted and never switched off -> `parseLeaveDates` takes `todayKey`, refuses past end.
4. Hospital onboarding took ""/true share, object name, bad email 500 -> `src/lib/hospitalOnboarding.ts` 400s, GoTrue refusals 409/400.
Not changed (by design): signed-in non-hospital opening /hospital/dashboard goes to /hospital/login.

## What failed and why (do not repeat)
- Docker as a background tool command dies at the time limit; run `sudo setsid nohup dockerd ... & disown` (user approved).
- Playwright webServer times out on first compile; start `next dev` detached and warm it first.

## Next step
Build with stub Supabase, run all CI runners on fresh stacks (schema change), push, PR to staging. `git rm HANDOFF.md` before the PR.
