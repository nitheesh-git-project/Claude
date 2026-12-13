<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

Next.js 16 has breaking changes - APIs, conventions and file structure may
all differ from your training data. Read the relevant guide in
`node_modules/next/dist/docs/` before writing any code. Heed deprecation
notices.
<!-- END:nextjs-agent-rules -->

# MoveRestore Physiotherapy

Next.js 16 App Router, React 19, TypeScript, Tailwind v4. A physiotherapy
practice: public site, patient booking and Razorpay payments for video and
in-home visits, therapist scheduling and payouts, hospital (B2B) referrals,
admin back office. Supabase: data, auth, storage, realtime. Google
Calendar/Meet: session links.

This file holds only the rules whose failure can't be undone, and a map. The
detail and the reason for each rule live in `docs/rules/`: read the file for
what you touch before changing it.

## Non-negotiables

Each failure here is unrecoverable, silent, or destroys something real.

### Environments and branches

- `staging` (staging.moverestorephysio.com): test data, debug bar on. `main`
  (moverestorephysio.com): real patients, debug bar off. Vercel sets
  `NEXT_PUBLIC_SHOW_DEBUG_NAV`. **Never remove or change the debug bar.**
  Wording wrong live: fix it on `staging`; the owner's merge to `main` ships
  it. Model: `STAGING.md`.
- `staging` is the default branch and the only merge target. "Merge" with no
  branch named = a PR into `staging`. Both branches refuse direct pushes, so
  `GH013` is the rule working, not a credential to hunt for.
- **Never merge to `main`:** it releases the site *and* the production
  Supabase project, and the owner does it by hand. `supabase/schema.sql`
  reaches staging's database only when a person applies it.
- Before merging a change to pages, components or styles: `npm run
  test:a11y` (axe WCAG 2.2 AA + keyboard walk, public pages and sign-in
  doors), fix every red. A new public page joins its `PAGES` list in the same
  change.

### Secrets

- `SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_SECRET` and the Google
  credentials are server-only: never a `NEXT_PUBLIC_` prefix, never a real
  value committed. Real values go in `.env.local` (gitignored) or a server
  environment; `.env.example` documents every variable.
- `ALLOW_DEBUG_DATA_RESET` (a full wipe): `false` on prod, `true` on staging.
  Settled.

### Destructive tooling

These use the service-role key; never point them at a database holding real
patients: `scripts/seed-qa-accounts.mjs`, `scripts/concurrency-checks.mjs`,
`scripts/authorization-checks.mjs`, `e2e/admin-degraded-schema.spec.ts`
(drops columns), the e2e suite generally. `scripts/debug-reset-sql-checks.sql`
never runs on a database anything else uses: `ROLLBACK` undoes its rows, not
its `TRUNCATE` locks.

### The schema file

`supabase/schema.sql` is the single source of truth and re-runnable
(`if not exists` / `or replace`).

- Add changes at the end in that style; never rewrite earlier statements.
  `create or replace` means the last declaration wins: edit the newest (there
  are ten `debug_reset_all_data()`).
- Re-apply it twice after touching it. Easy to forget: `drop policy if exists`
  under the policy's own name; `alter publication ... add table` inside the
  `duplicate_object` wrapper.
- A new table gets its RLS policies in the same change.
- A `security definer` function is revoked from `public`, `anon` **and**
  `authenticated`, every time, with an explicit safe `search_path`.
  `npm run lint` fails on either omission. The file's last block grants
  `service_role` back.
- Append-only means a trigger, not RLS: every route writes with the
  service-role client, which bypasses RLS. A new evidence table gets its guard
  in the same change; if its foreign keys are `restrict`, teach it to
  `scripts/clean-e2e-residue.mjs` too, or it leaves a permanent red row on
  System Health.
- A CHECK or constraint failing on a live database is the finding: reconcile
  the rows, never weaken the check.

### Money and time

- Money is integer paise, never floats. Times are `timestamptz`. Percentages
  are 0-100.
- Never trust a role, id or amount sent from the client: re-derive it
  server-side.
- Every date renders in the clinic's zone through `src/lib/formatDateTime.ts`,
  never a bare `toLocaleString()` (the server runs in UTC).
  `formatDateTime.test.ts` fails on a zoneless one anywhere in `src/`.
- Business maths lives in dependency-free `src/lib/` modules, not components.

### Routes

- Every admin route guards with `requireAdminScope(section)`, never
  `getAdminUser()`. The section follows the capability, not the screen: a
  refund is `money` though its button is on Catalog. A control the admin's
  scope can't call must not render.
- Every POST body goes through `parseJsonBody`, never `await request.json()`
  (a malformed body would be a 500, not a 400).
- A check that couldn't run is not a "no": no session 401, failed read 503,
  not allowed 403. A 429 is not a "no"; an unreadable setting is "couldn't
  check", not "unavailable".
- Admin-configurable behaviour is read through `src/lib/adminSettings.ts`
  with a default; a constant is only the fallback. Every dashboard page
  selects `SITE_SETTINGS_SELECT`, not its own column list.

### Don't name the back office to anyone outside it

A signed-in non-admin at `/admin/dashboard` goes to `/get-started`, never
`/admin/login`. No client component maps a role to a dashboard path
(`/dashboard` resolves it server-side). No response body names
`/admin/dashboard` to an anonymous caller.

### Docs and specs stay current

Update the docs and `e2e/` in the same change (a stale spec keeps passing)
for: a new or removed route, page or API handler; a new role, or a change to
how `approved`/`active` gate access; a new or redefined environment variable;
a schema change behind a documented flow; a changed booking lead time, refund
window, payment verification, Meet sync or payout maths; a new npm script,
dependency or build step.

## Testing and CI

- Every change: `npm run lint && npm test` (`verify` adds the build) plus the
  1-3 specs covering it; amend the spec in the same commit when what a person
  sees, a rule, a route or a row changes; then push. No test Supabase project
  reachable: stop at `npm run verify`.
- **Never run the whole e2e suite locally** (owner's rule). CI is the
  regression run: a PR into `staging` gets affected specs + smoke; a
  schema/script/workflow change, each merge to `staging` and a PR into `main`
  get the full suite. `main` only after staging's last full run is green.
- Red CI: read its failure bundle, never the raw log.
- No `E2E_QA_PASSWORD`: run the browser tests on the disposable local stack,
  with a throwaway password, as `quality-gate.yml` does, or push and let CI run them; don't wait. Staging
  holds test data only: e2e, QA sign-ins and screen walks there are fine.
  Don't reset the staging QA password; never point any of it at production.
- Staging Supabase (`hqhhnkjkrpyhudmgmawm`) is approved for reads, writes,
  schema applies and cleanup without asking (owner's rule). Run SQL with
  `npm run sql:staging -- "<sql>"` (or `-- --file supabase/schema.sql
  --twice`): it refuses other projects and never prompts. The Supabase MCP
  connector always asks before a schema statement, so use it for reads only;
  `.claude/hooks/supabase-staging-allow.mjs` auto-allows its staging calls and
  asks for production (`cfyduzcvrnpmwfnoawuv`), which is never written to.
- Detail: `docs/rules/testing.md`, `e2e/README.md`, `docs/ci/QUALITY-GATE.md`.

## Session habits

- Talk short, friendly, caveman lite: what changed, what's next, what you
  suggest. Stop on "stop caveman" / "normal mode". Code, commits and docs stay
  normal prose.
- `HANDOFF.md` prints at session start and after compact: read it, check the
  real files, continue from its Next step. Keep it about a page, update it
  after each milestone, commit it on the working branch, `git rm` it before
  the PR merges to `staging`.

## Where the rules live

Read the file before changing the thing; if a task spans two, read both.

| Touching | `docs/rules/` |
| --- | --- |
| `src/app/api/razorpay/**`, a capture, refund or cancellation | `payments` |
| `src/app/api/appointments/**`, a slot, lead time, the booking wizard | `booking` |
| Money screens, revenue split, payouts, settlements, costs, finance figures | `money` |
| `pay_later*`, what a patient owes, a write-off | `pay-later` |
| A discount, promo code, invite, what checkout quotes | `discounts` |
| Health profile, Pain Map, care plan, session note, patient file | `clinical` |
| Roster, availability, specialisation, assigning a therapist, completing a session | `roster` |
| `visit_mode`, service area, travel fee, cash at the door, Calendar/Meet | `home-visit` |
| A programme, package purchase, session credits, hospital referral | `programmes` |
| `src/lib/adminNav.ts`, a scope, Settings screen, System Health, the log, an export | `admin` |
| A patient/therapist/hospital dashboard, Overview feed, realtime, navigation, announcement, notebook | `dashboards` |
| A public page, photograph, catalog card, the mission, the splash | `public-site` |
| Any component: dates, voice, dialog, disabled control, toast, list, accessibility, style | `frontend` |
| `supabase/schema.sql`, a Supabase client, RLS, a grant, credit ledger, a sweep | `data-schema` |
| `src/proxy.ts`, a guard, rate limiting, impersonation, risk signals, the data reset | `ops-security` |
| Running tests, adding a spec, the SQL checks | `testing` |
| `HANDOFF.md`, how to talk to the user | `handoff` |
| `.github/workflows/`, the quality gate, a red CI runner | `docs/ci/QUALITY-GATE.md` |

Not sure? `docs/rules/00-index.md` lists every rule by its own sentence;
`rg -l "<thing>" docs/rules/` finds the file from a symptom. Also on demand:
`docs/PRODUCT-GUIDE.md` (product and setup; `README.md` is the overview),
`docs/MONEY-MODEL.md`, `docs/LIFECYCLE-STATES.md`, `docs/DATA-POLICY.md`,
`e2e/README.md` (suite inventory), `docs/audit/`, `docs/legal/letterhead/`
(company letterhead for legal PDFs).

## Layout

- `src/app/api/**` by audience: admin, appointments, patient, therapist,
  hospital, packages, razorpay; `medical-documents/` is shared, RLS-gated.
- `src/lib/`: domain logic, each module named for the question it answers
  (`refundState.ts`), so `ls src/lib/` is an index. `src/lib/supabase/`:
  clients, bounded fetch, proxy refresh, auth guards.
- `src/proxy.ts`: auth proxy over the four dashboard trees.
  `supabase/schema.sql`: the whole schema. `scripts/`: tooling, SQL checks.

## Commands

```bash
npm run verify             # lint + unit tests + build
npm run lint               # 5 schema/asset checks, then eslint
npm run test               # Vitest over dependency-free src/lib
npm run start:cluster      # production on several Node workers
npx playwright test e2e/X.spec.ts  # one spec
npm run test:e2e           # whole Playwright suite: CI only, never per fix
npm run check:merge-ready  # CI's first jobs plus affected specs
npm run seed:qa            # recreate QA fixture accounts after a reset
npm run clean:e2e          # clear rows earlier e2e runs left behind
npm run sql:staging -- "<sql>"  # staging SQL, no prompt (--file X --twice)
```
