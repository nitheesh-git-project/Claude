# Threat model: MoveRestore Physiotherapy
<!-- threat-model-format: 1 -->

DRAFT written by an agent from the code and docs (2026-12-13). Statements marked
`(assumed)` are not in the repository; an owner must confirm or correct them. This
file states intended properties only: no open defects, secrets or hostnames.

## System
A Next.js 16 App Router site for a physiotherapy practice: public pages, patient
booking with Razorpay payments (video and in-home visits, packages, care plans, pay
later), therapist scheduling, notes and payouts, hospital (B2B) referrals, and an
admin back office. Runs on Vercel; data, auth, storage and realtime on Supabase;
Google Calendar/Meet for session links. Route handlers write with the Supabase
service-role client, so the route code, not RLS, is the authorization layer for
those writes. Internet-facing, single clinic (single tenant). Does not ship: `e2e/`,
`scripts/` (operator tooling), `docs/`, `.claude/`, `graphify-out/`.

## Principals
- P1 Anonymous visitor: anyone on the internet. Controls: every public request, form
  bodies, query strings, headers, cookies. Trusted for: nothing.
- P2 External callers with a shared secret: Razorpay webhooks, the WhatsApp (Meta)
  webhook, the Vercel cron. Controls: their request bodies. Trusted for: the events
  they sign, only after the signature or secret check.
- P3 Patient: a signed-in patient account (self sign-up). Controls: their own bookings,
  health profile, diary, documents, addresses, payment flow inputs. Trusted for: their
  own records only.
- P4 Hospital: a signed-in partner account created by an admin. Controls: referrals
  they submit. Trusted for: their own referrals only.
- P5 Therapist: a signed-in clinician account approved by an admin. Controls: notes,
  assessments, availability, cash records, payout requests. Trusted for: the patients
  and sessions assigned to them.
- P6 Scoped admin: an admin account limited to sections (`money`, clinical, catalog,
  ...). Trusted for: the capabilities of their scope only.
- P7 Master admin (scope `full`) and the owner/operator who holds the Vercel and
  Supabase credentials. Trusted for: everything.

## Assets
- A1 Patient health data: health profile, Pain Map, care plans, session notes,
  assessments, medical documents (`medical-reports` bucket).
- A2 Money: payments captured via Razorpay, refunds, session credits, pay-later
  balances, cash records, therapist payouts and revenue shares (integer paise).
- A3 Accounts and roles: sign-in, role, admin scope, impersonation, password resets.
- A4 Integrity of the schedule: appointments, slots, assignments, Meet links.
- A5 Personal contact data of patients, therapists and hospital contacts.
- A6 Service-role key, Razorpay secret, Google credentials (server-only).

## Wanted
- W1 One patient, therapist or hospital reads or changes another's records (IDOR,
  missing ownership or assignment check). Where: S2, S3, S4. Why: A1, A5 (assumed).
- W2 A payment confirmed, credited or refunded without a valid Razorpay capture, an
  amount or discount taken from the client, or a replayed order/payment id. Where: S1,
  S2. Why: A2 (assumed).
- W3 An admin route reachable without `requireAdminScope`, with the wrong section, or
  by a non-admin; privilege escalation to another scope or to `full`; impersonation
  abuse. Where: S5, S7. Why: A3 (assumed).
- W4 A service-role write or `security definer` function that skips the check its
  caller relies on; an RLS policy that exposes rows to `anon` or `authenticated`.
  Where: S8. Why: A1, A2 (assumed).
- W5 An unauthenticated endpoint that writes data, leaks data, sends messages or costs
  money (SMS/WhatsApp) without its signature, secret or rate limit. Where: S6. Why:
  A2, A5 (assumed).
- W6 Stored XSS or HTML injection from user-written text (notes, bios, announcements,
  testimonials) into another role's dashboard. Where: S9. Why: A3 (assumed).
- W7 A secret reaching the browser (`NEXT_PUBLIC_` prefix, client bundle, response
  body). Where: S9, S10. Why: A6.

## Not wanted
- N1 The debug bar and the full data reset existing on staging. Reason: deliberate;
  production sets `NEXT_PUBLIC_SHOW_DEBUG_NAV` off and `ALLOW_DEBUG_DATA_RESET=false`.
  Source: `CLAUDE.md` (Environments; Secrets: "Settled"). A path that enables either on
  production stays wanted.
- N2 Defects in `scripts/`, `e2e/` and `.claude/` that need an operator to run them
  against a database. Reason: owner-run tooling that does not ship; the risk is
  documented. Source: `CLAUDE.md` (Destructive tooling).

## Validation
- V1 A finding names the principal, the request (route and body fields), the handler
  path to the operation, and the check that is missing or bypassed.
- V2 For a service-role write, show that no ownership, assignment or scope check runs
  before it on that path; RLS does not count, the service-role client bypasses it.
- V3 A money finding shows the amount or state the attacker controls and the row that
  ends up wrong (capture, credit, refund, payout).
- V4 A denial of service counts only if one unauthenticated principal can cause it, or
  if it spends paid quota (SMS, WhatsApp, Razorpay) (assumed).
- V5 Checks in this repo: `npm run lint && npm test` (unit tests under `src/lib`),
  `scripts/authorization-checks.mjs` (staging only), SQL checks in `scripts/*.sql`.

## Surfaces
### S1 Payments and checkout
- paths: `src/app/api/razorpay/**`, `src/app/api/care-plan/**`, `src/app/api/home-visit/**`, `src/app/api/patient/pay-later/**`, `src/app/api/packages/**`, `src/lib/*Payment*.ts`, `src/lib/recordPaymentCapture.ts`
- reached by: P1 (webhook URL), P2, P3
- input: order ids, payment ids, signatures, plan/package/visit ids, promo codes, webhook bodies
- invariants:
  - I1 A payment is accepted only after the HMAC-SHA256 of order and payment id with `RAZORPAY_KEY_SECRET` matches, compared in constant time. Enforced: `src/app/api/razorpay/verify/route.ts`, `src/app/api/care-plan/verify/route.ts`, `src/app/api/home-visit/verify/route.ts` (`timingSafeEqual`).
  - I2 The webhook is processed only when the HMAC of the raw body matches its signature header. Enforced: `src/app/api/razorpay/webhook/route.ts`.
  - I3 Amounts are computed server-side in integer paise from catalog, discount and country pricing; the client sends identifiers, never an amount. Enforced: `src/app/api/appointments/create/route.ts`, `src/lib/` quote modules.
- sinks: payment capture records, credits, appointment confirmation, refunds

### S2 Patient self-service and booking
- paths: `src/app/api/appointments/**`, `src/app/api/patient/**`, `src/app/api/account/**`, `src/app/api/medical-documents/**`, `src/app/api/notebook/**`, `src/app/api/dashboard/**`, `src/app/api/announcements/**`, `src/app/api/calendar/**`
- reached by: P1, P3
- input: JSON bodies (appointment ids, slots, therapist ids, document ids, diary text), uploaded files
- invariants:
  - I4 Every handler takes the patient id from `supabase.auth.getUser()`, never from the body, and filters reads and writes by it. Enforced: e.g. `src/app/api/appointments/create/route.ts`, `src/app/api/patient/medical-documents/delete/route.ts`.
  - I5 A medical document is served only as a short-lived signed URL after an ownership or assignment check. Enforced: `src/app/api/medical-documents/view/route.ts` (`createSignedUrl`).
  - I6 Every POST body goes through `parseJsonBody`. Enforced: `src/lib/parseJsonBody.ts`.
  - I7 A suspended or unapproved profile cannot check out. Enforced: `src/lib/supabase/requireActiveProfile.ts` `readPatientCheckoutStanding`.
- sinks: appointment rows, health records, storage objects, Google Calendar events

### S3 Therapist API
- paths: `src/app/api/therapist/**`
- reached by: P3 (as a different role), P5
- input: patient ids, session ids, notes, assessments, availability, cash amounts, payout requests
- invariants:
  - I8 A therapist reads or writes a patient's clinical data only when assigned to that patient. Enforced: `src/lib/therapistClinicalGate.ts` `requireSignedInUser`, `requireAssignedTherapist`.
- sinks: clinical records, cash collection, payout requests, contact reveal

### S4 Hospital referrals
- paths: `src/app/api/hospital/**`, `src/app/api/hospitals/**`
- reached by: P1 (inquiry), P4
- input: referral details, patient contact data, inquiry form
- invariants:
  - I9 A hospital sees and withdraws only its own referrals; the public inquiry is rate limited. Enforced: `src/app/api/hospital/withdraw-referral/route.ts`, `src/lib/rateLimitServer.ts`.
- sinks: referral rows, admin notifications

### S5 Admin back office
- paths: `src/app/api/admin/**`, `src/app/api/impersonation/**`, `src/app/admin/**`, `src/lib/adminScope.ts`, `src/lib/adminNav.ts`
- reached by: P1, P3, P4, P5 (attempting), P6, P7
- input: every admin form, account ids, scopes, refund amounts, settings
- invariants:
  - I10 Every admin route calls `requireAdminScope(section)` with the section of the capability (a refund is `money`). Enforced: `src/lib/supabase/requireAdmin.ts` `requireAdminScope`.
  - I11 Only a `full` admin changes scopes, other admins, or resets data; the data reset also needs `ALLOW_DEBUG_DATA_RESET` exactly `"true"`. Enforced: `src/app/api/admin/set-admin-scope/route.ts`, `src/app/api/admin/debug-reset/route.ts`.
  - I12 Impersonation targets only patient, therapist or hospital, needs a reason, expires after 30 minutes, and every write during it is recorded under the admin. Enforced: `src/lib/impersonation.ts`, `src/lib/impersonationAudit.ts`, `src/proxy.ts`.
  - I13 A signed-in non-admin at `/admin/dashboard` goes to `/get-started`, never `/admin/login`, and no response body names `/admin/dashboard` to an anonymous caller. Enforced: `src/lib/supabase/proxy.ts`.
- sinks: refunds, credits, payouts, account state, roles, exports, the data reset

### S6 Unauthenticated and machine endpoints
- paths: `src/app/api/auth/**`, `src/app/api/cron/**`, `src/app/api/whatsapp/**`, `src/app/api/csp-report/**`, `src/app/api/health/**`, `src/app/api/monitoring/**`, `src/app/api/stats-door/**`, `src/app/api/stats-report/**`, `src/app/api/developer/**`, `src/app/api/grievances/**`, `src/app/api/consent/**`, `src/app/api/change-password/**`, `src/app/api/clear-temp-password/**`
- reached by: P1, P2
- input: phone numbers, OTP codes, report bodies, webhook bodies, form text
- invariants:
  - I14 The cron runs only with `CRON_SECRET`, compared in constant time. Enforced: `src/lib/cronAuth.ts`, on `src/app/api/cron/maintenance/route.ts` and `src/app/api/cron/stats-widget/route.ts`.
  - I15 The WhatsApp webhook checks `hub.verify_token` on GET and `x-hub-signature-256` on POST in constant time. Enforced: `src/app/api/whatsapp/webhook/route.ts`.
  - I16 Phone OTP send and verify, and every public form, are rate limited per client. Enforced: `src/lib/rateLimitServer.ts`, `src/app/api/auth/phone/send/route.ts`.
- sinks: SMS/WhatsApp sends, session creation, maintenance sweeps

### S7 Request proxy and sessions
- paths: `src/proxy.ts`, `src/lib/supabase/**`, `src/lib/impersonation*.ts`
- reached by: P1, P3, P4, P5, P6
- input: cookies (Supabase session, impersonation marker, geo), path
- invariants:
  - I17 API routes do their own auth; the proxy only refreshes dashboard sessions and records impersonated writes. Enforced: `src/proxy.ts`.
  - I18 The service-role client is created only in server code. Enforced: `src/lib/supabase/admin.ts` `createAdminClient`.
- sinks: session cookies, redirects

### S8 Database schema
- paths: `supabase/schema.sql`, `supabase/config.toml`
- reached by: P1, P3, P4, P5 (through the anon key and their JWT)
- input: PostgREST queries and RPC calls with the public anon key
- invariants:
  - I19 Every table has RLS enabled with its policies; a `security definer` function is revoked from `public`, `anon` and `authenticated` and sets a safe `search_path`. Enforced: `supabase/schema.sql`, `npm run lint`.
  - I20 Evidence tables are append-only by trigger. Enforced: `supabase/schema.sql`.
- sinks: every table

### S9 Browser pages and components
- paths: `src/components/**`, `src/app/**/page.tsx`, `src/app/layout.tsx`, `next.config.ts`
- reached by: P1, P3, P4, P5, P6
- input: rendered user text, URL parameters, realtime payloads
- invariants:
  - I21 User text renders through React escaping; HTML injection only from trusted sources. Enforced: components (assumed).
  - I22 Security headers are set for every page; the CSP runs in report-only mode, so it is not a control yet. Enforced: `next.config.ts` `headers()`.
- sinks: `dangerouslySetInnerHTML`, `href` from data, redirects after sign-in

### S10 Build, CI and configuration
- paths: `.github/workflows/**`, `.env.example`, `package.json`, `package-lock.json`
- reached by: P1 (pull requests from forks, assumed), P7
- input: pull request content, dependency versions
- invariants:
  - I23 Server-only secrets never carry `NEXT_PUBLIC_`. Enforced: `.env.example`.
- sinks: CI secrets, deploys

## Global invariants
- G1 Never trust a role, id or amount from the client; re-derive it server-side. Enforced: route handlers (see I3, I4).
- G2 A check that could not run is not a "no": no session 401, failed read 503, not allowed 403. Enforced: route handlers.
- G3 Money is integer paise; times are `timestamptz`. Enforced: `supabase/schema.sql`, `src/lib/`.
