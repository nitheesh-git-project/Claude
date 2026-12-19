# HANDOFF

## Goal
Build a reusable template (kit + starter app) from this project, in a NEW private
GitHub repo, as the base for future web apps. Nothing physio-specific.

## Decisions (user questionnaire, 2026-12-18)
Kit + runnable starter; same stack; generic rules for security/routes, schema,
frontend/a11y, testing/CI; skills: design suite, gsap-*, caveman, security-audit,
graphify; modules: admin back office, payments (Razorpay, paise), role dashboards,
debug bar + QA accounts; staging + main; HANDOFF/staging-SQL/rtk/context-budget
hooks; `npm run init`; India default via app.config.json; roles admin, customer,
provider, org; doc templates THREAT-MODEL, DATA-POLICY, LIFECYCLE-STATES, STAGING,
PRODUCT-GUIDE.

## Current state (2026-12-19)
DONE. nitheesh-git-project/webapp-starter-kit `main` @ d5063a0 (481 files).
Verified: npm run verify green (71 tests, build); init with all modules off ->
verify green (68 tests); interactive init with piped answers OK; schema.sql applied
twice + scripts/sql-checks.sql (28 checks) on a throwaway Postgres 16, full and
stripped. Playwright specs NOT run (no Supabase stack here); CI runs them.

## What failed and why (do not repeat)
- payment_evidence_guard read old.status on tables without it (PL/pgSQL does not
  short-circuit) -> fixed with to_jsonb. Caught only by running SQL for real.
- Turbopack refuses a symlinked node_modules: npm install in scratch copies.
- Postgres in scratchpad: perms get reset; use /var/lib/postgresql then delete.

## Next step
User: mark repo as a template (Settings), check the first CI run in the Actions
tab, optionally create a `staging` branch. This branch holds only HANDOFF.md: never
merge it; delete it when done.
