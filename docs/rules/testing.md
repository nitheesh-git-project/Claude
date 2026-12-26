# Verifying a change

The commands, the three schema checks, the two gears, the SQL check files, the e2e suite's rules, and keeping the docs current.

**Mostly lives in:** package.json · e2e/README.md · scripts/*-sql-checks.sql

> Part of `docs/rules/`. `CLAUDE.md` says which file a task needs; this one
> is the detail. Keep it current in the same change that makes it wrong --
> see the docs rule in `docs/rules/testing.md`.

---

## Stack

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS v4 ·
Supabase (Postgres, Auth, Storage, Realtime) · Razorpay · Google
Calendar/Meet (direct REST calls, `src/lib/googleApi.ts`) · `motion` for animation · Font Awesome ·
`libphonenumber-js` · `pdf-lib` (every PDF this app generates: the
patient's health profile and the admin's table exports).

**Three new checks and three new documents came out of the audit-fix pass.**
`npm run check:search-path` runs in lint beside `check:grants` and fails a
`security definer` function with no explicit safe `search_path` -- a definer
function resolving names through the *caller's* path can be made to execute
the caller's objects as its owner, and the failure is silent.
`npm run check:concurrency` and `npm run check:authorization` need a real
database: the first fires parallel RPCs at `claim_therapist_slot`, the rate
limiter and the invite cap; the second asserts cross-tenant isolation, IDOR
and enumeration resistance **below the routes**, because a session cookie
reaches PostgREST without passing any route guard. Read the caveat at the top
of `concurrency-checks.mjs` before trusting a green run -- it guards the
verdicts, not serialisation. `docs/MONEY-MODEL.md`,
`docs/LIFECYCLE-STATES.md` and `docs/DATA-POLICY.md` hold the money
vocabulary, every state machine, and the migration/backup/retention/deletion
policy; `docs/audit/AUDIT-FIX-REPORT.md` is what was found and what was done
about each of it.

Commands: `npm run dev`, `npm run build`, `npm start`,
`npm run start:cluster` (several workers on one port -- see the clustering
rule under "Supabase clients"), `npm run lint`,
`npm run test`, `npm run check:realtime`, `npm run check:grants`,
`npm run test:e2e` (the whole browser suite -- once before a merge, not once
per fix; see the two gears under the e2e section below),
`npm run seed:qa` (recreate the QA fixture accounts after a data reset),
`npm run clean:e2e` (delete the fixture rows earlier e2e runs left behind),
and `npm run verify` (lint + test + build, which `.github/workflows/ci.yml` also runs on every push to `staging`/`main`, and the quality gate on every pull request into them; the one to run before pushing --
and, for a change a browser can see, alongside the two or three specs
covering what moved rather than the whole suite).
`npm run test` is Vitest over `src/**/*.test.ts` - the dependency-free
modules in `src/lib`, which is why the business maths lives there rather
than inside components. It needs no database and no browser; anything that
does belongs in `e2e/`. `npm run lint` runs three schema checks first.
`check:realtime` (`scripts/check-realtime-coverage.mjs`) fails the lint
when a table the UI subscribes to was never added to the `supabase_realtime`
publication in `schema.sql`. That mismatch has no runtime symptom - the
subscription succeeds and simply never fires - so the check is the only
thing that catches it. `check:grants`
(`scripts/check-function-grants.mjs`) fails the lint when a `security
definer` function in `schema.sql` is not revoked from **all three** of
`public`, `anon` and `authenticated` - see the function-grant rule below,
which is the same shape of failure: the statement succeeds, the ACL
changes, and nothing is protected. `scripts/check-live-grants.mjs` is its
runtime counterpart and is run by hand against a real project after
applying a schema change, because the file and the database can disagree
in both directions. It reports **three** outcomes rather than two, and the
third is what makes the other two worth reading: RLS filters rows rather
than raising, so a suspended admin's refused read and a permitted read of
an **empty table** are byte-identical on the wire (`HTTP 200 []`). On an
empty table the positive assertion cannot be proven and the negative one is
vacuous, so both are reported as *not proven* rather than as a pass, and the
summary names them. The old script collapsed all of it into a row count: it
passed on `admin_activity_log` because that table had rows and failed on
`appointments` because it had none, so its verdict moved with how much data
happened to be lying around -- a false alarm on a database whose policies
were perfect, which is exactly how a red line stops being read. **`e2e/README.md` is the inventory** -- all 65 spec files, what each covers,
how to run them, and the nine cases that cannot pass without browser egress.
Read it to find a spec; read this section for the rules behind it. A new spec
adds its row there in the same commit.

The e2e suite (Playwright, `e2e/`) covers the
money-critical paths and the admin back office - booking + payment,
concurrency/CAS guards, bulk limits, admin route authorization for every
role, input validation, payout/refund maths, the dashboard's own
navigation in a real browser, the public pages' section rail and scroll
arrow (`section-nav.spec.ts`), the public catalog's detail dialogs
(`catalog-detail.spec.ts`), catalog covers uploaded, positioned and
rendering the same way on the card, the dialog and the patient's booking
screen (`catalog-cover-image.spec.ts`), and booking a named specialist from `/team`
(`therapist-request.spec.ts`), who may book plus the dashboards' way home
(`booking-account-role.spec.ts`), and therapist-suggested sessions including
button spam, concurrent answers and a dropped connection
(`session-suggestions.spec.ts`), the Home page walkthrough's
admin-configured rotation pace (`journey-pace.spec.ts`), and self-signup
going through with no email-confirmation step
(`patient-registration.spec.ts`), the Session Completed cutoff on every
surface that lists a session (`session-completed-cutoff.spec.ts`), and the
brand splash's cold-open, reload and long-absence rules together with its
admin settings (`splash-screen.spec.ts`), and each admin scope's own
landing screen -- the figure it leads with, quick actions that all land
inside that scope, the access card a limited scope gets and a Master Admin
does not, two dozen un-settled sidebar clicks leaving the dashboard naming
itself exactly twice with no console error and the scope still enforced,
six concurrent renders of one dashboard agreeing on every figure, and the
Logs section refusing all three limited desks at the screen *and* at both of
its routes while the retention floor refuses a cutoff inside the protected
window (`admin-scoped-dashboard.spec.ts` -- whose console-error assertion splits
failed requests by host, since this sandbox blocks the *browser* from
reaching Supabase and RealtimeRefresh's socket dies on every run; that split
covers the **console** channel as well as `requestfailed`, because a
WebSocket that never opens is reported only on the console and so slipped
past the host rule entirely, taking S-005 red on every run for a reason that
had nothing to do with the app. A **cancelled** request is not a failed one
either: `requestfailed` fires for both, and Next prefetches an RSC payload
for every Link entering the viewport, then aborts the ones a screen swap
supersedes -- which is precisely what S-005's two dozen unsettled sidebar
clicks produce, so an app-origin `ERR_ABORTED` on a `_rsc=` prefetch is the
test's own premise rather than a fault. Every other app-origin failure, and
an abort that is not a prefetch, still fails it),
and the therapist roster end to end
(`therapist-roster.spec.ts`: ranges saving as the same hour rows, exceptions
owning only their own date, leave leaving the schedule intact, role and
scope authorization on every roster route, stale/double-clicked saves, and
the regression that no roster change moved a booking or the patient's time
picker), and the clinic's reach over a
recommendation -- who may write one on a therapist's behalf, the split
attribution the successful write produces, and the panel that offers it
(`admin-care-plans.spec.ts`, whose fixtures are found-or-created rather than
deleted, since an append-only version pointing at one makes it undeletable),
and that same file's walk through the review step -- a submission queued and
invisible, refused at checkout with the patient's own session, approved with
its window stamped and its decision recorded, turned down and rewritten, and
approved with changes leaving the therapist's original in place, and the two
acquisition discounts a patient can trigger themselves -- a promo code
quoting what it takes off with no amount in the request, a redemption cap
refusing the second claim, a paused or expired campaign doing nothing and
saying which, and an invite that cannot be claimed by its owner, twice, or by
a patient who has already paid, plus the free-booking path -- the quote
matching what checkout charges, a 100%-off code resolving to zero rather than
a token rupee, a confirmation that writes no payment row and is idempotent,
and the refusal to confirm anything still owed (`acquisition-codes.spec.ts`),
and pay later end to end in a real browser (`pay-later.spec.ts`) -- the
master switch and the grant card, a booking that never reaches a payment
screen, completion putting the money in the owed figure, the revenue and the
therapist's share at once, the patient's own widget and a declaration that
settles nothing until an admin confirms it, the settlement leaving every
money figure byte-identical, and a write-off costing the clinic without
moving one. It drives screens rather than routes deliberately: half of what
this feature got wrong the first time was what a person reads -- a delivered
session chipped "Unpaid", a feed telling a patient their booked session was
not booked, a Pay-now link that led nowhere -- and every one of those is
invisible to an API test and obvious in a screenshot. `booking-pay-button-live.spec.ts`
is the same argument one screen over -- the payment step's own pay button
staying tappable while its price loads, with the wait stated on the screen
rather than enforced on the control. `admin-refresh-badge.spec.ts` is a third:
the Refresh button's waiting-changes badge staying at zero through an admin's
own work while still counting somebody else's -- a number that climbed all day
is visible to nobody but a person looking at it.
`refund-attempts.spec.ts` is the deliberate opposite: it drives the
**database** rather than the routes or a screen, because every refund writer
uses the service-role client and the only guarantee worth testing is that a
rewrite raises from the same client the routes hold. A route test would prove
the routes behave, which is what the routes were doing wrong.
It needs a
test/staging Supabase project plus
Razorpay test keys, so `npm run build` and `npm run lint` remain the default
verification for a change that can't reach one.

**SQL on staging needs nobody's leave.** Staging's Supabase project
(`hqhhnkjkrpyhudmgmawm`) is a throwaway test database: query it, seed it,
apply `schema.sql` to it and clean it up without asking the owner. Run it
through `scripts/staging-sql.mjs` (`npm run sql:staging -- "<sql>"`, or
`-- --file supabase/schema.sql --twice` for the apply-twice check): the
Supabase Management API through the session's proxy, staging only, no
connector confirmation. The Supabase MCP connector itself asks the person to
confirm every schema statement (create, alter, drop) before any Claude Code
hook is consulted, so a schema apply through it interrupts the owner every
time - the thing this rule exists to stop. The project hook
`.claude/hooks/supabase-staging-allow.mjs` still auto-allows the MCP calls
aimed at staging (reads go through without a prompt), and forces a prompt
for any call aimed at production (`cfyduzcvrnpmwfnoawuv`), which no test or
check ever writes to.

**The money flows run against a fake Razorpay, never a real one.**
`e2e/fake-razorpay.mjs` is a plain-Node HTTP server (no dependency) that
implements exactly the five calls the app makes -- order create and fetch,
an order's payments, a payment, a refund -- with Razorpay's refusals (an
unknown id, a refund past what was captured) and test controls under
`/__fake/`: capture a payment on an order, refuse the next refund the way an
empty balance does, list the calls it received. The app reaches it only
through `RAZORPAY_API_BASE_URL`, which `src/lib/razorpayClient.ts` honours
for a loopback origin only, never in production and never with a live key
(`docs/rules/payments.md`). `e2e/fakeGateway.ts` is the specs' handle on it:
it applies the same rule, signs the checkout callback (HMAC-SHA256 of
`order|payment` with `RAZORPAY_KEY_SECRET`) and the webhook (HMAC of the raw
body with `RAZORPAY_WEBHOOK_SECRET`), and makes every spec that needs it
**skip with the reason** when it is not configured or not answering -- a
money spec must never reach a real gateway. `e2e/moneyFixtures.ts` makes a
fresh patient (and therapist, hospital) per run, books into a free slot and
pays through create-order -> fake capture -> signed verify. In the quality
gate `scripts/ci/run-runner.mjs` starts the fake for every runner and sets
the variable for the dev server and Playwright alike, `quality-gate.yml`
generates the webhook secret per run, and an undeclared skip fails the
runner, so the gate cannot pass by skipping. Locally, against `.env.local`:

```bash
node e2e/fake-razorpay.mjs &                         # 127.0.0.1:4010
export RAZORPAY_API_BASE_URL=http://127.0.0.1:4010
export RAZORPAY_WEBHOOK_SECRET=whsec-local-$(date +%s) # the same in both
npm run dev &                                        # started with both exported
E2E_ALLOW_APPEND_ONLY_WRITES=1 npx playwright test e2e/gateway-payment-capture.spec.ts --project=desktop
```

Export the `.env.local` values into the Playwright shell too
(`set -a; . ./.env.local; set +a`): the specs sign with the same
`RAZORPAY_KEY_SECRET` the server checks against. Writing these specs found
three real bugs -- a replayed verify re-stamping `paid_at`, a refused partial
refund erasing the earlier refund's reason and date, and the admin Partners
card quoting a commission on paid-but-undelivered sessions at the live rate
-- none of which an arithmetic test could see, because each was the right
number written to the wrong row or at the wrong moment.

**The whole suite runs once before a merge, never once per fix.** It is
`workers: 1` against one Supabase project and one app instance by design, so
it is slow by design too -- running all of it after each bug fix spends
minutes to re-prove a few hundred cases the change could not have touched,
and the cost is paid on every commit rather than on the one that matters.
Worse, it is the habit that makes a red run routine: a suite run so often
that its six known no-egress failures are scrolled past is a suite nobody is
reading, which is the same failure mode as a badge that is always on. Two
gears:

0. **Two Playwright projects.** `desktop` is the suite as it always ran;
   `mobile` runs `e2e/mobile-*.spec.ts` on an emulated Pixel 7. Choose with
   `--project=desktop|mobile`; a plain `npm run test:e2e` runs both.
1. **Per change -- a quick retest and a regression.** `npm run verify`
   (lint + unit tests + build, which is what `verify` is for) plus **the
   specs that cover what moved**, by file:
   `npx playwright test e2e/<the-spec>.spec.ts`. The retest is the case the
   change was made for; the regression is the rest of that file and any spec
   over the same screen or the same money rule. Two or three files, not
   the whole suite. A change that cannot reach a test project stops at `verify`,
   as above.
2. **The whole suite is CI's, not a local step.** The quick tier on the PR
   runs what the change can reach plus the smoke set; the full tier on the
   merge to `staging` (and on the release PR into `main`) is the run that
   catches a spec broken by a change in a file it does not name. Locally,
   `npm run test:e2e` in full is for reproducing a CI run, never routine.

**Updating the suite is part of the change, not part of the merge.** A fix
that changes what a person sees, a rule, a route or a row updates or adds its
spec **in the same commit** -- the same rule the docs follow, and for the same
reason: a suite updated later is a suite that spends the intervening commits
asserting a product that no longer exists. Adding a spec is not the same as
running all of them; the new file is what gear 1 runs, and gear 2 is where it
first runs beside everything else.

**The suite runs in the clinic's zone, pinned in `playwright.config.ts`.**
Specs build a bookable slot with `d.setHours(hour, 0, 0, 0)` -- a whole hour
in whatever zone the *runtime* is in -- while the app judges the whole-hour
rule in the booking's own zone, which is the whole point of that rule. On a
developer's machine set to India time the two agree; on a UTC host the same
slot arrives as 15:30 IST and the route correctly answers "Sessions start on
the hour", taking twenty cases across `session-scheduling`,
`session-suggestions`, `booking-rules` and `concurrency` red at once --
every one of them describing a working product. `process.env.TZ` is set at
the top of the config rather than left to whoever runs it: an environment
variable somebody has to remember is one they will forget, and this failure
reads as a broken booking funnel rather than as a clock.

Three environment notes for the browser specs:

- Set `PLAYWRIGHT_CHROMIUM_PATH` when the sandbox already ships a Chromium.
- They sign in by injecting a Node-minted session cookie rather than typing
  into the login form, so a sandbox whose browser has no outbound network
  can still exercise the whole dashboard.
- **The QA accounts are never empty, so a spec that seeds a row and looks
  for it must not assume the row is on page one, or in a free slot.** Every
  spec shares the same fixture patients, and between runs they carry
  hundreds of rows (patient A held 215 sessions, 188 of them cancelled).
  Two ways this has turned working code red:
  1. **Paging.** `session-completed-cutoff` asked for 200 per page and broke
     when the total crossed 200; `unscheduled-purchases` never widened its
     page and broke at eleven rows. Find a seeded row with
     `pageUntilVisible()` and prove an absence with `countAcrossPages()`
     (`e2e/helpers.ts`), which follow the list's own pager -- any fixed page
     size moves with the residue.
  2. **Slots.** The per-patient overlap trigger refuses a second session
     for one patient in an overlapping slot, so a helper that seeds every
     booking at the same default day and hour fails on its second call with
     `seeded booking: undefined`. Give each seeded booking its own slot
     (`acquisition-codes`, `discounts`), and print the database's error when
     a seed fails so the reason is on the line rather than lost.
- **A spec that needs the *browser* to reach Supabase cannot pass here.**
  The cookie injection above covers authentication, not data: a page that
  resolves something with the browser-side client still needs egress from
  Chromium. `therapist-request.spec.ts` TR-002 is the case in point -
  `BookingWizard` resolves `?therapist=` against `public_therapist_profiles`
  from the browser (the page is ISR-cached, so it cannot be done
  server-side), so with no egress the chip never renders and the test fails
  on a working feature. Check it before hunting for the bug:
  `fetch(SUPABASE_URL + "/rest/v1/")` from inside the page returns
  "Failed to fetch" where the same call from Node returns 200. Note TR-003
  asserts that chip is *absent*, so in the same environment it passes for the
  wrong reason.
  `booking-rules.spec.ts` BR-CANCEL-001/002 are the same case one flow over,
  and they read as a broken checkout rather than as a missing chip:
  `BookingWizard` resolves `isLoggedIn` from its own client-side
  `auth.getUser()`, so with no egress the injected cookie is invisible to it,
  Step 2 renders the signed-out registration fields, the walk never reaches
  Step 3, and the failure is `getByText(/Free cancellation/)` not found. Both
  fail identically on an unmodified tree -- confirmed by stashing and
  re-running -- so a change to the cancellation copy is not what to suspect
  first. `admin-settings-ia.spec.ts` CFG-005 covers the same page and passes
  here, because Step 1's picker is fed by the server render rather than by a
  browser-side read.
  `pay-later.spec.ts` PL-UI-003 to PL-UI-006 are the same case a third time,
  and its own screenshots are what settle it: `07-book-step2-filled.png` shows
  Step 2 offering *Full Name*, *Create Password* and "Already have an account?
  Sign in first" to a patient the spec had just signed in, so the four cases
  after it fail on a booking that was never made rather than on anything
  pay-later. The last whole-suite run on `staging` was **343 passed, 9 failed,
  11 skipped**, and the nine are these cases -- `therapist-request` TR-002,
  `booking-rules` BR-CANCEL-001/002, `pay-later` PL-UI-003 to 006 and all
  three of `booking-pay-button-live` -- every one of which fails identically
  on a stashed, unmodified tree. Check that before reading a red pay-later
  run as a money bug. Take the **set** as the invariant and not the total:
  the total moves with every spec added (it was 258/6 across 40 spec files
  before this list reached 54), so a run that does not match it is telling
  you the suite has grown, not that something broke. `node
  scripts/.qa/egress-check.mjs` settles it in one call.
  `booking-pay-button-live.spec.ts` is the same case a fourth time -- three
  more cases, and the reason the count above is no longer the one to check
  against. It reads as the very regression it guards: all three walk the same
  Step 1 -> Step 3 path as BR-CANCEL, so with no browser egress the walk stops
  at Step 2 and the failure is the pay button *not found* -- which looks
  exactly like a button that was never rendered. A dead button and an absent
  one are different faults; check the egress before reading a red run here as
  the disable having come back.
- `admin-login.spec.ts` is the exception, since the login form itself is
  what it tests: it needs a second app instance whose
  `NEXT_PUBLIC_SUPABASE_URL` points at `scripts/.qa/supabase-relay.mjs` (a
  localhost passthrough to the real Supabase, nothing mocked), and skips
  itself when that instance isn't running. Next refuses two dev servers in
  one directory, so it is a separate pass:
  `RELAY_TARGET=$NEXT_PUBLIC_SUPABASE_URL node scripts/.qa/supabase-relay.mjs`,
  then `NEXT_PUBLIC_SUPABASE_URL=http://localhost:8099 npx next dev -p 3100`,
  then `E2E_BASE_URL=http://localhost:3100 npx playwright test e2e/admin-login.spec.ts`.
  Inside the quality gate none of that applies: the browser reaches the local
  stack directly, `run-runner.mjs` points `E2E_LOGIN_BASE_URL` at the runner's
  own dev server, and an unreachable form **fails** the run (`E2E_GATE=1`)
  rather than skipping -- a skip there is how the form went untested before.
- **A spec that needs an account nobody else touches makes one.**
  `createFixtureAccount(label, patch)` (`e2e/helpers.ts`) mints an approved,
  active `@example.test` account with the tour already seen -- a patient by
  default, a therapist with `{ role: "therapist" }` -- and
  `deleteFixtureAccount(id)` removes it and its sessions in an `afterAll`.
  Use it when an assertion would otherwise be about what other specs left on
  the shared QA accounts (a list that pages, a slot the overlap trigger
  refuses), and `rlsClientFor(email)` to ask what that account's own RLS
  reads below the routes. One that an append-only row will point at is the
  exception: an impersonation or a settlement keeps its account for good, so
  those cases use a shared QA account instead.
- **`admin-maintenance-sweep.spec.ts` needs `CRON_SECRET`** in both the app's
  and the spec's environment. The gate generates one per run
  (`quality-gate.yml`, like `E2E_QA_PASSWORD`); locally, start `next dev`
  with a throwaway value and export the same one, or the spec skips itself.

`scripts/seed-qa-accounts.mjs` (`npm run seed:qa`) recreates every account
the QA fixtures include -- four admins, four patients, three therapists, two
hospitals -- with the fixture password, straight after a data reset. It
also seeds `qa.admin.backup`, a second Master Admin the plan does not name:
the schema refuses to narrow the last Master Admin, and the scope specs
narrow `qa.admin` (through `setQaAdminScope`, which fails loudly when
refused) -- on a database with no other Master Admin every narrowing was
refused silently and the specs ran as a full admin. The
fourth patient is `qa.patient.e`, which the other fixtures do not include:
`e2e/pay-later.spec.ts` deletes its patient's appointments in its own
`beforeAll`, so it needs one of its own rather than destroying the journey
tests' fixtures. It was **named by that spec and created by nothing**, so the
whole file failed on its first line with a null dereference -- a missing seed
reading as a broken money feature. It is seeded *without* pay-later terms on
purpose: the spec's first case is the grant, and a fixture that arrived
already on terms would make it pass without running. The reset
deletes every non-admin account by design, so §8 of the plan is then a list of
twelve logins that do not exist, and two of them (a scoped admin, a hospital)
are normally minted from the back office with a generated password shown once.
It is idempotent: an existing account keeps its id, its history and its
hospital referral code, and only has its password put back to the fixture --
"invalid credentials" is nearly always a password nobody wrote down rather
than a missing row. It needs `SUPABASE_SERVICE_ROLE_KEY`, writes with the
service role, and must never be pointed at a database with real patients.
Rosters, service areas, home-visit packages and saved addresses are
deliberately **not** seeded: a test creates each of them, and a fixture that
arrived already correct would make that test pass without running.

`scripts/clean-e2e-residue.mjs` (`npm run clean:e2e`) deletes the fixture
rows the suite writes straight into the database. Three concurrency specs
insert a home-visit purchase, an appointment and a pair of referrals
directly rather than through the booking routes -- which is the point of
them, since each is racing a route that has to be *given* something to race
over -- and a direct insert never claims `visits_used` and never asks Google
for a calendar event. So a leftover fixture appointment is a credit the
ledger has reserved and the legacy counter has never heard of, which
`verify_entitlement_balances()` reports for ever because nothing sweeps it,
and it is also a session with no video link. Nine runs put nine of each on
Settings -> Rarely used -> System health, permanently red, none of them describing anything
wrong with the product. The specs register and delete their own rows in an
`afterAll` now (an afterAll rather than the end of each test, so a failed
assertion still cleans up); this script clears what earlier runs already
left, and matches only the literal marker strings in `E2E_MARKERS`
(`e2e/helpers.ts`). It is dry-run until one of two flags, and the **ledger is
why there are two**. `--reconcile` does what that table's own append-only
trigger tells a caller to do -- releases each fixture appointment's reserved
credit through `release_session_credit()` and cancels the appointment -- so
the balances agree again and the row leaves the Session Links backlog, which
counts confirmed sessions only. Nothing is destroyed, nothing is rewritten,
and the service-role key is all it needs. `--apply` removes the rows outright
instead, which cascades into `session_credit_ledger` and is therefore refused
over REST: it runs as one SQL transaction over the Management API, needs
`SUPABASE_ACCESS_TOKEN`, and lifts the trigger for those statements alone.
Either way the fixture `payments` rows go with their purchase -- that foreign
key is ON DELETE SET NULL, so leaving them would trade one red check for
another, a captured payment attached to nothing.

**The two append-only evidence tables are lifted the same way, and both had
to be taught.** `refund_attempts` and `session_settlements` carry every
foreign key `on delete restrict` on purpose -- `set null` is an UPDATE their
own append-only triggers refuse, and `cascade` would destroy the record that
money moved -- so a fixture appointment or purchase that reached a refund or
a completion cannot be deleted while a row points at it. Neither was in this
script when it shipped, and a whole-suite run found both in turn: a spec's
`afterAll` was refused by `refund_attempts_home_visit_purchase_id_fkey`, the
leftovers then made the clinic look like it owed undelivered visits and took
an unrelated home-visit case red, and `--apply` stopped on
`session_settlements_appointment_id_fkey` immediately behind it. Both
triggers are now suspended for those statements alone and restored before
the transaction commits, exactly as the ledger block does. **A new
append-only table with restrict keys belongs here in the same change that
adds it** -- residue that cannot be cleared is a permanent red row on
Settings -> Rarely used -> System health describing nothing wrong with the product.

**Pay later's fixture money is the second thing only `--apply` can clear,
and for the same kind of reason.** `e2e/pay-later.spec.ts` writes its
`pay_later_payments` rows through the real routes rather than inserting them,
so they are correct rows -- and `pay_later_payments` is append-only by
trigger, so the spec cannot remove its own money history and a confirmed
settlement has no undo by design. Left behind, that payment's
`unallocated_paise` nets off the next run's owed figure: the patient's widget
reads less than the sessions listed under it, and the journey fails on a
working product. `--reconcile` **says it cannot help** rather than quietly
doing nothing, and the spec's own `beforeAll` fails naming this script
instead of swallowing the refused delete -- which is exactly what hid it the
first time.

`scripts/care-plan-review-sql-checks.sql` is the review step's
storage-layer check -- the one-open-plan index covering a queued plan, the
offer window that may be stamped once and never moved, and the review trail
being append-only with a real reason on it. It runs inside one transaction
and ends in ROLLBACK, so it leaves nothing behind and can be re-run against
the same database. Applying `schema.sql` twice against a scratch Postgres and
then running this is what a schema change to these tables should be verified
with.

`scripts/promo-invite-sql-checks.sql` is the promo/invite storage-layer
check -- a redemption cap holding under a second claim, an abandoned checkout
giving its claim back, a window whose end is exclusive, a self-invite, a
second invite for one patient, and a reward that does not exist until the
friend has paid. It runs inside one transaction and ends in ROLLBACK, so it
leaves nothing behind and can be re-run against the same database. Applying
`schema.sql` twice against a scratch Postgres and then running this is what a
schema change to these tables should be verified with.

`scripts/rate-limit-sql-checks.sql` is the rate limiter's storage-layer
check -- the cap holding, a refused hit still being counted, Retry-After
staying inside its window, one bucket not spending another's allowance, the
per-bucket cleanup keeping the table at one row, and a new window starting
clean. It runs inside one transaction and ends in ROLLBACK. Concurrency is
deliberately not in it: one psql session cannot race itself, so that property
is checked by firing parallel requests at the RPC instead (12 against a cap of
5 allowed exactly 5, with twelve distinct counts handed out and no lost
update).

`scripts/append-only-sql-checks.sql` is the append-only guards' check, and
it asserts **both** halves of each one: the single mutation the table
legitimately needs still lands, and every other one raises. Checking only the
refusals would pass just as well on a trigger that had broken the feature --
so it proves `admin_activity_log` still deletes for the retention purge
(and that `user_activity_log` refuses both UPDATE and DELETE),
`payment_webhook_events` still takes its `processed_at` update, and `payments`
still makes the created -> captured transition, alongside the nine refusals.
It runs inside one transaction and ends in ROLLBACK, and it **builds its own
session note** rather than finding one, since a database with no session notes
would otherwise skip that table silently. A negative control was run before
the file was trusted: a failed assertion has to reach the caller as an error,
or a green run means nothing.

`scripts/hospital-payout-sql-checks.sql` does the same for a payment to a
hospital: it lands whole and answers the request, a stale second one pays
nothing, a bad one leaves nothing, and a recorded one cannot be rewritten.

`scripts/booking-idempotency-sql-checks.sql`,
`scripts/payout-atomicity-sql-checks.sql` and
`scripts/session-settlement-sql-checks.sql` are three more of the same shape,
each asserting both halves and each run with a negative control: a purchase
that cannot hold two sessions at one instant *and* still books a different
one; a payout that lands on every row, claims nothing twice, and leaves
**nothing** settled when its payload is bad; and a settlement that lands once,
is frozen, takes its external reference exactly once, and is not reported as
disagreeing when it is correct. All three build their own fixtures rather than
finding them, since this project has no appointments and a file that searched
for one would skip every assertion and report green.

`scripts/refund-attempt-sql-checks.sql` is the same shape for
`refund_attempts` -- the record a refund writes before the money moves. Both
halves of every guard: each resolution that must land, next to every rewrite
that must raise, plus `refund_attempt_health()` reporting each of its two
disagreements and *not* reporting a refund genuinely in flight. It **builds
its own appointment** rather than finding one, and that is not a stylistic
echo of the file above: this project has no appointments at all, so the first
draft skipped every assertion and reported a green run. It runs inside one
transaction and ends in ROLLBACK. Its own negative control arrived
unprompted -- the draft backdated `created_at` with an UPDATE and was refused
by the very trigger it was testing, which is the freeze doing its job: the
moment a refund was sent cannot be moved to make a stuck one look fresh.

`scripts/roster-sql-checks.sql` is the roster's storage-layer check: the
malformed and out-of-range payloads the API routes cannot produce, asserted
against a scratch Postgres with `schema.sql` applied
(`psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/roster-sql-checks.sql`).
It raises on the first failure and cleans up after itself. Two real bugs came
out of it, both in this file's own comments. `e2e/ROSTER-TEST-PLAN.md` says
what is covered at which layer and what is deliberately not.

`e2e/admin-degraded-schema.spec.ts` drops columns and tables and restores
them by re-applying `schema.sql` in a `finally`. Point it at a throwaway
project, never one whose data matters.

The suite runs `workers: 1` deliberately: every spec talks to the same
Supabase project and the same app instance, so parallel files read each
other's rows out of shared tables and contend for one server. Running two
workers made contention look like product bugs - an audit-log count picked
up another spec's writes, and the admin dashboard's ~70 queries blew past
an assertion timeout.

**Run the browser specs against `next dev`, not `next start`.** The public
pages are ISR-cached (`export const revalidate = 300`), so a production
server hands back HTML generated at build time - which predates any fixture
row the spec just created. `catalog-detail.spec.ts` fails four ways under
`next start` (the card for its freshly-created package is simply not in the
markup) and passes 7/7 against `next dev`, where nothing is cached. Those
failures look exactly like a broken catalog, so check which server you are
pointed at before suspecting the components.

It is also **not fully idempotent across repeated runs against one
database**. `E-018/C-008` books a slot a fixed seven days out and leaves the
appointment behind, so the next run's booking is refused as a clash; a rerun
after deleting future appointments for the `qa.*@example.test` fixtures
passes. If a spec fails on a second consecutive run but passes on a fresh
one, suspect leftover state before suspecting the app.

- **Three specs guard this batch, and all three are screen-driven for the same
  reason.** `e2e/date-field.spec.ts` proves the popover opens, takes a **past**
  date (the report filters' whole requirement, which `isDateBookable` cannot
  express), closes on Escape with focus restored, and renders a value the old
  native input would have produced -- the source walk covers "is there a native
  input", and nothing but a browser covers "does the replacement work".
  `e2e/roster-read-write-day.spec.ts` covers the read-only gate, the day view,
  the scroll-to-selection, and the first-save case at the route: a 200 on a
  therapist with **no** `therapist_schedule_state` row, and still a 409 on a
  genuinely stale version, because fixing the first must not remove the second.
  `e2e/admin-partners-and-credentials.spec.ts` covers the three partner layouts
  (including the enquiry's line breaks, measured off the rendered box rather
  than the string), New Booking's width against `main` rather than a pixel
  constant, and the admin reset being absent from your own row **and** refused
  at the route.
  One locator rule runs through all three, learned three times over: the admin
  dashboard mounts **34 screens at once behind `hidden`**, so a bare
  `page.locator("ul > li")`, `form` or `getByText(/working/)` matches something
  on a screen nobody is looking at, and the failure reads as a broken feature.
  Every list these specs read is located **by name** -- which is why
  `AdminRosterTab`'s therapist list, `RosterDayView`'s day list and User
  Access's back-office list now carry `aria-label`s they should have had anyway.
  `getByRole` also skips hidden elements, so a role query that finds *nothing*
  on this page usually means the wrong `?tab=` rather than a missing control.
## Testing a flow fast, and the local mistakes not to repeat

Learned testing "Getting in" and "Video session" end to end. Each item below
cost real time once; none of them was a product bug.

**The fast path.** A batch of fixes with **no schema change** is verified
with `npm run lint && npm test`, the build, the new spec, and the 1-3 specs
covering each touched route, on one local stack, then pushed as a PR so CI's
parallel jobs run the whole suite in about seven minutes. Running all eight
runners locally one after another takes about ninety minutes and is for a
**schema change** (or a change the gate cannot reach), not for route-level
fixes. Count the kinds of fix, not the routes: one rule applied to nine routes
("check a text field is text") is one fix.

**A page's heading is found by role, never by `locator("h1")`.** A
streamed page (the dashboards) is first parked by React in a hidden
`<div id="S:0">` and then swapped in, so for a moment the document holds two
h1s and a bare `locator("h1")` fails strict mode on a working page; it went
red on a staging run whose commit never touched the screen.
`getByRole("heading", { level: 1 })` leaves the hidden copy out.

**Before any local spec run** (`e2e.sh`-style, against the loopback stack):

- **Start the fake gateway**: `node e2e/fake-razorpay.mjs --port 4010`, with
  `RAZORPAY_API_BASE_URL=http://127.0.0.1:4010` in the app's env.
  `run-runner.mjs` starts it in CI; a hand-run spec does not, and every
  order-minting test then fails "Could not start payment" (RES-002).
- **Start Docker detached** (`setsid nohup dockerd ... & disown`). A
  background tool command is killed at its time limit and takes the daemon,
  and the stack, with it.
- **Start `next dev` detached and warm it**; Playwright's webServer times
  out on the first compile.

**Reading a red:**

- **A red on a long-lived local stack is re-run on a fresh one before it is
  debugged.** Specs from different runners share QA accounts and
  find-or-create fixtures by title, and a failed spec leaves its rows behind.
  This session's three "failures" were all that: residue blocking patient B's
  slots, two fixtures colliding on one therapist's hour, and a programme
  title shared by three specs (below).
- **A fixture found or created by title gets a title no other spec uses.**
  `session-scheduling.spec.ts`, `programme-scheduling-timezone.spec.ts` and
  `layout-states.spec.ts` all used "QA Scheduling Programme"; only the first
  set its 48-hour gap, so SCH-002 passed only when the others ran on another
  database. CI's split into runners hid it.
- **A fixture session at a fixed hour retries the next hour on 23505**
  (`insertPastFixtureAppointment`, CC-001): another spec on the runner can
  hold that therapist's hour.
- **Locally, every runner reports FAILED with "the egress guard refused 2
  outbound request(s)"** to `registry.npmjs.org/-/npm/v1/security/advisories/bulk`.
  That is the sandbox's npm toolchain, not the app, and it does not happen in
  CI. Read the runner's `Tests:` line (passed/failed/skipped), never its exit
  code alone.

**Probing routes for edge cases:**

- **The checkout limiter (40 per 5 minutes per account) answers before the
  route does.** A probe that sends many bodies as one patient gets 429s and
  silently tests nothing; use a fresh fixture patient per field, and count a
  429 as "not tested", never as "passed".
- **Probe with wrong types as well as wrong values**: a number, an object,
  an array and `true` for every text field, and a malformed id for every id.
  That is how nine routes' 500s were found (`firstNonTextField`).
- **Probe files are temporary.** A spec left in `e2e/` fails the runner
  routing unit test (`scripts/ci/lib/runner.test.mjs`) until it is moved out
  or registered.

**Tooling traps:**

- **Run nothing heavy beside a local runner.** A full `npm run lint` started
  while the admin runner ran ran the sandbox out of memory; the kernel killed
  the runner's `next dev`, and 46 admin tests failed with
  `net::ERR_CONNECTION_REFUSED`. A red where every failure is a refused
  connection is a dead server, not a regression. Lint, type-check and build
  before or after the runners, never during.

- **Delete `e2e-artifacts/` before `npm run lint` after a local runner.**
  It is gitignored but not lint-ignored, and a failed run leaves Playwright's
  minified trace viewer in it, which fails `no-this-alias` three times.
- **Never run `prettier --write` on a file here.** The repo is not
  Prettier-formatted; it rewrote 300 lines of a spec to change 20.
- **`next build` and `next dev` share `.next`.** Stop the dev server, build
  (with `scripts/ci-stub-supabase.mjs` on a spare port and CI's placeholder
  env), delete `.next`, restart the dev server. A git worktree with a
  symlinked `node_modules` fails Turbopack's root check, so it is not a way
  round it.
- **A red CI job that dies installing Playwright's browser deps** ("Unable to
  locate package fonts-unifont") is the runner image, not the diff: one
  re-run of the failed job, after the whole run finishes.

## The load test (staging only)

**`npm run load:staging` is 50 simulated users for 60 seconds against
staging, read-only.** `scripts/load-test.mjs` (no dependencies) loops each
user through the public pages and the booking wizard's open-hours read,
and passes when every path's p95 is under 2 seconds (`--p95-ms`) with no
4xx (bar 429) or 5xx, network error or timeout. It signs in as nobody and writes nothing, because a
load test that writes is a data generator. It **refuses the production host**
outright and any host that is not staging or this machine. A 429 is counted
on its own line, never as a failure: fifty users from one IP are exactly
what the rate limiter is for. It measures whatever is deployed to staging,
so run it after the merge it is meant to check. First runs (26 Nov 2026,
staging on the `main` code): the public pages' p95 was under 230 ms at
~370 requests/s. Their open-hours figures were **not** a measurement -- that
deploy had no such route, and the script then counted its 404 as a pass,
which is why any 4xx except 429 now fails. Measured singly once the route
shipped, open-hours took 2-4 s, almost all of it the per-slot time-zone
conversion, which `openSlotStarts` now does twice a day instead of per hour
(about 5x faster for the same answer, pinned by a slot-for-slot test).

## The pre-merge quality gate

**The gate runs in two tiers (owner's decision, Dec 2026).** A pull request
into `staging` gets the **quick** tier: the specs the change can reach plus
a smoke set, about five minutes. Every merge to `staging`, every release PR
into `main`, and any PR touching the schema, a script, a workflow, the e2e
harness, dependencies or the auth proxy get the **full** suite. Never merge
to `main` unless the last full run on `staging` is green; a red full run on
`staging` is fixed before anything else. Detail: `docs/ci/QUALITY-GATE.md`,
"Two tiers".

**The full tier runs the whole suite in CI, on a stack that cannot be a
real one.** `.github/workflows/quality-gate.yml` splits the
specs across eight runners (owner of each spec: `e2e/coverage-manifest.json`),
which `scripts/ci/runner-shards.json` splits again into parallel jobs, and
each job builds its own disposable Supabase stack on its own machine
(`scripts/ci/provision-local-stack.sh`). The target is the whole gate in
about six minutes; a file whose tests can be divided between shards says so
with `test.describe.configure({ mode: "parallel" })` and a `splitFiles`
entry, never by turning on `fullyParallel` for everyone. `quality-gate` is the one check to
require. Architecture, setup and reproduction are in
`docs/ci/QUALITY-GATE.md`; the per-runner coverage and its gaps are in
`docs/ci/COVERAGE.md` (generated); investigating a red run is
`docs/ci/INVESTIGATE.md`. Four rules from building it:

- **The preflight is the safety, not the variable name.**
  `scripts/ci/preflight.mjs` refuses a non-loopback target, a Management API
  token, Google credentials, a live Razorpay key, `ALLOW_DEBUG_DATA_RESET`,
  a database without the gate's marker row, and any auth user that is not an
  `@example.test` fixture. On its first run in a sandbox it refused the
  sandbox's own ambient `SUPABASE_ACCESS_TOKEN` and `GOOGLE_CALENDAR_*`, which
  is the case it exists for.
- **A fresh stack is not staging, and running the whole suite on one found
  a dozen stale checks and no product bug.** Each was fixed in the check,
  never in the rule:
  - **Storage layer.** `roster-sql-checks.sql` sent a second null expected
    version after the weekly save learned that null means "no state row
    yet". `therapist-slot-sql-checks.sql` and `concurrency-checks.mjs`
    booked one patient into two overlapping slots, which
    `appointments_patient_no_overlap` refuses. `pay-later-sql-checks.sql`
    borrowed the first patients it found and assumed they had no history;
    it now mints its own.
  - **Specs that assumed staging's data.** `booking-pay-button-live` and
    BR-CANCEL assumed the service picker's dialog, which a one-service
    catalogue does not have, by design (`chooseAnyServiceOnStepOne`).
    `unscheduled-purchases` skipped when no package existed; it now makes
    one. BH-002 clicked into the first-run tour and the brand splash.
    The scope specs narrowed the only Master Admin, which
    `profiles_keep_one_master_admin` refuses. Nobody checked the update, so
    they ran as a full admin and reported a limited scope reaching money.
    seed:qa now seeds `qa.admin.backup`, and `setQaAdminScope` fails loudly.
  - **Specs asserting a product that has moved.** PAY-003 asserted the
    "Please wait..." label that `CheckoutProgress` replaced. `admin-login`
    asserted the bounce back to `/admin/login` that the don't-name-the-back-
    office rule replaced with `/get-started`. J-008 looked for an "Admins"
    heading that User Access no longer has. All three had only ever been seen
    failing, or skipping, for want of browser egress or a throwaway
    project, so nobody noticed.
    On the local stack the browser reaches Supabase and they ran for the
    first time.
  - **Timing.** SC-004/008 clicked a filter before hydration. The spec now
    clicks until the filter reports `aria-pressed`. NAV-002 clicked through
    the splash, and it assumed a navigation outlasts the bar's 220 ms
    appear delay: once a warm server streamed the page inside it, no bar
    was the correct answer and the case failed. It now holds the document
    request open for 1.5 s. PL-UI-007 read the costs table as soon as the
    session's outcome changed, but the write-off route writes the session
    first and its cost row second (on purpose), so it raced the second
    write; it now waits for the route's response and asserts a 200. The concurrent home-visit reassign could arrive serialised
    behind a cold compile, so the race never ran; the route is now warmed
    before the race, and a failure prints the reassignment log, which shows
    whether two moves both started from A (the bug) or chained A->B->C (no
    race ran).
- **A skip is a failure unless the manifest declares it**, with the test id
  and the reason (`allowedSkips`). So is a flaky pass, a refused outbound
  request, an empty runner and a blocked preflight.
- **Never wait on a bare `waitForLoadState("networkidle")`; use
  `settleNetwork(page)` from `e2e/helpers.ts`.** On the gate's local stack a
  bare wait hung for the whole test timeout about once per run, each time on
  a different admin-dashboard spec (RWD-001/002/006, PL-UI-006,
  WAIT-AREA-001, the partners case; PR #113). The app was not the cause:
  Chromium's own net log, recorded on CI for those runs, showed every request
  on the stuck page finished within 2.4s and nothing open afterwards.
  Playwright's count of requests in flight simply never reached zero. The
  same pages went idle 16 times out of 16 against the hosted project, so it
  cannot be reproduced locally. `settleNetwork` waits at most 15s and carries
  on, and the web-first assertion after it is the real wait, so give that
  assertion the timeout the page needs. `npm run lint` refuses a bare one in
  `e2e/`. If a hang like this comes back, the trace will not name the
  request, because a trace lists only requests that finished. Add
  `--log-net-log=<artifactDir>/test-results/chromium-netlog.json` to the
  gate's Chromium args in `playwright.config.ts` for one run and read which
  `REQUEST_ALIVE` never ended (commit 245d974 has the version that was used).
- **`schema.sql` is applied twice per runner**, the first pass as `postgres`
  and the second as the local superuser. The local image's supautils loses the
  `postgres` role's right to drop `storage.objects` policies, for the rest of
  the session, after a caught `duplicate_object` from `alter publication`.
  The hosted Management API never hits this.

**Run `npm run check:merge-ready` before the PR push, not after the red
run.** Every red gate on the bug-pass PRs was catchable locally, and each one
cost a push, a whole-gate wait and a log read. The script runs what CI's
first three jobs run (`verify`, `check:coverage`, `check:context-budget`),
then lists the specs the change can reach (`scripts/ci/lib/affectedSpecs.mjs`:
a changed spec, a spec that visits a changed page or calls a changed route,
or imports a changed `src/lib` module; a changed `e2e/helpers.ts`,
`global-setup.ts` or `playwright.config.ts` means the whole suite) plus
`admin-multi-admin` and `layout-audit`, which guard app-wide rules a change
rarely names. `-- --e2e` runs them against the project in `.env.local`,
which must not hold real patients. Add `--append-only` only when that project
may keep append-only rows. The destructive specs stay on CI's stack, and
`admin-degraded-schema` never runs locally. It prints failing tests and their
first error lines; full logs are in `.merge-ready/`.
**Locally, every change gets `npm run lint && npm test` plus the one to
three specs that cover what moved (`npx playwright test e2e/X.spec.ts`),
and is pushed; CI is the regression run (owner's decision, Dec 2026).** The
whole suite is never run locally as a matter of course, whatever the size of
the change or a schema change: CI's full tier does that, and a schema change
always gets it. When CI is red, re-run only the failing spec locally to fix
it. To reproduce one CI runner by hand,
`npm run check:merge-ready -- --e2e --append-only --skip-static
--runner <name>` runs exactly the specs the manifest gives that runner
(patient, money, therapist, session, admin, hospital, platform, integrity --
all of a split runner's shards at once) against the project in
`.env.local`. Start a fresh
`npm run dev` before each runner, as CI does: one dev server kept up across
the whole suite grew to 13 GB and was OOM-killed mid-run, and every spec
after that failed as ECONNREFUSED - the server's death, not the app's. When CI is
red anyway, triage from the failed job's `failure-bundle-<label>` /
`reports-<label>` artifact (`admin-2of8`, or `hospital` for an unsplit
runner), never the raw job log. Fix every red job, then push once.

**The QA accounts' password is `E2E_QA_PASSWORD`, never a literal.** The
repository is public, and the old hard-coded password signed anyone in to
staging as the QA admin. Specs use `TEST_PASSWORD` from `e2e/helpers.ts`,
`seed:qa` and global setup refuse to run without the variable, and
`quality-gate.yml` generates a fresh one per run for the disposable stack.

**Without that password, run the browser tests yourself; don't stop and
wait for it.** Staging is test data only, so the e2e suite, QA-account
sign-ins and screen walks there are fine. Take one of these, in order:
1. **The disposable local stack**, the same one CI builds. The password is
   any throwaway value you export yourself (CI uses
   `Gate-<run>-<attempt>!Qa`), because global setup creates the QA accounts
   on that empty stack with it. `provision-local-stack.sh` refuses to run
   beside `.env.local`, so run it from a clean `git worktree` of the branch.
   It needs Docker (in a cloud session, start `dockerd` yourself; Docker Hub
   images pull with `SUPABASE_INTERNAL_IMAGE_REGISTRY=docker.io`), the
   Supabase CLI at the version `quality-gate.yml` pins (the release binary;
   npm refuses a global install) and `psql`. Then
   `node scripts/ci/run-runner.mjs <runner>` per runner, or one spec with
   `npx playwright test e2e/<spec> --project=desktop` after sourcing the
   `.gate.env` the provisioning wrote. In a cloud session, three more
   things, each of which stopped a run on 2026-12-10:
   - **No IPv6 in the container.** Realtime listens on IPv6 only
     (`socket_opts: [:inet6]` in its `runtime.exs`) and exits with
     `eafnosupport`, so `supabase start` fails at "Initialising schema".
     Rebuild the pinned image locally under its own tag with that line
     changed to `[:inet]` (a two-line Dockerfile: `FROM` the image, `RUN sed`
     on `/app/releases/<version>/runtime.exs`), start the stack with
     `supabase start -x <the script's EXCLUDED_SERVICES>` first, then run the
     provisioning script: its pre-pull re-tags the upstream image, but the
     running container keeps the patched one.
   - **The session's own credentials.** The preflight refuses a
     `SUPABASE_ACCESS_TOKEN` or Google Calendar credentials in the
     environment, and a cloud session may carry both, plus staging's
     Supabase and Razorpay keys. Run provisioning and Playwright under
     `env -u <each of them>`, never with them unset by editing a file.
   - **The browser.** The session's preinstalled Chromium is not the build
     the lockfile's Playwright expects; set
     `PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium` rather than
     downloading one.
2. **CI's gate**: push, and every runner runs on its own disposable stack.
   Read a red runner from its failure bundle.

Never reset the staging QA accounts' password to get in: CI does not need
it, but other local runs against staging do. A screen walk on staging signs QA
accounts in with one-time codes from the admin API (`generateLink` then
`verifyOtp`), never with a password, from a scratch helper that refuses any
project but staging and any address but `qa.*@example.test`, and is deleted
afterwards.

**Four spec conventions, each learnt from a red gate:**
- The admin dashboard draws a screen when it is first opened and keeps it
  mounted behind `hidden` after that, so an admin selector needs `.filter({ visible: true })` or an exact
  role and name; a loose `hasText` matches a hidden twin.
- A spec that creates its own patient or therapist calls
  `markDashboardTourSeen(email)`, or the first-visit tutorial covers the page.
  Global setup marks only the QA accounts.
- A race spec accepts either order. Two requests that serialise are a valid
  run: assert the second started after the first resolved and annotate it,
  rather than assuming they overlapped.
- A case that makes several round trips to a hosted project (recommend,
  approve, quote, order) sets `test.setTimeout(90_000)`. From a container,
  each request takes 3-5 s, and 30 s is not enough.

`npm run check:context-budget` is the gate's first job: it fails when
`CLAUDE.md` or `AGENTS.md` outgrows its byte budget, gains an `@`-import, or
the project settings add a SessionStart hook other than the plain `cat` of
`HANDOFF.md` (`docs/rules/handoff.md`). It measures the repository's
entry files, nothing more.

## The lint's schema and asset checks

`npm run lint` runs five checks before eslint, and they exist for the same
reason: each guards a failure with **no runtime symptom**. Nothing throws,
no test goes red, the page renders — it is just wrong, or slower than it
should be, in a way nobody notices until production.

| Check | Catches |
| --- | --- |
| `check:realtime` | A table subscribed in the UI but not in the publication |
| `check:grants` | A `security definer` function not revoked from all three of public/anon/authenticated |
| `check:search-path` | A `security definer` function with no explicit safe `search_path` |
| `check:rls-initplan` | A live policy calling `auth.uid()` bare instead of `(select auth.uid())` |
| `check:icon-styles` | A Font Awesome style used but not imported — renders an empty box, silently |

Adding one: **prove it fails before trusting that it passes.** Append a
known-bad fixture to the file it reads, confirm a non-zero exit and a
message that names the file and line, then restore. A check that cannot
fail is not a check, and the two added most recently were both wrong on
their first run — one truncated `storage.objects` to `storage` (which would
have produced a `DROP` against a table that does not exist and broken the
whole schema apply), the other failed on the very comments documenting the
rule it enforces.

## Unit tests and the dependency-free rule

`vitest.config.ts` includes `src/**/*.test.ts` and runs in a `node`
environment. The suite covers the dependency-free modules in `src/lib` —
the business maths lives there precisely so it can be tested without
rendering or a database. Anything needing a browser or Supabase belongs in
`e2e/`, and nothing here uses `vi.mock` to pretend otherwise.

`proxyProfileCache.test.ts` is the shape to copy for anything
security-bearing: it is mostly about the ways the thing must **refuse** —
a different user, an edited payload, a swapped signature, a wrong secret,
a malformed value — and it takes `nowMs` as a parameter so expiry is
asserted to the millisecond rather than waited out.

## Keeping the docs current

`README.md`, `docs/PRODUCT-GUIDE.md`, `CLAUDE.md` and `docs/rules/*.md` describe the app itself, so they go
stale the moment the app changes. Update them **in the same change** that
makes them wrong - do not leave it for later, and do not merge to `staging`
without checking. Anything in this list means the docs need a look:

- a new or removed route, page, or API route handler
- a new role, or a change to how `approved` / `active` gate access
- a new environment variable, or a changed meaning for an existing one
- a schema change in `supabase/schema.sql` that affects a documented flow
- a change to a documented rule: booking lead time, cancellation/refund
  window, payment verification, Meet sync behavior, payout math
- a new npm script, dependency, or build/deploy step

`.github/workflows/docs-freshness.yml` warns on a pull request that touches
`src/`, `supabase/`, `scripts/`, `package.json`, `next.config.ts`, or
`.env.example` without touching a doc. It is a reminder, not a gate - a
change that genuinely needs no doc update can ignore it.

**The suite is kept current the same way, and in the same commit.** Every
trigger in the list above is also a trigger to look at `e2e/` - a changed rule, a moved route or a reworded screen leaves a
spec asserting a product that no longer exists, and a spec that goes stale
silently is worse than a doc that does, because it keeps passing. Write or
amend the spec beside the fix; do **not** run the whole browser suite to
prove it (see the two gears earlier in this file - the new file is
what the per-change gear runs, and the pre-merge run is where it first runs
beside everything else).

**Security headers ship from `next.config.ts`.** `X-Frame-Options: DENY`,
`X-Content-Type-Options`, `Referrer-Policy: strict-origin-when-cross-origin`,
`Permissions-Policy` (the camera and tab capture for this site only, for the
guided check's two ways of measuring; everything else off) and HSTS, on every response. There were none, so the
admin dashboard and the patient's health profile were both framable by any
site, and a referral token or an appointment id in a URL travelled as a full
referrer to third parties. CSP is **report-only** on purpose and must not be
promoted without reading the reports first: Razorpay's checkout injects its
own script and iframe, the splash boot script is inline by necessity (it has
to run before first paint), and Next inlines hydration data - a policy
written blind takes down checkout, which is the one failure a payment screen
must not have.
