# Handoff

## Done (branch `claude/sweet-noether-xcsk82`)

Google Search Console figures on the stats page (`/stats`, Live section):
four widgets -- "Google search performance" (clicks, impressions, click
rate, average position), "Top search queries", "Top pages in search",
"Search by country & device", "Pages Google has indexed" (URL Inspection
per sitemap page, once a day, run with `after`; `searchConsoleIndex.ts`).

- `src/lib/searchConsoleReport.ts` (pure: requests, parsing, config) +
  `searchConsoleReport.test.ts`
- `src/lib/searchConsoleServer.ts` (read-only API call, 30-minute cache)
- `src/lib/statsBentoSearch.ts` (the widgets), wired in `statsBento.ts`,
  `statsBentoWidgets.ts`, `statsBentoInputs.ts`, `statsBentoServer.ts`
- Env: `GSC_SITE_URL` (+ `GSC_SERVICE_ACCOUNT_*`, falling back to
  `GA4_SERVICE_ACCOUNT_*`, or `GSC_OAUTH_*`) in `.env.example`, product
  guide, `docs/rules/ops-security.md`
- e2e: `SD-019` in `e2e/stats-door.spec.ts` (unset: "not connected")

`npm run lint`, `npm test`, `npm run build` green. e2e not run locally.

## Next step

- Owner: enable the Search Console API, add the service account as a user
  on the Search Console property, set `GSC_SITE_URL` (+ key) in Vercel
  production. Staging stays unset.
- Open the PR into `staging` when asked; `git rm HANDOFF.md` before merge.
