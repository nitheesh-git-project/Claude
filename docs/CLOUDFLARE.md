# Running on Cloudflare Workers

Why: Vercel's free plan paused the site on 2026-12-17 (Fluid Active CPU
used up). A 14-day Vercel Pro trial keeps it up until about 2026-12-31; this
moves hosting to Cloudflare Workers with the OpenNext adapter
(`@opennextjs/cloudflare`). Supabase, Razorpay, Google and every URL stay the
same, because the domain does.

## What changed in the code

| Change | Why |
| --- | --- |
| `next` / `eslint-config-next` 16.4.6 -> 16.5.3 | The adapter (1.21.x) needs Next 16.5.2 or later. |
| `@opennextjs/cloudflare`, `wrangler`, `cf:*` scripts | Build and deploy for Workers. |
| `wrangler.jsonc` | Two Workers, `moverestore-staging` and `moverestore-production`, with an R2 bucket (page cache), a D1 database (cache tags) and the Images binding (next/image resizing). Wrangler creates the bucket and database on first deploy. |
| `open-next.config.ts` | R2 incremental cache + D1 tag cache + in-memory queue: the public pages revalidate every 300 s and admin edits call `revalidatePath` / `revalidateTag`, so the cache must be writable. |
| `RATE_LIMIT_TRUST_CF_CONNECTING_IP` | Rate limits keyed on `cf-connecting-ip`, which Cloudflare overwrites. Without it `x-real-ip` is not trusted off Vercel and limits fall back to the forwarded list. |
| `VERCEL_ENV` kept, set as a Worker var | Search indexing (`seo.ts`), email links (`emailOrigin.ts`), the stats door and the lock that refuses a fake Razorpay on production (`razorpayApiBase.ts`) all read it. Same name, so none of that code moves. |

Checked on a local Cloudflare build (26 Dec 2026, `npm run cf:build`, then
`npm run cf:preview` against a disposable database and the fake Razorpay in
`e2e/`):

- `src/proxy.ts` (Next 16 Node.js middleware, which the adapter marks
  experimental) runs: sign-in, the dashboard guards and the redirects work.
  If it ever misbehaves, the fallback is an edge `middleware.ts` (the code it
  imports has no Node-only APIs).
- Public pages, the share image, admin edits showing at once on the public
  site (the R2 and D1 cache), booking, therapist hours, programme checkout,
  payment capture, refunds and hospital payouts pass their specs.
- Rate limits count the address Cloudflare saw. The stats door specs that send
  their own `x-real-ip` (SD-004 on) therefore fail there by design.
- The visitor's country arrives through `countryGeo.ts`. A preview run from a
  machine outside India shows no home visits: that is the rule working.
- The Worker is 38 MB, 8.3 MB compressed; Cloudflare's limit is 64 MB on
  both plans.

The local preview is not a load test. After a few hundred abandoned page loads
its helper process (Node) fills its memory and every page stops answering,
"not found" ones too. Restart it between specs.

Still to check on a real Worker, because a local one cannot show it: CPU time
per request (next section), memory (128 MB each), many visitors at once, real
Razorpay and Google calls, and

- a share image re-rendered after an hour (`shareImage.tsx` reads its picture
  and fonts with `fs`; it may fail and keep the old image).
- Sentry (`@sentry/nextjs`), inert without `NEXT_PUBLIC_SENTRY_DSN`.
- `.github/workflows/staging-smoke.yml` runs on Vercel's deployment events,
  so it will not fire for Cloudflare deploys.

## Plan: Workers Paid, $5 a month

The owner chose Workers Paid on 2026-12-26. Workers Free cannot run this app:
it allows 10 ms of CPU and 50 outgoing calls per request. Measured that day on
`next start` against a local Supabase, warm:

| Page | CPU | Supabase calls |
| --- | --- | --- |
| `/`, `/book` (cached) | 6-9 ms | 0 |
| `/patient/login` | 22 ms | 16 |
| `/hospital/dashboard` | 47 ms | 42 |
| patient and therapist dashboards | 58-77 ms | 56-73 |
| `/admin/dashboard` | about 205 ms | about 250 |

Workers Paid allows 30 s and 10,000 calls per request, and includes 10 million
requests and 30 million CPU ms a month; one plan covers both Workers. R2, D1
and image resizing (5,000 different sizes a month) have their own free
allowances. A Workers spending limit is per account, so a busy staging can
stop production too: prefer an email alert.

## Setting it up (owner)

1. Create a Cloudflare account and take Workers Paid **before the first
   deploy**: a Worker keeps the CPU limit of the plan it was uploaded under.
   Add the R2 subscription too (free allowance, but it has its own checkout).
2. Workers & Pages -> Create -> Import a repository -> this repo. Make two
   Workers: `moverestore-staging` from `staging`, `moverestore-production`
   from `main`. Build command `npx opennextjs-cloudflare build`, deploy
   command `npx opennextjs-cloudflare deploy --env staging` (or
   `--env production`). Node 24.
3. Add the variables below to each Worker. Values come from Vercel ->
   Project -> Settings -> Environment Variables (Preview for staging,
   Production for production). Compare against Vercel's own list: anything
   there that is not here should be copied too.
4. Test on the `*.workers.dev` address of `moverestore-staging` first.

### Build variables (needed at build time)

`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
`NEXT_PUBLIC_RAZORPAY_KEY_ID`, `NEXT_PUBLIC_SHOW_DEBUG_NAV`,
`NEXT_PUBLIC_GA_MEASUREMENT_ID`, `NEXT_PUBLIC_SENTRY_DSN`,
`NEXT_PUBLIC_MARKETING_CONSENT_ENABLED`, `VERCEL_ENV` (`preview` for staging,
`production` for production), and optionally `SENTRY_AUTH_TOKEN`,
`SENTRY_ORG`, `SENTRY_PROJECT`. Add the `NEXT_PUBLIC_*` ones as runtime
variables too.

### Runtime secrets

`SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`,
`GOOGLE_CALENDAR_CLIENT_ID`, `GOOGLE_CALENDAR_CLIENT_SECRET`,
`GOOGLE_CALENDAR_REFRESH_TOKEN`, `GOOGLE_CALENDAR_ID`, `GA4_PROPERTY_ID`,
`GA4_SERVICE_ACCOUNT_EMAIL`, `GA4_SERVICE_ACCOUNT_PRIVATE_KEY`,
`GA4_OAUTH_CLIENT_ID`, `GA4_OAUTH_CLIENT_SECRET`, `GA4_OAUTH_REFRESH_TOKEN`,
`GSC_SITE_URL`, `GSC_SERVICE_ACCOUNT_EMAIL`, `GSC_SERVICE_ACCOUNT_PRIVATE_KEY`,
`GSC_OAUTH_REFRESH_TOKEN`, `GSC_OAUTH_CLIENT_ID`, `GSC_OAUTH_CLIENT_SECRET`,
`RESEND_API_KEY`, `EMAIL_FROM`, `WHATSAPP_ACCESS_TOKEN`,
`WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`,
`WHATSAPP_GRAPH_VERSION`, `PROXY_PROFILE_CACHE_SECRET`, `CRON_SECRET`,
`JOIN_LINK_SECRET`, `ALLOW_DEBUG_DATA_RESET` (`true` staging, `false`
production), and if set on Vercel `SUPABASE_MAX_IN_FLIGHT`,
`SUPABASE_REQUEST_TIMEOUT_MS`, `PROXY_PROFILE_CACHE_TTL_SECONDS`.

Not needed on Cloudflare: `SUPABASE_ACCESS_TOKEN` (scripts and CI only),
`E2E_QA_PASSWORD`, `WEB_CONCURRENCY`, `RATE_LIMIT_TRUSTED_PROXY_HOPS`,
`RATE_LIMIT_TRUST_X_REAL_IP`.

## While testing on workers.dev

Supabase sign-in redirects go to the site's own address, so signing in on a
`*.workers.dev` address needs that address added to the staging Supabase
project's allowed redirect URLs. Razorpay payment callbacks and webhooks
point at the domain, so test payments end to end only once the staging
domain points at Cloudflare.

## Moving the domain (owner's yes first)

Workers custom domains need the domain's DNS on Cloudflare:

1. Add `moverestorephysio.com` to Cloudflare. It scans the current records.
2. Check every record came across before switching, especially the
   mailbox records (GoDaddy: MX and SPF TXT at `secureserver.net`), Resend's
   (`send`, `resend._domainkey`, `_dmarc`), and any Google
   Search Console or Razorpay verification TXT records. A missing MX record
   stops email.
3. At the registrar, change the nameservers to the two Cloudflare gives.
4. Attach `staging.moverestorephysio.com` to `moverestore-staging` and
   `moverestorephysio.com` to `moverestore-production` (Worker -> Settings ->
   Domains & Routes).
5. Keep the Vercel project until the site has run cleanly on Cloudflare for a
   few days; switching back is pointing DNS at Vercel again.
6. In the same release, replace Vercel with Cloudflare where the privacy
   policy and the processor list name the host (`src/lib/legal/legalDocs.ts`,
   `docs/legal/SUBPROCESSORS.md`), and give the staging smoke run a trigger
   that does not depend on Vercel.
