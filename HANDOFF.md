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
Repo created and cloned at /home/user/webapp-starter-kit (empty remote, branch main, nothing committed yet).
Written: package.json (+npm install done), app.config.json, src/ (config, lib incl. guards/adminScope/
adminSettings/money/formatDateTime/rateLimit/systemHealth/payments, proxy, all pages, admin sections,
API routes), supabase/schema.sql. Module markers: lines `>>> module:NAME` ... `<<< module:NAME`
(modules: payments, org, debugBar) -- init strips disabled blocks.

## Next step
Configs (next/eslint/vitest/playwright/.gitignore/.env.example/supabase config.toml), scripts (init,
staging-sql, run-schema, seed-qa, check-*, context budget), e2e specs, .claude (settings, hook, skills
copy), workflows, docs (CLAUDE.md, rules, templates). Then npm run verify, test init in scratch copy,
commit + push main.
