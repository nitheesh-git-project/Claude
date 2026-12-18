# HANDOFF

## Goal
Build a reusable template (kit + starter app) from this project, in a NEW private
GitHub repo, as the base for future web apps. Nothing physio-specific.

## Decisions (user questionnaire, 2026-12-18)
- Type: rules/skills kit AND minimal runnable starter app.
- Stack: same (Next.js 16, React 19, TS, Tailwind v4, Supabase, Vercel).
- Rule areas kept (generalised): security & routes, database & schema,
  frontend & a11y, testing & CI gate. Dropped: booking, clinical, roster,
  home-visit, programmes, pay-later, discounts.
- Skills: design suite, all gsap-*, caveman, security-audit, graphify (+ workflow).
- Modules as working code: admin back office (requireAdminScope, adminSettings,
  audit log, System Health), payments + money (Razorpay, paise, idempotency,
  webhook), role dashboards (server-side /dashboard, realtime), debug bar + QA accounts.
- Envs: staging (default, test data) + main (prod, owner merges only).
- Hooks/habits: HANDOFF.md SessionStart hook, staging SQL guard, rtk hook,
  context budget gate.
- Setup: `npm run init` script (name, domains, Supabase refs, tz, currency,
  roles, module removal).
- Region: India default (INR paise, Asia/Kolkata, Razorpay), one config file.
- Roles: admin, customer, provider, org (B2B).
- Doc templates: THREAT-MODEL, DATA-POLICY, LIFECYCLE-STATES, STAGING, PRODUCT-GUIDE.

## Current state
Questionnaire done. Waiting for the user to create the new repo via the form.

## Next step
Once repo exists: add_repo (push), clone, scaffold, verify (lint/test/build), push.
