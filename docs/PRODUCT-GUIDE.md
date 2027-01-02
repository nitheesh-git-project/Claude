# MoveRestore Physiotherapy - Product guide

> The full reference: every flow, rule, route and setting in depth. The
> overview, stack and quick start are in the [README](../README.md).

Production web app for a physical therapy practice offering both virtual
consultations and in-home visits: public marketing site, patient booking and
payments, therapist scheduling and earnings, hospital (B2B) referrals, and a
full admin back office.

Built with Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4,
Supabase (Postgres + Auth + Storage + Realtime), Razorpay payments, and
Google Calendar/Meet for session links.

## Quick start

```bash
npm install
cp .env.example .env.local   # fill in the values described below
npm run dev
```

Open http://localhost:3000.

Scripts: `npm run dev`, `npm run build` (both first copy the body tracker's
runtime into `public/vendor/mediapipe/`, `scripts/copy-pose-wasm.mjs`),
`npm start`, `npm run lint`,
`npm run test`, `npm run check:realtime`, `npm run check:grants`,
`npm run check:search-path`, `npm run test:e2e`, `npm run seed:qa`,
`npm run clean:e2e`, and
`npm run verify` (lint, then unit tests, then build - the one to run before
pushing), and `npm run check:merge-ready` (verify plus the gate's other
static jobs, then the specs the change can reach with `-- --e2e` - the one
to run before opening a PR).

Two further checks need a real database rather than a build, so they are not
part of `verify`:

- `npm run check:concurrency` fires parallel requests at the things whose
  whole purpose is to hold under contention -- the atomic therapist-slot
  claim, the rate limiter's cap, the invite reward cap. Read the note at the
  top of `scripts/concurrency-checks.mjs` first: it guards the verdicts
  rather than proving serialisation, and the difference is measured.
- `npm run check:authorization` asserts cross-tenant isolation, IDOR
  resistance and enumeration resistance **at the policy layer**, below the
  routes -- because a valid session cookie reaches PostgREST without passing
  any route guard.

Both create their own fixtures and remove them, and neither should ever be
pointed at a database with real patients.

Three documents describe decisions rather than code:
`docs/MONEY-MODEL.md` (the money vocabulary, cash versus accrual, revenue
recognition, and what is not yet canonical), `docs/LIFECYCLE-STATES.md`
(every state machine), and `docs/DATA-POLICY.md` (schema changes and
forward-fix recovery, the backup restore drill, retention per table, and
account deletion).

### Clearing e2e fixture residue

`npm run clean:e2e` (`scripts/clean-e2e-residue.mjs`) deletes the rows the
e2e suite writes straight into the database - a home-visit purchase, an
appointment at "E2E Race Test Road", a saved address, a pair of referrals.
Three concurrency specs insert those directly rather than through the booking
routes, which is the point of them, and a direct insert never claims
`visits_used` or asks Google for a calendar event. Left behind, each run adds
one permanent "balances disagree" row and one permanent "session with no
video link" row to Settings -> System Health, describing a test rather than
the clinic.

The specs clean up after themselves now; this clears what earlier runs left.
It prints what it found and changes nothing until you pass a flag, and it
re-runs the balance check afterwards so the result is on screen rather than on
a dashboard you have to reload.

- `--reconcile` releases each fixture appointment's reserved credit and
  cancels the appointment. The balances agree again and the session leaves the
  Session Links list, with nothing deleted and no history rewritten - which is
  what the credit ledger's append-only rule asks for. Needs only the service
  role key.
- `--apply` deletes the rows outright. That cascades into the credit ledger,
  so it runs as one SQL transaction over the Supabase Management API and needs
  `SUPABASE_ACCESS_TOKEN` as well.

`--apply` is also the only mode that can clear pay later's fixture money.
`e2e/pay-later.spec.ts` books, settles, writes off and refunds against one QA
patient through the real routes, and `pay_later_payments` is append-only - a
confirmed settlement has no undo, by design. Left behind, its unallocated
remainder is netted off the next run's owed figure, so that patient's widget
shows less than the sessions listed under it and the journey fails on a
working product. `--reconcile` says it cannot clear them rather than
appearing to.

Both write with full privilege - never point either at a database with real
patients.

### Seeding the QA accounts

`npm run seed:qa` (`scripts/seed-qa-accounts.mjs`) creates every account the
QA fixtures name - four admins, three patients, three therapists, two
hospitals - with the plan's fixture password. It exists because the debug
**Reset data** button deletes every non-admin account, which is exactly what
it is for and which leaves the plan's §8 fixtures as a list of logins that no
longer exist.

It is idempotent. An account that already exists keeps its id, its history and
its hospital referral code, and only has its password put back to the fixture
value - a tester reporting "invalid credentials" has usually lost a generated
password rather than lost the row, and this fixes either. It needs
`SUPABASE_SERVICE_ROLE_KEY` and writes with the service role, so point it only
at a throwaway project. `--dry-run` prints what it would do and writes
nothing.

Rosters, service areas, home-visit packages and each patient's saved address
are deliberately not seeded: a named test creates each of them, and a fixture
that arrived already correct would let that test pass without running.

### Unit tests

`npm run test` runs Vitest over `src/**/*.test.ts` - **1,173 tests across 81
files**. It covers the dependency-free modules in `src/lib`: the pricing and
payout arithmetic, the money and finance figures, the care-plan state machine
and snapshot parsing, the contact scanner and its clinical false-positive
corpus, contact masking and the reveal window, the risk-rule thresholds, the
consultation-first rule, and the admin scope grid. No database and no
browser, so it runs anywhere in about ten seconds; anything needing either
belongs in `e2e/`.

Four of those files are **source walks** rather than ordinary tests, and they
exist because each catches a mistake that produces no error, no failed
request and no wrong row - so a reviewer would not catch it either:

| Walk | Fails on |
| --- | --- |
| `formatDateTime.test.ts` | a `.toLocale*String(` anywhere in `src/` with no explicit timezone |
| `nativeDateInput.test.ts` | a native `date`, `time`, `month` or `week` input outside the one exempt file |
| `jsxEntitySpacing.test.ts` | a wrapped JSX sentence carrying an HTML entity, which silently loses its leading space |
| `duplicatedMoneyRules.test.ts` | arithmetic with a revenue-share percentage outside the four modules that own it |

**`npm run lint` runs three schema checks before eslint**, and each one
catches a failure whose statement succeeds and whose protection does not:

| Check | Fails when |
| --- | --- |
| `check:realtime` | a table a dashboard subscribes to was never added to the `supabase_realtime` publication. The subscription succeeds and the events simply never arrive, so this is the only place it is caught. Currently 46 subscribed tables, all published. |
| `check:grants` | a `security definer` function is not revoked from **all three** of `public`, `anon` and `authenticated`. Naming only the last two leaves PUBLIC's implicit grant, which is how two ledger functions came to be callable by anyone holding the publishable anon key. Currently 33 functions, 2 reachable on purpose. |
| `check:search-path` | a `security definer` function has no explicit safe `search_path`, which lets it resolve names through the *caller's* path and execute the caller's objects as its owner. Currently 58 functions, all safe. |

Three more checks need a real database and are run by hand, never in lint:

- `node scripts/check-live-grants.mjs` asks the **running** database the
  grants question, since the file and the database can disagree in both
  directions. It reports three outcomes rather than two: RLS filters rows
  rather than raising, so a refused read and a permitted read of an *empty*
  table are byte-identical on the wire, and both are reported as *not
  proven* rather than as a pass.
- `node scripts/check-definer-exposure.mjs` asks the question neither of the
  others does: which definer functions a browser can actually **call**.
  Three are reachable on purpose and each carries its reason.
- `npm run check:concurrency` and `npm run check:authorization` fire parallel
  RPCs at the slot claim, the rate limiter and the invite cap, and assert
  cross-tenant isolation **below** the routes - because a session cookie
  reaches PostgREST without passing any route guard. Both insert and delete
  accounts directly, so point them at a disposable project only.

### End-to-end regression suite

`npm run test:e2e` runs the Playwright suite under `e2e/` - **61 spec
files**, around 395 cases, listed one by one in **`e2e/README.md`** - against a running `npm run dev` (started
automatically if one isn't already up). It needs real credentials for a
**test/staging** Supabase project and Razorpay **test-mode** keys in the
environment or `.env.local`: never point it at production, since it creates
real auth users, appointments and Razorpay test-mode orders.

It is not a full UI test suite. It covers two kinds of thing, and the split
is deliberate:

- **Where a silent regression would cost money or trust**, driven at the
  route or the database: the CAS-guarded concurrency races
  (`concurrency.spec.ts` - refund double-fire, therapist reassignment,
  referral double-assignment), payout and refund arithmetic
  (`admin-money.spec.ts`), admin route authorization for every scope
  (`admin-authz.spec.ts`, `admin-scoped-dashboard.spec.ts`), the discount
  and promo rules (`discounts.spec.ts`, `acquisition-codes.spec.ts`), and
  the append-only refund record (`refund-attempts.spec.ts`, which drives the
  **database** rather than the routes, because the routes are what was
  wrong).
- **Where a regression is only visible to somebody looking at the screen**,
  driven as a real browser: the public pages' section rail
  (`section-nav.spec.ts`), the catalog dialogs and covers
  (`catalog-detail`, `catalog-cover-image`), the booking wizard's pay button
  staying tappable while its price loads
  (`booking-pay-button-live.spec.ts`), the Refresh badge counting other
  people's changes rather than the admin's own taps
  (`admin-refresh-badge.spec.ts`), the clinic's own date picker
  (`date-field.spec.ts`), form validation chrome, numeric input, the
  intercepted detail overlay, each admin scope's own landing screen, and pay
  later end to end (`pay-later.spec.ts`). Half of what pay later got wrong
  the first time was what a person reads - a delivered session chipped
  "Unpaid", a Pay-now link that led nowhere - and every one of those is
  invisible to an API test and obvious in a screenshot.

Four environment notes, because three of them produce failures that read as
product bugs:

- **The suite runs in the clinic's timezone**, pinned at the top of
  `playwright.config.ts` (`process.env.TZ = "Asia/Kolkata"`). Specs build a
  bookable slot with `setHours(hour, 0, 0, 0)` - a whole hour in the
  *runtime's* zone - while the app judges the whole-hour rule in the
  booking's own zone. On a UTC host the same slot arrives as 15:30 IST and
  the route correctly answers "Sessions start on the hour", taking twenty
  cases red at once, every one of them describing a working product. It is
  pinned rather than left to whoever runs it because an environment variable
  somebody has to remember is one they will forget.
- **Set `PLAYWRIGHT_CHROMIUM_PATH`** when the machine already ships a
  Chromium, rather than downloading another.
- **The browser specs sign in by injecting a Node-minted session cookie**
  rather than typing into the login form, so a sandbox whose browser has no
  outbound network can still exercise the whole dashboard.
  `admin-login.spec.ts` is the exception, since the login form itself is
  what it tests: it needs a second app instance pointed at
  `scripts/.qa/supabase-relay.mjs` (a localhost passthrough to the real
  Supabase, nothing mocked) and skips itself when that instance is not
  running.
- **A spec that needs the *browser* to reach Supabase cannot pass without
  browser egress.** The cookie injection covers authentication, not data: a
  page resolving something with the browser-side client still needs the
  network from Chromium. Nine cases are in that position - `therapist-
  request.spec.ts` TR-002, `booking-rules.spec.ts` BR-CANCEL-001/002,
  `pay-later.spec.ts` PL-UI-003 to 006, and all three of
  `booking-pay-button-live.spec.ts` - and all nine fail identically on an
  unmodified tree. Run `node scripts/.qa/egress-check.mjs` **before** filing
  a defect against any browser spec: "Failed to fetch" from inside the page
  where the same call succeeds from Node is the network policy, not the
  product. Take the **set** as the invariant rather than a total, which moves
  with every spec added.

The last full run on `staging` was **343 passed, 9 failed, 11 skipped**, and
the nine are exactly that no-egress set - proved environmental by
measurement rather than assumed. See `docs/audit/MERGE-READINESS.md`.

#### When to run which

The suite runs one worker against one Supabase project and one app instance,
so it is deliberately slow, and running all of it after every fix spends
minutes re-proving cases the change could not have touched. Two gears:

- **After a bug fix or a code change - a quick retest and a regression.**
  `npm run verify` (lint + unit tests + build), plus the two or three specs
  covering what moved: `npx playwright test e2e/<the-spec>.spec.ts`. The
  retest is the case the change was made for; the regression is the rest of
  that file and any spec over the same screen or the same money rule. A
  change that cannot reach a test project stops at `npm run verify`.
- **Once before a merge - the whole suite.** `npm run test:e2e` on the branch
  as it will land. This is the run that catches a spec broken by a change in
  a file it does not name, and the only one whose known environment-specific
  failures are worth reading in full. Running it more often than this is how
  a red run becomes routine, and a suite nobody reads catches nothing.

**Updating the suite belongs in the change itself.** A fix that alters what a
person sees, a rule, a route or a row writes or amends its spec in the same
commit - the same rule the docs follow, and for the same reason: a suite
updated later asserts a product that no longer exists for every commit in
between. Adding a spec is not the same as running all of them; the new file
is what the first gear runs, and the merge run is where it first runs beside
everything else.

### Database

`supabase/schema.sql` is the whole schema - tables, row-level security
policies, views, triggers, and functions. It is written to be safe to
re-run: every statement is guarded with `if not exists` / `or replace`, and
later sections add columns to earlier tables, so applying the file top to
bottom always converges on the current schema.

Apply it either:

- In the Supabase SQL Editor (Project → SQL Editor → New query), paste and
  run the whole file, or
- `node scripts/run-schema.mjs`, which applies it over the Supabase
  Management API - needs `SUPABASE_ACCESS_TOKEN` set (see below). Useful for
  re-applying after every change to the file without the manual copy/paste.

`.github/workflows/schema-apply.yml` runs that same script on every push to
**`main`** that touches `supabase/schema.sql`. It runs in the `Production`
GitHub environment and reads `SUPABASE_ACCESS_TOKEN` and
`NEXT_PUBLIC_SUPABASE_URL` from **there**, not from repository secrets -
without them the job fails with "Missing SUPABASE_ACCESS_TOKEN" and the live
database quietly stays behind the file.

**`main` only, and deliberately so now that `staging` is the default
branch.** Those secrets point at the live project, so widening the trigger
would apply a staging merge's schema to the production database.

**So staging's database is applied by hand**, and that step belongs *before*
the app is exercised there: the code assumes policies and functions that are
otherwise simply absent, which fails in ways that read as code bugs rather
than as a migration nobody ran. `STAGING.md` holds the whole model.

Check the workflow's run history after merging a schema change to `main`: a
merged change that never got applied leaves the database's policies out of
sync with code that assumes them, and the app can look fixed in review while
still failing in production.

### Environment variables

Copy `.env.example` to `.env.local` and fill in:

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL (Settings → API) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser-side Supabase key, RLS-constrained |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only key that bypasses RLS. Never prefix with `NEXT_PUBLIC_`, never commit |
| `NEXT_PUBLIC_RAZORPAY_KEY_ID` | Razorpay Key ID, sent to the browser to open checkout |
| `RAZORPAY_KEY_SECRET` | Razorpay secret, server-only (order creation, signature verification, refunds) |
| `RAZORPAY_WEBHOOK_SECRET` | Razorpay **webhook** signing secret, server-only - a different secret from the one above. Without it `/api/razorpay/webhook` answers 503 and payment confirmation falls back to the browser callback alone |
| `CRON_SECRET` | Shared secret for `/api/cron/maintenance` and `/api/cron/stats-widget`, server-only. The scheduled housekeeping sends it as a bearer token. The timer is pg_cron in each Supabase project (`maintenance-sweep`, every 30 minutes, end of `supabase/schema.sql`): put the same value in that project's Vault as `cron_secret`, beside `maintenance_url` (the site's origin), once per project. `.github/workflows/maintenance.yml` is a backup timer using the `CRON_SECRET` and `MAINTENANCE_URL` repository secrets. Unset, the route answers 503 and the sweep runs only when an admin opens the dashboard |
| `JOIN_LINK_SECRET` | Signs the one-tap Join link in the hour-before reminder (`/j/<token>`, `src/lib/joinLink.ts`), server-only, at least 32 random characters. Unset, reminders link to the dashboard. Changing it voids links already sent. Get the `mr_reminder_join_v1` WhatsApp template approved before setting it where WhatsApp is live |
| `GOOGLE_CALENDAR_CLIENT_ID` / `GOOGLE_CALENDAR_CLIENT_SECRET` | OAuth2 Web application credentials from Google Cloud Console |
| `GOOGLE_CALENDAR_REFRESH_TOKEN` | Obtained once via `node scripts/get-google-refresh-token.mjs` (see that file's header for the one-time setup) |
| `GOOGLE_CALENDAR_ID` | Calendar the session events are created on; its authorizing account is the meeting organizer, and the account whose Meet permission opens each meeting |
| `NEXT_PUBLIC_SHOW_DEBUG_NAV` | Optional kill switch for the pre-launch debug bar. The bar is on in every environment; set to exactly `false` to hide it. Its **Test accounts** panel follows the same flag, so set it to `false` on the live site |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID` | Optional. Google Analytics 4 ID (`G-...`, public by design). Blank switches analytics off: no Analytics choice, no script. Loads only after a visitor accepts in the cookie pop-up, only on public pages and the booking widget |
| `GA4_PROPERTY_ID`, then `GA4_SERVICE_ACCOUNT_EMAIL` + `GA4_SERVICE_ACCOUNT_PRIVATE_KEY` **or** `GA4_OAUTH_CLIENT_ID` + `GA4_OAUTH_CLIENT_SECRET` + `GA4_OAUTH_REFRESH_TOKEN` | Optional, **server-only**. Let `/stats` read Google Analytics (Data API, read-only): visits by city, source and device, and visits per day, for the time before the site's own visit record began (`site_visits`); from then on the record answers. Sign in as a service account added as Viewer on the GA4 property, or (when Google Analytics refuses a service account's address) as a person who can already see it, through an OAuth refresh token for the `analytics.readonly` scope (the service account wins if both are set); the property id is the number, not the `G-...` id. Blank: a card the record cannot fill yet says it is not connected. Answers are kept per server for 10 minutes (realtime: 1), within GA's daily request budget |
| `GSC_SITE_URL`, then `GSC_SERVICE_ACCOUNT_EMAIL` + `GSC_SERVICE_ACCOUNT_PRIVATE_KEY` **or** `GSC_OAUTH_CLIENT_ID` + `GSC_OAUTH_CLIENT_SECRET` + `GSC_OAUTH_REFRESH_TOKEN` | Optional, **server-only**. Let `/stats` read Google Search Console (Search Console API, read-only): Reports shows "Google search performance" (clicks, impressions, click rate, average position), "Top search queries", "Top pages in search", "Search by country and device" and "Pages Google has indexed" (each sitemap page checked with the URL Inspection API once a day, in the background). `GSC_SITE_URL` is the property as Search Console shows it (`sc-domain:moverestorephysio.com` or `https://moverestorephysio.com/`); the sign-in is a service account added as a user on that property (falling back to the `GA4_SERVICE_ACCOUNT_*` pair), or an OAuth refresh token for the `webmasters.readonly` scope whose client id and secret fall back to `GA4_OAUTH_CLIENT_ID` / `_SECRET`, so with GA on OAuth only `GSC_SITE_URL` and `GSC_OAUTH_REFRESH_TOKEN` are new (Analytics' own token is never reused). Blank (staging): those widgets say Search Console is not connected. Figures follow 7D / 30D / 90D / All only (Search Console runs two to three days behind); answers are kept per server for 30 minutes |
| `STATS_WIDGET_SHEET_ID` + `STATS_WIDGET_ACCOUNT_EMAIL` + `STATS_WIDGET_ACCOUNT_PRIVATE_KEY` | Optional, **server-only**. The owner's phone widget: every 5 minutes the site writes today's totals (sales, bookings, visits, sessions; no patient details) to one private Google Sheet, which the widget reads. The sheet id is the long part of its address; the other two are a service account the sheet is shared with as Editor, in a Google Cloud project with the Google Sheets API on. Set them on production only, or two sites would write over each other. Do not put this account in `GA4_SERVICE_ACCOUNT_*`: Google Analytics would switch to it and stop reading. Blank: nothing is read or written |
| `RESEND_API_KEY` / `EMAIL_FROM` | Optional, server-only. Email for the legal workflows through Resend: receipts for complaints and deletion requests, the Grievance Officer's alerts, and closing notes. `EMAIL_FROM` must be on a domain verified in Resend. Unset sends nothing; every case is still on People -> Data requests. With it set, Settings -> Emails switches what is sent (master switch, test mode to one inbox, per-kind switches) and lists the last 100 attempts; test addresses are never mailed |
| `WHATSAPP_ACCESS_TOKEN` / `WHATSAPP_PHONE_NUMBER_ID` / `WHATSAPP_APP_SECRET` / `WHATSAPP_VERIFY_TOKEN` (`WHATSAPP_GRAPH_VERSION`) | Optional, server-only (token and secret are secrets). WhatsApp session messages through Meta's Cloud API, built and switched off: set from the clinic's WhatsApp Business account once the templates are approved, then Settings -> WhatsApp. Only patients who said yes on their profile; a STOP reply stops them. Steps: `docs/whatsapp/TEMPLATES.md` |
| `NEXT_PUBLIC_SENTRY_DSN` | Optional. Sentry error monitoring (public by design). Blank switches it off. Errors only, scrubbed by `src/lib/sentryScrub.ts`; browser events go through `/api/monitoring` |
| `SENTRY_AUTH_TOKEN` / `SENTRY_ORG` / `SENTRY_PROJECT` | Optional, build-time only. All three upload source maps to Sentry; the token is a secret, set in Vercel only |
| `NEXT_PUBLIC_MARKETING_CONSENT_ENABLED` | Optional. `"true"` adds a Marketing choice (ad pixels) to the cookie pop-up. Leave blank until an ad pixel is actually added. The pop-up shows only while this or the GA ID is set |
| `ALLOW_DEBUG_DATA_RESET` | Optional, pre-launch testing only. Exactly `true` arms the bar's "Reset data" button, which deletes every non-admin account and empties the tables testing fills, while keeping everything a person typed: `site_settings` and `risk_rules` are not touched at all, and the conditions catalogue (`treatment_categories` and their packages), `faqs`, `testimonials`, `mission_principles` and `dev_reachouts` (the developer's own inbox) all survive. Vercel holds `false` on production and `true` on staging, deliberately (`STAGING.md`); only exactly `true` arms it. Never `true` on a deployment holding real data |
| `SUPABASE_MAX_IN_FLIGHT` | Optional. How many HTTP requests this server may have in flight to Supabase at once, per instance. Default 96, measured: at 40 concurrent admin dashboard renders 48 gave a p50 of 130s, 96 gave 15.3s and 192 gave 16.4s. Without a cap, ~3,300 concurrent requests exhausted the connect timeout and the dashboard rendered the lost rows as zeroes. |
| `SUPABASE_REQUEST_TIMEOUT_MS` | Optional. Deadline on each Supabase request, covering the wait for a slot. Default 20000. undici's own default is five minutes, and a socket stuck that long holds a slot the requests behind it need. |
| `WEB_CONCURRENCY` | Optional. How many Node processes `npm run start:cluster` runs on one port. Default: cores, capped at 4. One `next start` renders on one thread, which is the ceiling once the database is not: four workers took the public site from 395 to 580 requests a second and an admin dashboard render under that load from 15.9s to 11.3s. Capped rather than per-core because the lazy sweeps keep their intervals per process. |
| `RATE_LIMIT_TRUSTED_PROXY_HOPS` | Optional. How many proxies sit in front of this app, which is the one thing only the operator knows. The public rate limiter prefers `x-real-ip`; falling back to `x-forwarded-for` it reads the list from the **right**, because a proxy appends the address it saw and the leftmost entry is whatever the caller claimed. Default 0 - "trust the last hop only". Set it to 1 on a host behind one extra proxy, and so on. Getting it wrong upward puts several visitors in one bucket, which System Health's **Public doors** check reports; the value is clamped so no setting can walk back into caller-supplied territory. |
| `SUPABASE_ACCESS_TOKEN` | Optional. A Supabase Personal Access Token (Account → Access Tokens on supabase.com, **not** the service role key or DB password), only needed to run `node scripts/run-schema.mjs` |

Use Razorpay Test Mode keys (`rzp_test_…`) until the payment flow has been
verified end to end.

The debug bar is **on in every environment**, including production builds
and the deployed site: `isDebugNavVisible()` (`src/lib/debugNavVisible.ts`)
returns true unless `NEXT_PUBLIC_SHOW_DEBUG_NAV` is exactly `"false"`. That
is deliberate while the app is pre-launch - the bar's "jump to page" list,
its simulated clock and its Reset button are how a published change gets
checked. **Delete the bar before real launch**: the flag is public, and the
bar's dropdown names every route, protected dashboards included.

While the bar is on, its simulated clock also moves the server's
session-completion gate (Done and No-show), so a simulated "an hour after the
session" can actually be marked done; there is no separate setting. With the
bar off, or deleted at launch, the server ignores it. See
`docs/rules/ops-security.md` for what that costs while it is on.

`.env.production` stays **deleted**. It used to set that flag plus
`ALLOW_DEBUG_DATA_RESET=true`, which armed the button that truncates every
table. The bar no longer needs the file, and the reset flag should never
live in a committed one: unset, `/api/admin/debug-reset` answers 404 rather
than 403, so a probe cannot learn the endpoint exists.

If either variable is set in a hosting dashboard (Vercel project settings,
for instance), that value wins over anything in the repo - check there too.
The matching `debug_reset_all_data()` function stays in
`supabase/schema.sql` -- staging uses it, and production keeps the route
disarmed with `ALLOW_DEBUG_DATA_RESET=false` (`STAGING.md`); `EXECUTE` on it is revoked from `anon` and `authenticated`, so only
the service-role key can reach it in the meantime.

### Dates, and why none of them is the browser's

Nothing in this app opens the operating system's own date panel. A
`required` box, a number box and a date box were the three places a browser
spoke to a person in its own words: the first two are answered by
`FormValidationChrome` and `NumericInputGuard`, both mounted once in the root
layout, and the third by `DateField` (`src/components/system/DateField.tsx`).

Every date the app asks for - a report's from/to, a cost's date, a promo
campaign's window, a document's date, a roster exception, a leave range, the
Calendar tab's day, the five Business Health inputs - opens the same month grid
that books a session, in a popover, with the clinic's own styling and wording.
`src/lib/dateFieldValue.ts` emits exactly what the native input emitted
(`YYYY-MM-DD`, or `YYYY-MM-DDTHH:mm` where a time is wanted), so nothing
downstream changed. The grid itself is `BookingCalendar`, extended with an
optional bound rather than forked, because a second month grid is how two
screens come to disagree about which dates are pickable.

The pre-launch debug bar keeps a native input, deliberately - it is deleted
before launch and is the one place a developer wants to type an instant.
`src/lib/nativeDateInput.test.ts` walks `src/` and fails on any other.

How a date is *rendered* is a separate rule, in `src/lib/formatDateTime.ts`:
every stamp is pinned to the clinic's zone, and an account's creation stamp
carries the time and an `IST` suffix, since that figure is read down a phone
line.

### Error and loading states

Every route tree has an error boundary (`src/app/error.tsx` plus one per
dashboard) rendering `RouteError`, and `src/app/global-error.tsx` catches a
throw in the root layout itself - the one case an ordinary boundary cannot,
since no layout has rendered by then, which is why that file inlines its own
styles and supplies its own `<html>`. `src/app/not-found.tsx` covers a stale
link. None of them print the thrown message: it can carry a column name or a
row id, and patients see these screens. Next's `digest` hash is shown instead,
so a report can still be matched to a server log.

All four dashboards have a `loading.tsx` rendering `RouteLoading`. Three of
them keep their sidebar inside each page rather than a shared layout, so the
skeleton draws a sidebar rail of its own (`withSidebar`) - without it, every
navigation would blank the whole chrome, which is worse than the no-boundary
behaviour it replaces. The admin dashboard gets one for the opposite reason:
it is the slowest page in the app, and a cold load there can take tens of
seconds under load.

Elsewhere the back office is deliberately unadvertised: a signed-in
non-admin who reaches `/admin/dashboard` is redirected to `/get-started`
rather than `/admin/login`, that page is `noindex`, and `/dashboard`
resolves role to dashboard server-side so no public JavaScript bundle
carries the admin path.

## Roles

Four roles live in `profiles.role`, all backed by Supabase Auth users:

- **patient** - self-registers (or arrives through a hospital invite link)
  and waits for admin approval before they can sign in and use the
  dashboard. Booking an online session through `/book` is the one exception:
  a self-signup patient can go straight from signing up to attempting
  payment, and `/api/razorpay/create-order` flips `approved` to `true`
  itself the moment they genuinely try to check out - whether or not that
  payment goes on to succeed. A patient who fails or abandons checkout after
  a few tries still lands straight in their dashboard (appointment showing
  pending) via the booking wizard's own retry-limit prompt, instead of
  waiting on a human - while a bare `/patient/register` signup, with no
  payment intent at all, still queues for approval as before.
- **therapist** - applies, is approved by the admin, sets weekly
  availability, runs sessions, and requests payouts.
- **hospital** - provisioned by the admin (no self-signup). Refers patients
  and earns a configured revenue share on referred sessions.
- **admin** - promoted by hand in the Supabase Table Editor. Runs everything
  else.

### Registration and approval

Signing up is one step. The Supabase project must have **email confirmation
off** (Authentication → Sign In / Providers → Email → *Confirm email*), so
`supabase.auth.signUp` hands back a session immediately and a new patient
lands on `/pending-approval` already signed in. The admin's approval is the
only gate: the moment they approve, that same session reaches the dashboard
with nothing further to verify. There is deliberately no email-confirmation
step - access here is decided by a person reviewing the account, and asking
for a mailbox round trip on top of it meant two queues to clear before
anyone could book, on a platform whose only outbound mail is the calendar
invite.

With the setting left on, signup returns no session; the sign-up forms treat
that as the misconfiguration it is (a plain "we couldn't sign you in", plus
a server-log line naming the setting) rather than sending the patient to
their inbox. `e2e/patient-registration.spec.ts` fails when a project has it
switched back on.

`profiles.approved` and `profiles.active` gate access: unapproved users land
on `/pending-approval`, suspended users on `/account-suspended`. Both flags
are enforced twice - in the proxy for dashboard navigation, and again in
`src/lib/supabase/requireActiveProfile.ts` for the self-service API routes,
so a still-valid session cookie can't call the API around the UI gate.

### Opening somebody's dashboard

A **Master Admin** can open a patient's, therapist's or partner hospital's
dashboard from their profile and see exactly what they see. It answers the question the back
office cannot: "the app is broken for me" is about their screen, and every
admin screen shows an admin's view of them instead.

It is a **real session swap**, not a preview. The browser genuinely becomes
that account - same routes, same data, same buttons - so anything tapped
happens for real and their history records it as theirs. That is the cost of
being able to reproduce a bug that only appears on submit, and the reason it
is fenced:

- **Master Admin only.** Never another admin, never a suspended account.
- **Patients and therapists from their profile page; a hospital from its card
  on People → Partners**, which is where a hospital's own record lives.
- **A reason is required** (ten characters) and is stored where the admin who
  typed it cannot edit it, alongside who, whom and how long.
- **Thirty minutes**, ended by the proxy rather than by the browser - a
  forgotten tab would otherwise be an open window into a health record.
- **An amber bar on every screen** naming the account, saying the actions are
  real, counting the window down, and offering Exit. Exit restores the
  admin's own session.

Both ends write to the Activity Log (`Signed in as a user` / `Stopped signing
in as a user`), so the fact that it happened is readable beside every other
admin action.

## Routes

**Public marketing:** `/` (home), `/conditions`, `/how-it-works`, `/team`,
`/mission`, `/hospitals`, `/faq`, `/get-started`, `/book`, `/home-visit`,
`/book-home-visit`. `/contact` lists every way to reach the clinic (WhatsApp,
phone, email -- only the ones filled in under Settings -> Brand & Contact
Details) and is linked from the footer, not the header.

**Stats door:** `/stats` (not linked anywhere, `noindex`) asks "Type in your
identity". The right one (`123456` until an admin sets their own under
Settings -> Sign-in & security -> Stats page door; the live site refuses
`123456` and stays shut until one is set) lets that browser in for
12 hours; a wrong one shows the door's own words and counts towards a pause.
It is drawn to the canvas's "Login 1 · Editorial": the question large and
left-aligned, one roomy field with a show/hide eye, a dark Enter button, a
light/dark switch shared with the stats page, and the clinic's clock large
and faint in the corner on a wide screen. A wrong try keeps what was typed,
turns the field rose and says how many tries are left.
`POST /api/stats-door` checks it, `DELETE` closes the door again,
`POST /api/admin/stats-door` saves the settings. Behind the door is the
stats page, in five groups: *Now* (Today, Live View), *People* (Visitors,
Registrations), *Analytics* (Dashboard, Reports), *Clinic* (Sessions, Money,
Prices & areas) and *Checks* (Safety & privacy, Messages & system, Settings in
use). **Today** says how many visited, registered, paid and are on the site
now, with the newest visitors, what is waiting for somebody and today's
payments, then the person's own cards. **Visitors** lists each visit: when,
who, from where, how they came, the last thing they did and how it ended; a
row opens everything they did, step by step. Only people who accepted
analytics cookies are listed; the rest are counted. **Registrations** lists
who signed up and what they did next. **Settings in use** shows each setting's
value now and what it changes. A small count beside a section is how many wait
there. What isn't connected yet is named once, on one card. The **Dashboard**
is laid out the way a shop's analytics page is: total sales, visits, payments
and the visits that paid across the top (two by two on a phone), total sales by
day against the period before and how that total adds up, visits by day and from
visit to payment, then cities, sources, conditions, the average payment,
sessions completed and sales by type. **Reports** is a list of questions, each
opening one card full width. Every chart names what it counts, its dates, its
total and best day, and lists every value. Live View is a globe (or a flat map) of recent visitors, blue dots,
and today's orders, purple diamonds, that reads itself again every ten
seconds: visitors in the last five minutes, today's money in, visits and
payments, who is booking, paying or has paid in the last ten minutes, where
visitors are, new and returning patients and what sold most. It has
place search, full screen and a button that hides the figures; on a phone the
globe comes first and zooms with a pinch. It is always today and everyone, so
it takes no range or filter. Elsewhere, one range (Last 30 days to begin with; Today, 7D, 90D, All, or
picked dates within the last 90 days), one mode (online or home visit) and one country filter
(India or outside) apply to every widget, and no card has a date button of its own; mode and country sit behind one Filters button,
show as removable tags, and "Copy link" copies the view. A widget's ⋯ menu
overrides them for that widget alone, expands it, downloads it as a CSV or
removes it from Today (with Undo). Headline figures show how they moved
against the period before (▲/▼ and a percentage) and charts name each bar's
value on hover, tap or arrow keys. A signed-in admin also gets links from a
figure to the matching admin list, for the screens their scope opens.
"This month's goals" on Today shows money in and completed sessions against
the monthly goals set on Settings -> Sign-in & security -> "Stats page goals
and weekly summary" (`POST /api/admin/stats-goals`), which also picks the
admins who get a weekly summary email every Monday morning (figures only,
"Weekly stats summary" on Settings -> Emails). A card with little to show is one line that opens
with a press. On a phone, a bar at the bottom holds Today, Visitors,
Registered, Dashboard and More, only a section's first few cards stand open,
and one menu holds the page's buttons. "Edit" arranges the cards on Today in
that browser (move by
drag or arrows, S/M/L/Full sizes, remove, add any widget, reset to the
default), and "Create report" downloads the chosen sections as a PDF on the
clinic letterhead, laid out like the admin data exports
(`POST /api/stats-report`, figures re-read on the server, names as
initials), or as CSVs (one per section). The header's refresh button reads
the figures again and says so when it couldn't; a first load shows grey
placeholder cards. People appear as initials; a signed-in admin who can manage
People can show full names for 15 minutes (`POST /api/admin/stats-names`),
and every reveal is written to the admin activity log first. The header says whether these
are Staging or Production figures. Profit & loss matches Admin -> Money ->
Summary for the same dates. Rules:
`docs/rules/ops-security.md` "The stats page door".

**Legal (public):** `/privacy`, `/terms`, `/refunds`, `/cookies`,
`/medical-disclaimer`, `/grievances` - linked from the footer's Legal row on
every public page. Content in `src/lib/legal/legalDocs.ts`; the owner-only
facts (legal entity, Grievance Officer, jurisdiction) in
`src/lib/legal/legalFacts.ts` must be filled before launch.

**Search and link previews:** `/robots.txt` and `/sitemap.xml` are
generated (`src/app/robots.ts`, `src/app/sitemap.ts`) from `src/lib/seo.ts`.
Only production (`VERCEL_ENV=production`) is indexable: it lists the public
pages (the home-visit pages only while home visits are switched on, `/team`
only while someone is published) and keeps dashboards, the API and one-time
links out of crawling. Everywhere else robots.txt refuses every crawler, the
sitemap is empty and every page is `noindex`. Tab titles are "Page |
Clinic name", the clinic's name from Settings -> Clinic name and contact details.
A shared link shows a generated preview card (`src/app/opengraph-image.tsx`,
`twitter-image.tsx`): a small copy of the home page's hero -- the mark and
clinic name, the hero's headline (home visits mentioned only while they are
switched on), its "Book a video session" button and its photograph, with
two short claims pinned to the photo. The home page also carries the
clinic's details in search-engine format (schema.org JSON-LD: name, site,
logo, and the email, phone and social profiles only when they are filled
in), and `/manifest.webmanifest` gives a phone the name and icon to use when
someone adds the site to their home screen.

**Security files and reports:** `/.well-known/security.txt` tells a
security researcher where to write (the clinic's contact email and
`/contact`). The Content-Security-Policy is sent report-only; browsers post
violations to `POST /api/csp-report`, which logs each new one as a
`csp-violation` line (no URL query strings) and stores nothing. The image
optimizer serves only Storage images from the staging and production
Supabase projects.

**Error monitoring:** with `NEXT_PUBLIC_SENTRY_DSN` set, crashes on any page
and failed server requests are reported to Sentry, errors only (no screen
recording, no performance tracing). Names, emails, phone numbers, form
contents and URL tokens are removed before anything is sent, and browser
reports go through `/api/monitoring` on this site. Blank turns it off. A Razorpay
webhook the site could not apply, a maintenance step that failed, and a
maintenance timer that stopped running are reported too, by name only.
`/api/health` answers an uptime monitor with up or down.

**Back to where you were:** a signed-out link to a dashboard page (an
appointment, a payment) goes to that role's sign-in with the page in
`?next=`, and signing in opens that page rather than the dashboard's front
page. Only a page inside that same role's dashboard is accepted.

**Agreements:** every signup form has a required "I agree to the Terms of use
and Privacy policy" box, recorded with its version in `policy_acceptances`.
A patient, therapist or hospital partner who has not agreed to the current
version (older accounts, staff-created accounts, or after the legal pages'
date moves) sees "Agree to continue" before their dashboard
(`POST /api/account/accept-terms`). A booking records the telehealth consent,
and a booking for someone under 18 needs and records a parent's or
guardian's confirmation. The admin's patient page lists them under
**Agreements**.

**Legal documents:** `docs/legal/` holds the internal breach response plan
(`BREACH-RESPONSE.md`) and the list of suppliers that process personal data
(`SUBPROCESSORS.md`, kept in step with the Privacy policy).
`docs/legal/review/` holds the drafts sent for legal review: the website
pages as published, the Physiotherapist Services Agreement and the Hospital
Referral Partnership Agreement. Neither agreement is used by the app yet.

**Your data and grievances:** every patient, therapist and hospital profile
ends with **Your data**: *Download PDF* (`GET /api/account/my-data`, a designed
copy of everything held about them) and *Ask to delete my account*
(`POST /api/account/deletion-request`, worked by staff within 30 days). The
/grievances page has a complaint form (`POST /api/grievances`, no account
needed) that returns a `GRV-` reference. Both land on **People -> Data
requests** with their legal deadlines.

**Cookie consent:** the deep-teal card at the bottom of the public pages
(Customise / Reject / Accept, opening as the splash lifts) records every choice through `POST /api/consent` into
`cookie_consents` (append-only, no name, contact detail or IP address).
**Settings -> Cookie consent** shows the acceptance rates over 7, 30 or 90 days
and the latest choices (`GET /api/admin/cookie-consents`, settings scope).

**Visit record:** somebody who accepts analytics has their visit to the public
pages kept for 90 days in `site_visits` (pages, booking steps, city, device,
where they came from); everybody else is only counted. The stats page shows it
under **Visitors**.

**Developer credit (public, deliberately not a marketing page):** `/developer`
("Say hello!") and `/developer/lets-talk` (the contact form), reached only by
the "Contact me" link in the credit line under the footer's copyright. Both
404 while **Settings → Developer messages** has the credit switched off, and the
footer line is hidden with them. They are not in `MARKETING_PAGES`, so no nav
link, Explore card or sitemap entry points at them.

**Shared:** `/dashboard` - redirects to whichever dashboard belongs to the
signed-in role (`/get-started` when signed out). Every "go to my dashboard"
link points here so no client bundle has to know the four paths; see
"Roles" above.

**Account state:** `/pending-approval`, `/account-suspended`,
`/reset-password`. The first two are where `src/proxy.ts` sends an account
that cannot yet (or can no longer) use a dashboard, and the public navbar
links each by name rather than offering a button that opens a waiting
screen.

**Patient:** `/patient/register`, `/patient/login`, `/patient/dashboard`,
and its sections - `/sessions`, `/book`, `/packages`, `/suggested`,
`/payments`, `/health-profile`, `/profile`; plus `/session`, the display-only
screen the patient follows during a guided video assessment (not in the
sidebar: a bar on every patient screen offers it while a check is live).

**Therapist:** `/therapist/login`, `/therapist/dashboard`, and its sections -
`/sessions`, `/availability`, `/earnings`, `/health-profile`,
`/health-profile/[patientId]`, `/profile`; plus `/assessment/[patientId]`, the
session cockpit for a guided video assessment (a standalone second screen, not
in the sidebar: reached from *Start guided check* on a video session's card
and on the patient's chart).

**Hospital:** `/hospital/login`, `/hospital/dashboard`, and its sections -
`/refer`, `/referrals`, `/revenue`, `/profile`.

Every dashboard section is a **real route** with its own `page.tsx` and its
own `loading.tsx`, not an anchor on one long scroll - see "Error and loading
states" above.

**Admin:** `/admin/login`, `/admin/dashboard`, organised into six sections in
the **Morning Brief** layout (defined once in `src/lib/adminNav.ts`). A tab
that holds several screens shows them as chips under the tab bar; every
screen the dashboard had before is still there, and every old link opens it
(`LEGACY_SCREENS`). Who may open what is unchanged: a screen keeps its own
scope wherever it sits in the menu.

| Section | Tabs (chips) | Answers |
| --- | --- | --- |
| **Home** | Today · Approvals (Sign-ups & changes, Health Profile reviews) · Risk & safety · Your desk's activity | What is waiting on me right now. **Today** opens on one sentence with one number, the To-do list that number adds up (urgent first, each opening the exact rows), today's sessions, then a few figures and the latest activity. **Your desk's activity** is shown to the three limited desks only; a Master Admin reads the whole log under Settings → Rarely used → All activity. |
| **Sessions** | Calendar · All sessions · Programmes (All programmes, Recommendations) · Therapist rota · How it's going · Book a session | What is being delivered, by whom, and how it is going. Programmes keeps its own `programmes` scope: All programmes is the pipeline with IDs such as `PED_PKG001-2/6`; Recommendations is the review queue (manage desks only). |
| **People** | Patients · Therapists · Hospitals · Requests (Data requests, Signed up, didn't pay, Declined) | Who is this person, their whole history, and who asked for something or left half-way. |
| **Money** | Overview (Where it went, By treatment & therapist) · Who to pay (therapists and hospitals together) · Patients owe · Payments & refunds (Payments, Refunds) · Costs & offers · For your accountant (Business health, Your numbers) | Overview opens on one sentence and a bar of where every rupee of net revenue went (therapists, partners, payment fees, running costs, kept), each part tappable for what it means, above the same figures as before. |
| **Prices & areas** | Conditions & prices · Home-visit areas · Other countries | What we sell, at what price, where. |
| **Settings** | Your website (Brand & contact, Public site) · How the clinic runs (Booking rules, Programme & visit rules, Clinical questions, Send a notification) · Who gets in (User access, Sign-in & security) · Rarely used, a list (System health, All activity, Signed in as, Cookie consent, Emails, WhatsApp, Health Profile layout, Advanced, Developer messages, Archive & clear) | How the product behaves, and the record of who did what. Everything here is Master Admin only; the log's screens keep the `logs` scope. |

Three admin records have a route of their own as well as a place on that
grid - `/admin/dashboard/patients/[id]`, `/therapists/[id]` and
`/conditions/[id]`. Tapped from inside the dashboard they are intercepted
(`@modal/(.)…`) and drawn as an overlay over the screen you were on; a
reload, a new tab or a shared link lands on the real route, which renders
the dashboard itself with the same overlay on top, so the two ways in are
identical.

**How the Money screens divide a rupee.** Every figure on Money → This month
comes out of one function, `moneyByBucketFor` in `src/lib/adminMetrics.ts`,
so the stat strip, the cards and the breakdown chart cannot disagree. Two
identities always hold:

```
net revenue  = gross revenue - refunds processed
clinic share = splittable net - therapists' share - partners' share
```

- **Gross revenue** - everything charged for sessions whose slot falls in
  the selected range.
- **Refunded** - refunds that actually processed, not ones that failed or
  were never eligible.
- **Therapists' share** - earned only on sessions actually *delivered*
  (`completed`), at that therapist's own rate, with a home visit's travel
  fee added in full. A session paid for but never delivered earns nobody a
  share.
- **Partners' share** - a referring hospital's commission, taken on net
  revenue, so a refund reverses the commission with it.
- **Clinic share** - what is left after both splits, before the clinic has
  paid for anything of its own.
- **Payment fees** - the gateway's cut of everything collected online, from
  the percentage set on Money → Your costs. Taken on gross, because a processor
  keeps its fee even when a payment is refunded; cash-on-visit collections
  never touch a gateway and are excluded.
- **Running costs** - salaries, rent, software and the rest, recorded by
  hand on Money → Your costs and dated to the day they were incurred.
- **Operating profit** - clinic share less those two. The only figure in the
  app entitled to the word profit, and still before tax. With no costs
  recorded for a period it is a ceiling rather than the real number, and the
  screen says so.

Revenue and the split have different eligibility on purpose. Gross, refunds
and net count every paid session; the split leaves out any session whose
division cannot be known - the therapist has no revenue share set, or the
patient came from a partner whose share is not configured - and the screen
names how many and how much rather than guessing a percentage.

**Balances are not date-filtered.** "Owed to therapists" is the all-time
balance, already net of cash therapists are holding from home visits, and is
the same number the Payouts screen and the Pay button use. Everything beside
it (revenue, refunds, what was settled) is scoped to the dates in view.

Every Money screen opens with **what needs you** - payout requests waiting,
cash a therapist collected and has not handed over, refunds that have to be
given back by hand, payments the app cannot attach to anything. Each links to
the rows it counted, and an item whose screen this admin cannot open is
dropped rather than linked. Cash sitting in somebody's pocket is not a wrong
number anywhere; it is money that is simply not there, so no figure could
have surfaced it.

Summary's four split figures can each be **opened**: "See the sessions" lists
every session behind the number, with a footer that sums to the card, and
exports to CSV or PDF like every other table in the back office. The rows come
from the same per-session function the totals are accumulated from, so a
drill-down cannot disagree with what opened it.

Net revenue also carries **how it compares with the period before** - the same
number of days immediately preceding the range, never a calendar month against
a 30-day window. A move under half a percent reads "level" rather than drawing
an arrow over noise, and a zero baseline says there is nothing to compare with
rather than inventing a percentage.

Every figure says which it is, with a chip: **These dates** for a flow,
**Right now** for a balance, **A setting** for a rate. An admin narrowing the
range and watching one number fall while the one beside it holds still is
otherwise reading a screen that looks half-broken. Every figure also carries
an **i** giving its meaning in one sentence, right beside the number -
"Clinic share" says in place that it is not profit. Meanings and scopes live
in `src/lib/moneyTerms.ts`; the glossary at the foot of each Money screen
prints the same sentences for reading the whole set at once, so the two can
never define one figure twice.

### The full figures (Money → For your accountant)

The seven figures a bank, an investor or an accountant asks for, over this
clinic's own money: **return on investment**, **return on ad spend**,
**working capital**, the two **profit margins**, **EBITDA**, the
**break-even point** and the **revenue run rate**. The maths is
dependency-free in `src/lib/financeMetrics.ts` and unit-tested; the screen
draws what it returns.

It reads the same arithmetic the Summary screen does — `moneyByBucketFor`
for the revenue split, `gatewayFeePaise` for the processor's cut — rather
than deriving revenue a second way, so the two screens cannot disagree about
what the clinic earned. What it adds is the layer above.

**The profit chain.** Each line comes off the one above it:

```
net revenue  - cost of delivering sessions = gross profit
gross profit - running the clinic - D - A  = operating income
operating income + D + A                   = EBITDA
operating income - interest - tax          = net profit
```

**Every cost carries a kind**, chosen on Money → Your costs
(`business_expenses.cost_class`): *cost of delivering a session*, *running
the clinic*, *interest*, *tax*, or *wearing out over time*. One column,
because break-even (fixed against variable), gross margin (delivery against
overhead) and EBITDA (interest, tax and depreciation held out and added back)
are the same question asked three times. It defaults to **running the
clinic**, which is what every cost recorded before the column existed already
was — so no figure anywhere in the app moved when this shipped.

**What you have to supply, and where to get it.** Four things cannot be
derived, and they live on **Money → For your accountant → Your numbers**:

| What | Where to find it | What it decides |
| --- | --- | --- |
| What you invested (equipment, fit-out, laptops, a website build) | The invoice or receipt, or your accountant's fixed-asset register | Return on investment; depreciation and amortization, from the life in months you give each one |
| What it is worth now (optional, dated) | Your own judgement | The second return-on-investment formula |
| Advertising spend, per campaign per stretch of dates | Google Ads → Billing → Summary; Meta Ads Manager → Billing → Transactions; the invoice for anything offline | Return on ad spend |
| What you own and owe within the year (bank balance, GST due, a loan repayment) | Your bank statement and your accountant | Working capital and its ratio |

Interest and tax are the fifth and are **not** on that screen: they are
ordinary costs on Money → Your costs, filed under their own kind.

**Advertising revenue is traced, never estimated.** A campaign is traced by
giving it a **promo code** — every booking that claims the code is worth
exactly its net revenue, from the same lines the profit figures are built
from. A campaign with no code and no hand-entered figure produces **no**
return at all, and its spend is held out of the division rather than
reported as a failure nobody tagged. An ad that makes the phone ring can
carry a figure the owner enters, which is labelled as theirs everywhere it
appears. Spend is spread evenly across the campaign's own days, so any date
range gets the right share of it; an open-ended campaign runs to today rather
than to the end of the range in view.

**Working capital adds what this app already knows.** On top of the dated
snapshot the owner enters, and switchable off: what therapists are owed, cash
they are holding, refunds still to hand back, and — the line most often
missed — **sessions patients have paid for and not yet had**, valued at what
they actually paid rather than at the current list price. Money taken for
treatment not yet delivered is a liability, and a clinic reading its bank
balance as working capital counts it twice.

**A figure that cannot be worked out is never a zero.** Every card falls back
to a sentence naming the missing input and a link to the screen that takes
it: no investment recorded, no campaign traceable, a session that leaves
nothing towards the fixed costs, a range with no paid session to read a price
off. A zero is read as a measurement and acted on.

**Seven judgements are the owner's, on Your Numbers**: whether each of the
therapists' share, the partners' share and the payment fees counts as a cost
of delivering a session (all three on by default — flipping one moves the
gross-margin line and never the bottom line), whether the app's own balances
join the working-capital snapshot, an optional price and delivery cost per
session for modelling a break-even, and how a period is stretched to a year
for the run rate. All seven are `site_settings` columns read through
`readFinanceSettings()`.

**Filters.** Dates plus five quick ranges, chart step (fit to the range /
weekly / monthly), condition, therapist, patient, delivery mode (video or
home visit), how it was paid (online or cash at the door), and advertising
channel. Narrowing by condition, therapist or patient narrows **revenue and
delivery costs only** — rent is not attributable to a therapist — so while a
filter is on the profit card says in an amber line that its figures are not
that slice's profit.

Charts: revenue against costs per period, both margins over time (a gap in a
line is a period with no revenue, never a month at zero margin), advertising
spend against traced revenue, what is owned against what is owed, sessions
delivered against the break-even line, and net revenue per period. The profit
chain and the campaign table export to CSV and PDF like every other admin
table.

The visible screen is in the URL (`?section=&tab=`), written with the
History API rather than a router navigation - this page is one Server
Component making ~40 queries, so moving between two already-rendered screens
must not re-run them. A screen is therefore linkable, survives a reload, and
is restored after `router.refresh()`.

A link built by `adminScreenHref` may also carry `?view=` - a filter preset
the target screen applies on arrival, so tapping "Sessions with no therapist" on
Today opens All Sessions showing exactly those sessions rather than every
session on record. It applies once: the shell drops it from the URL at the
next tab change.

Plus per-person detail pages at `/admin/dashboard/patients/[id]`,
`/admin/dashboard/therapists/[id]`, and `/admin/dashboard/conditions/[id]`.
Those detail pages use a parallel `@modal` route with intercepting routes, so
clicking a person from the dashboard opens an overlay while a direct link
still renders the full page.

**Shared:** `/pending-approval`, `/account-suspended`, `/reset-password`.

**Short link:** `/screen` redirects to the patient's companion screen (`/patient/dashboard/session`) so it can be typed or scanned on a second device during a guided check.

**API:** `src/app/api/**` - mutations are POST route handlers grouped by
audience (`admin/`, `appointments/`, `patient/`, `therapist/`, `hospital/`,
`packages/`, `home-visit/`, `razorpay/`). Every route re-authenticates
server-side; admin routes go through `src/lib/supabase/requireAdmin.ts`.

## How the app works

**Signing out.** After a sign-out the public site shows a one-line banner
confirming it worked, then clears itself. How long it stays is admin-set at
**Settings → Sign-in & security** (`site_settings.farewell_banner_seconds`,
6 seconds by default, 0 to leave it up until dismissed) - on a shared
machine a banner that never goes away means the next person reads the last
person's goodbye.

**Booking.** The `/book` wizard picks a treatment category, language, date,
and time slot. The times it offers come from the online booking lead time -
12 hours by default, admin-editable at **Settings → Booking rules**
(`site_settings.online_booking_lead_time_hours`, with
`BOOKING_LEAD_TIME_HOURS` in `src/lib/bookingSlots.ts` as the fallback). The
wizard reads that setting rather than the constant, and so do the note under
*Preferred Date*, `AssignReferralForm` and `/api/admin/assign-referral`: until
they did, only `/api/appointments/create` honoured a widened window, so the
patient's own calendar offered a slot checkout then refused. A
patient books a *time*, not a therapist: the roster
(`therapist_availability_template`, `therapist_availability_override`,
`profiles.on_leave`) is what the admin assigns against afterwards, together
with the conflict check in `src/lib/checkTherapistConflict.ts`, and it
deliberately does not filter the patient's picker - see "Therapist roster
and availability" below. `/book` sells exactly one
consultation. It used to sell multi-session programmes too, via
`?package=<id>`; that is gone, and a link still carrying the parameter is
answered with an explanation rather than quietly selling a single session to
someone who came to buy six. `/book?therapist=<id>`
carries a specialist across from their profile dialog on `/team` ("Book with
Dr. X"): the id is resolved client-side against `public_therapist_profiles`
and lands in `appointments.preferred_therapist_id`, which preselects that
therapist in the admin's assign form and marks them "(requested)". It is a
request, not an assignment - the admin still assigns against real
availability, and the wizard says so. Because that view already hides
suspended, unapproved and team-hidden therapists, a stale or hand-typed link
resolves to nothing and the booking simply carries on with no request
attached.

**The patient chooses what they are buying before they choose when.** Both
public wizards asked for it from a native `<select>` of one line per option,
and asked late: `/book` on Step 2, after the date and the hour had been
picked while the header still read *"pricing shown once you pick a
concern"*, and `/book-home-visit` on Step 3, where the control was hidden
altogether when only one visit was sellable - so that patient reached the
payment screen never having seen what they had bought. On both it is now the
first block of Step 1, rendered by `ServicePicker`
(`src/components/booking/ServicePicker.tsx`): a trigger card opens one dialog
holding a grid of the same `CatalogCard` the rest of the site uses -
photograph, what it covers, price and session length - and *View details*
swaps that dialog to a full detail view with a way back, rather than stacking
a second dialog on the first. Only what `isDirectlyPurchasable` allows
appears, so a multi-session programme still reaches a patient through a
therapist's recommendation alone; with exactly one option there is no picker
at all and the visit is simply stated as chosen. `Continue` is offered once a
service is chosen, the same way Step 1 has always waited for a date, an hour
and a language, and Steps 2 and 3 carry the choice as one read-only line with
a **Change** link. Nothing server-side moved: `/api/appointments/create`
still receives a category id and re-derives everything else.

Only a patient account can book. One auth user carries exactly one role
(`profiles.id` *is* the auth user's id, and `role` is a single column), so a
therapist, hospital or admin session can never be the patient a booking is
for. Both wizards show `WrongAccountForBooking` instead of the form, pointing
each role at what is actually theirs - a hospital refers (`Refer a Patient`,
or shares its referral code), an admin books on a patient's behalf from
**Sessions → New Booking**, and anyone who wants therapy themselves signs out
and books with a separate patient account. This is enforced server-side too:
`isPatientProfile()` in the purchase routes and again in
`/api/appointments/create`, which is where the wizard's booking row is
written.

**What patient Home says.** Each thing once, most urgent first: a call to
join, a session waiting for payment, the next session, a pay-later total,
the get-ready list, an unfinished health profile, then booking. The first
block that asks for something is marked **Your next step**. After a pay-later "I've paid", the total shows
*Checking the ₹X you told us about - usually within 1 working day* until the
clinic confirms. On a hospital referral whose registration link is out, the
partner's card says how long ago it was sent; after 3 days unused it joins
the admin's To-do list as **Referral links nobody has used**, beside the Copy link
button that sends it again.

**Changing a booking.** A patient moves a video session themselves, once,
up to 24 hours before (`/api/appointments/reschedule`; the cut-off is
Settings -> Booking rules). While that move is still open, *Cancel Session*
asks "Move it instead?" first, because a move keeps the booking and
the payment. A home visit is moved by the clinic, so its card offers **Ask
for a new time** instead: the patient picks up to three times and a note
(`/api/appointments/home-visit-time-request`), the visit keeps its time, and
the admin sees it under Needs you -> *Home visits asking for a new time*.
Moving the visit clears the request; if none of the times can work, the
admin replies from the session drawer
(`/api/admin/home-visit-time-request/reply`) and the patient reads the reply
on the card. Detail: `docs/rules/booking.md`, `docs/rules/home-visit.md`.

**Payments.** The wizard's review step posts to `/api/appointments/create`,
which writes the pre-payment appointment row server-side - concern,
duration, lead time and therapist preference all re-derived from the
patient's session and the category row, never taken from the browser (the
browser has no insert access to `appointments` at all). Then Razorpay
checkout: `/api/razorpay/create-order` creates the
order, the browser opens the widget, and `/api/razorpay/verify` verifies the
signature server-side before the appointment is confirmed. Failures are
recorded in `payment_failure_log`. A booking left unpaid is finished later
in the same Step 3 (`/book?resume=<id>`, read through
`/api/appointments/resume`), where a promo code can be applied again.

A browser callback is not the only way a payment is confirmed.
`/api/razorpay/webhook` receives Razorpay's own server-to-server
notification, verifies the HMAC over the **raw** request body with
`RAZORPAY_WEBHOOK_SECRET`, and applies the capture. `payment.captured` is
the only event that applies anything: an authorization is a hold Razorpay
voids if it is never captured, so `payment.authorized` is recorded for the
trail and does nothing else. Whichever arrives first
- the patient's browser or the webhook - does the work; the second changes
nothing. That is what covers the patient who pays and closes the tab, or
whose phone loses signal on the way back from their UPI app: before this
existed, that left a paid Razorpay order sitting against an unpaid booking,
recoverable only if they returned and pressed Pay again.

**Refunds reach the app the same way.** Subscribe the same webhook to
`refund.created`, `refund.processed` and `refund.failed` (Razorpay
Dashboard -> Account & Settings -> Webhooks -> edit the webhook -> tick the
three refund events -> Save). Every refund Razorpay reports is then kept in
`razorpay_refunds` and listed on **Money -> Payments & refunds -> Refunds** with where it is
(Started, On its way, Refunded, Failed) and who started it:

- A refund made **on the Razorpay website** against one session's payment
  is recorded on that session once Razorpay says it is processed: the
  session reads Refunded, the patient's receipt and Transactions show it,
  and the money figures stop counting it. The session itself is not
  cancelled -- that stays the clinic's call.
- A refund the **app** started that the bank later fails turns the
  session's refund to Failed, which every screen shows as work for a person.
- A refund against a **programme**, or a payment the app has no booking
  for, waits on Money -> Payments & refunds -> Refunds under "Need a look" (and badges the
  screen) until an admin marks it dealt with. Each one says what to do in
  numbered steps and links to the session or patient it belongs to.

To find who paid, paste a Razorpay payment ID (`pay_...`) or order ID into
the admin's top search: it shows the patient, amount, status and date, and
opens Money -> Payments & refunds -> Payments filtered to that payment. Every receipt, the
patient's own Payments screen, the session drawer and the patient's admin
page show the payment ID with a copy button.

Both paths go through one database function, `record_payment_capture`,
which takes a real row lock and either applies the capture or reports it as
already captured. Duplicate webhooks, Razorpay's at-least-once retries, a
delayed webhook racing the browser, and a double-clicked Pay button are all
the same case to it. It never revives a cancelled booking - money arriving
for something already called off is recorded for reconciliation, not used
to resurrect the session.

Session credits are an append-only ledger rather than a counter.
**`session_entitlements`** is what a patient bought - including a
`package_snapshot` of the catalog row as it stood at purchase, which is what
makes a purchase immutable when an admin later re-prices the package - and
**`session_credit_ledger`** is every movement of it: the grant, each booking
that reserved a credit, each session that consumed one, each cancellation
that released one, refunds, expiries and admin adjustments. The counts on
the entitlement are a cache the ledger maintains, and the CHECK constraint
on that cache is what rejects a movement that would overdraw.

Every movement goes through a database function holding a real row lock
(`select … for update`), so two simultaneous bookings against one remaining
credit cannot both succeed. Each is idempotent on a key derived from the
appointment or payment that caused it, so a retried request moves the
balance once. `verify_entitlement_balances()` reports where the cache, the
ledger and the older `sessions_used` counter disagree; it is shown on
**Settings → System Health** under **Session and money records**, alongside
captured payments nothing is attached to and delivered sessions with no
payment, package or cash behind them.
Nothing there is repaired automatically - each finding is either a data
problem or someone working outside the normal flow, and both want a person.

### Notifications and the notebook

Two things sit on every patient, therapist and hospital dashboard, whatever
screen the person is on.

**Notifications (the bell).** An admin sends one on **Settings → How the
clinic runs → Notifications**: a title, **who gets it** -- whole groups
(tick Patients, Therapists, Hospitals) or **specific people**, found by name
or ID (needs People access as well) -- **how it arrives** (*Pop-up, then the
bell*, or *The bell only*), formatted text -- the same editor as a
therapist's bio, plus **tables** -- an optional pop-up picture (4 : 3), an
optional button with a destination per dashboard (a real screen of that
dashboard, or an https link), whether people can dismiss it (untick to
**pin** it), and how long it stays: 24 hours, 3 days, 7 days, a number of
hours or days, or until a date and time; it can start now or be scheduled.
Tick *Also show as a banner on Home* to add a wide banner picture (6 : 1) on
the dashboard's home. A live preview shows the bell row, the banner and the
real pop-up before anything is sent, and each row in the list shows how
many people saw the pop-up, read it and dismissed it.

On the dashboard the bell sits in the phone's top bar, and beside Refresh on
wider screens, with an orange count of what is unread. It opens a list:
who it was for ("Only you", "Everyone", "All patients"), when, the title,
two lines of the message, its button or *Read more*, and a dismiss cross --
or a lock for a pinned one. *Mark all read* clears the count. A pop-up opens
once by itself on the first screen the person opens and, closed, waits under
the bell. Banners on Home share one slot and slide (swipe, dots, arrows, a
pause button); an admin orders them with the arrows in the list. Everything
leaves by itself when its time ends, or at once with **End now**; an ended
one can be reused with **Use again**. Rules: `src/lib/announcements.ts`;
tables `announcements`, `announcement_receipts`, `announcement_recipients`;
routes `/api/admin/announcements` (+ `/end`, `/delete`, `/reorder`,
`/upload-image`, `/people`) and `/api/announcements/receipt`.

**The notebook.** A small notebook floats at the bottom right of each
dashboard. Tapping it opens it like a real diary -- the cover turns, or
lifts on its rings on a phone -- onto dated pages the person writes on with
the same formatting, tables included. It saves by itself, pages turn with
the arrows, **All pages** lists them with their first words, and a page can
be deleted. It is private: only its owner reads it, there is no admin
screen for it, and an admin signed in as the person is not shown it. It is
not part of the clinical record (the patient diary is a different thing).
Rules: `src/lib/notebook.ts`; table `notebook_pages`; route `/api/notebook`.

### System Health

**Settings → System Health** is the app reporting on itself: nothing there is
a setting. It answers **eleven** questions, and every one of them answers in
the same shape, so the screen can be read without learning eleven layouts:

| Check | Asks |
| --- | --- |
| **Payment confirmations** | Can a patient who pays and closes the tab still be confirmed? (`RAZORPAY_WEBHOOK_SECRET`) |
| **Google Connection** | Is the Google account this app books calendars with still signed in? |
| **Session Links** | Does every confirmed session have its calendar event and video link? |
| **Waiting Room** | Do patients and therapists walk into their sessions, or knock? |
| **Session and money records** | Do the programme balances, the payments and the delivered sessions all add up? |
| **Public doors** | Can this server tell one visitor from another, so its public limits mean anything? |
| **Pay Later** | What do trusted patients owe, how long has it been owed, and did any delivered session never get closed? |
| **Partner attribution** | Does every referred patient's account name the partner who sent them? |
| **Settlement record** | Does what each delivered session was recorded as worth still agree with what the Money screens work out? |
| **Refunds** | Did every refund we sent to Razorpay come back with an answer we wrote down? |
| **Patient files** | Does every uploaded scan have a record, and every record its file? |

A verdict strip at the top says how many checks need a person, with a chip
per failing check that jumps straight to it - so "is anything wrong?" is
answered before any card is read, and the sidebar badge is that same number
of **checks** rather than a row count. Each card carries a status **word** as
well as a colour (`Healthy`, `Needs a look`, `Needs you now`, `Not set up`,
`Not checked`), a one-line headline in plain words, and - whenever it is not
healthy - numbered steps the owner can follow themselves. The **i** button on
a card expands what that check watches and one example of what goes wrong
without it, so the explanation is there the first time somebody opens the
screen and costs nothing every time after.

`Not set up` and `Not checked` are deliberately **not** faults: an owner who
has not wired Google up has not got a problem, and colouring that red is how
red stops meaning anything. What each check says, and what fixes it, lives in
`src/lib/systemHealth.ts` (unit-tested) rather than in the screen.

A row that names a problem also names the record: a session that failed to
get its video link reads Google's error in plain words with what to do next
(`src/lib/googleErrorWords.ts`), the raw reply tucked under **Details**; a
programme balance that disagrees reads as the patient's programme and links
to the patient. Email and WhatsApp logs do the same for a failed message,
and a WhatsApp row shows the message's name rather than its template key.

Three things carry it off the screen:

- **A red check appears on Today.** Anything `Needs you now` puts one red
  line at the top of the admin's Today screen, linking straight here. The two
  worst failures are silent by nature - a missing webhook secret and a dead
  Google token both look like a normal day from every other screen - and
  nobody opens System Health until they already suspect trouble. Amber
  deliberately does not: a banner that is usually there is a banner nobody
  reads.
- **Each card says when it was checked.** Every check but Google is worked
  out fresh on each render; the Google probe is one outbound call cached for
  ten minutes on success and one minute on failure, so it prints its own age.
  Without it, an owner who has just re-run the token script cannot tell a
  screen that disagrees with them from one that has not looked again.
- **Copy for my developer.** Every unhealthy card offers one button that
  copies the check, its status, the headline and the numbered steps as plain
  text. The fixes name environment variables and scripts, and the owner
  reading them is often not the person who can run them.

The fix buttons (Retry a session's calendar event, Open the door on a
meeting) render only for a scope that may call them - both routes are
`requireAdminScope("settings")`, and a button that 403s explains nothing.

### What a therapist is a specialist in

Every therapist carries a **specialisation** - one of eight the clinic
recognises (Orthopaedic, Neurological, Paediatric, Sports, Geriatric,
Cardiopulmonary, Women's health, General physiotherapy), defined once in
`src/lib/therapistSpecialties.ts`.

It is asked for in the two places an account is made: the public
application form at `/therapist/login` → **Apply to Join** (required, and
carried onto the profile row by the signup trigger) and **Settings → User
access → Add somebody** when an admin hires somebody offline
(optional - they can set it themselves). A therapist changes theirs on
their own Edit Profile screen, where it goes through the ordinary admin
review that `credentials` and `years_experience` already did.

`profiles.specialization` is unchanged - still text, and deliberately not
constrained to the list. What is stored is the canonical **label**
("Orthopaedic", never a code), so every screen that already printed the
column raw still reads correctly, and free text written before the list
existed still shows exactly as its author wrote it.

It is shown wherever a therapist is: as a chip on `/team` and in the
booking wizard's requested-therapist card, on the admin's therapist
directory, detail page and roster, in **Today → Approvals** (who this
applicant is for is half of the credentials check), and as part of the name
in every picker that assigns one. **People → Therapists** carries a
**filter by specialisation**, built from the people on screen with a count
per option, plus *Something else* for free text and *Not set* for nobody
having said. A therapist who has not said shows no chip at all.

**The bio and the admin's display content are formatted text.** A therapist
writes their bio (Edit Profile → What patients see → Bio) and an admin writes the
display content on the therapist's page in the same Docs-style editor
(`RichTextEditor`, built on Tiptap): headings, bold, italic, underline,
strikethrough, bulleted and numbered lists, quotes, links, alignment, undo and
redo. Fonts and colours stay the site's own. Saved, each shows read-only in grey
exactly as `/team` will show it, with an **Edit** button; Cancel with unsaved
changes asks first. Both are stored as the editor's JSON in the existing text
columns, sanitised against an allow-list (`src/lib/richText.ts`) by the route
that writes them (`/api/therapist/update-bio`,
`/api/admin/update-therapist-display-content`) and again when rendered, and
rendered as React elements, never HTML. Older plain-text values still read,
with their paragraphs and line breaks kept. **A bio waits for the clinic's
approval** before it reaches `/team`: saving files it as a profile change
request (Today → Approvals shows its text), Edit Profile marks it "Waiting for
the clinic's approval", and approving it revalidates `/team`. The admin's
display content saves straight away.

**Years of experience is asked beside it, at both of those doors.**
`profiles.years_experience` has existed since the first therapist shipped and
nothing ever wrote it, so the second figure a patient judges a clinician by was
never collected. It is a whole number of years, 0 to 60, required on the public
application and optional on the admin's create-account form.
`src/lib/therapistExperience.ts` holds the judgement, and it answers three
things rather than two: a number, "not given", and "given and unusable" - which
is what somebody typing a *year* (`2024`) produces, and is not the same fact as
leaving it blank. The signup trigger clamps it server-side, because nothing
carried in signup metadata is trusted.

### Therapist roster and availability

A therapist's availability is three separate things, and the screens say so.

- **The weekly schedule** - what they normally work. Working periods per
  weekday, in the therapist's own local time (`profiles.timezone`).
- **Exceptions** - dates that differ from it. Unavailable all day, or
  available for set hours only.
- **Time off** - a therapist off the roster entirely, whatever the schedule
  says (`profiles.on_leave`, with optional dates and a reason beside it).

Two screens, one editor: the therapist edits their own week at
`/therapist/dashboard/availability`, and an admin edits anyone's at
**Sessions → Roster**. Both render `WeeklyScheduleEditor`, so the rules
about what a valid week looks like cannot differ by who is looking. The
roster opens on a *list of therapists* - name, timezone, week summary,
today's hours, upcoming exceptions, next working period - not on a calendar
date and an eighteen-column grid of hourly cells, which was the storage
model drawn on screen.

Nobody clicks an hour. The editor works in ranges ("Monday 9 AM – 1 PM and
2 PM – 6 PM") with per-day presets (Morning 6 AM – 3 PM, Afternoon 3 PM – 12 AM, Full day
6 AM – 12 AM; the two shifts add up to Full day with no gap), copy-to-days and apply-to-weekdays;
`src/lib/availabilityRanges.ts` converts between those ranges and the hour
rows the tables have always stored, in both directions. The storage model is
unchanged, so every existing schedule reads back as exactly the same hours -
including exceptions written one cell at a time by the old screen.

**The schedule opens read-only, with an Edit button.** Every day row used to
render live dropdowns and a Working/Off switch the moment the screen opened, so
reading somebody's hours and changing them were the same act. The read view is
the same week summary the roster list shows; Edit reveals the pickers, and
saving closes it again. Exceptions and Time off already asked for an explicit
**Add**, so they are unchanged.

**And the roster reads both ways round.** A Therapists / Day toggle, not a
second screen. **Day view** takes one date and shows every therapist against it:
who is working, who is on leave, who is simply not rostered that day, and for
each of the working ones an hour strip marking every hour free or booked - a
booked hour naming the patient and the session code. It answers "who is free on
Thursday afternoon", which the list view could not answer at all: an admin on the
phone opened each therapist in turn and held the answer in their head. It is
read-only, like the rest of the roster - a free hour there means "nobody has it
and she works then", never "sell it".

Dates on these screens - an exception's date, a leave range - are picked from the
clinic's own calendar rather than the browser's, like every other date in the
app - see "Dates, and why none of them is the browser's" above.

**What the roster does and does not decide.** It is the clinic's planning
record: who can be offered, and when. It is what an admin assigns against,
alongside `checkTherapistConflict`. It does **not** filter the patient's
booking picker, which is driven by the lead-time rule alone - wiring the two
together would change who is bookable on a deploy rather than on somebody's
decision, and `e2e/therapist-roster.spec.ts` (R-B02) is the guard on that.

**Availability and appointments are separate systems, and bookings win.**
Nothing on these screens ever touches an appointment. Removing hours a
session is already booked into shows who is affected, by name and time, and
says plainly that saving will not cancel them; the session stays exactly as
booked. Time off never clears the weekly schedule - coming back restores
nothing, because nothing was removed.

**Concurrency.** A weekly save is one database function
(`save_therapist_weekly_schedule`) holding a row lock on
`therapist_schedule_state`, with compare-and-swap on the version the editor
loaded. A save carrying a stale version whose hours differ from what is
stored is refused with 409 and the editor offers to reload; a double-clicked
Save - two identical requests carrying the same stale version - lands as one
change rather than an error. A therapist who has never been saved has no
`therapist_schedule_state` row and therefore no version to compare against, so
the editor asks for no compare-and-swap at all. That case used to send `0` while
the database creates the row at `1`, which meant the **first** save for every
therapist was refused as somebody else's edit. Date exceptions replace a whole day inside
`set_therapist_date_exception`, so two admins answering the same date end
with one coherent day rather than half of each.

**Tested at four layers**, described in `e2e/ROSTER-TEST-PLAN.md`: the range
maths in Vitest, the write functions against a scratch Postgres
(`scripts/roster-sql-checks.sql`), authorization/concurrency/booking
regression in `e2e/therapist-roster.spec.ts`, and accessibility and
save-spam in the browser.

**Routes.** `/api/therapist/save-availability` (own week),
`/api/admin/save-therapist-availability` (any therapist,
`requireAdminScope("sessions")`), `/api/admin/set-availability-exception`
(one date: unavailable / custom hours / clear, `sessions`),
`/api/therapist/set-availability-exception` (the same, for the therapist's own
schedule only, today onwards),
`/api/admin/set-therapist-on-leave` (`people`) and
`/api/therapist/set-on-leave` (own), and `/api/admin/roster-day` (day view,
`sessions`, read-only). Every admin one writes an
`admin_activity_log` row naming the therapist and what changed. A therapist
adds and removes their own date exceptions from their availability screen,
the way they set their weekly hours and leave; both routes share
`src/lib/dateException.ts` and the same locked database function. A weekly
save that carries no version is a first-save claim, and is refused once the
therapist has a schedule (see `docs/rules/roster.md`, rule 3).

### Care plans

A therapist recommends treatment **after** seeing a patient, from the same
dialog they write the session note in. They answer two questions - which
condition, and how many sessions - and those two pick exactly one programme
the admin has marked recommendable. Then four clinical fields: whether
hands-on treatment is needed, how often per week, why this for this patient,
and anything the patient should do or know. Session count, price, validity
and duration all come with the programme: there is no price field, no
session-count field and no discount field on a recommendation, so a
therapist cannot set their own terms.

A recommendation needs a **completed session that therapist ran**, and is
versioned rather than edited - `care_plan_versions` is append-only by
trigger, and only `is_current` and a first `expires_at` may move. Revising a
recommendation adds a version; the old one stays readable with what changed
shown beside it.

**The clinic approves it before the patient sees it.** A submission lands in
Programmes → Recommendations with the patient shown nothing at all - the plan
is absent from their dashboard and `/api/care-plan/create-order` refuses it,
so hiding it is not the only thing standing in the way. An admin can:

- **Approve** it, which publishes it and starts the patient's answering
  window from that moment rather than from when the therapist typed it.
- **Turn it down** with a reason, which closes the thread and reaches the
  therapist as something needing them, so they can write a fresh one.
- **Approve it with changes**, which does *not* edit the therapist's
  version. It writes a new one on the same thread, still attributed to the
  clinician with the admin recorded as having entered it, leaving the
  original in the history beside it.

A reason of at least ten characters is required for the two decisions that
take something away from somebody - a rejection the therapist has to act on,
and an approval whose numbers are not the ones they wrote. Saying plain yes
is one tap: approving is the outcome the queue exists to reach, and a
sentence meaning "fine" typed twenty times a day is a reason column nobody
reads. All three are recorded in append-only `care_plan_reviews`.

Approving also **re-checks the live catalogue first**. If the package has
been re-priced, deactivated or taken off the recommendable list since the
therapist wrote the plan, the approval is refused with a sentence naming the
drift - otherwise the patient would discover the clinic's stale data by
having their payment refused at the last step of checkout. Turning one down
is deliberately not checked, so a thread whose package has gone can still be
closed.

The queue is ordered **oldest first** and each card says how long it has been
waiting rather than the date it arrived, plus how many sessions that patient
already has unused - the commonest reason to turn a recommendation down, and
one an admin previously had to leave the queue to find out. The switch is **Settings → Programme & visit rules →
When a therapist recommends a course → I approve it before the patient sees it**, on by default; with
it off a submission publishes on save, as it did before. An admin writing a
recommendation on a therapist's behalf publishes directly - they are the
approver, so their own queue would decide nothing.

**Fast-tracking.** A second switch under it, **Publish the ones that need no
decision** (off by default), lets a recommendation skip the queue when a
person would have nothing to decide: the programme is unchanged on the price
list and the patient has no sessions or visits left unused. It is recorded as
an automatic approval on the plan's review history, with the rule as the
reason; anything the rule cannot confirm still waits for an admin. The
therapist's confirmation says whether the recommendation went to the patient
or to the clinic.

Once a patient has **bought** a plan, that thread is closed. A later
recommendation opens a new one marked as superseding it, because editing a
purchased plan would change the description of something already paid for.
At most one recommendation is live at a time, so a patient is never looking
at two competing proposals.

A patient answers on **Patient Dashboard → Suggested Sessions**, a screen
that appears in the sidebar only once something is actually waiting on them.
It holds two things that are deliberately not merged: a **recommendation**
is a programme to buy, and a **proposed time** is a slot on a programme they
already own. One costs money and the other does not, so they are separate
sections with separate wording. (Proposed times used to render on Overview
alone, which meant a therapist's proposal was invisible from every other
screen and had no history.)

Accepting opens Razorpay. The request body carries one thing - which
recommendation is being accepted - and the price, session count and validity
are all re-derived server-side from the catalog row the version names, so
there is nothing in the payload worth tampering with. If the package has
been re-priced or re-sized since the therapist wrote the plan, checkout
refuses rather than quietly charging a different amount, and the
recommendation goes back to the clinician to confirm. A unique index on
`care_plan_version_id` means a double-tapped Accept buys the plan once.

The purchase is an ordinary package-purchase row with the version linked, so
every existing mechanism - entitlements, booking, the therapist lock,
expiry, refunds, the ledger mirror - keeps working unchanged. On capture the
patient receives exactly the recommended number of sessions, locked to the
therapist who recommended them, and the plan is marked accepted, which
closes the thread.

**Then they book them, and the app carries them there.** What a patient buys
is appointments; a balance of credits is an accounting fact about that
purchase, not the thing itself. So payment lands on a confirmation - what
arrived, what they own - followed by one next step, and the scheduler opens
with the whole run **already proposed**: spaced at the frequency the
clinician recommended, inside the programme's minimum gap and weekly cap,
clear of the 12-hour lead time, and stopping at the purchase's validity
rather than proposing sessions that would be lost
(`src/lib/sessionRhythm.ts`). The patient adjusts rather than composes.

It is only ever a proposal. Every slot still goes through
`/api/appointments/book-package-sessions`, which re-checks the lead time,
the gap, the weekly cap, the expiry and the therapist's diary server-side,
and reports exactly which slots made it in. A slot that clashed can be
re-picked from the same dialog. Anything still unbooked stays a "needs you"
item on the patient's dashboard until the balance is spent - the one thing
a patient can buy and then receive nothing for.

"I'll do it later" is a real option throughout; nothing is time-pressured
beyond the programme's own validity.

Declining is a real answer with an optional note, and it closes the thread
too so the therapist can recommend something else. A therapist can withdraw
a recommendation they got wrong, but never one already paid for - that is a
refund, and an admin's job.

The same records render on the therapist's patient chart and on the
patient's own Health Profile - one authoritative history with two readers,
in each one's own voice. The patient's copy drops any thread still waiting
on the clinic or turned down by it; the clinician's shows both, because a
recommendation of theirs sitting in a queue is exactly what they need to
see. `care_plan_requires_approval`, `care_plan_default_expiry_days` and
`care_plan_max_frequency_per_week` are all editable on Settings →
Programme & visit rules.

Which of the two the app believes is an admin switch - **Settings →
Rarely used → Advanced**, off by
default. While it is off,
every balance comes from the older `sessions_used` / `visits_used` counters
and the ledger is written beside them as a shadow, so the two can be
reconciled before anything depends on the ledger. Turned on, the balance
shown and offered comes from the ledger instead. Both keep being written
either way, so the switch is reversible in a second rather than needing a
release.

Turning it on is also a correctness fix, not only an architecture change: a
refund never decremented the old counters - it cancels the remaining
appointments in place - so a refunded package still reads as having sessions
pending. The ledger voids what was unspent, keeps what was actually
delivered, and reads zero. Completing a session now also
emits the `session_completed` / `visit_completed` purchase events, which had
been declared since packages were built and never written - a programme's
timeline used to show sessions being scheduled and then simply stopping.

An admin can put that right without touching the database:
`/api/admin/grant-session-credits` adds sessions (service recovery,
goodwill, or cash genuinely paid offline - only the last counts as revenue),
`/api/admin/reverse-session-credit` returns a credit spent on a session that
did not really happen, and `/api/admin/revive-entitlement` reopens a lapsed
package and restores the credits its expiry voided. All three require a
stated reason, write a ledger row and an audit row, and are scoped to Money.
An admin can change any balance; nobody can change history.

Every capture also lands in **`payments`**, one row per Razorpay order
whatever it bought, with unique indexes on `razorpay_order_id` and
`razorpay_payment_id`. Those two indexes are what make a duplicate credit
impossible rather than merely unlikely; before them nothing in the database
stopped one payment id being recorded against two rows. The per-table
payment columns on `appointments` and the two purchase tables are unchanged
and still authoritative for "is this thing paid for" - `payments` sits
alongside as the record of money. Every webhook Razorpay sends is stored in
`payment_webhook_events`, deduplicated on its event id, which is what makes
"process each event once" a database guarantee rather than something the
route has to remember. Session packages are bought the same way
through the recommendation the therapist wrote: **Accept & pay** opens a
Review & pay page (`/patient/dashboard/suggested/checkout`, quoted by
`/api/care-plan/quote`) with the address for a home visit, a promo code and
the total, then `/api/care-plan/create-order` and `/api/care-plan/verify`; later sessions on
it are redeemed with `/api/appointments/book-with-package` and
`src/lib/bookPackageSession.ts`. The standard
session fee lives in `src/lib/pricing.ts`. The online full-refund
cancellation window is 24 hours by default and admin-editable at **Settings
→ Booking rules** (`site_settings.online_cancellation_refund_hours`, with
`CANCELLATION_FULL_REFUND_HOURS` as the fallback). Cancellations inside the
window get no refund; outside it, a Razorpay refund is issued and stamped on
the appointment. The booking wizard's Step 3 states the **deadline** this
produces for the slot just chosen ("Free cancellation until 24 Sept 2026,
9:00 am") rather than restating the rule, and where the slot is already
nearer than the window - which every booking between the 12-hour lead time
and this 24-hour window is - it says so there, while the patient can still
choose a different slot. `src/lib/cancellationWindow.ts` is that judgement,
and a booking that costs nothing (a discount reaching zero, or a patient on
pay-later terms) gets its own sentence instead, since a refund window is not
a fact about a session nobody paid for. That automatic rule can only say "all" or "nothing", so an
admin can additionally return any amount on a paid session from its own
record (`/api/admin/refund-session-partial`) - it requires a stated reason,
caps at what is still refundable, sets `refund_is_manual`, and is recorded
in the activity log.

**A refund is shown wherever a payment is.** Money coming in had a chip on
every session row and money going back out had none, so an admin who
refunded a session watched the row go on looking exactly as it had.
`src/lib/refundState.ts` is the one reading of those columns - four states
(`processed`, `manual_pending`, `failed`, `not_eligible`, plus "no refund
here", which renders nothing), each with the wording and the colour it gets
everywhere - and `RefundChip` draws it beside the payment chip on the
patient's profile, on **Sessions → All Sessions** and in that screen's CSV
and PDF exports. The session drawer adds a panel giving when, the reason and
the gateway reference. `appointments.refunded_at` and `refunded_by` are
stamped by all three writers (`cancelAppointment`, the partial refund route,
and marking a cash refund handed back); they are deliberately **not**
backfilled, so a refund issued before the columns existed shows its state
and a dash for the date rather than a date nobody recorded. The chip follows
`canSeeMoney`, the same gate the amount paid already has.

**The patient is told too, in their own words.** `describeRefundForPatient()`
is the same four states read for the person whose money moved rather than
for the clinic: `manual_pending` is a queue item to an admin and a promise to
a patient (`₹500 coming back to you`), `failed` is a broken row to an admin
and "our team is sending it by hand" to somebody who is out of pocket, and `not_eligible`
says nothing at all - the cancelled session card already explains the window
it came from, and repeating it as a refund line announces a refund to
somebody who is not getting one. It appears on the session card (with the
date and the clinic's stated reason), on every row of **Payments** and in
that receipt's detail, and a failed refund is a pinned `needsYou` item on the
patient's feed, since it is the one refund state nothing in the clinic's own
screens will move. A **partial** refund on a session that went ahead and was
completed appeared on none of these before: the receipt's `stage` has no
honest value for it, so the refund is its own field beside the stage rather
than folded into it.

**A refund the clinic still owes is counted.** Money's alerts strip and the
admin Today inbox carry two refund rows: *Refunds to hand back*
(`manual_pending`, counted over the appointments read, which is **every**
session including the home visits - it was the home-visit query alone, so a
session refunded by hand was invisible, and adding the two together counted
every cash visit twice because they are the same table) and
*Refunds that need you*, which nothing was watching before. A failed refund
links to **Sessions → All Sessions** with a `refund_failed` preset, because
that is where it is fixed. It is counted for a desk that holds Money, whose
routes send every refund, so Finance is told about it; Operations, who cannot
send one, is not. A home visit bought on its own has *Send the refund again*
in the session itself. That
screen's payment filter also gained `refund_pending` and `refund_failed`, and
its existing **Refunded** option now works: `payment_status` is CHECKed to
`unpaid`/`paid`/`failed` and can never hold `refunded`, so it had been
returning an empty table. That screen's export follows `canSeeMoney` as well
- the amount and the refund never render in the table on screen, so a desk
that cannot read them there no longer downloads them either.

**Every refund states why.** `refund_reason` used to be written only by the
partial-refund route, so the commonest refund in the app - a cancellation
outside the window - arrived with a blank reason on both the patient's
Payments screen and the admin's drawer. `cancelAppointmentAndRefund` now
records one on all four outcomes: the cancellation's own reason where one was
given, otherwise a sentence naming the rule that produced the outcome. A
forfeiture always takes the rule's sentence rather than the cancellation's -
that line answers "why this money moved" and no money moved - and it names
the window that actually applied, so the patient card's no-refund hover reads
it instead of printing the online constant at somebody whose home visit has
its own window.

## Discounts

Four, and deliberately no more.

**The first session offer** is how a stranger is bought through the door.
Configured at **Settings → Offers & Discounts** - off by default, either a set
price ("first session ₹499") or a percentage off - and it applies to a video
consultation only. Eligibility is decided by the server asking *has this
patient ever committed to paying for a session* - one that was paid for, or
one still standing on pay-later terms - so it cannot be claimed twice, cannot
be asked for, and cannot be sent from a browser. A patient is only new once,
including a patient the clinic lets pay afterwards. A session they cancelled
was never delivered and leaves them new.
Programmes and home visits are never discounted by it: a programme comes
from a therapist's recommendation, and a visit's travel fee is money that
goes straight to the therapist.

**A goodwill adjustment** is one admin taking an amount off one session for
one patient - a session cut short, a therapist who ran late, real hardship.
It lives on the session's own drawer under Money scope, needs a reason of at
least ten characters, and writes an audit row. It works only **before**
payment: taking money off something already paid for is a refund, and
refunds have their own screen.

**A promo code** is a campaign a patient can claim by typing its name at
checkout. Set one up on **Prices & areas → Offers & codes**, beside the figure it produces: a
code, an amount or a percentage off, an optional window, a total cap, a
per-patient cap, a minimum spend, and an optional "first session only". The
whole feature is off until you switch it on there - a code field with no
campaign behind it teaches every patient that there is a discount they are
missing.

What the browser sends is the **code**, never an amount: every figure comes
from the row you created. The cap is enforced by the database under a row
lock, so "100 uses" means 100 even when forty people are at checkout at
once, and a code claimed on a checkout that is then abandoned frees up again
after half an hour. If a code cannot be applied at the moment of payment,
checkout refuses and says why rather than quietly charging full price. A
code that has been used is never deleted, only paused, so the bookings that
used it keep their record.

A code applies to a **programme a therapist recommended** only when its
**Valid on recommended programmes** box is ticked - off by default, so a
campaign written for single sessions never quietly discounts a whole course
of treatment. It then comes off the programme's price (never travel) on the
Review & pay page, and Razorpay opens at the discounted total. One cap covers
sessions and programmes together. A code that would make a whole programme
free is refused; the patient pays the full price or asks the clinic.

**When a discount covers the whole session**, the booking is confirmed
without a payment. The payment step shows the session fee, the discount and
the total; if the total is nothing, the button reads **Confirm booking -
free** and no card, UPI or gateway screen appears at all. The clinic still
sees a real session, and the books still record what it would have cost and
which rule gave it away - a free session is a session. A goodwill adjustment
is the one thing that cannot reach zero: an amount at or above the session
price is treated as a typo and refused.

**A patient invite** is one patient telling another. Every patient's
dashboard shows a code to share; their friend gets something off their first
session, and they get something off their next one - once that friend has
actually had and paid for a session, never on a signup. Set both amounts and
a ceiling on how many rewards one patient may earn at **Settings → Offers &
Discounts**; it is off by default. A code cannot be used by its owner, cannot be
used twice, and cannot be used by somebody who has already had a session
here - you are new exactly once, and a session you have yet to settle counts
just as a paid one does. An amount already promised is honoured
even if you change the figures or switch the feature off later.

This is **not** the same thing as a hospital referral, which is a partner
sending a patient under a commercial agreement and has its own screens and
its own revenue share.

They never stack, and where more than one would apply the patient pays the
lowest. Travel is never discounted. A discounted booking records all four
facts - what it would have cost, what came off, which rule did it and why -
so the books can tell "we sold this cheap" from "we discounted it".

**What discounting cost** appears on **Prices & areas → Offers & codes**, split by rule. It is
stated, never deducted from profit: a discount means less was collected, so
it is already inside gross revenue as a smaller number, and subtracting it
again would understate profit by exactly the amount given away.

Bundle pricing is separate and already existed - a package priced below its
per-session rate, with `therapist_rate_basis` deciding whether the clinic or
the therapist absorbs it.

**Session packages.** A package is a programme, not just a discount: bundle
price, an optional struck-through compare-at price (derived from the
category's per-session price when left blank), promises, validity, and
per-programme rules (minimum gap between sessions, max sessions/week, max
purchases/patient). There is no editor for them any more: a therapist's
recommendation is priced per session from the condition, so Catalog ->
Packages was removed and the old rows are kept only for the purchases and
recommendations that point at them.

**They are not advertised anywhere public.** A course of treatment is a
clinical recommendation, so `/` and `/conditions` carry no programme
catalogue at all: they show treatment categories with their consultation
price, and a programme's detail dialog no longer lists the courses it leads
to. Programme cards go to `/book?category=<slug>`. `/home-visit` lists every
condition as **one** home visit at its home-visit price, booked directly
(`/book-home-visit?category=<slug>`), because that visit is the home-visit
consultation and the only way in for a patient who needs to be seen at home.
The slug (`general-consultation`, `knee-pain`) is made from the condition's
title when it is created and never changes after, a rename included, so a
link already shared keeps working; an older link by id
(`?category=<uuid>`) still works and shows the slug once the page opens.
Multi-visit home programmes are recommended, not sold; an old
`?package=<id>` link still resolves (to its condition, or to the general
consultation) and a link to a course of visits is answered, not sold. The
`show_programme_prices` switch that used to gate this is retired: the
columns remain in `schema.sql` and nothing reads them.

A purchase's `expires_at` is set the moment payment
clears - an abandoned checkout never eats into a validity window - using the
package's own `validity_days` or the site default. When a package has
`therapist_locked` on (the default) and the site-wide switch
(`package_therapist_lock_enabled`) allows it, the first therapist assigned to
any session on a purchase locks onto `locked_therapist_id`. That lock
**pre-picks** the admin's choice and never assigns: every session booked on a
programme (`src/lib/bookPackageSession.ts`, `bookHomeVisitSession.ts`) - by
the patient, by accepting a therapist's suggestion, or a visit on a
home-visit programme - lands `requested` and unassigned in "Sessions with no
therapist", with the programme's therapist offered as one tap ("Assign
<name>" in the session drawer), which confirms a paid session and makes its
Meet link. Nothing is held while it waits; the queue says when the
pre-picked therapist is no longer free. The patient reads "Booked -
confirming your physiotherapist". Admin can reassign a whole programme to a new therapist in
one action, extend or view a purchase's expiry, restore a forfeited session,
or issue a pro-rata refund on the unused balance (which also cancels any
still-scheduled future sessions). `sessions_used` counts sessions
**claimed** (scheduled or completed) - see the counter-semantics comment
next to `patient_package_purchases` in `supabase/schema.sql` for the exact
completed/scheduled/pending math every surface relies on.

The patient dashboard's **Your Packages** widget shows that math per
purchase - progress and the locked therapist, with no expiry clock until the
end is near ("3 sessions left - book by 12 Nov", inside
`package_expiry_reminder_days`) - with a **Schedule
sessions** button opening a multi-select calendar
(`src/components/packages/PackageBulkScheduler.tsx`) that books up to
`package_bulk_schedule_max` sessions in one request via
`/api/appointments/book-package-sessions`, enforcing the package's minimum
gap and max-sessions-per-week rules and reporting exactly which slots made
it in. Any package-covered session card (patient or therapist dashboard)
carries a tappable chip that opens the same
`src/components/packages/PackageDetailModal.tsx` - accessible (Escape,
focus management, scroll lock, like `TeamTherapistPopup`) and backed by
`/api/packages/purchase-detail`, which scopes fields by viewer: the patient
sees what they paid, the locked therapist sees the clinical picture without
the money. The therapist dashboard's **Programme Patients** section lists
every purchase locked to that therapist the same way.

**Therapist-suggested sessions.** With
`site_settings.therapist_suggestions_enabled` on (Session Manager), a
therapist can propose the next session on a programme locked to them, from
**Programme Patients**. The patient sees it on their dashboard and accepts or
declines - nothing is scheduled, and no session is spent, until they accept.
A therapist may only suggest a time inside their own working hours (the
admin assign's roster check, run up front). Accepting goes through the same
`bookPackageSession()` every other package booking uses, so gap rules and
expiry behave identically - and, like every programme session, the accepted
one lands `requested` and unassigned in the admin's queue with the
therapist pre-picked ("Accepted - clinic confirming" for the patient). A
suggestion holds no slot (the admin's assign re-checks the calendar) and is
never marked expired by a sweep: it simply stops being acceptable once its
slot falls inside the booking lead time. At
most one can be waiting per purchase; the therapist can withdraw it.
Routes: `/api/therapist/suggest-session`,
`/api/therapist/withdraw-suggestion`, `/api/patient/respond-suggestion`.

### Automatic therapist assignment

A session used to sit `requested` with no therapist from the moment it was
paid for until an admin opened the dashboard and assigned somebody - and only
then was it confirmed, given a Meet link, and visible to the therapist.
Overnight and at weekends that wait was hours, and what the patient saw
immediately after paying was "Requested" with no clinician named.

`src/lib/autoAssignTherapist.ts` closes that, conservatively. At payment
confirmation - from the browser callback *and* from the webhook, so a patient
who closes the tab gets the same outcome - it reads the roster (the weekly
template, that date's exceptions, and `on_leave`) and the existing conflict
check, and assigns a therapist only when the answer is unambiguous:

* **exactly one** eligible therapist is free for that slot, or
* the patient asked for a specific therapist (`preferred_therapist_id`, from
  `/team` or the "same therapist again" dropdown) and that therapist is free.

Zero candidates, or two or more, and it does nothing: the session stays
`requested` and unassigned in the admin's queue, exactly as it did before.
It applies to a single paid consultation only; a programme session always
goes through the admin, with its programme therapist pre-picked.
Assigning the wrong clinician is far worse than the wait this removes, so the
tie-break is deliberately "don't". It never throws - a booking must not fail
because an optional convenience could not be computed.

It is one admin switch, **Settings → Programme & visit rules → Choosing the
therapist → Pick the therapist for me when only one is free** (`auto_assign_therapist_enabled`), off for its first release
and read failing-closed. **It does not change what times a patient is
offered:** the roster still deliberately does not filter the booking picker.

## How a course of treatment is bought

The first purchase is **one session**. A programme of six is a clinical
judgement about how much treatment someone needs, so it is recommended by a
therapist after a session they ran, and appears in the patient's dashboard
under **Suggested Sessions** to accept and pay for. There is no longer a
route by which a patient can buy a multi-session programme before anyone has
seen them.

The rule is written once, in `src/lib/consultationFirst.ts`, as a property of
the thing being sold rather than as a switch: a package can be bought
directly only when it is a single session or visit.

Home visits are the exception that proves it. Every home visit in this app is
a home-visit package purchase, and an ordinary consultation is always a video
call - so a patient who needs to be seen at home has exactly one way in, and
that is a **one-visit** package. It stays directly purchasable for the same
reason a video consultation does. A course of home visits is refused by both
purchase routes and comes from a recommendation, which collects the address
at checkout and adds travel for that area on top of the programme price.

Nothing already bought is affected: an existing programme keeps its sessions
and books them to exhaustion exactly as before.

The clinic can see every recommendation on **Programmes → Recommendations**,
and follows each one - recommended, paid for, under way, finished - on
**Programmes → All Programmes**, under one ID from the start: the condition's
code, `_PKG` (video) or `_HV` (home visits) and a number per condition, with
completed/bought appended - `PED_PKG001-0/6` when bought, `PED_PKG001-1/6`
after the first session. The database mints it (`next_programme_code()`,
under a row lock); the old SP/HS codes stay searchable. An
admin can also write one there on a therapist's behalf - the therapist saw the
patient and said what they wanted recommended, then went on leave or left -
with the same fields, the same package whitelist and the same requirement of a
completed session that therapist ran. The programmes on offer are narrowed to
the chosen session's own condition, and the screen states whose name it goes
out in right at the button. It is recommended in their name and recorded as
typed by the admin. The same screen carries the review queue - approve, turn
down, or approve with different numbers - described above, and an admin can
withdraw a recommendation whose author cannot, including one still waiting
in that queue.

What an admin may **not** do is edit a clinician's version. Versions are
append-only, so every route that changes what is being recommended writes a
new one attributed to the therapist with the admin recorded as having
entered it; the original stays readable beside it. A plan already paid for
cannot be withdrawn at all; a refund or a credit adjustment is the honest
lane for that, and both have their own screens.

For a recommended course of home visits the offer card asks where the visits
should come, checks the pincode is serviceable, and shows programme, travel
and total before the patient pays - travel is charged per visit, so a
four-visit programme carries four trips.

## Keeping payments on the platform

Two therapist-side financial writes were closed at the same time. A
therapist confirms they took cash at the door, but no longer says how much:
`/api/therapist/record-cash-collection` derives the figure from the
purchase, since that number nets straight off what the therapist owes the
clinic. Genuine differences are corrected by an admin through
`/api/admin/correct-cash-amount`, with a reason, and never once the cash has
been settled against a payout. And a therapist can no longer mark a session
complete before it could have started, or complete one that has no payment,
no programme and no cash behind it - completion is what makes their revenue
share payable. An admin keeps both unrestricted paths for backfills.

Treatment is paid for through this app, so a patient should never be asked
to pay another way. Two controls make that hard to do by accident and
visible when it isn't, and both are admin switches on
**Settings → User access**.

**Message checking.** Everything one role writes and another reads goes
through `src/lib/contactLeakScan.ts` before it is stored: a therapist's
proposed-time note, a care plan's rationale and instructions, Pain Map exam
answers, and the patient's own booking notes. There are two tiers, because
this text is clinical and a check that treats digits as suspicious would
fire on every dose and every exercise prescription. A **block** hit - a UPI
handle, a payment link, a payment app - is refused with a message saying
what was found. A **flag** hit - a phone number, an email address, a social
handle, a link - is delivered and recorded for an admin to look at, since a
clinic's own landline in an instruction is a normal thing to write. The
patient's own notes are recorded but never refused. `contact_scan_mode`
switches this between `flag_and_block` (the default), `flag_only` and `off`.

**Contact masking.** A therapist's session cards show the last three digits
of a patient's number and no email address at all. The full number is one
tap away - `/api/therapist/reveal-contact` returns it around the time of a
video session, or any time on the day of a home visit - and every reveal is
written to `contact_reveal_log`. The point is not to withhold the number
from a clinician who needs it, but to make asking for it visible: a
caseload copied for an off-platform practice looks nothing like a therapist
ringing the patient they are with. `contact_masking_enabled` turns this off
for a clinic that would rather have the numbers on the card.

Both records - `communication_flags` and `contact_reveal_log` - are readable
by admins only and cannot be edited or deleted by anyone, including the
service role.

**Risk signals.** A handful of detectors run when a full-access admin opens
the dashboard and put what they notice on **Today → Risk**: payment details
in a message, a session completed with nothing behind it, a session closed
before it started, cash that differs from what the visit was priced at, an
unusual number of contact reveals, an unusual number of manual credit
adjustments. Two more - low recommendation conversion and patients seen once
and never again - ship switched off, because a threshold invented before the
clinic has a baseline fires on everyone or on nobody.

Nothing on that screen changes anything. No account is suspended, no payout
held and no therapist hidden because a rule fired. Each session (or person)
with signals is one **case**: it says in plain words what happened - who,
when, what is missing - why it matters and the usual causes, and links to the
screens that fix it (the session's panel, the patient's page for Paid by cash
or Pay later, the therapist's page), each with a line saying what to do
there. Once the session is put right - a payment recorded, or the session
reopened or cancelled - the next check closes the case by itself and says
what fixed it ("Resolved automatically: ..."). A case that needs no fix is
closed with a reason (Test or setup data, Paid outside the app, ...) and a
real note, which cannot be edited afterwards; closing one lets a fresh case
be raised if it happens again. System Health's list of delivered sessions
with nothing behind them links to each session, its patient and its case.
Thresholds are edited on the same screen.

There's no cron or background worker in this deployment, so a purchase's
`status` moves from `active` to `expired` lazily: `src/lib/expirePackagePurchases.ts`
sweeps any purchase past its `expires_at` at the top of the admin and
patient dashboard page renders (idempotent - a concurrent sweep just finds
nothing left to update). `bookPackageSession` also checks `expires_at`
directly, so a booking is blocked the instant a package lapses regardless
of whether that request's sweep has run yet. Package revenue shows up two
ways, deliberately kept apart: the Metrics tab's **Revenue (range)** and
Site Content's **Category Performance** already recognize a package
session's own slice of the bundle price as that session gets scheduled
(package sessions are ordinary paid appointments); **Package Cash
(range)**/**Package Cash** alongside them is the full amount actually
collected up front, which the Session Manager's **Sessions Banked** stat
mirrors from the other side - the still-unrecognized value of every
purchase's unscheduled sessions. A purchase within `package_expiry_reminder_days`
of expiring gets a highlighted warning in the patient's package widget and
counts toward Session Manager's `Expiring ≤Nd` stat.

**Home Visit.** A second delivery mode, built on the same `appointments`
table rather than a parallel one: `visit_mode` is `'online'` or
`'home_visit'`, and a home visit differs from an online session in only four
ways - it carries an address snapshot instead of a Meet link, a travel fee
on top of the package price, it can be paid in cash at the door as well as
prepaid, and its session code starts `HV####` instead of `SS####`. Anyone
can book either mode; there is no such thing as an "online patient" - the
patient dashboard's **Book a Session** section always offers both (one
online consultation per condition, one home visit per condition), and
history sections (**Your Sessions** / **Your Home Visits**) only appear once
a patient actually has that kind of session.

- *Serviceability and pricing.* Admin maintains a pincode-level service-area
  list (`home_visit_areas`, bulk pincode paste supported) with a travel fee
  per area. `/api/home-visit/check-area` is checked before an address is
  even collected, and re-checked server-side at checkout - a browser can
  never buy a visit to a pincode the admin hasn't opened. The travel fee is
  a pass-through reimbursement paid to the therapist in full
  (`src/lib/homeVisitPricing.ts`) and deliberately excluded from revenue -
  folding it into the package price would mean the therapist funds their own
  transport out of their own cut. The visit itself is priced under
  **Catalog → Conditions → Home visits**: one clinic-wide price, and any
  condition may set its own (`src/lib/homeVisitRates.ts`; stored as
  one-visit `home_visit_packages` rows, `category_id` null for the
  clinic-wide one, at most one active per condition by a unique partial
  index). One visit, no count, no validity, no days. Both checkouts take
  the condition and resolve the price row on the server
  (`resolveHomeVisitSaleOnServer`), and hands-on recommendations are written
  at exactly these prices.
- *Address.* `patient_addresses` is the patient's reusable address book
  (label, lines, landmark, pincode, optional map pin, contact phone, access
  notes); every booked visit snapshots its own copy onto the appointment
  (`visit_address_*` columns) so a later edit to a saved address never
  rewrites where a past visit was actually delivered. The map picker
  (Google Places autocomplete + draggable pin) was deferred - the address
  step ships with typed fields today, and `latitude`/`longitude`/
  `map_place_id` simply stay null until it lands, with no migration needed
  when it does.
- *Payment.* Prepaid via Razorpay (`/api/home-visit/create-order` +
  `/api/home-visit/verify`, mirroring the online package flow) or cash
  collected at the door (`/api/home-visit/book-cash` - books immediately,
  no Razorpay round trip, and never auto-confirms since nobody has paid yet;
  the business assigns a therapist before anyone travels). A self-signup
  guest normally waits on admin approval before paying for anything, but a
  completed home-visit payment against a serviceable address is itself the
  vetting - both purchase routes skip the `approved` check and require only
  `active`, same precedent as hospital-referred patients.
- *Booking and programmes.* `src/lib/bookHomeVisitSession.ts` is the one
  race-safe claim-and-book implementation every entry point shares (single
  purchase, bulk scheduler, hospital referral conversion). When a package
  has `therapist_locked` on, the first therapist assigned to any visit on a
  purchase locks onto it for the rest of the programme as its pre-picked
  therapist: later visits land `requested` and unassigned in the admin's
  queue with them offered as one tap, never assigned at booking. The
  assign's conflict check is padded by `home_visit_travel_buffer_minutes` on
  both sides of the slot, since a therapist finishing one visit cannot be at
  another minutes later - an online session needs no such padding. The
  patient dashboard's **My programme** shows them as it shows online
  programmes (`OwnedProgrammeCard`): what is left, expiry warning, a **Book your next visit** button
  (`HomeVisitBulkScheduler.tsx` → `/api/home-visit/book-visits`, enforcing
  the package's minimum-gap/max-per-week rules and the bulk limit against a
  programme's single saved address), and a detail modal
  (`/api/home-visit/purchase-detail`, viewer-scoped the same way the online
  package route is). `visits_used` counts visits **claimed** (scheduled or
  completed), never completed - identical semantics to `sessions_used`, see
  the counter-semantics comment next to `home_visit_package_purchases` in
  `supabase/schema.sql`.
- *Cancellation and refunds.* Home visits use their own admin-configurable
  refund window (`home_visit_cancellation_refund_hours`) instead of the
  online one (`online_cancellation_refund_hours`) - a therapist has to physically travel, so the
  business can reasonably want more notice. A cash visit has no Razorpay
  payment to reverse; if cash was already collected and the cancellation is
  still eligible, `refund_status` is set to `'manual_pending'` and surfaced
  on the **Money → Who to pay** screen as an action queue until the cash is
  physically handed back (`/api/admin/mark-cash-refund-returned`). A home
  visit paid on the appointment itself - which is only ever a hospital
  home-visit referral, since every other one is paid on its purchase - is
  refunded the service line **plus** its travel fee, in both the automatic
  cancellation refund and the admin's partial one: `amount_paid_paise`
  deliberately excludes travel while the Razorpay order charged it, so
  refunding that column alone left the patient paying for a journey nobody
  made. A visit the patient bought on its own and cancels in time is refunded
  automatically, travel included, and its purchase closes; a visit from a pack
  goes back on the pack instead (`src/lib/homeVisitRefund.ts`). Admin can
  also reassign a whole programme to a new therapist, extend its expiry,
  restore a forfeited visit, or pro-rata refund a prepaid programme's unused
  balance (sourced from the actual Razorpay order total, since
  `amount_paid_paise` deliberately excludes travel) - cash-on-visit
  programmes are refunded visit by visit instead, since there's no single
  payment behind the whole programme to reverse.
- *Delivery.* The therapist's **Home Visits** tab shows the address, a
  working Maps link (exact pin when one exists, formatted address
  otherwise), the patient's phone, and access notes - no Join button. A
  calendar event is still created (`location` set to the address, no Meet
  conferencing) since Google's invite email is the only outbound
  notification this platform sends; `google_meet_enabled` only gates
  conferencing, never event creation. Which of the two events a session gets
  is read off `appointments.visit_mode` inside
  `createMeetEventForConfirmedAppointment`, not assumed by the caller - the
  three confirmation paths that never said (payment confirmation, the
  Razorpay webhook, and marking a visit paid by cash) were putting a Meet
  link and no address on a home visit. Cash collection
  (`/api/therapist/record-cash-collection`) and remittance
  (`/api/admin/mark-cash-remitted`) are tracked as two separate timestamps
  on the appointment, reconciled on the **Money → Who to pay** screen; a therapist's
  payout nets off any cash they're currently holding
  (`src/lib/therapistCashLedger.ts`), so a settlement only ever moves the
  money that actually needs to change hands. `profiles.home_visit_revenue_share_percent`
  is an optional separate split from the therapist's ordinary
  `revenue_share_percent`, falling back to it when unset.
- *B2B.* A hospital's referral form can mark a referral `'home_visit'` with
  a pincode; `/api/admin/assign-referral` applies the same travel-buffer
  conflict padding, and `/api/patient/register-via-referral` snapshots the
  address onto the resulting appointment and seeds it into the new patient's
  address book. `/api/razorpay/create-order` - the same generic route every
  plain online appointment pays through - adds the travel fee on top of the
  charge for a home-visit appointment, while still writing only the
  session's own price to `amount_paid_paise`.
- *No cron exists in this deployment* (see below), so a home-visit
  purchase's `status` moves from `active` to `expired` the same lazy way a
  package purchase's does: `src/lib/expireHomeVisitPurchases.ts`, swept at
  the top of the same dashboard renders.

**Video sessions.** Confirming an appointment creates a Google Calendar event
with a Meet link (`src/lib/googleCalendar.ts`,
`src/lib/googleCalendarSync.ts`). Calendar failures never block a booking -
the error is stored in `appointments.google_calendar_sync_error`, and the
session is re-attempted automatically: `src/lib/retryDueMeetSyncs.ts` sweeps
a few failed syncs at the top of each admin dashboard render (there is no
cron in this deployment), bounded by a per-attempt timeout, a per-sweep row
limit, a minute's minimum gap between sweeps that find work, and
`appointments.google_calendar_sync_attempts`, which stops retrying
a session that has failed too many times rather than calling Google forever.
Those exhausted sessions stay in the admin's Session Links panel marked as
needing attention, where a manual retry (`/api/admin/retry-meet-sync`) both
re-attempts the event and re-arms the automatic attempts. Both paths claim
the session (`appointments.google_calendar_sync_claimed_at`) before calling
Google, so a Retry click and a background sweep can never create two
calendar events for one session; a Retry that lands while a sync is already
running answers "already running, try again in a moment". The Join button
only opens inside a configurable window around the slot time.

*Nobody has to be let in.* Meet's default access type is TRUSTED: only a
signed-in Google user who is *on the invite* joins straight through, and
everyone else knocks. That default fired on the ordinary case here -
patients register with whatever email address they have, so the invite
rarely matches the Google account their browser is signed into - and left
both the patient and the therapist in the waiting room until the one
authorizing Gmail account admitted them, session by session. There is no
Calendar API field for this, so right after the event is created the app
makes a second call, to the Meet REST API, switching that meeting's space to
OPEN access (`src/lib/googleMeetSpace.ts`). It needs the
`meetings.space.settings` scope, which is why
`scripts/get-google-refresh-token.mjs` now asks for two scopes and the Cloud
project needs the **Google Meet API** enabled alongside the Calendar one.

**If no session is getting a link at all, look at Settings -> System Health ->
Google Connection first.** That panel spends the refresh token and says
whether the account is still connected, because a token that has died fails
every session identically and used to show up only as a list of per-session
errors with a Retry button that could not work. The usual cause is the Google
Cloud project's OAuth consent screen still being set to **Testing**, where
Google expires refresh tokens after seven days; set it to **In production**
and re-run `node scripts/get-google-refresh-token.mjs`. While the connection
is down the automatic retry sweep stands down rather than spending each
session's capped attempts on a credential that cannot succeed.

**The card also states what the server is actually holding**, because
`invalid_grant` covers two different problems with two different fixes: a
permission that has died, and a deployment still running the value you
replaced. It prints the length and an eight-character fingerprint of the
saved token (a hash - none of the token itself), so reloading after a
redeploy answers "did the new value reach the server?" without guessing; it
says outright when that value has a space or a line break around it, which
most hosting dashboards add on paste and Google refuses every time; and it
names the Google app the token is being presented to, since a permission only
works with the client that issued it and a deployment carrying a different
client id is refused identically.

A failure here never invalidates anything: the event and the link are
already created and usable, the meeting simply keeps its waiting room. The
outcome is recorded per session on `appointments.meet_access_open` /
`meet_access_error` - deliberately not on `google_calendar_sync_error`,
which the sync sweep retries by *creating an event*, and creating a second
one for a session that already has one would orphan a calendar entry to fix
a waiting room. Affected sessions are listed on **Settings → System Health →
Waiting Room**, retried a couple of times by a second pass of the same lazy
sweep (bounded by `appointments.meet_access_attempts`), and fixable by hand
with `/api/admin/open-meet-access`. The commonest failure is a 403 because
the stored refresh token predates the Meet scope: re-run the token script
once and click **Open the door**.

The one thing no code can fix: a meeting organized by a **personal Gmail**
account still requires every participant to be signed in to *some* Google
account. OPEN removes the knock; it does not allow anonymous joining. Only
moving the organizing account to Google Workspace does that, and it is the
right move before launch if patients without Google accounts are expected.
The whole behaviour is one admin switch - Settings → Booking rules → Joining the video
call → **Let them walk straight into the call** (`site_settings.meet_open_access_enabled`, on by default)
- so an owner whose account cannot grant the Meet scope can stop the
attempt and its recorded errors.

**Feedback and ratings.** Patient and therapist each rate the session after
it completes. Aggregates (`src/lib/ratingAggregate.ts`, the
`public_rating_summary` view) feed the public team page; the admin can hide
individual ratings, hide a therapist's rating, or hide ratings site-wide.

**Pay later.** A few long-standing patients are treated first and settle
afterwards -- weekly, monthly, or right after a session. An admin creates the
account and ticks **Pay later** on the profile; that patient books an online
session and pays nothing at the time. `appointments.payment_terms`
(`prepaid` | `pay_later`) marks it, which is what keeps it distinguishable from
an abandoned checkout -- both are `payment_status = 'unpaid'`, and counting the
second as a debt would be wrong in every figure.

An admin grants it on the patient's own profile (`/api/admin/set-patient-pay-later`,
money scope, a ten-character reason to grant and none to stop), behind a master
switch that is off by default. A hospital-referred patient is refused: that
partner earns a share of the revenue the moment a session is delivered, so
terms would have the clinic paying it out of money it has not been given.
Stopping somebody's terms stops new bookings only -- what is already owed stays
owed and settleable.

Booking is the ordinary wizard with the payment step replaced: the button
reads **Confirm booking - pay later**, with **Or pay ₹X now instead** under it, and
the confirmation says the session is booked rather than that a payment went
through. Online sessions only, and never one drawn from a programme already
paid for.

Nothing is owed until the work is done: `amount_due_paise` is frozen when the
session is booked and counted only once the session is **completed**, so a
booking owes nothing and a late cancellation owes nothing, with no special case
either side. On completion that frozen price becomes what the patient owes, the
clinic's revenue, and the therapist's share all at once -- the therapist is paid
for delivering rather than for collecting, and the clinic carries the gap.

Read on **Money -> Patients owe**, which leads with the total owed and how
long the oldest unsettled session has been owed. How long that may run before it
counts as worth chasing is set on that same screen (`pay_later_aged_after_days`,
60 days by default, 1-365) -- patients who settle weekly want it low, patients
who settle quarterly want it high, and with no ceiling on what anyone may owe it
is the only automatic warning there is. The field says how many patients a
number would flag before it is saved, names any stored value it could not use,
and reads as a plain sentence for a desk that cannot change it. Whether the
warning runs at all is its own switch beside it
(`pay_later_age_warning_enabled`, on by default) rather than a zero in the
number: off, nothing turns amber and the Today alert counts zero, while every
total still shows. There is deliberately no
ceiling on what a trusted patient may owe, so those two figures are the whole of
the early warning, alongside a list of pay-later sessions that have been and
gone and were never marked completed -- the one case where nothing is recorded
anywhere at all.

*Settling.* The patient's own dashboard shows what they owe -- each session at
the price agreed on the day it was delivered -- with two ways to pay. **Online**
goes through Razorpay like any other payment, and the capture confirms it and
closes the sessions it covers in one transaction. **Or they tell the clinic they
have already paid** (cash, UPI, bank transfer) with a note and a reference: that
lands as a payment *waiting to be checked* and **changes nothing** -- the figure
they owe does not move until somebody has found the money, because a patient who
could clear their own total by typing into a box is a patient who can. Finance
or a Master Admin answers it on **Money -> Patients owe**: Confirm is one
tap, and turning one down needs a reason of at least ten characters, which the
patient reads on their own dashboard.

Money joins a **pool** rather than attaching to a session. Allocation then
covers delivered sessions oldest first and whole sessions only, so ₹2,000
against ₹4,800 settles one ₹1,200 session and leaves ₹800 held against the next
one -- stated on both screens rather than quietly netted off. The pool is shared
across payments, so two part payments close a session between them instead of
stranding money that no single payment can spend. Each session is settled at its
own frozen price, never at a share of the payment, which is what keeps every
revenue figure and every therapist's pay identical either side of a settlement.
A payment produces **one receipt** listing the sessions it closed, because four
receipts for one transfer reads as four payments.

*When the money does not come in.* Sometimes it never will -- somebody moved
away, or after a year has simply stopped. **Writing a session off is a cost,
not a reduction** (`/api/admin/write-off-pay-later-session`, money scope, a
ten-character reason): the clinic delivered the session, counted the revenue
and has already paid the therapist their share, so nothing on the session's
money columns moves and forgiving the debt would otherwise claw back money
already handed over. `pay_later_outcome` takes the session out of the owed
figure, and the loss is recorded as one **Bad debt** row on Money -> Your costs,
linked to the session it came from. It is reversible -- bringing the session
back as owed removes that cost with it -- and both directions need a reason.
Written-off sessions are listed on Money -> Patients owe so the reversal
is reachable, and System Health reports any written-off session with no cost
recorded against it.

*Giving money back.* A session a trusted patient had already settled carries
no gateway payment of its own -- their money arrived as one payment covering
several sessions -- so `/api/admin/refund-session-partial` records it as owed
back rather than calling Razorpay, and it waits under **Refunds to hand back**
on Money -> Patients owe until somebody sends it and confirms. Refunding a
session they have **not** settled is not a refund at all and the route says so:
that is the write-off above.

**Payouts.** Each therapist has a `revenue_share_percent`, and optionally a
separate `home_visit_revenue_share_percent` for visits, which falls back to the
ordinary one when it is not set. Both are edited on the therapist's own profile
under **People** (`/api/admin/update-therapist-revenue-share` and
`/api/admin/update-therapist-home-visit-revenue-share`, both `money` scope, both
audited). The home-visit one is a separate route for one reason: it can be
**cleared** back to "use the ordinary share", which is what every therapist
carries by default, and the ordinary route rightly refuses an empty box. Before
it existed the column was read by payouts, by settlement and by every Money
figure that splits a home visit, and written by nothing - so a different rate for
visits could only be set by editing the table by hand.

Earnings are computed per delivered, earned session (completed, and paid or on
pay-later terms) by `src/lib/therapistPayouts.ts`, which the therapist's own
Earnings and Overview read through `src/lib/therapistEarnings.ts`; therapists request payouts
(`therapist_payout_requests`), and the admin reviews, settles, and batches
them (`therapist_payout_batches`) with downloadable receipts. The therapist's admin
profile, Money -> Who to pay, the therapist's own pending figure and what the Pay
button transfers are one number. Two screens used to compute their own: the
admin profile (ordinary share alone, no travel fee) and the therapist's Earnings
screen, which counted a session carrying no recorded amount at the standard
session fee where the payout maths counts nothing - so a therapist was shown a
pending payout larger than anything they could request or be paid.

**Hospital referrals.** Hospitals submit referrals from their dashboard or
share a registration link / referral code. A referral carries the patient's
**phone number and preferred language**, both shown under their name on the
admin's Referrals list: the clinic rings the patient to agree a time
*before* the registration link is sent, so the number is required on the
hospital's form. Assigning the slot uses the same compact calendar and the
same 12-hour lead-time rule as the patient's own `/book` picker, re-checked
server-side. Referred patients carry
`referred_by_hospital_id`, which drives the hospital's revenue share. That
share is added to the hospital's Earnings when a session is completed; the
hospital can press *Request payout*, or an admin can pay from Money -> Pay
hospitals without being asked. Paying is recorded, not sent: the admin hands
over the cash or makes the transfer first, exactly as for a therapist. The
public `/hospitals` page also captures anonymous B2B leads into `b2b_leads`,
which only the admin can read back. That form posts to
`/api/hospitals/inquiry` rather than inserting from the browser, so it can be
validated and rate limited; the table's public insert policy is gone.
The footer's developer credit works the same way: `/developer/lets-talk` posts
to `/api/developer/reachout`, which validates, answers a filled honeypot as a
success without writing anything, is rate limited under its own scope, and
inserts into `dev_reachouts` (no insert grant or policy for anyone but the
service role). Only a Master Admin can read it back, on Settings → Dev
Reachouts. `dev_reachouts` and the two `dev_contact_*` settings survive the
debug data reset - they are the developer's own leads, not test data.

**Rate limiting.** The public doors are throttled per caller, in Postgres
(`src/lib/rateLimit.ts`, `check_rate_limit()` in `supabase/schema.sql`) —
there is no worker in this deployment and an in-memory counter would reset on
every cold start. Eleven routes are covered: the referral preview and referral
code lookups, pincode serviceability, the home-visit waitlist, the hospital
inquiry, the developer's Say hello form, registration via referral, and the four quote/checkout routes, which
key on the signed-in account rather than an IP. A refused caller gets `429`
with `Retry-After`, and the screen tells them roughly when they can try again
rather than "a few minutes". The count happens after the request's shape is
checked, so a corrected typo does not spend an allowance meant for abuse. It
fails open if its own query fails, so a database blip cannot take down
checkout, and a `429` is never read as a negative answer — a throttled
serviceability or link check says "we couldn't check", never "you aren't
served" or "that link has expired". Sign-up and sign-in call Supabase Auth directly
from the browser, so their limits are configured in the Supabase dashboard
rather than here.

**Admin-managed content.** Treatment categories (with ordering), FAQs,
testimonials, feature toggles (Meet on/off, join without
approval, join window, idle-timeout
minutes, the Session Completed cutoff, booking languages), and
**Clinic name and contact details** (website name,
tagline, description, contact email, WhatsApp number, contact phone, footer
copyright text - the strings the public Navbar and Footer render) are all
editable under **Settings** (Brand & Contact, Public Site, Booking rules),
stored in `site_settings` and their own tables - see `src/lib/adminSettings.ts`.
**Settings → Booking rules** carries the two time boundaries on the join
control, under *Joining the video call*. **Join opens** and **They can still join for** decide how early a patient or therapist
may open the call and how long after it ends the link still works; the
**The session reads “Session Completed”** box (`session_completed_after_minutes`, default 60,
at least 1) decides when it stops being a call at all - past that many
minutes from the scheduled start, every "Tap to Join" button reads
**Session Completed** and is inert, on the patient and hospital dashboards
and in the admin's own lists alike (a therapist's card says "This video call
has ended." with no button). The admin's button is exempt
from the window, deliberately, but never from this cutoff: a session an hour
past its start should read the same way wherever it is listed. A cancelled
session reads **Session Cancelled** rather than being called completed.

**Settings → Public site** also carries **The three home page steps**: how many
seconds each of the Home page's three "Booking to recovery" steps holds
before the next one takes over (`journey_step_seconds`, default 4, allowed
range 2–60, or 0 to stop the rotation and let visitors tap through the steps
themselves). The rotation pauses while a pointer or keyboard focus is inside
the widget, and never runs at all under `prefers-reduced-motion`.

It also carries **Opening Splash** - the brand sheet the site paints over
itself on a cold open: on/off, the line it says, how long it holds, and how
many minutes a tab must sit in the background before returning to it earns
a second greeting. See [The opening splash](#the-opening-splash) for the
columns, the bounds and what 0 minutes means.

The same screen carries **Social Media Links** - Instagram, Facebook,
LinkedIn, YouTube and WhatsApp (`social_instagram_url`, `social_facebook_url`,
`social_linkedin_url`, `social_youtube_url`, `social_whatsapp_url`). Each is
optional: the footer draws an icon only for the ones filled in, and every
icon opens in a new tab. A link must be `https` and on that network's own
domain (`src/lib/socialLinks.ts`, enforced by the save route and a CHECK on
the columns); a bare `instagram.com/clinic` gets `https://` added, and
saving an empty box removes the icon. The footer's WhatsApp contact number
also opens in a new tab now, rather than replacing the page.

Clinic name and contact details fields save individually (click Edit on a field,
change it, Save) via `/api/admin/update-setting`, same as every other
`site_settings` column; the root layout reads them on every request to pass
into `Navbar`/`Footer`, so a change is live everywhere those render, not
just on the admin page. **Catalog → Conditions** is the one catalogue: each
condition's online session (price, length, copy, photo) under *Online
sessions*, then *Home visits* - the clinic-wide home-visit price and visit
length, and each condition's own price or "Clinic-wide" (saved through
`/api/admin/set-home-visit-price`). There is no Packages screen; purchases
are followed on **Programmes → All Programmes**, and the programme-wide settings -
default validity, the therapist-lock switch, the bulk-scheduler limit, the
expiry reminder window - sit with every other rule under **Settings →
Programme & visit rules**; see "Session packages" above.

**Admin scopes, activity log, and admin-created bookings.** `profiles.
admin_scope` is one of `full`, `operations`, `finance`, `clinical` (see
`src/lib/adminScope.ts`). It decides which sections an admin can open, and
is enforced server-side by `requireAdminScope()` - hiding a section in the
sidebar is presentation only.

Each scope also gets **its own Today screen**, decided in one place
(`src/lib/adminHome.ts`) rather than in the dashboard page, so the four
cannot drift into four answers to "what needs me today". Operations opens on
unassigned sessions, today's work and the approvals queue; Finance opens on
what is owed to therapists (all-time, net of cash held), open payout
requests and cash still out; Clinical opens on recommendations waiting for
approval, health records to review and today's sessions; a `full` admin's
screen is unchanged. The greeting, the four figures, the quick actions and
the order of the queue list all come from that module, and every link it
produces is checked against the viewer's scope - an action for a section
this scope cannot open is dropped rather than rendered, because `findTab`
would otherwise redirect the tap somewhere else and the dead link would look
like it worked. "Needs you" counts only the queues this admin can open, so
the figure and the list beneath it agree. Every dashboard also **names itself** - `Master Admin`,
`Operations`, `Finance`, `Clinical` - in the sidebar brand and again as the
eyebrow above the section heading, so which of the four you are on is never
something to infer from a missing sidebar entry. (Those are the same names
the scope picker on Settings → User access uses; `full` reads "Master
Admin" rather than "Full access" because the one label has to work both as
a permission and as the name of a desk.) A limited scope additionally gets a
**Your access** card naming the sections its name covers and the ones it
does not - a missing section otherwise reads as a fault rather than as
policy. Nothing here is a second permission
model: the queue list still shows every queue the routes let that scope
work, in their order rather than a full admin's. Only a `full` admin can change scopes or
create another admin, nobody can change their own, and the last `full` admin
cannot be narrowed. Admins are created from **Settings → User access**
(`/api/admin/create-account`, which also creates patients and therapists by
hand), so the database no longer has to be edited to add one - and their
access is taken away there too (`/api/admin/set-admin-active`), which
suspends rather than deletes, because their id is on every audit row they
ever wrote.

**A scope is three levels per section, not a yes or no.** A `(scope,
section)` pair is `none`, `view` or `manage`. `view` means they open it and
read it and every button is gone; it is enforced by `requireAdminScope`
asking for `manage`, so a read-only section is read-only at all 98 admin
routes rather than only on the screens that remembered to hide a control.
There is no "write only" - nobody can honestly change a row they are not
allowed to see. One grant is `view` today: **finance reads Sessions**, so
the person reconciling the books can see what a payment bought without
being able to cancel or reassign it.

Every account also carries a **Delete account** button - on the Back office
rows here, and on a patient's, therapist's and partner hospital's own screen
- for a Master Admin only. It first asks what is behind the account and
always asks **why** (Duplicate account, The person asked to be removed, Fraud
or abuse, Left the clinic, Test account, or Other with a note). An account
with **no history at all** is removed outright. One with history - sessions,
payments, programmes, clinical records, back-office actions - is deleted
**with its records kept**: the confirmation lists every money record (payments,
pay-later, programmes, refunds, payouts, session earnings) with totals, then
the login is switched off and moved to a placeholder address (so the email
can sign up again) and the phone and email are cleared from the profile. Every
record stays under the person's name, tagged **Deleted user**; its (i) shows
the reason, the note, who deleted it and when, the old contact details and
the money kept. The records are never removed, because thirty-five tables
reference `profiles(id)` and the books and the audit trail are built on them.

What is on file is **asked of the database**, not listed in the route:
`account_blocking_references()` reads `pg_constraint` for every foreign key that
would refuse, so a table added tomorrow is counted the day it arrives. It counts
keys into **`auth.users`** as well as `profiles`, because that is the row the
delete actually removes - an uploaded avatar is a `storage.objects` row owned by
the auth user, and while that key went uncounted the screen offered a delete the
database then refused with nothing to say about it. Uploaded files are named as
such, so the answer points at a screen. And the delete itself
(`admin_delete_account()`) reports the table and constraint that refused instead
of the empty 500 the auth admin API returns, so a key nobody thought to count is
still a sentence rather than an apology.

**Settings → User access** also shows, under *Manage* on each row, whether that admin is
still signing in with the password the clinic issued them - readable there,
with a Copy button, until they set their own, at which point the row says so
instead. A password somebody chose themselves is a bcrypt hash and can never
be displayed; the lane for an account in that state is a reset, which issues
a new one. The same pair of states is on a patient's and a therapist's
profile under People, and on a partner hospital's card.

**Re-issuing a back-office password is a button there too**
(`/api/admin/reset-admin-password`, Master Admin only, never your own account -
the lane for that is the emailed reset on **Settings → Sign-in & security**). It
asks first, because the current password stops working the instant it succeeds,
and the new one appears on the row above rather than in a panel of its own: two
places showing one password means the stale one is the one somebody reads out.
The panel that appears when an account is **created** now has a close button,
and its Copy button stops reading "Copied" for ever after one click.

A newly **onboarded hospital's** password is kept the same way. It used to live
only in the form's own React state - so the first refresh, or the realtime
update the onboarding itself triggered, took it off the screen, which is exactly
what its "they won't be shown again" line described. It is persisted now and
shows on the partner's card until the hospital sets their own.

**Settings → User access** is where that model is read: the back-office
directory (who can sign in, at what level, and whether they still can) and a
matrix of what each of the four desks can do, rows in plain words and
columns per desk. The matrix is **derived from the same module the routes
enforce with**, so it cannot claim access nobody has, and its cells are
deliberately not checkboxes - a tick that did not also change what the
server allows would be worse than no tick at all, so changing what a desk
reaches stays a code change.
`admin_activity_log` records every mutating admin action - actor, action,
subject, amount, timestamp - readable in the **Logs** section and
append-only by construction: the table has a select policy and no insert or
update policy, so the only writer is the service-role client inside the API
routes.
"Every" is literal: as well as the money moves, it covers the changes that
move no money and are still somebody's to answer for - a patient's sign-in
email, a home visit's address, who may read a patient's record, the wording
of the clinical questions, and the data reset itself, whose row is written
**after** the wipe because the wipe truncates this table.

**The Logs section is where a Master Admin reads it.** It is a section of its
own rather than a screen under Settings: Settings is where the product is
configured, a log is not a setting, and the record of what everybody did was
buried in the screen list an owner opens least often. Two screens:

- **All Activity** - every entry, newest first, with a search over the words
  somebody would actually type (an admin's name, a patient's name, "refund"),
  a **type** filter taken from the section each action's own route guards
  with, a date range, a money-only switch, CSV and PDF export, and a detail
  dialog on every row saying what changed from what. The dashboard's own
  render carries the newest 200 entries; **Load older entries** pages the
  rest through `/api/admin/activity-log` by cursor, so a table that grows
  for ever is not a payload every admin downloads on every refresh. An
  entry's subject opens **everything done to that record** - keyed on
  `target_id`, never on the label, which is a snapshot taken at write time
  and would split a renamed patient's history in half. The log answers "what
  did this admin do" well; that is the other question, the one asked when
  somebody complains.
- **Save and clear old entries** - the only way a row ever leaves the table. Four steps,
  each one closing a particular mistake: pick a cutoff from a fixed set,
  see the count server-side, download a copy (the Clear button stays locked
  until a download has actually been produced), and type `CLEAR LOGS`.
  Nothing inside the last **30 days** can be cleared at any setting - the
  floor is enforced in `src/lib/activityLog.ts`, again in
  `/api/admin/clear-activity-log`, and again inside
  `purge_admin_activity_log()`, which is reachable by the service-role key
  and by hand in the SQL editor where no route check runs. The clearing is
  itself logged, with the cutoff and the number removed, and is outside its
  own reach by construction: the entry is written now, and now is inside the
  protected window.

Everything else about the table is unchanged - there is no update path at
all, and a Master Admin can remove old history but cannot rewrite any of it.
Operations, Finance and Clinical cannot open Logs; they read their own
desk's actions on **Today → Activity**, filtered by `src/lib/activityScope.ts`.
**Sessions → New Booking** (`/api/admin/create-booking`) books an online
session on a patient's behalf, running the same conflict check and Meet sync
as a patient's own booking, with an explicit payment state and a logged
lead-time override. Home visits are not bookable this way yet - they need an
address and a serviceable pincode.

**Realtime.** `src/components/RealtimeRefresh.tsx` subscribes to Supabase
Realtime so dashboards refresh when the underlying rows change.

**Session notes and the prep loop.** A therapist assigned to any session
automatically gets that patient's full chart - this is unchanged (read
access needs no request; only *writing* to the patient's own intake or Pain
Map needs an admin-approved `condition_access_grants` row). What is new is
that the chart is now a preparation surface and has a clinician-only layer
of its own:

- **My Patients** (`/therapist/dashboard/health-profile`) lists everyone
  assigned to this therapist, soonest session first, each row carrying the
  plan left by the last session note, how the patient responded, anything
  flagged to watch, and how many notes are on file.
- **The session note** (`session_notes`, fields in
  `src/lib/sessionNotes.ts`) is written from the session card itself right
  after the session - what was treated, techniques and dosage, how the
  patient responded, home exercise prescribed, plan for the next session,
  anything to watch, plus free text. It opens as a pop-up so it costs no
  navigation.
- **Only the treating therapist and admins can read it.** There is no
  patient select policy on the table, the patient's data export and print
  view exclude it, and the dialog says so to the writer. A formal
  medical-records request is a clinic process outside the app.
- **Editable for 24 hours, then locked.** Every edit inside the window
  copies the previous version into `session_note_revisions`, so a record
  can never be silently rewritten.
- **The patient gets a summary instead.** The same dialog has a band
  headed **Shared with the patient** - *What we did today* and *What to do
  before next time*, optional, 600 characters each - stored in its own
  table (`session_summaries`) that the patient can read and the note never
  touches. The patient sees it on their past session card with the
  therapist's name and date; the admin session drawer shows it to desks
  that manage Sessions. Same 24-hour edit window and revision history as
  the note, it cannot be blanked once written, and it goes through the
  contact scanner. See `docs/rules/clinical.md`.
- **Nothing is blocked on it.** Marking a session complete stays one tap;
  an unwritten note shows as "Notes to write" on the therapist's Overview
  and as a `needsYou` item in their feed until it exists.
- Admins see every note on the patient's condition detail screen, which is
  how the clinic can tell whether care is being delivered and documented.

**Nothing changes without saying what changed.** Every mutating control
raises a confirmation naming the thing and its new state - "Home visits are
on", not "Saved" - on all four dashboards. It is mounted above every route,
so it survives the refresh the control itself fires. The wording for all 43
admin settings lives in `src/lib/settingMessages.ts`, with a test that fails
when a setting an admin screen can write has no sentence.

**Nothing waits without saying so.** A teal bar runs across the top of the
viewport for any wait longer than 220ms - a navigation, a refresh, a save -
and every dynamic route has its own skeleton that streams in before the
page's queries resolve. The three role dashboards navigate with hard
anchors, so they mark the page as leaving on click; the public site reports
through its links.

**Every dashboard has a Refresh button** in its header - patient, therapist,
hospital and admin alike (the icon alone on a phone). It re-runs the page's server render and leaves the
screen's own state alone, unlike a browser reload.

**Dashboard information architecture.** Patient: Overview · Book a Session ·
Your Sessions · Packages · Payments · Health Profile · Edit Profile.
Therapist: Overview · Availability · Sessions · Earnings · My Patients ·
Edit Profile. Hospital: Overview · Refer a Patient · Your Referrals ·
Earnings · Edit Profile. Admin keeps its six sections
(`src/lib/adminNav.ts`).

These lists are the result of repeatedly merging entries that answered the
same question:

- Video sessions and home visits are one filtered Sessions screen on both
  the patient and therapist side (`SessionFilterList`).
- Calendar is a **view switch** on that same Sessions screen
  (`SessionsView`), not an entry of its own - a calendar is a way of
  looking at your sessions, not a different set of them.
- Programmes is a view switch inside the therapist's My Patients
  (`TherapistPatientsView`): the same people, grouped by package purchase
  rather than by name.
- Earnings absorbed Payout Receipts - one question, what am I owed and
  what have I been paid.
- The patient's three package entries became one Packages screen.

A patient's Edit Profile is a list of rows, each saying what is on file; a row
opens to read, and to change after **Edit**. Payments lists each receipt on one
line, and a tap opens its details.

Naming follows one rule per role, so no word carries two meanings: money
owed *to* you is **Earnings** (therapist and hospital alike), money going
*out* is **Payments** (patient), and the clinic's own books are **Money**
(admin). The hospital's Account Security entry became **Edit Profile**,
which is what the page now is: organisation details (admin-reviewed, since
patients are told who referred them), contact preferences, and account
security. A screen that can only ever be empty is not shown at all -
Payments appears once a patient has a session or a package.

**Dashboard navigation.** The patient, therapist and hospital dashboards are
sets of real pages - `/patient/dashboard/sessions`,
`/therapist/dashboard/earnings`, `/hospital/dashboard/referrals` and so on -
one per sidebar entry, the same as Edit Profile has always been. They used to
be anchors on a single very long page with the sidebar highlighting whichever
section was nearest the top as you scrolled, which read as the nav choosing
for you. Each dashboard has one server-only loader
(`src/lib/{patient,therapist,hospital}DashboardData.ts`) shared by all of its
routes, and a `*DashboardShell` component for the chrome.

**Dashboard Overview (all four roles).** Patient, therapist, hospital and
admin dashboards each open on the same Overview screen
(`src/components/dashboard/DashboardOverview.tsx`): headline figures,
a notification feed, and a quick-actions list. The figures differ per role
(a patient's sessions done and health-profile completeness; a therapist's
upcoming sessions, notes to write and money owed; a hospital's
referrals and revenue share; the admin's sessions today, queue totals,
money owed to therapists and cash to remit) but the layout, wording style and
components are identical. The admin's Overview is the first tab of
**Today**, ahead of the exhaustive Action Inbox.

The feed is derived rather than stored (`src/lib/dashboardFeed.ts`): every
item comes from rows the page already queries - appointment statuses,
condition change requests, payouts, referrals, `admin_activity_log` - so
there is no notifications table and nothing for a cron to write. Items that
still need the viewer carry `needsYou`, which pins them to the top and
drives the "N things need you" count; there is deliberately no read/unread
state.

**Health Profile and Pain Map.** Two linked but separate layers of a
patient's condition data, both surfaced on `/patient/dashboard/health-profile`
(patient), the therapist's `/therapist/dashboard/health-profile/[patientId]`,
and the admin's Health Profile screen (`/admin/dashboard/conditions/[id]`, opened from a patient's card; what is waiting is listed under **Today → Health Profile reviews**).

**The intake is per specialty.** A `patient_condition_profiles` row carries
`specialty` - `ortho`, `neuro`, `pediatrics`, `geriatric` or `cardiopulmonary`
- and that decides everything
about how the profile reads: which seven questions are asked, which summary
card renders, which four figures the snapshot strip shows, and what the
progress line plots. The original set only ever fitted orthopaedic patients:
every figure derived from it is a *pain* measure, and a stroke patient's
recovery is measured by independence and gait while a child's is measured by
milestones reached.

| Specialty | The seven | Its headline figure |
| --- | --- | --- |
| Orthopaedic | complaint, how long, 0–10 severity, painful areas on the body map, what worsens it, what helps, other notes | pain, from the Pain Map |
| Neurological | condition and onset, affected side, how they move indoors, 0–10 independence, symptoms present, falls in three months, main goal | `neuro_independence` |
| Paediatric | main concern, birth history, milestones reached, diagnosis, equipment, hardest day-to-day, goal (plus a caregiver "who is answering" pre-step) | milestones ticked |
| Geriatric ("Strength and balance care" to the patient) | main concern, falls in 12 months (with or without an injury), unsteady, worried about falling, walking aid, which of the Katz six they need help with, goal (plus an optional carer pre-step) | the STEADI fall-risk level, with the rule that decided it |
| Cardiopulmonary ("Heart and lung rehabilitation") | condition and when, beta-blocker, breathlessness (mMRC, plain words), home oxygen, the doctor's oxygen stop limit, goal (plus the surgeon's precautions after open-heart surgery, and the oxygen prescription) | the six-minute walk, against the patient's own oxygen limit |

None of the non-orthopaedic sets has a pain scale or a body map. Their keys
are namespaced (`neuro_*`, `peds_*`, `geri_*`, `cardio_*`) so that
`patient_condition_profiles.data` can stay one flat blob shared by all five: re-triaging a patient keeps the
previous specialty's answers on file rather than deleting them, and
approving a change *merges* rather than replaces.

**The therapist writes the first record; the patient is read-only until
then.** The flow, end to end:

1. A patient books. Their Health Profile says what happens next and offers
   the reports uploader - which stays open, and is the one useful thing
   they can do beforehand. No questions, no amber banner, and the overview
   figure reads `-` rather than `0%`: nobody has asked them for anything
   yet.
2. A therapist is assigned. A **Patient onboarding** task appears on their
   Overview feed and on My Patients, where those rows sort above everyone
   else with an amber "Needs onboarding" chip.
3. The therapist opens that patient's chart and answers four triage
   questions (`ConditionTriageDialog`) - age band, presenting problem,
   neurological signs, and, for a child, whether there is a developmental
   concern. Those *suggest* a specialty, with the reason shown; the
   therapist confirms or overrides. Geriatric (a falls referral, or 65 or
   older whose only sign is balance) and Cardiopulmonary (a heart or lung
   referral) are suggested only once an admin has switched them on - they
   start off - and a switched-off type is named in the reason instead. A fourteen-year-old with a sprained
   ankle correctly lands on orthopaedic, which is why the child question
   exists.
4. The dialog runs straight on into that specialty's own questions, in the
   same pop-up. Submitting **goes live immediately** - no review queue.
5. The patient's profile unlocks in that specialty's shape, and a feed item
   tells them so. From then on they can correct and add to it, and *their*
   edits queue for admin exactly as before.
6. A therapist can re-triage later from the same card. The previous
   specialty's answers stay in the row, hidden on screen and printed in the
   PDF under "Earlier profile" - and switching back to a condition type the
   patient had before opens its questions with those answers prefilled,
   ready to edit, rather than blank.

The two write gates are different because they record different things.
Onboarding and re-triage need only that the therapist is **assigned**
(`/api/therapist/condition-profile/onboard`): deciding what kind of case
this is, and writing down what the patient told you in a session you ran,
is the therapist's own clinical record - the same kind of thing a Pain Map
exam or a session note is. The access-grant queue also cannot sit in front
of the first record ever existing, and an admin approval in between would
leave the patient on a locked screen after their first session with nothing
happening. *Editing* a live record on the patient's behalf is editing their
own account of their history, and still needs an admin-approved
`condition_access_grants` request plus review. Live is not unrecorded:
every onboarding and re-triage writes an already-`approved`
`condition_change_requests` row, so it lands in the same Review History as
everything else.

- *The intake half* (`patient_condition_profiles`,
  `condition_change_requests`) is general history/severity answers. The
  orthopaedic set's `area_pain` reuses the same 17 regions and
  `BodyMapDiagram` as the Pain Map below, but is the *patient's own*
  self-report (0–10 per tapped area, `AreaPainPicker.tsx`) - a separate
  dataset from the therapist's clinical exam, so the two can be compared.
  Question wording and which questions are mandatory are admin-editable
  per specialty (`intake_question_templates`, keyed
  `(specialty, question_key)`), enforced both client- and server-side on
  submit. Help text, placeholder and short label are code-side and
  deliberately *not* admin-editable - only wording and required-ness are.
  The fill itself is a step-by-step pop-up, not a form on the page:
  `ConditionIntakePanel.tsx` shows only what's on file plus a button, and
  `ConditionIntakeWizard.tsx` asks one question per screen with
  plain-language help text, a progress bar and a review step. Seven fields
  at once read as paperwork; one at a time reads as a conversation. The
  therapist's own surfaces invert that on purpose - the triage dialog
  shows everything at once with headings, because a clinician filling this
  after every assignment wants to scan it. Answers autosave to
  `draft_data` as they are filled, so closing mid-fill loses nothing;
  reopening prioritises an in-progress draft, then a declined submission's
  answers, then the last approved data. Once live, the answers render as
  the specialty's own summary card - a chart, not a filled-in form - under
  a four-cell snapshot strip and a three-step explainer that says who
  writes which half of this screen.
- *Pain Map* (`pain_assessments`, `pain_map_question_templates`,
  `src/lib/painMap.ts`) is a 17-region clinical exam a therapist fills in
  after examining the patient - region-specific question sets with an
  admin-editable question bank, ending in a 0–100 pain percentage per
  region. **It is orthopaedic only.** A neurological or paediatric profile
  does not merely hide it: the page never queries `pain_assessments`, and
  both exam-submit routes refuse such a patient rather than accumulating
  rows nothing renders. Recording one starts from the figure - a tapped
  point opens the exam dialog on that area and side - and the dialog shows
  six questions with ready-answer chips (the box still takes free text),
  folding the other fourteen under "More questions". Those two specialties get a progress line anyway,
  read back out of the approved submissions already on file - independence
  over time, or milestones reached. The paediatric examination layer now
  exists on the server (`peds_assessments`, phase 5a, below); until its
  screens ship in phase 5b, `SpecialtyExamPanel` still says it is coming.

  **The neurological examination chart** is the neurological profile's
  exam layer (`neuro_assessments`, `src/lib/neuroExam.ts`, `NeuroExamPanel`).
  **Record an examination** opens a full-height dialog with a section strip
  (phone) or rail (laptop): tone on the Modified Ashworth Scale, power on
  the Oxford/MRC scale per myotome, reflexes 0 to 4+ and the plantar
  response, sensation (light touch, pinprick, proprioception) and
  coordination - all left and right, side by side on a wide screen and
  stacked per side on a phone - then balance (Romberg, sitting and standing
  grades, the Berg Balance Scale with optional item scores) and gait
  (pattern, aids, the 10-metre walk and Timed Up and Go), and notes. Every
  score is a segmented control on its own scale with each grade's meaning
  in the legend and on the control; the first segment is **Not tested**,
  kept apart from normal; **Mark the rest normal** fills only what was not
  scored; and each row shows what the previous exam found. The record then
  shows the latest exam as a summary - Berg band, TUG fall-risk line, gait
  speed band, left-right differences - with what changed since the exam
  before it, and earlier exams a tap away. It follows the Pain Map's rules:
  live with no review, append-only, recordable by an assigned therapist
  from a session that has started (or by an admin with the People scope),
  readable by the patient in their own words and included in their PDF.

  **Finishing a session needs this condition type's exam.** A therapist's
  **Done** opens the session note, whose first step is the patient's
  examination: the Pain Map for an orthopaedic patient, the neurological
  examination for a neurological one, the paediatric examination for a
  paediatric one. The session closes only once that exam has been
  recorded by this therapist since an hour before the slot - the note says
  so before sending anything, and `complete-session` refuses
  (`pain_map_required` / `neuro_exam_required`) if it is not. The window
  follows the debug bar's clock, and one layer never stands in for the
  other. Admins and no-shows are exempt.

  Unlike the intake, a Pain Map exam posts live immediately (it's the
  therapist's own clinical judgement) and needs no access grant - a
  therapist assigned to the patient can record what they found, the same
  rule session notes use. Rows are append-only so the patient's dashboard
  can show a trend against the previous assessment for that region. The
  patient can only view this, never edit it. Admin can also post an entry
  directly (`/api/admin/pain-assessments/submit`), through the identical
  dialog so the two can never drift apart.

  Recording an exam happens in `PainExamDialog`, opened from the one body
  map by **Record an exam** or by tapping a region. The region is chosen by
  tapping the figure or picking a chip - never a dropdown - and stays in the
  dialog's header, alongside what that area scored last time, while the
  clinician works. The twenty questions are grouped into *What they
  describe · What sets it off · Pain on testing · Your findings*
  (`PAIN_EXAM_GROUPS`) instead of listed flat, and nothing is required.

  **Everything on screen is out of ten.** The exam is stored as a 0–100
  percentage while the patient rates their own pain 0–10, and printing both
  raw put "How you rate it 6/10" next to "Last exam found 34%" in the same
  row of figures. `formatPainOutOfTen()` is the single display helper; the
  stored column is untouched. All three surfaces
  render the same tap-point body diagram
  (`src/components/profile/BodyMapDiagram.tsx`, a jointed lay figure rather
  than a muscle chart - every joint doubles as a clinical landmark) via the
  shared `PainMapExplorer`/`PainMapView`; tapping a point in fill mode
  (therapist or admin) picks that region+side directly instead of a manual
  dropdown, and tapping an assessed point in view mode (patient/admin)
  opens a popup with that region's detail.

  **Outcome measurements and milestones** (Health Profile redesign; the
  server side is in, the screens follow). Standardised tests - walking
  speed, Timed Up and Go, LEFS, the six-minute walk and the rest of
  `src/lib/outcomeMeasures.ts` - are recorded in one append-only
  `outcome_measurements` table by the assigned therapist from a started or
  delivered session (`/api/therapist/measurements/submit`) or by an admin
  (`/api/admin/measurements/submit`), never by the patient. Pain stays on the
  Pain Map, and an ordinary neurological patient's TUG and 10-metre walk stay
  on the neurological exam; a Parkinson's patient (a neurological record whose
  intake says so, `profileKindFor`) records both here with ON/OFF, the last
  dose and three trials. The patient's goal, in their own words, and the
  milestones towards it are planned by the assigned therapist
  (`/api/therapist/care-goals/save`, `/api/therapist/care-milestones/save`); a
  measurable milestone is marked reached with the measurement that proves it,
  and a reached one stays reached unless an admin reopens it with a reason
  (`/api/admin/care-milestones/reopen`), which leaves a permanent record.
  Licensed scales (Barthel, Oswestry, MDS-UPDRS III...) ship switched off;
  the Master Admin switches one on under **Settings -> Clinical questions ->
  Scales that need a licence** once the clinic holds the licence. Goals and
  milestones are therapist-authored; the back office does not edit them.
  The assigned therapist (or an admin) sets which phase of the course the
  patient is in and may overrule the computed status pill with a reason of at
  least 10 characters (`/api/therapist/care-status/set`,
  `/api/admin/care-status/set`); each change is an append-only
  `care_status_events` row, so the history of who said what and why is kept.
  On the 30-second chair stand a "used arms" tick scores 0 and keeps the
  count done with the arms beside it. The six-minute walk's predicted-distance
  formula is chosen under **Settings -> Clinical questions -> Six-minute walk
  formula**; until one is, the walk shows no percentage of
  predicted. Rules: `docs/rules/clinical.md`, `docs/rules/admin.md`.

  **Parkinson's (phase 4a, server side).** The neurological questions start
  with an optional **Condition group**; choosing *Parkinson's disease* adds
  five follow-ups (year diagnosed, medicine times, how often the feet feel
  stuck, worry about falling, the hardest thing day to day) and makes the
  record the Parkinson's sub-profile, with its own tests and thresholds.
  Existing neurological patients are not asked to look again. A patient (or
  family member) writes freezing episodes, falls and near-misses in their
  own diary (`/api/patient/diary/add`); the physiotherapist confirms an
  entry (`/api/therapist/diary/confirm`) but never edits it, and everything
  drawn from it is marked "patient reported". "Where things stand" is now
  written by the physiotherapist (or the clinic) under **Phase and status**;
  the sentences worked out from the numbers are a draft to start from and,
  with nothing written, a fallback labelled as automatic. Parkinson's test
  results are only compared between readings taken in the same medication
  state (ON with ON, OFF with OFF).

  **Neurological and Parkinson's screens (phase 4b).** A neurological
  patient's Health Profile (patient page, therapist chart, admin detail) now
  opens in the same layout as the orthopaedic one: header, *Where things stand*
  (under the physiotherapist's name and date), four key numbers (independence,
  balance, walking speed, falls; for Parkinson's Up-and-go, freezing a week,
  walking speed, falls), the examination as the picture (First exam / Latest, the
  affected-side figure, the walking ladder from FAC, walking-speed zones), the
  diary, the graph (Berg, walking speed and Up-and-go come from the
  examinations, the rest from recorded tests), steps and measures. The patient
  writes a fall, a near miss or - for Parkinson's - freezing with **Log ...**;
  the assigned therapist **Confirm**s entries; an admin only reads. A fall moves
  the status pill to *Needs attention* only after a physiotherapist has
  confirmed it. The patient's PDF carries the diary as counts. Rules:
  `docs/rules/clinical.md`.

  **Paediatric examination (phase 5a, server side).** A child's examination
  records the six WHO movement milestones (sitting without support,
  hands-and-knees crawling, standing and walking with help, standing and
  walking alone): each *not yet*, *emerging* or *achieved*, with the date
  first seen and whether the physiotherapist saw it or the parent reported
  it; a milestone nobody looked at is "not assessed", never "not yet". GMFCS
  (Level I-V) for a child with cerebral palsy and an orthoses and equipment
  note are optional. Standing time and independent steps are recorded with
  **Record a test** (best of three), not in the examination. The child's age
  is shown both ways - chronological and corrected for prematurity while
  under two and born before 37 weeks - from the date of birth on the patient
  record and the intake's new optional **Weeks at birth** question; each
  milestone is placed against its WHO window, gently worded for the family,
  with a clinicians-only prompt when a child is not walking alone by 18
  months corrected. Every threshold is to be verified by a senior
  physiotherapist. Routes: `/api/therapist/peds-assessments/submit` (assigned
  therapist with a started session) and `/api/admin/peds-assessments/submit`
  (People scope, audited). The family's PDF prints the latest examination.
  A paediatric Done requires the examination (the note dialog's
  "Record the paediatric exam", phase 5b). The paediatric Health Profile is
  the milestone-window chart (one bar per WHO milestone, a marker for the
  child: solid seen, hollow told by parents, dashed ring approximate), with
  the parent's list of what the child does on their own; a date of birth
  that cannot be a child's is not charted (a card for the clinician, a
  neutral line for the family). There is no paediatric diary and no screen yet
  to edit a date of birth (a patient's change goes to the clinic to approve). Rules: `docs/rules/clinical.md`.

  **Strength and balance care and Heart and lung rehabilitation (phase 6a,
  server side; the screens are 6b).** Two more condition types, off until an
  admin ticks them on Settings -> Clinical questions. Neither has an exam
  before Done. A geriatric record's fall risk is the CDC STEADI level with
  the rule that decided it - two falls, or one with an injury, in 12 months
  keeps it high whatever the four tests show, and "tests in the safer range"
  is said separately - and only falls a physiotherapist confirmed count. A
  heart and lung record checks every session against the patient's own
  oxygen stop limit (the doctor's, else 88% for a lung condition and 90% for
  a heart one, marked as a default), a resting heart rate over 120 and a
  blood pressure over 180/100; a beta-blocker means the talk test, never a
  heart-rate target; the surgeon's breastbone precautions run to their end
  date; the patient logs active minutes against the WHO's 150 a week. The
  PDF export prints both. Rules: `docs/rules/clinical.md`.

  **The guided video assessment (phase 7a, server side; phase 7b, the session
  cockpit and the patient's companion screen).** Every measurement in a
  video session happens live, led by the physiotherapist - nothing relies on
  the patient measuring alone, and the video itself stays on Google Meet. The
  therapist runs one protocol per condition type (`src/lib/sessionProtocols.ts`:
  knee pain first, then joint or back pain, neurological, Parkinson's,
  paediatric, falls and strength, heart and lung) one step at a time: a short
  script to say, a set-up checklist to tick, the right tool, and Stop test,
  Skip or Save and next. The server, not the screen, refuses what the order
  does not allow: no step after the safety check until every red-flag
  question is answered, no test once one is answered yes, no save before the
  step's set-up (with its helper, where one is needed) is ticked, and on the
  heart and lung protocol no exercise until the resting heart rate, blood
  pressure and oxygen read off the patient's own devices on camera pass the
  pre-exercise check. Stop test throws the reading away. The patient's
  companion shows only the step name, one instruction, a moving picture of
  the step and a clock - never a result - and has nothing to press. When the run ends
  the physiotherapist gets a draft *Where things stand* built from what was
  saved, to edit and save as their own. Vital signs read off the patient's
  own device are labelled so on the graph, the table and the PDF. Every step
  is marked to be verified by a senior physiotherapist. Routes:
  `/api/therapist/assessment-runs/{start,event,display,end}`, plus `runId` and
  `stepId` on `/api/therapist/measurements/submit`, and
  `/api/patient/assessment-display` (the companion's three-second fallback),
  and `/api/patient/session-ready` (the patient's *I'm ready*, below) with
  `/api/patient/session-ready/answers` (their everyday answers).
  **The two screens.** The physiotherapist's cockpit
  (`/therapist/dashboard/assessment/[patientId]`) is built to sit on a second
  screen next to Google Meet: the steps across the top, the current step as one
  card (what to say in large type first, then the set-up checklist that must be
  fully ticked and the right tool in the same place), one **safety strip** above
  it (safety status, the "someone beside them" rule where a test needs it, *Stop
  at once if* and the *Before you start* notes, red only when something needs
  action) and always the same three actions - **Stop test**, **Skip** and one
  big **Save and next**, which stays grey, with a line saying what is missing,
  until the set-up and a result are in. The patient's screen follows the test by
  itself - Get ready when a step opens, Go when a timer starts, Done when it
  ends, Get ready again on *Redo this attempt*, Rest on Stop test - so above the
  actions there is just one line saying whether the patient is following, with
  the manual controls folded behind *Patient screen: Auto*. Beside it: today's
  results as they are saved and a small preview of what
  the patient sees. On a phone the results and preview fold away under the
  step. The start screen shows who, the assessment chosen for the condition
  (*Change* where there is a choice), *Before you start* in one line and one
  **Start guided check** button; the patient screen is optional, folded under
  it with the one short link, `/screen`. The day's tests run sitting first,
  then lying, then standing and walking, so the patient lies down and gets up
  once. The patient's screen
  (`/patient/dashboard/session`) is dark and large, shows one instruction, a
  picture of the position (or, when the step asks for a number, the 0-10 or 0-4
  scale, with nothing marked on it) and a giant clock, has nothing to press but
  **हिन्दी** (each line in Hindi with the English under it, where the clinic
  offers Hindi),
  follows the physiotherapist live and polls every three seconds if the live
  connection is down. With no check running it says *Your physiotherapist will
  start soon* and *Keep your video call open.*; if it cannot load the screen it
  says *We couldn't load your screen. Trying again…* instead. While a check is
  live every patient page carries a teal banner under the header that stays as
  the page scrolls - *Your guided check is live*, the step the physiotherapist
  is on and **View** (wider screens add *Session ends 6:30 pm*, which reads
  *Session ended* once that time passes); tapping it opens the check. It goes the moment the
  physiotherapist ends the check, or a set number of minutes after the
  session's end time if nobody does (Settings -> Clinic -> Booking, *Live
  Check Banner*, default 10, 0 = at the end time). On a phone the check itself
  offers the second-device help behind *Use a bigger screen*: one device is
  the normal case.
  **Measuring with the patient's camera.** On a step the camera can measure
  (a joint range the body tracker draws, or the forward bend) the step's
  recorder offers **Ask the patient's camera**. The patient's screen then
  opens a camera panel over the check: the first time in a check it explains
  that the picture stays on their device and only the number is sent, with
  **Turn on camera** and **Not now**; later asks start the camera straight
  away. The patient holds still at the end of the movement and the number
  appears on the physiotherapist's step (*Patient's camera reads 112°*, an
  estimate), who taps **Use this** to put it in the reading box - marked as
  estimated over video - or ignores it; nothing is saved until the step is.
  On a phone already in the call the panel says to turn the call's video off
  for a moment, or to open the check on a second device. The image tool also
  gains **Find the points for me**, which places the landmarks on the photo
  for the physiotherapist to check. Rules: `docs/rules/clinical.md`
  *Measuring with the patient's camera*; what every test and exercise can do
  on camera: `docs/audit/CAMERA-LIBRARY-2026-12.md`.
  **Measuring on the call (trial: the knee bend).** On a laptop the knee
  bend step offers **Measure on the call** first, with the two other ways
  folded under *More*. The physiotherapist picks the Google
  Meet tab once; the patient's video then appears beside the reading box with
  the leg's lines and the live angle on it. When the patient holds still the
  number is held and **Use this** fills the box. The patient opens nothing and installs nothing, and the video is
  read on the physiotherapist's computer only, never recorded. Rules:
  `docs/rules/clinical.md` *Measuring on the call*.
  **The whole check inside the call.** On a laptop, **Show it on the call**
  above the three actions opens the *Patient view*, a plain window to pick once
  in Meet's *Share screen* and leave up. A patient with only one phone then
  sees every step there - the instruction, the picture, the clock, and on the
  knee bend their own leg with the angle - in English or Hindi, without leaving
  the call.
  **Around the call.** From two days before a video session the patient's
  Overview shows *Get ready for your session*: the few things to have to hand
  for their condition (a sturdy chair against a wall, a towel, somewhere
  to lie down for a knee check), one **I'm ready** button, and the day-before reminder
  email points to it. The physiotherapist's start screen then says *Priya is
  ready · ticked the get-ready list at 5:52 PM*. For a knee, hip or ankle the
  same card asks the twenty **everyday questions**, one tap each and saved as
  they go; that step of the check then opens filled in, with the hardest tasks
  named, for the physiotherapist to go over and save. At the end of the check the
  physiotherapist has **one wrap-up form** in the page - the session note and
  the patient's summary, filled in from the check where blank - and one **Save
  and close session**; *Where things stand* is optional, folded below. For a
  week after, the patient's Overview shows *Your session recap*: what was
  done, before next time, the home exercises and the next session. Rules:
  `docs/rules/clinical.md`.

  **Home exercises (phase 7d).** After the summary, every guided
  check ends with a *Home exercises* step, taught now or *Later* (which
  finishes the check). The physiotherapist picks up to three exercises from the clinic's library
  (`src/lib/exerciseLibrary.ts`: a starter set for each condition type, each
  with a plain name, a demo picture, three to five short steps, a default dose
  and a safety line, every one marked to be verified by a senior
  physiotherapist), sets the dose (sets, repetitions or a hold, times a day,
  days a week, an optional two-sentence note), shows the patient a demo on the
  companion screen - the library's picture and steps, never typed text -
  watches them do each one on camera and marks it *performed correctly*,
  *needs practice* (with one coaching cue from a fixed list) or *not
  attempted* (with a reason). A mark made by mistake is fixed with *Fix this
  mark*: a new record with one of three fixed reasons, the first kept on the
  record; the patient sees only the latest. The server refuses an exercise not offered for
  the patient's condition type, one their Health Profile rules out (a high
  falls risk, the surgeon's precautions after open-heart surgery, not being
  able to stand), and an exercise that needs another adult beside the patient
  unless that helper was ticked on the step. Saving makes a new version of the
  plan that replaces the last one (history kept); the patient reads their
  current plan on their dashboard - the picture, the steps, the dose in plain
  words and when they practised it with their physiotherapist - and never has
  to fill anything in. The session's draft *Where things stand* says what was
  taught and what needs more practice. This is **Home exercises**, not a
  *care plan* (the programme recommendation). The session note keeps its own
  free-text home exercise field. Routes:
  `/api/therapist/exercise-plans/publish` and
  `/api/therapist/assessment-runs/teach`. Rules: `docs/rules/clinical.md`,
  "Home exercises". The screens: the cockpit's teach tool (pick from the
  library, set the dose with big steppers, *Use this plan*, then *Show the
  demo*, *Your turn* and one row of three marks), the 36 line pictures, the
  companion's demo, the patient's *Your home exercises* card on My progress
  (parent's voice for a child; nothing to report, and *I've done these today*
  is a note kept on their own device) and a read-only *Home
  exercises* section on the therapist's chart and, read only, on the admin's
  patient detail (People scope), plus one calm *Your home exercises* row on
  the patient's Overview linking to the card. A mark is not corrected in the
  app yet (it needs a schema change).

Both question banks (Health Profile and Pain Map) are managed from
one place - **Settings → Clinical questions** (`QuestionBankManager.tsx`; People → Patients links to it for Master Admin), not per-patient -
since question wording/required-ness is global config, not something tied
to one patient's record. The intake bank has one tab per specialty, and
above it sit the toggles for which specialties triage offers. Switching one
off removes it from that picker only: an existing profile carrying it keeps
rendering exactly as before, and a therapist re-triaging such a patient is
still offered it. Orthopaedic can never be switched off, or triage would
have nothing to land on.

`condition_access_grants` gates one thing: a therapist *editing* a live
record on the patient's behalf. Read access is automatic for the patient's
assigned therapist, and so are the two writes that are the therapist's own
clinical record rather than an edit to the patient's account of
themselves - onboarding/re-triage and a Pain Map exam. "Assigned" means the
therapist has ever had an appointment with the patient, or holds a
package's `locked_therapist_id`. Edit access is exclusive to one therapist
per patient at a time - approving a new therapist's request automatically
revokes any other therapist's currently-approved grant for that patient.

**Every dashboard has a tutorial.** A patient's, therapist's or hospital's
first visit opens an animated tour over the dashboard (`src/lib/tutorial.ts`
for the content, `src/components/tutorial/` for the stage and scenes). It is
told with **dummy data** - a pretend patient, Priya, her therapist Dr
Ananya, one session and one programme - so nothing on screen is the
person's own, and **Done** fades it away to reveal their real dashboard.
Each chapter plays a scene of the real screens in miniature, and the scenes
move: a session card goes from *Payment not completed* to *waiting for a
therapist* to *confirmed* to *Tap to Join* to *completed and rated*; a
health profile goes from locked, to *Your health profile is ready*, to an
edit *Waiting for the clinic to approve*; a referral steps through its five
statuses. The patient's and the therapist's tours both explain the health
profile end to end - who fills it first (the therapist, at the first
session, with no review), what the patient can do before that (upload
reports), the Pain Map and the progress chart, and how later changes go
through the clinic.

**Skip** asks once ("You can replay any part of it later") and is as final as
Done: either records `profiles.onboarding_seen_at` through
`/api/dashboard/tutorial-seen`, and the tour stops opening by itself. An
admin viewing as the person neither triggers it nor uses it up. Afterwards an
**(i)** beside every page title, on the key cards (sessions, programmes,
earnings, referrals, the progress chart, session notes) and on every Home
feed update replays just the chapter that explains it. It honours reduced
motion. The persistent "complete your health profile" banner is separate and
keeps nudging on intake status regardless.

Beyond the core workflow, a few surfaces exist specifically to make the
data useful once it's collected, not just to collect it:

- **One body map, two views** (`PainMapExplorer.tsx`) - the exam figure
  (`PainMapView.tsx`) with a switch to the comparison
  (`PainComparisonView.tsx`), where the patient's self-reported `area_pain`
  and the therapist's clinical Pain Map sit on one figure (fill = clinical
  finding, blue ring = patient also flagged it), so it's obvious where the
  two agree or don't. The switch only appears once the patient has marked
  areas of their own. Under it, `RegionStandingsList.tsx` ranks every
  examined area worst-first with its trend. Shown to patient, therapist,
  and admin.
- **Progress line** (`PainTrendChart.tsx`) - the average pain percentage
  recorded at each exam, oldest to newest, answering "am I getting better?"
  in one line. Deliberately one series: the patient's own 0–10 severity is
  a different scale and never shares the axis.
- **Point of care** - the therapist's Assigned Sessions cards link straight
  to that patient's Health Profile. That list sorts anyone still needing
  onboarding to the very top with an amber chip, ahead of "seeing them
  soonest": until their record is written, that patient's own profile is
  locked and there is nothing in the chart to prepare from. Below them,
  patients with no *approved* access grant yet are flagged "New" (a
  merely-requested grant still counts) so a first-time assignment doesn't
  go unnoticed. The admin's People → Patients directory has the same queue as
  an "Awaiting first record" Health Profile filter, beside a condition-type filter and chip.
- **Admin audit trail** - a direct intake edit (`ConditionDirectEditForm`)
  also inserts an already-"approved" `condition_change_requests` row, so it
  shows up in the same Review History as every reviewed submission instead
  of silently overwriting `data` with no record of the prior value.
- **List search/filter/sort** (`ConditionsListFilter.tsx`) on the Patient
  Conditions tab, and an aging flag ("Waiting N days") on a pending request
  once it's sat for 3+ days.
- **Paged, filterable lists everywhere** - every list in the app (admin
  tables, the patient's and therapist's sessions, receipts, referrals,
  activity feeds, catalog managers) ends with the same control: a
  "Show N per page" field with Previous/Next that grey out at either end,
  and a count of what is in view. Lists whose rows have an obvious
  dimension also carry filter chips above them (pending applications by
  therapist/patient, referrals by status, payouts by whether anything is
  owed, catalog entries by whether they are shown on the site). Filtering,
  totals and the exports always run over the whole set, never the page.
- **Admin data exports** - every downloadable table in the admin back
  office (All Sessions, the receipts log, patient/therapist payment
  history, the therapist and patient ledgers, both package-purchase
  tables, and the activity log) offers **CSV** for a spreadsheet and
  **PDF** for a person, built from one column definition per table
  (`DataExportButtons` → `/api/admin/export-pdf`, `src/lib/tablePdf.ts`).
  Both always contain exactly the rows on screen with the filters in view
  applied, and the PDF prints the range or filters it was scoped to.
- **Patient data export** (`/api/patient/condition-profile/export`) - a
  typeset **PDF** of the patient's own intake, every Pain Map exam and the
  reports they have on file, downloaded as `Name_PatientCode.pdf` (e.g.
  `Priya_Sharma_PT0042.pdf`). Its header names the specialty (a receiving
  clinician needs to know which question set produced these answers) and,
  for a child, who answered. The examinations section is omitted entirely
  for a non-orthopaedic profile rather than printed empty, and a
  re-triaged patient's earlier answers are printed under "Earlier
  profile" - an export handed to another clinician that silently loses a
  whole prior history is a clinical loss, not a simplification. Built server-side with `pdf-lib` in
  `src/lib/healthProfilePdf.ts`; the standard PDF fonts encode WinAnsi
  only, so every string is transliterated first and a name in a
  non-Latin script degrades rather than throwing. `?format=json` still
  returns the raw structure for machine-readable portability, and Print
  still uses the browser's own print dialog for the screen as it stands.
  Session notes are excluded from all three. No deletion path yet - that's
  a retention-policy decision for the practice, not something to build
  without that call being made first.
- **Test reports and scans** (`patient_medical_documents`,
  `MedicalDocumentsPanel.tsx`) - the patient uploads X-rays, MRI reports,
  blood tests, prescriptions and referral letters onto their own Health
  Profile, and the assigned therapist and admin can open them from the
  same chart. The files live in a **private** `medical-reports` Storage
  bucket and only their metadata is in Postgres; reads go through
  `/api/medical-documents/view`, which authorises with the caller's own
  RLS-scoped client and then mints a 120-second signed URL. Uploads are
  capped at 10MB per file and 20 files per patient, restricted to PDF and
  photo types, and photographed reports are re-compressed in the browser
  first. Uploading and deleting are the patient's own - a therapist and an
  admin read only, and the table has no update policy at all.
- Pain Map's popup shows a full per-region history list and a trend
  sparkline (not just the latest-vs-previous arrow), and who posted the
  latest entry (therapist or admin).
- `area_pain` entries can carry an optional free-text note per area (e.g.
  "started after a fall"), shown alongside the pain score everywhere it's
  displayed.
- The admin Patients tab shows a compact severity
  signal - self-reported severity and pain-area count - right where admin
  already manages patients, without a separate trip.

Deliberately not done: a hard gate blocking booking on intake completion
(a real business-risk decision, not something to make unilaterally - the
dashboard banner and the dashboard tutorial are the current nudge mechanism), and
push/email notifications for any of this workflow's state changes (separate
planned work).

## The public site

Eight pages - `/`, `/conditions`, `/how-it-works`, `/home-visit`, `/team`,
`/faq`, `/hospitals` - rebuilt around one rule: a visitor should be able to
tell what each page is for with the text blurred out.

They share a design system in `src/components/marketing/` rather than each
having its own layout:

| Piece | What it is |
| --- | --- |
| `PageHero` | Opening screen: eyebrow, one headline, one sentence, up to two CTAs, a photograph, an optional one-fact overlay card. |
| `TrustBar` | The same four reassurances under every hero, so a visitor landing deep from search gets the same footing. |
| `Section` | One band = one idea. An eyebrow, a short heading and **one** sentence. `tone` picks plain / tinted / a floating white panel. |
| `PhotoTile` | A photograph that is also a link. One line of text. `wide` fills a whole grid row. |
| `SplitFeature` | Photo beside a short claim and up to three bullets, for the few things a card grid cannot carry. |
| `StepStrip` | A process as numbered photographs, all visible at once. |
| `IconCard` | One fact: tinted icon, short title, one line. |
| `ExploreGrid` / `ExploreSection` | The site's index as photographs. |
| `CatalogImage` | The cover slot on a programme or package card - the admin's photo when set, one shared tinted placeholder when not. |
| `TreatmentGoals` | What treatment works towards, for six kinds of care, one at a time: a sweep from the first visit to the goal (sample patients, "results vary"). Loops through all six while on screen; a tapped kind of care stops it there until the page is reloaded; still under reduced motion. Replaced `CareAreaShowcase`. |
| `Testimonials` | Patient quotes with portraits, shared by Home and `/mission`. |
| `ClosingCta` | Every page ends the same way: one sentence, one action. |

### The opening splash

Every page under the root layout paints a full-screen brand greeting -
the site name, the line **"Movement Is Medicine"** - for a beat (no more
than about 0.6 seconds on a public page; the admin's longer hold applies in
the signed-in workspaces), then dissolves into the page underneath, which was fully rendered
the whole time.

It shows on the **first load of a browser tab**, and again when a tab left
in the background for more than fifteen minutes is returned to. It does not
show on an internal navigation, a reload of the same tab, or a quick flick
away and back: someone approving a UPI payment in their bank's app comes
back mid-checkout, and a splash over a payment in progress is the failure
this rule exists to prevent. Visitors who have asked their system for
reduced motion never see it at all.

**The admin controls it** from Settings → Public site → **Opening Splash**,
which writes four `site_settings` columns:

| Setting | Column | Default |
| --- | --- | --- |
| Whether it runs at all | `splash_enabled` | on |
| The name above the line | `splash_brand_line` | blank - follows `site_name` |
| The line it says | `splash_phrase` | "Movement Is Medicine" |
| How long it holds before fading (clipped to ~0.25 s on public pages, so hold + fade stay under ~0.6 s) | `splash_hold_seconds` | 1.5 |
| Minutes away that earn a second greeting | `splash_revisit_minutes` | 15 |

Leaving the **name** blank means the splash prints the site name from Brand
& Contact Details, so the greeting and the header cannot drift apart on
their own; fill it in only when the splash should say something the navbar
does not. Setting the minutes to **0** means "greet the first load of a tab
only".
There is deliberately no value meaning "greet on every tab focus" - that is
the setting that would splash over a payment in progress. Switching the
splash off removes the overlay and its boot script from the page entirely
rather than hiding them.

The hold and the fade are a CSS animation, not a timer that starts after the
page hydrates: the inline boot script writes `--splash-hold` and
`--splash-fade` on `<html>` before first paint and the stylesheet does the
rest, so the sheet leaves on schedule even on a slow connection. The fade
length is **not** admin-configurable on purpose (`SPLASH_FADE_MS` in
`src/lib/splashScreen.ts`, written to `--splash-fade`); the component only
clears the `data-splash` attribute afterwards.

The defaults every caller falls back to (including a database that has not
run the migration adding those columns) live in `src/lib/splashScreen.ts`;
the component is `src/components/system/SplashScreen.tsx` and the admin form
is `src/components/admin/SplashScreenForm.tsx`.

**The index is defined once.** `src/lib/marketingNav.ts` holds the seven
pages with a one-line purpose each. The header nav, the footer's Explore
column, the home page's connector grid and the "Where to go next" strip on
the other six all read it, so they cannot disagree about what pages exist or
what they are called. Home Visit is dropped from all of them when the admin
master switch is off, since `/home-visit` 404s in that state.

**Scrolling the home page** goes: hero → trust bar → the two delivery modes →
**our mission** → what we treat → how it works → programmes → packages →
reviews → **the connector grid for every other page plus booking** →
closing CTA.

The mission band sits before the conditions band deliberately: a visitor
deciding whether to trust a clinic they cannot walk into asks "who are
you" before "do you treat my back". It gives the mission and vision in
full - two sentences, and paraphrasing them would only weaken the claim -
and reduces the four promises to their titles, each linking to
`/mission#what-we-promise`. That split is what keeps it a connector rather
than a second copy of the page.

### Mission & Vision (`/mission`)

The practice's own answer to "who are you and why should I trust this". Its
copy lives in `src/lib/mission.ts` rather than in the page, because the
mission, the four promises and the three limits are the wording most likely
to be argued over and should be editable without touching a layout.

**The mission and the vision themselves are an admin setting.** Settings →
Public Site → **Mission & Vision** writes `site_settings.mission_statement`
and `vision_statement`, and both this page and the Home band render what is
stored. Blank is a real value meaning "use the wording in
`src/lib/mission.ts`", so clearing a box is how an edit is undone rather than
an error - the same convention the opening splash's name line follows. The two
lines are read in their own call (`readMissionCopy()`), which falls back to
that wording if the column is missing or the read fails, and saving
invalidates both `/` and `/mission` so the new sentence reaches visitors at
once rather than when the five-minute ISR window happens to lapse.

**The four promises and the three limits are editable too**, as rows in
`mission_principles` - one table for both bands, keyed by `kind`, with a title,
a line under it, an icon from a fixed picker, an on/off and a hand-set order.
One manager component serves both, on the same Settings → Public site screen.
Three behaviours are worth knowing:

- **An empty band shows the wording this repository ships** (`PRINCIPLES` /
  `COMMITMENTS` in `src/lib/mission.ts`), resolved per band - so a database that
  has not applied the schema, a freshly reset one, and a clinic that has not
  opened the screen all render the original copy rather than a heading with
  nothing under it. Deleting the last promise is allowed; the shipped four come
  back, and the screen says so before you confirm.
- **Switching every row off is different, and is respected.** That is a
  decision, so the band disappears from both pages along with its entry in the
  section rail.
- **Ordering is one save.** The arrows rearrange the list in the browser and
  **Save order** publishes it; the reorder renumbers the whole band, because a
  pairwise swap of two rows sharing an order silently does nothing.

Two rules shaped it:

- **Every promise is a rule the platform already enforces** - the 24-hour
  refund window, the one-therapist lock on a package, the PDF export, the
  private scan bucket. Nothing on that band is an intention.
- **The limits are on the page, not buried in the FAQ.** A clinic that says
  what it will not do is more believable than one that claims everything.

It closes on the testimonial band, so the promises are immediately followed
by whether patients say they held.

#### About the seeded testimonials

`schema.sql` seeds five sample testimonials into an **empty** `testimonials`
table so the Home and Mission bands can be reviewed populated. **They are
illustrative copy, not real patients** - the practice has not launched. Delete
them or edit them into real ones as consent comes in; the `where not exists`
guard means a re-run never brings them back once the table has any row.

Only publish a patient's photo and words with their agreement. The admin form
says so at the point of entry.

### Where images come from

Two sources, and the difference matters when planning a shoot:

| Slot | Source | Who changes it |
| --- | --- | --- |
| Page heroes, delivery modes, the four steps, the six care areas | Files in `public/photos/`, registered in `src/lib/marketingPhotos.ts` | A developer, in a commit |
| Programme cards, session packages, home-visit packages | An upload on the row, in the `catalog-images` bucket, positioned by `image_focal_x` / `image_focal_y` | An admin, in Site Content - no deploy |

The catalog rows are admin-owned on purpose: programmes and packages are
created and retired without a release, so their imagery has to move at the
same speed. Every one of them falls back to `CatalogImage`'s placeholder, so
a new programme is sellable the moment it is created and gets its photograph
whenever someone has one.

**They are uploaded, not pasted.** `image_url` used to be a text box an admin
put a link into, which cost twice: nobody pastes links, so the site shipped
with no photographs at all - and every cover that did exist lived on a host
this clinic does not control. Uploads go through
`/api/admin/upload-catalog-image` into the clinic's own public bucket: a route
rather than a browser-side upload, because "an admin who can manage the
catalogue" is a scope this app enforces in routes and not in RLS, and the
route is what makes the upload scope-guarded, size- and type-capped (JPG, PNG
or WebP up to 5 MB) and audited.

**And positioned rather than cropped.** A cover renders with
`object-fit: cover`, and the card is 4:3 where the detail dialog is 16:9, so a
photograph whose subject was not dead centre lost a head to one of them. The
admin drags the picture inside a fixed card frame and the result is saved as
two percentages rendered as `object-position` - correct at every ratio,
including ratios added later, where a crop would have baked one shape into the
file. The default is dead centre, which is what `object-fit` already does, so
no existing cover moves.

**Still to shoot** (currently placeholders): a cover per programme, and a
cover per package. Landscape, at least 1200px wide, same screen-led direction
as the rest of the site.

### Photography

Every photograph is a static import registered in
`src/lib/marketingPhotos.ts`, with the files under `public/photos/`. Static
imports rather than string paths so Next reads real dimensions at build time
(no layout shift, no hand-maintained width/height) and generates the blurred
placeholder; a missing file becomes a compile error instead of a broken image
in production. Pages name a `PhotoId` and never import a file directly.

**Every photograph shows a screen, except the two home-visit ones.** The
clinic sells video consultations, so a patient exercising to an open laptop,
a clinician with the patient live on screen, or a scan marked up on a tablet
is what the imagery shows throughout. `hero-home-visit` and
`mode-home-visit` are the only in-person shots, because home visits are the
only in-person mode. When replacing a photo, check the *cropped* result: a
source with the laptop low in frame loses it to a centre crop and quietly
turns the site back into a walk-in clinic.

**Every photograph shows a face, and the face is warm.** Backs of heads, a
hand on a phone and an empty desk read as stock filler - a patient cannot
tell what the service is from a picture with nobody in it. Each image shows
a person mid-session who looks glad to be there, or the clinician they are
speaking to. The clinician reading a scan (`reports`) is the deliberate
exception: concentration is the reassuring expression there.

Each entry carries a `photoAlt` describing the picture, kept separate from
the `blurb` describing the page - passing the blurb as `alt` announced the
same sentence twice to a screen reader.

The images shipped here are licence-free stock (Pexels licence: free for
commercial use, no attribution required) standing in for the clinic's own
photography. **Verify licensing against your own requirements before
launch**, and replace them by dropping a file of roughly the same aspect
ratio over the existing name - no page or component changes.

## Project layout

```
src/app/                 App Router pages, layouts, and API route handlers
src/components/          UI components (admin/, auth/, booking/, catalog/,
                         dashboard/, home/, hospital/, marketing/, profile/,
                         motion/, system/, visuals/)
src/components/marketing/ The eight public pages' shared design system
src/lib/                 Domain logic, formatting, and Supabase clients
src/lib/marketingNav.ts  The eight public pages + booking, defined once
src/lib/marketingPhotos.ts Every photograph the public pages use
src/lib/supabase/        client / server / admin / public clients, proxy
                         session refresh, and the auth guards
src/proxy.ts             Auth proxy; matches the four dashboard route trees
supabase/schema.sql      Full database schema, RLS policies, views, triggers
scripts/                 One-off tooling (Google refresh-token helper,
                         seed-qa-accounts.mjs, which recreates the QA
                         fixture accounts after a data reset)
e2e/                     The Playwright suite. e2e/README.md is its
                         inventory - all 61 spec files, what each covers,
                         how to run them, and the nine cases that cannot
                         pass without browser egress to Supabase
docs/rules/              The working rules for editing this codebase, split
                         by what you are touching, so an agent loads what the
                         task needs instead of all of it. CLAUDE.md is the
                         routing table; 00-index.md is generated and lists
                         every rule by its own sentence for grepping
docs/                    MONEY-MODEL.md (the money vocabulary),
                         LIFECYCLE-STATES.md (every state machine),
                         DATA-POLICY.md (migrations, backup, retention,
                         deletion), and audit/ (what the audit found and
                         what was done about each item)
public/                  Static assets
public/photos/           The public pages' photography (licence-free stock)
```

Notable conventions:

- Money is stored in paise (integers), never floats.
- Times are stored as `timestamptz`; display helpers live in
  `src/lib/formatDateTime.ts`, `formatSlotTime.ts`, and `formatSlotRange.ts`.
  Every account carries its own creation stamp -- date **and** time, with the
  zone named -- and it renders on the People directory, the patient and
  therapist detail headers, the Partners card, the approvals queue, and each
  role's own Edit Profile screen.
- Business math is kept in dependency-free modules under `src/lib/` so it can
  be reasoned about (and tested) without rendering components.
- Newer, migration-dependent columns (e.g. `session_code`,
  `business_expenses.cost_class`) are queried in isolated calls and merged in,
  so a missing column can't blank an entire shared query. The three Business
  Health input tables (`capital_investments`, `marketing_campaigns`,
  `balance_sheet_entries`) are read the same way, so a database the migration
  has not reached loses those figures and nothing else.

## Knowledge graph (optional, one-time)

`graphify-out/graph.json`, `GRAPH_REPORT.md` and `manifest.json` are committed
and refreshed by CI on every merge to `staging`, the default branch
(`.github/workflows/graphify.yml`), so a fresh clone already has a current
graph. `manifest.json` is what keeps the refresh incremental - it records the
hashes of the last build, so CI re-extracts only what changed instead of the
whole repo. When the semantic pass can't run (no `GEMINI_API_KEY` secret, or
its free-tier quota is spent), CI falls back to a structural graph rather than
failing. To also refresh it locally whenever you
merge into `staging`:

```bash
pip install graphifyy               # the graphify CLI
git config core.hooksPath .githooks # enables .githooks/post-merge
```

Git hooks aren't shared by a clone, so this is per-machine. Skipping it costs
nothing - the graph still arrives with the next `git pull`.

## Deployment

Deployed on Vercel. Set every variable from the table above in the project's
environment settings (service role, Razorpay secret, and Google credentials
as server-only), and apply `supabase/schema.sql` to the target Supabase
project before the first deploy.

### Branches

`staging` is the **default branch** and where every pull request lands;
`main` is **live**, and is merged by the owner by hand as a release rather
than as the end of a piece of work. Each has its own Supabase project, and
both refuse a direct push -- a `GH013` refusal means the ruleset is working,
not that a credential is wrong.

The one thing that does not travel with a merge is the schema.
`.github/workflows/schema-apply.yml` applies `supabase/schema.sql`
automatically on `main` only, from the `Production` environment's own
secrets -- so a schema change merged to `staging` reaches staging's database
only when somebody applies it there, and that has to happen *before* the app
is exercised. `STAGING.md` has the whole model and the reason the trigger is
deliberately narrow.
