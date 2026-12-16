# The pre-merge quality gate

`.github/workflows/quality-gate.yml` runs on every pull request into
`staging` and into `main` (the owner's release PR), and again after every
merge to `staging`. It is the one check that should block a merge. This file covers
how it works, what it proves and what it does not, how to set it up as
required, and how to reproduce a red run. It is read on demand: nothing
loads it into a session automatically.

**A green gate means these tests passed on this commit. It is not proof
that the application has no bugs.** `docs/ci/COVERAGE.md` lists, per
runner, what is covered, what is only partly covered, and what nothing
proves yet.

## Two tiers

The gate runs in one of two tiers (`scripts/ci/lib/quickGate.mjs`, decided
by `scripts/ci/tier.mjs`):

| Tier | When | What runs | Aim |
| --- | --- | --- | --- |
| **quick** | a pull request into `staging` | the specs the change can reach, plus the smoke set; no SQL checks | about 5 min |
| **full** | a pull request into `main`; every push to `staging` (each merge); a manual run; a PR that touches what cannot be traced by file | every spec on every runner, every SQL check and integrity script | about 10 min |

- **What the quick tier picks.** The specs that name a changed file's URL or
  module (`lib/affectedSpecs.mjs`, the same rule `check:merge-ready` uses),
  and, through the import graph, the specs that visit any page or route a
  changed component or app file ends up in. `src/lib` is not followed up the
  graph: it holds the business logic, which is kept dependency-free so its
  unit tests (always run, in `verify`) cover it, and a shared helper there
  reaches every page. A change to the root layout or a stylesheet adds the
  layout audit and the phone walk. Docs, markdown and unit tests pick
  nothing.
- **The smoke set** runs on every quick gate whatever changed: admin sign-in,
  the back-office guard, multi-admin realtime, patient and hospital data
  isolation, booking rules, a payment capture, a resumed checkout, the phone
  walk (`SMOKE` in `quickGate.mjs`).
- **What forces the full tier on a pull request** (`FULL_PATHS`): the schema,
  a SQL check, any script under `scripts/`, a workflow, the e2e harness
  (anything in `e2e/` that is not a spec or markdown), dependencies, build or
  test config, the auth proxy, the Supabase clients and guards. Their reach
  cannot be traced by file.
- **Sharding.** Each runner that owns a selected spec gets enough jobs for
  about two minutes of spec time each (`QUICK_SHARD_SECONDS`), never more
  jobs than files and never more than `maxRunnerJobs` in all. A runner job
  spends about three minutes on setup, so that is the five.
- **The verdict re-derives the tier** from the same commit and event rather
  than reading the plan job's output, so a quick matrix that lost a job
  cannot pass. In the quick tier each runner's shards must between them have
  run every *selected* spec it owns.
- **What the quick tier can miss**, and what catches it: a break in a spec it
  did not pick shows up in the full run on the merge to `staging`, which is
  test data only. The release PR into `main` always runs the full tier, so
  nothing reaches production without it. **Do not merge to `main` unless the
  last full run on `staging` is green.**
- **A manual quick run** (`workflow_dispatch` with `tier: quick`) compares the
  branch against `staging`'s tip; it is how a change to the quick tier
  itself is proven, since such a change forces the full tier on its own PR.

## Pipeline

```
pull request -> staging | main
  ├─ context-budget      CLAUDE.md / AGENTS.md byte budgets, no @-imports, no SessionStart hook except the HANDOFF.md printer
  ├─ coverage-manifest   every e2e spec owned by a runner; no runner empty; no silent coverage loss;
  │                      scripts/ci/runner-shards.json fits the manifest
  ├─ verify              npm run lint + npm test + npm run build (stub Supabase), as in ci.yml
  └─ plan                the tier (quick | full) and its job matrix (seconds)
        │  (only `plan` gates the runners; the other three run beside them)
        ▼
  runner (<runner> or <runner>-<i>of<n>)   full: 19 parallel jobs, 8 runners, some split into shards
        │                                  quick: only the runners that own a selected spec
        │  each on its own machine with its own disposable Supabase stack
        ▼
  quality-gate           if: always(); green only if every job above succeeded
                         AND every runner × shard uploaded a `passed` summary with tests in it
                         AND each runner's shards were, between them, given every spec it owns
                         (quick: every selected spec it owns)
        ▼
  human review, then merge (never automated; a release to main is the owner's, by hand)
```

`ci.yml` runs `verify` on pushes to `staging` and `main` only. For a pull
request the gate's own `verify` is the one copy, because a job can only
`need` a job in the same workflow, and a second copy would take a machine
the runners need (see Timing). The Playwright suite runs exactly once per
commit, split across the runner jobs, never twice.

## Runners

Each runner owns a set of specs in `e2e/coverage-manifest.json`. The
validator fails if any spec has no owner. Shared and public specs belong to
`platform`, so none fall through the gaps.

| Runner | Owns | Notable |
| --- | --- | --- |
| `patient` | booking, intake, the booking wizard, isolation, documents, the phone view | `patient-isolation.spec.ts` |
| `money` | checkout and its resume, discounts, promo codes and invites, pay later, programme and package purchases, care plans and recommendations, the admin money screens, payment search, the refund-attempt ledger | `pay-later.spec.ts` |
| `therapist` | roster, readiness, specialty, the therapist's phone view | |
| `session` | scheduling, suggestions, completion cutoff, clinical continuity | `clinical-continuity.spec.ts` |
| `admin` | authorization, exposure, validation, navigation, account lifecycle, layout | the admin login form runs against the same app; `layout-audit.spec.ts` |
| `hospital` | referrals, partner isolation | `hospital-isolation.spec.ts` |
| `platform` | the public site, splash, catalog, form controls, mobile smoke | |
| `integrity` | the SQL check files, authorization/concurrency/live-grant scripts, degraded schema | destructive specs run last, in their own Playwright invocation |

Flow ids keep the prefix of the runner that first owned them
(`patient.pay-later` belongs to `money`), so the coverage baseline did not
have to be rewritten. `integrity.refund-attempt-ledger` stays with
`integrity`, which runs its SQL check, while its spec runs in `money`.

## Shards

`scripts/ci/runner-shards.json` is the one place a runner's split is set,
and three things read it through `scripts/ci/lib/shards.mjs`: the `plan`
job (the matrix), `run-runner.mjs --shard i/n` (which files a shard runs),
and the verdict (which summaries must exist). Today:

| Runner | Jobs | Spec time per job (estimated from PR #100's measured times; the part 2/3 specs estimated) |
| --- | --- | --- |
| `money` | 2 | ~200 s |
| `patient` | 2 | ~190 s |
| `admin` | 7 | ~170 s |
| `session` | 1 | ~165 s |
| `platform` | 3 | ~140 s |
| `therapist` | 2 | ~125 s |
| `hospital` | 1 | ~255 s (phone-menu-scroll, ortho-health-profile and camera-measure run here: they need a runner with room, not a hospital) |
| `integrity` | 1 | ~190 s plus its scripts (booking-details-editable, search-and-previews, return-after-sign-in, security-headers and public-pages-sort run here: they need a runner with room, and the hospital and platform runners are full) |

A split file's slice also runs on several Playwright workers
(`GATE_SPLIT_WORKERS`, default 3; `run-runner.mjs`): it is read-only and its
tests are independent by declaration, and `layout-audit.spec.ts` was a fifth
of the whole suite run one page at a time. That took `admin` from eight jobs
to seven, which went to `platform`. The new specs' `seconds.bySpec` figures
are estimates until a CI run measures them.

`node scripts/ci/plan-shards.mjs` prints the current figures. How a runner
is split:

- **Whole files, longest first, onto the least-loaded shard**, by the
  per-file seconds in the config (`seconds.bySpec`, measured from a CI run's
  reports). The assignment is deterministic, so a local re-run of a shard
  runs the same files CI did. A stale or missing duration can unbalance a
  runner; it can never drop a file.
- **A file listed in `splitFiles` runs in every shard, a 1/n slice each**,
  through Playwright's own `--shard=i/n` on that one file. Only a file whose
  tests are independent may be listed, and it must declare
  `test.describe.configure({ mode: "parallel" })` (the validator checks),
  or Playwright keeps it whole. Today: `layout-audit.spec.ts` (82 read-only
  page checks, 12 of the old admin runner's 32 minutes) and
  `admin-dashboard-ui.spec.ts`. `playwright.config.ts` keeps
  `fullyParallel: false`: other specs rely on in-file order and a shared
  `beforeAll`.
- **The integrity scripts and SQL checks run on shard 1, and a runner that
  owns any is never split.** Some read rows the runner's specs leave behind,
  and a split would leave them on another machine. The validator refuses
  the config.
- **Every shard must have a spec**, and the total stays at or under
  `maxRunnerJobs` (19): GitHub runs 20 jobs at once on this plan, `verify`
  takes one, and a queued job is minutes on the critical path.
- A shard's artifacts, summary and job are named by its label
  (`admin-2of8`); an unsplit runner keeps its plain name (`hospital`).

To rebalance: change a count or `splitFiles`, run
`node scripts/ci/plan-shards.mjs` and `npm run check:coverage`, and refresh
`seconds.bySpec` from a recent run's `reports-*` when the numbers have
drifted.

## Timing

The target is a full gate, pull request to verdict, in about six minutes (measured nearer ten in Dec 2026), and a quick one in about five.
Per runner job, before this change, setup took about three minutes and the
admin runner's tests 32. Now:

- **The stack starts first, in the background**
  (`provision-local-stack.sh --start-only`), so its image pulls overlap
  `npm ci`, the browser and the caches. The images it needs are pulled in
  parallel (the CLI alone pulls one after another), and only the services
  the app uses are started. The provisioning step then waits for its
  verdict, applies the schema and seeds.
- **Docker Hub sign-in (optional).** Each runner signs in before the pulls
  with the repository secrets `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN`
  (a read-only token for public repositories), because anonymous pulls share
  a rate limit per runner IP. With no secrets, as on a fork's pull request,
  or a bad token, the step only warns and the pulls go anonymous.
- **The runners start as soon as `plan` has run**, beside `verify` rather
  than after it.
- **Caches**: Chromium (keyed on the installed Playwright version), the
  production build's `.next/cache` in `verify`, and `next dev`'s Turbopack
  cache (`.next/dev/cache`, per runner, saved by shard 1 after a pass when
  under 2 GB), restored **only for the exact same source tree**. A cache
  restored by prefix from an older tree once made `next dev` answer 404 for
  routes that exist, on both attempts of the same job, so a changed tree
  compiles cold: slower, but it cannot serve a stale route table. Docker images are not cached:
  restoring a multi-gigabyte tarball and `docker load`-ing it costs about
  more than the parallel pull once 19 jobs restore at once (measured: the
  stack was ready ~3 minutes later, and a cached `node_modules` restored
  slower than `npm ci`), so neither is cached.
- **Warm-up**: once `next dev` answers, the runner requests the main public,
  login and dashboard pages once, in parallel (at most
  `GATE_WARMUP_SECONDS`, default 90), so their first compile is not charged
  to a spec's timeout. It never fails the runner. The list is `WARMUP_PATHS`
  in `scripts/ci/run-runner.mjs`, and **a new public page a spec visits joins
  it**: a route compiled for the first time while a test is typing makes
  `next dev` rebuild and reload the page under it, and the typed fields come
  back empty (DR-004 on `/grievances`: the trace shows "[Fast Refresh]
  rebuilding" and a second "HMR connected" between the fills).
- **Concurrency**: 19 runner jobs plus `verify` fit GitHub's 20. That is
  also why `ci.yml` no longer runs on pull requests.

`scripts/ci/run-runner.mjs <runner> [--shard i/n]` does this, in order
(without `--shard` it runs the whole runner, every shard's files in turn):

1. Runs the preflight, with `RAZORPAY_API_BASE_URL` already pointing at the
   fake gateway (so a non-loopback value is refused).
2. Selects the shard's specs from the manifest and the shard config.
   Selecting none is a failure.
3. Starts the fake Razorpay (`e2e/fake-razorpay.mjs`, 127.0.0.1:4010,
   `FAKE_RAZORPAY_PORT` to move it) for the whole runner, then one `next
   dev` with the egress guard preloaded and `RAZORPAY_API_BASE_URL` set,
   and warms it.
4. Runs the integrity scripts that build their own fixtures (shard 1).
5. Runs the specs for each Playwright project.
6. Runs the SQL checks that need rows the specs leave behind (shard 1).
7. Runs the destructive specs.
8. Writes `e2e-artifacts/<label>/summary.json`, naming the runner, the
   shard and the spec files it was given.

`scripts/ci/lib/runner.mjs` decides the verdict. The runner fails on any of
these:

- a failed test
- a flaky test (a pass on retry is not a pass)
- a skip the manifest does not declare in `allowedSkips`, with its reason
- a Playwright project that produced no report
- a nonzero exit with nothing failed to explain it
- a failed integrity script
- any refused outbound request
- a blocked preflight (missing Razorpay test keys)

Playwright runs once per spec file, and between files the runner restarts
`next dev` if it has stopped answering or grown past
`GATE_DEV_RSS_LIMIT_MB` (default 9216). One browser spec alone takes the
dev server to 6.5–8.5 GB resident. On the first full local run, one
long-lived server stopped answering partway through the patient runner,
with nothing failing in the app. A restart never happens in the middle of
a file, and the job log records each one as a notice that names its cause
(exited, over the limit, or the probe's error). The health probe opens a
fresh connection every time: a reused keep-alive socket once failed with
`UND_ERR_SOCKET` against a healthy server and restarted it for nothing. A
restart waits for the old process group and the port to be gone (SIGKILL
after 20 s) before it starts the next server, because two dev servers
sharing `.next/dev` answered existing routes with 404s.

`next dev` also keeps an idle connection for 120 s instead of Node's 5 s
(plus a 1 s buffer): `scripts/ci/egress-guard.mjs`, which is already
preloaded into it, applies `scripts/ci/lib/keepAlive.mjs`. A spec's API
contexts (`request.newContext`) live for the whole file and pool their
sockets, so a request sent as the server closed an idle one failed with
`apiRequestContext.post: read ECONNRESET` a few milliseconds in, on a
healthy server, whenever the client was busy across that moment (PC-003
and SS-018, on three pull requests in a row, in specs the change had not
touched). Reproduced outside CI and fixed on the server side, so specs
need no retry of their own; an `ECONNRESET` after this is a different
problem.

`scripts/debug-reset-sql-checks.sql` is never run: it takes
`AccessExclusiveLock` on every table, and `ALLOW_DEBUG_DATA_RESET` stays
unset in CI (staging and production set it in Vercel, `STAGING.md`).

## Isolation and the safety preflight

Every runner job builds its own stack with
`scripts/ci/provision-local-stack.sh`. That gives it Postgres, Auth,
PostgREST, Storage and Realtime behind the Kong gateway, from the Supabase
CLI (pinned in the workflow), on the machine's loopback interface. Nothing
else is started (`supabase start -x`): Studio and postgres-meta, imgproxy,
Edge Runtime, Logflare and Vector, Supavisor, and Mailpit. Each was checked
unused in `src/`, `e2e/` and `scripts/`; the script's header says why per
service. Mailpit is the one that config.toml had on: email confirmations
are off, no spec asks for a reset or magic link, and the admin access links
use `generateLink`, which sends nothing. Docker failing to bind the
database port ("address already in use") took whole jobs down: the stack's
ports (54320-54324) sit in Linux's ephemeral range, and the background
start overlaps npm ci and the image pulls, whose outgoing connections can
be handed 54322 first. The script now reserves 54320-54329
(`net.ipv4.ip_local_reserved_ports`) before it pulls anything. If `supabase
start` still fails, the script stops what started, waits for the database
port to be free, and tries exactly once more. It then:

1. Refuses to run if a `.env*` file is in the workspace.
2. Runs the preflight in static mode, before any write.
3. Applies `supabase/schema.sql` twice:
   - Pass 1 runs as `postgres`, so object ownership matches hosted staging.
   - Pass 2 runs as the local superuser, to prove the file re-runs. It has
     to: on the local image only, once a caught `duplicate_object` from
     `alter publication ... add table` has fired in a session, `postgres`
     can no longer drop `storage.objects` policies in that session.
4. Writes a `ci_meta.ci_target_marker` row.
5. Runs the preflight again with a database probe.
6. Asks PostgREST for a final schema-cache reload and waits until the API
   answers five reads in a row: until the last rebuild after `schema.sql`
   lands, reads fail or miss new columns and the app answers 404 or "off"
   (first specs of a job failing, then passing on a re-run).
7. Seeds the QA fixtures.

The per-runner Next.js instance, fixture accounts and artifact directory
are its own.

`scripts/ci/preflight.mjs` (rules in `scripts/ci/lib/target.mjs`) fails
closed. It is **unsafe** (exit 1, nothing runs) when any of these holds:

- The Supabase URL, `E2E_BASE_URL` or `DATABASE_URL` is not loopback, or is
  missing or unparseable. A hosted `*.supabase.co` is named as such.
- A Supabase key is missing.
- `SUPABASE_ACCESS_TOKEN` is set. It reaches hosted projects through the
  Management API.
- `ALLOW_DEBUG_DATA_RESET` is set.
- Any `GOOGLE_CALENDAR_*` variable is set.
- Any Razorpay credential is `rzp_live_`-shaped, or a key id is not
  `rzp_test_`.
- The probe cannot run, finds no marker row, or finds any auth user that
  is not an `@example.test` fixture.

Two values are generated per run in the workflow's `env` rather than kept
as secrets: `E2E_QA_PASSWORD`, the fixture accounts' password, and
`CRON_SECRET`, which the app's `/api/cron/maintenance` checks and
`admin-maintenance-sweep.spec.ts` sends; and `WHATSAPP_APP_SECRET` /
`WHATSAPP_VERIFY_TOKEN`, which `/api/whatsapp/webhook` checks and
`whatsapp.spec.ts` signs with (no `WHATSAPP_ACCESS_TOKEN`, so the gate's app
never has WhatsApp set up and sends nothing). Each guards only that run's
loopback app; the real `CRON_SECRET` that `maintenance.yml` uses against the
deployed site is a repository secret the gate never reads.

A variable named "test" is not taken as proof of anything: the marker and
the fixture-only probe are what identify the stack. It is **blocked**
(exit 3) when the target is safe but the Razorpay test keys are missing or
placeholders. A blocked runner never passes.

**The egress guard.** `scripts/ci/egress-guard.mjs` is preloaded into
`next dev` and the Playwright runner. It refuses every Node-level request
to any host except loopback and the Google Fonts CDN, and logs each
refusal. `api.razorpay.com` is allowed only with a real `rzp_test_` key
**and** no fake gateway configured -- which in the gate never happens, since
`run-runner.mjs` always sets `RAZORPAY_API_BASE_URL`, so a Razorpay client
built outside `src/lib/razorpayClient.ts` turns the runner red rather than
quietly reaching test mode. One
refusal fails the runner even if the code that made the request swallowed
the error. The only stub is `next dev`'s own check for a newer Next.js
version, which has no switch, carries no data, and is answered locally
with a 404. In the browser, Chromium is started with
`--host-resolver-rules` that resolve nothing except loopback,
`*.razorpay.com` and the font CDN.

What the integrations prove:

| Integration | Mode in the gate | What a pass proves | What still needs a real sandbox |
| --- | --- | --- | --- |
| Supabase (DB, Auth, Storage, RLS, Realtime) | local, real | The schema, policies, grants, triggers and routes behave as asserted | Hosted-only behaviour: the Management API, connection pooling, hosted storage limits |
| Razorpay | local fake (`e2e/fake-razorpay.mjs`) for every server call: orders, payments, refunds; checkout sheet not driven | Amounts are server-derived and reach the gateway as asserted; a capture verified with a correctly signed callback or a signed webhook applies exactly once; refunds reach the gateway for the right figure against the right payment, and a refusal is recorded as one | The hosted checkout sheet itself, Razorpay's real request/response shapes beyond what the fake models, and real settlement timing |
| Google Calendar / Meet | absent (credentials refused) | The app's "not configured" path; no event is ever created | Real event and Meet-link creation and retry |
| Email / SMS | not started (no Mailpit in the gate); no provider exists in the codebase | Nothing is sent anywhere | n/a until a provider is added |

## Setup the owner must do

These steps are not automated, and nothing in this change performs them.

The gate makes **no call to Razorpay at all**: every server-side call goes to
the loopback fake, and the money specs sign their own checkout callbacks
(with `RAZORPAY_KEY_SECRET`) and webhooks (with a `RAZORPAY_WEBHOOK_SECRET`
the workflow generates per run). The test-key secrets below are still
required by the preflight, and the browser still loads Razorpay's checkout
script with the key id; whether to drop that requirement now that nothing
calls the real API is an owner decision.

1. **Add two repository secrets** under Settings → Secrets and variables →
   Actions → *Repository* secrets (not Environment, Codespaces or
   Dependabot):
   - `RAZORPAY_TEST_KEY_ID`: a `rzp_test_` key id
   - `RAZORPAY_TEST_KEY_SECRET`: its secret

   Until both exist, every runner reports **BLOCKED** and the gate is red.
   That is intended: a run that could not exercise checkout has not proven
   it. Never use a live key. The preflight refuses one anyway.
2. **Make the gate required on `staging`.** Settings → Rules → Rulesets.
   Edit the ruleset that protects `staging` (or create one targeting it),
   enable *Require status checks to pass*, and add **`quality-gate`**. In
   the check picker it appears as *quality-gate* from the *Quality gate*
   workflow, after the workflow has run once. Require **only**
   `quality-gate`: it already depends on `verify`, `plan`,
   `coverage-manifest`, `context-budget` and every runner job, and the
   runner jobs' names (`runner (admin-2of8)` and so on) change whenever
   `runner-shards.json` does. A required `runner (admin)` from before the
   split would wait forever; remove any such entry. Workflow success alone
   does not block a merge; only the ruleset does.

   **`main` too, in this order.** The workflow triggers on pull requests
   into `main` as well, so the release PR (staging -> main) runs the whole
   gate against the code about to go live. It touches only its own
   disposable stacks, never the production Supabase project or the live
   site. Add `quality-gate` to the `main` ruleset only **after** the
   trigger is on `main` (this change has merged) and you have seen it pass
   on a release PR: a required check that no workflow produces leaves the
   PR waiting on "Expected" forever. A workflow edit made in a PR runs from
   that PR's own head, so the release PR carries the trigger with it.
3. **Optional: staging smoke.** Set repository *variables* (not secrets)
   `STAGING_URL`, and `PRODUCTION_URL` so the smoke check can refuse it.
   Then `.github/workflows/staging-smoke.yml` runs anonymous GETs against
   staging when a deployment of the `staging` branch succeeds, or by hand.
   Pull-request previews check nothing. Until `STAGING_URL` is set a staging
   deployment checks nothing either, and the job summary says so; it is not
   a required check. Which deployment is staging's is decided by asking
   GitHub whether the deployed SHA is on `staging`, not by the deployment's
   `ref` - Vercel sets that to the SHA, which is how the smoke skipped every
   staging deployment silently. `docs/ci/STAGING-SMOKE.md` has the detail.

**Pull requests from forks** get no secrets, so their runners report
BLOCKED and the gate is red. Run them by pushing the branch to this
repository instead. The workflow uses `pull_request`, never
`pull_request_target`, so untrusted code never runs with secrets.

## Artifacts and evidence

Per runner job, named by its label (`admin-2of8`, or `hospital` for an
unsplit runner), uploaded whether it passed or failed:

| Artifact | Contents | Retention |
| --- | --- | --- |
| `summary-<label>` | `summary.json` (what the gate reads) and `summary.md`; uploaded with `overwrite: true`, so after **Re-run failed jobs** the gate reads the new attempt's summary rather than the failed one | 14 days |
| `reports-<label>` | Playwright JSON and JUnit; logs for `next dev`, Playwright, provisioning and each integrity script; on a red runner the local stack's own Realtime and Postgres logs (`stack-realtime.log`, `stack-db.log`); `egress-denied.log` | 7 days |
| `traces-<label>` (on failure) | Playwright traces, screenshots and the HTML report (not sanitised; see below) | 7 days |
| `failure-bundle-<label>` (on failure) | `failure-bundle.md`; see `docs/ci/INVESTIGATE.md` | 14 days |

`summary.json`, `summary.md`, the bundle and every log pass through
`scripts/ci/lib/sanitize.mjs`. It removes JWTs, Supabase, Razorpay and
Google credentials, `KEY=value` secrets, Bearer and Cookie headers, auth
cookies, signed-URL tokens, database passwords, non-fixture email addresses
and Indian mobile numbers. Playwright's console output goes through it
line by line, and the JSON and JUnit reports are rewritten through it after
each run, since a failed request's call log prints its cookie header.
**Traces, screenshots and the HTML report are binary and are not
rewritten.** They hold only synthetic fixtures, the CLI's public demo keys
and short-lived local session cookies, which is why they are uploaded only
on failure and have the shortest retention. Every summary carries
the commit SHA, the run id, the machine name, the stack version, the
shard, the spec files it was given and the runner's known limitations
from the manifest.

## Classifying a failure

| | Meaning |
| --- | --- |
| P0 | Critical exposure, data corruption, or severe operational impact |
| P1 | A core flow is unusable, or a serious clinical, financial or authorization defect |
| P2 | A meaningful functional defect with a workaround |
| P3 | A minor presentation or usability issue |

Every required failure blocks the merge, whatever its priority.
`docs/ci/INVESTIGATE.md` is the fix-and-retest procedure and the prompt
to use with Claude Code. No CI job calls an AI service.

## Before the push

Locally, run only the 1-3 specs covering what changed; CI's gate is the
regression run (see Two tiers). `npm run check:merge-ready` runs the static
jobs and lists the specs the change can reach. `-- --e2e` runs those specs against the project in
`.env.local` and prints only the failures. Rules and flags:
`docs/rules/testing.md`, "The pre-merge quality gate". It catches most of
what a runner would, so a PR's first CI run is a confirmation rather than a
discovery.

## Reproducing locally

Needs Docker, the Supabase CLI (the version in the workflow's
`SUPABASE_CLI_VERSION`), `psql` and `npm ci`. Run it in a shell with **no
hosted credentials** in its environment. The preflight refuses a shell that
carries `SUPABASE_ACCESS_TOKEN` or `GOOGLE_CALENDAR_*`, as it should.

```bash
export NEXT_PUBLIC_RAZORPAY_KEY_ID=rzp_test_...   # test keys only
export RAZORPAY_KEY_SECRET=...
export E2E_QA_PASSWORD="local-$(openssl rand -hex 8)!Qa"   # the workflow generates both per run
export CRON_SECRET="local-$(openssl rand -hex 16)"          # for admin-maintenance-sweep.spec.ts
export WHATSAPP_APP_SECRET="local-$(openssl rand -hex 16)"  # for whatsapp.spec.ts (webhook signature)
export WHATSAPP_VERIFY_TOKEN="local-$(openssl rand -hex 8)"
GITHUB_ENV=.gate.env scripts/ci/provision-local-stack.sh
set -a; . ./.gate.env; set +a
node scripts/ci/run-runner.mjs hospital           # or any runner (all its shards' files)
node scripts/ci/run-runner.mjs admin --shard 2/6  # one shard, exactly as CI ran it
npx playwright test e2e/hospital-isolation.spec.ts   # one spec, same stack
supabase stop --no-backup                         # throw the stack away
```

`.gate.env` and `e2e-artifacts/` are gitignored. If the sandbox has no IPv6
(the Realtime container binds `::`), `supabase start` fails with
`eafnosupport`. GitHub's runners have IPv6. A sandbox without it (a Claude
cloud session is one) patches the Realtime image locally, never in this
repository, and keeps the pre-pull from overwriting it:

```bash
cat > /tmp/rt/Dockerfile <<'D'
FROM supabase/realtime:v2.57.3
RUN sed -i 's/socket_opts: \[:inet6\]/socket_opts: [:inet]/' /app/releases/2.57.3/runtime.exs
D
docker build -t supabase/realtime:v2.57.3 /tmp/rt
# in the scratch worktree only: make prepull() return 0
```

Three more things a cloud session meets, each solved the same way every
time (run on 2026-12-06, all 8 runners):
- **`dockerd` is not running.** Start it in the background; the Supabase CLI
  is the release binary at `SUPABASE_CLI_VERSION` (npm refuses a global
  install).
- **Preflight refuses the session's own credentials** (`SUPABASE_ACCESS_TOKEN`,
  the Google Calendar ones, staging's URL and service key). Provision and run
  under `env -i` with only `PATH`, `HOME`, `PLAYWRIGHT_BROWSERS_PATH`, the
  per-run throwaway values `quality-gate.yml` sets (a Razorpay key id of
  `rzp_test_` plus at least 10 characters; every call goes to the fake
  gateway) and `npm_config_audit=false` (npm's own advisory call is otherwise
  the egress guard's one refusal).
- **The repo's Playwright wants a newer browser build than the machine
  has.** Symlink the expected `chromium*-<build>` directory under
  `/opt/pw-browsers` to the installed one; never `playwright install`.

## Node version and install scripts

Every workflow and `package.json` `engines` say **Node 24** (the LTS that
Vercel also builds on: it reads `engines`). Change them together, or the
gate tests a runtime production does not run. Node 24's npm (11) runs a
package's install script only when `package.json` `allowScripts` names it:
`esbuild`, `sharp` and `unrs-resolver` are approved by name, so a version
bump keeps them working. A new dependency whose binary comes from an install
script needs adding there (`npm install-scripts ls` lists what is waiting);
without it `npm ci` succeeds and the package fails later.

## Runner image

Every workflow runs on **`ubuntu-24.04`**, never `ubuntu-latest`. GitHub
moves `ubuntu-latest` to a new release gradually, so for weeks a run gets
either image at random -- and on `ubuntu-26.04` Playwright's
`install --with-deps` fails before any test starts (`Unable to locate
package fonts-unifont` and three other font packages), turning one runner
red for no reason in the diff. Move to a newer image on purpose: change
every `runs-on` together, once the browser install works there.

## Changing the gate

- **A new spec** must be added to `e2e/coverage-manifest.json` (`specs` and
  at least one flow citing its test ids), plus a row in `e2e/README.md`, in
  the same commit. Then run
  `node scripts/ci/check-coverage-manifest.mjs --write-doc` to regenerate
  `docs/ci/COVERAGE.md`. It lands in a shard by itself; add its measured
  seconds to `scripts/ci/runner-shards.json` once a run has them.
- **A new runner** goes in `RUNNERS` (`scripts/ci/lib/manifest.mjs`), the
  manifest's `runners`, and `runner-shards.json`, in one commit.
- **Removing a spec or a covered flow** needs a `removed[]` entry with a
  reason and who reviewed it. The baseline (`e2e/coverage-baseline.json`)
  makes silent shrinkage a red check. Grow the baseline with
  `--update-baseline` after review.
- **A required flow** cannot be `gap` or `blocked`. Deciding that one of
  today's gaps becomes required is an owner decision, and covering it
  comes first.
- The gate's own logic has unit tests in `scripts/ci/lib/*.test.mjs`
  (`npm test`), including unsafe targets, missing credentials, empty
  runners, unowned specs, skipped, cancelled or failed jobs, coverage
  routing and sanitisation.
