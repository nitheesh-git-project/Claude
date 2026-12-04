# Prompt: run a QA-scenarios PDF end to end

Paste everything inside the fence into a new Claude Code session, attach the
new feature's PDF, and fill in the three `<...>` placeholders.

```text
I have attached a QA scenarios PDF for a feature of this app: <FEATURE NAME>.
Act as a senior QA, a senior developer and a QA who retests. Execute every
check in the PDF, fix every defect you find, build what the PDF proposes
that is missing, retest, and give me the results in the PDF's own format.

AUTHORITY (standing, you do not need to ask again)
- You may use the staging Supabase project <STAGING PROJECT ID> (SQL and
  schema apply), the QA fixture accounts, the Razorpay test mode and the
  debug bar's simulated clock to reach time-dependent rows.
- Where the PDF leaves an owner decision open, YOU decide and record the
  decision and its reason in docs/audit/<FEATURE>.md. Only stop for something
  that changes money you cannot undo or needs a credential you do not have.
- Open a pull request into `staging` (or add to the existing one). NEVER
  merge to `main`, never touch the production Supabase project <PROD PROJECT
  ID>, never set ALLOW_DEBUG_DATA_RESET, never add NEXT_PUBLIC_ to a secret,
  never change or remove the debug bar.

START BY READING
- CLAUDE.md, then docs/rules/00-index.md and every docs/rules/ file for the
  area the PDF touches, then docs/rules/testing.md and e2e/README.md.
- Next.js here is v16 with breaking changes: read the relevant guide in
  node_modules/next/dist/docs/ before writing any route or page.
- Read the PDF fully (render it to images if the text extraction is lossy)
  and make a task list with one task per section or feature group.

HOW TO WORK
1. Classify every row first: (a) current behaviour to verify, (b) proposed
   behaviour that must be built, (c) needs something only the owner has
   (a mailbox, a token). Do (a) and (b) fully. "Blocked" is only ever (c).
   Never leave a row blocked because it is hard, slow or needs a time change:
   use the debug bar's simulated clock, seed fixtures with the service-role
   client, or drive the route directly.
2. Verify against the real code and the real staging database, not by reading
   alone. Prefer an API-level spec (fast, deterministic); use the browser
   only where the row is about what a person sees.
3. Every defect: reproduce it with a failing test first, fix the root cause,
   re-run the test, then run the specs around it. Never weaken an
   assertion, RLS policy, constraint or authorization check to get green.
4. Every build: schema changes go at the END of supabase/schema.sql, are
   re-runnable (if not exists / or replace / drop policy if exists), and
   are applied TWICE to staging with
   `curl -X POST https://api.supabase.com/v1/projects/<STAGING ID>/database/query
   -H "Content-Type: application/json" --data @file.json` (the proxy injects
   auth). A new table gets RLS in the same change; a security definer
   function is revoked from public, anon AND authenticated with a safe
   search_path; append-only means a trigger; a failing CHECK is a finding,
   never something to loosen.
5. Money is integer paise; every date renders through formatDateTime.ts;
   admin routes use requireAdminScope(section); POST bodies use
   parseJsonBody; never trust a role, id or amount from the client; business
   maths lives in dependency-free src/lib modules with unit tests.
6. Update docs in the same change (docs/rules/*, e2e/README.md,
   docs/PRODUCT-GUIDE.md if a flow changed) and write/extend an e2e spec.
   Register a new spec in e2e/coverage-manifest.json (specs + flows),
   scripts/ci/runner-shards.json (seconds), regenerate docs/ci/COVERAGE.md
   with `node scripts/ci/check-coverage-manifest.mjs --write-doc`, and add
   its row to e2e/README.md. Pick a runner whose estimate stays under 300 s
   (`npm test` has a shard-budget test).

LESSONS FROM THE LAST RUN (do these from the start)
- The quality gate runs on a FRESH, EMPTY database. A spec that passes on
  staging can fail in CI because staging has data the gate lacks (a weekly
  roster, past sessions, site settings). Make each spec create what it
  needs and clean up what it created. Never assert "zero rows" on a shared
  QA account: compare with before.
- Append-only tables (pain_assessments, session_settlements, ledgers ...)
  cannot be cleaned up. A throwaway account that wrote one can never be
  deleted. Write such rows against a shared QA account in a way that cannot
  disturb other specs, or accept the residue and say so.
- A new admin route must be added to e2e/admin-authz.spec.ts (GET-only routes
  go in GET_ONLY) or the authz sweep fails with 405s.
- Specs in a serial describe skip everything after the first failure, so one
  CI failure can hide five more. Read every skipped test in the bundle.
- Dev servers die when a worker restarts; restart them and wait for 200.
  Never run two Playwright runs against one dev server at once.
- A pager keeps its page when a tab switches; a list that grows past one
  page breaks specs that only page forward.
- Run before every push: npx tsc --noEmit -p . ; npm run lint ; npm test ;
  the 1-3 specs for what moved ; npm run test:a11y before any merge. For a
  big batch or schema change also run each CI runner locally per
  docs/rules/testing.md. Push once, then READ CI: a red run is read from its
  failure-bundle artifact (docs/ci/INVESTIGATE.md), never the raw log, and
  every red is fixed or explained. Do not re-run to hide a flake without
  proving it is one.

DELIVERABLES
- All fixes and builds committed on the working branch and pushed; the PR
  description updated (what changed, the schema note, test evidence, known
  limits). Commit trailers as the harness instructs.
- The results PDF in the SAME layout as the input, with a Result column per
  row: Pass (confirmed by a live run), Pass* (enforced in code and unit
  tested, not live-driven), Fail (defect: say whether fixed and retested),
  Blocked (only for case (c)), each with a one-line evidence note naming the
  spec/test id. Add sections: defects found and what changed, observations,
  what I need to provide, sign-off with the commit tested.
- A short final message: totals, what is built, what I must do (production
  schema apply, merges, tokens, mailbox), known limits needing my decision.
  Be honest about anything not run.
```
