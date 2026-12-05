# Payments, captures and refunds

Razorpay verification, the one capture path, booking idempotency, every refund state, the cancellation window, and the record a refund writes before the money moves.

**Mostly lives in:** src/app/api/razorpay/ · src/lib/refundState.ts · src/lib/refundAttempt.ts · src/lib/recordPaymentCapture.ts

> Part of `docs/rules/`. `CLAUDE.md` says which file a task needs; this one
> is the detail. Keep it current in the same change that makes it wrong --
> see the docs rule in `docs/rules/testing.md`.

---

- **Payments** must be verified server-side: `/api/razorpay/verify` checks the
  signature before anything is confirmed. Never confirm on a client callback.
  **A capture is applied in exactly one place**: `record_payment_capture` in
  `schema.sql`, called through `src/lib/recordPaymentCapture.ts` by the three
  verify routes and by `/api/razorpay/webhook`. It is a database function
  rather than TypeScript because supabase-js cannot express a transaction,
  and a capture has to move a `payments` row and the row it paid for
  together under a real `select ... for update`. It is idempotent by
  construction - the second caller for an order finds it captured and
  changes nothing - which is what makes duplicate webhooks, Razorpay's
  at-least-once retries, a webhook racing the browser callback and a
  double-clicked Pay button all safe without any of them knowing about the
  others. It deliberately does **not** confirm an appointment or create a
  Meet event (those need an outbound Google call, so they stay in the
  route), and it never revives a cancelled booking. Add a new payment
  purpose by extending its `purpose` check, not by writing a second
  fulfilment path.
  **The webhook's signature is checked against the raw body.** `await
  request.text()`, never a re-serialised parse: `JSON.parse` then
  `JSON.stringify` does not round-trip byte-for-byte, so verifying a
  re-serialised body rejects legitimate webhooks and tempts someone to
  "fix" it by skipping the check. The webhook inserts its
  `payment_webhook_events` row **before** doing any work, because that
  insert colliding on `razorpay_event_id` is the deduplication; processing
  first and recording after would let a retry arriving mid-flight do the
  work twice. **A failed attempt is written on that row, never deleted
  from it** - the row cannot be deleted (`trg_payment_webhook_events_identity`),
  and the old "delete so the retry gets a real attempt" path raised, so the
  retry was acknowledged as a duplicate and a paid booking stayed unpaid.
  A retryable failure sets `processing_error` with the `retryable: ` prefix;
  `webhookRetryVerdict` (`src/lib/webhookRetry.ts`) then answers a repeat
  delivery as `retry` (reprocess on the same row), `in_flight` (409, a
  live attempt under two minutes old), or `duplicate` (200).
  **A paid purchase is fulfilled by `fulfilPaidPurchase`, on both paths.**
  `record_payment_capture` only marks a package purchase paid; its expiry,
  its credits (`ensure_entitlement_for_purchase`) and, for a care-plan
  purchase, the plan's acceptance were done inline by the verify route
  alone, so a patient who paid and closed the tab had a paid purchase with
  no credits and an open plan. The webhook now runs the same idempotent
  helper for every purchase capture, and a failed step is a retryable
  outcome rather than a 200.
  **`payment.captured` is the only event that applies anything, and
  `payment.authorized` is not a capture.** An authorization is a hold, not
  money taken: Razorpay voids one that is never captured and auto-refunds
  it a few days later. The webhook used to treat the two alike, so an
  authorization marked the booking paid, confirmed the session, created the
  Calendar event and settled an invite half against money that could still
  evaporate -- and nothing in the app walks any of that back. Under
  auto-capture, which is what this account runs, `payment.captured` follows
  within seconds and does all of it correctly; under manual capture the
  authorization genuinely is not a payment yet. The event is still recorded
  in `payment_webhook_events` either way, so the trail keeps it. Both events
  stay subscribed in the Razorpay dashboard on purpose -- the trail is worth
  more than the one saved delivery.
  **The amount is passed to `record_payment_capture`, not inferred.** Left
  out, the function falls back to `appointments.amount_paid_paise`, which is
  the service line alone -- travel is deliberately off that column -- so a
  home visit's `payments` row recorded less than the gateway took, and only
  on the browser-callback path, since the webhook carries Razorpay's own
  figure. One booking recorded two different ways depending on which arrived
  first is the kind of disagreement this table exists to settle.
  `/api/razorpay/verify` passes the figure `create-order` built the order
  from. The two purchase verify routes still rely on the fallback: their
  travel is per-visit and gated by the package's own `travel_fee_included`,
  so reconstructing it there would be a second implementation of
  `computeHomeVisitTotal` to drift from the first, and `payments.amount_paise`
  is read only by the unmatched-payment check on System Health, never by the
  revenue maths.
  **A recommended programme is quoted before it is ordered.**
  `/api/care-plan/quote` (a read, the Review & pay page's figures) and
  `/api/care-plan/create-order` (the authority) share
  `programmeCheckoutServer.ts` and `programmeCheckoutQuote.ts`, so Razorpay
  opens at exactly the total the page printed. create-order takes a promo
  code's **name**, claims it on the unpaid purchase under the promo row lock
  and answers 409 rather than charging list price when it no longer
  applies; it reuses an earlier Razorpay order only at the price just
  resolved (409 while a payment on it is in flight, "already paid" when
  Razorpay says it was), the same rule as `mintAppointmentOrder`. The
  purchase's `amount_paid_paise` is the programme after the code, so the
  verify route's capture fallback records what was charged for a video
  programme (a home visit's travel stays outside it, as above). See
  `docs/rules/programmes.md`.
  **`payments` has unique indexes on `razorpay_order_id` and
  `razorpay_payment_id`, and they are the point of the table.** Nothing in
  this database previously stopped one payment id being recorded against
  two rows. The per-table payment columns on `appointments` and the two
  purchase tables are unchanged and still answer "is this paid for";
  `payments` is the record of money. Don't drop those indexes to make an
  import succeed - a collision means a duplicate already exists and wants
  investigating.
  For a single online session, `/api/razorpay/create-order` -- or
  `/api/appointments/create` when it mints the order in the same request,
  through the same `mintAppointmentOrder` -- **no longer approves anybody.**
  It used to flip `profiles.approved` on the first Pay tap, which handed a
  new patient the dashboard after one cancelled payment sheet. A self-signup
  patient's account is now unlocked by a captured payment
  (`approvePatientAfterPayment` in `requireActiveProfile.ts`, from both
  verify routes, `confirm-free` and a booked cash visit;
  `unlockPayerAfterCapture` from the webhook, for a patient who paid and
  closed the tab) or by `/api/patient/payment-try` once
  `payment_tries_before_access` tries have failed (`booking.md`). A home
  visit's verify route did not approve at all before this, so a new patient
  who paid for one landed on `/pending-approval`. The pre-payment appointment row that order is minted
  against is created by `/api/appointments/create`, which gates on plain
  `isProfileActive` for the same reason - a self-signup patient is
  unapproved by definition, and that row (always unpaid, unassigned,
  `requested`, `online`) grants nothing on its own. **Appointments are never
  inserted by the browser**, same rule as home visits: that route re-derives
  concern, duration, lead time and the therapist preference from the session
  and the category row. It replaced a direct client-side insert whose only
  validation was the `appointments_insert_own` RLS policy - which made one
  policy in a live database, reachable only by running
  `scripts/run-schema.mjs`, the single point of failure for the whole
  booking funnel, and failed real bookings with a raw Postgres
  "new row violates row-level security policy" string at the last step of
  checkout. The policy and its insert grant are now dropped at the end of
  `schema.sql`. Home-visit and package purchases keep the stricter "only a
  *completed* payment vets you" rule instead (`/api/home-visit/create-order`
  uses plain `isProfileActive`, no auto-approve). Standalone patient
  registration (`/patient/register`, no booking involved) always waits on a
  human admin - the point of gating on genuine payment intent is to keep a
  bare signup from being a free way to skip that queue.
- **Every Razorpay client is built by `createRazorpayClient()`
  (`src/lib/razorpayClient.ts`), never `new Razorpay(...)`.** It is the one
  place that decides where the server's gateway calls go: Razorpay itself,
  or -- for the quality gate and the money specs only -- the loopback fake
  gateway named by `RAZORPAY_API_BASE_URL` (`e2e/fake-razorpay.mjs`). The
  override is honoured only for a bare loopback http(s) origin, and ignored
  on a production deploy (`VERCEL_ENV=production`) and with a `rzp_live_`
  key, because it sends the key id and secret wherever it points; the
  decision is dependency-free with its own tests (`razorpayApiBase.ts`),
  and the same test walks `src/` and fails on any other `new Razorpay(`.
  In the gate `run-runner.mjs` always sets it, the egress guard then refuses
  `api.razorpay.com`, and the preflight refuses a non-loopback value -- so
  the gate never reaches a real gateway, and a client built around the
  factory turns a runner red instead of quietly reaching test mode. What
  the specs prove through the fake (`gateway-payment-capture`,
  `gateway-webhook-recovery`, `gateway-cancellation-refund`,
  `gateway-admin-refund`, `hospital-referral-revenue`): create-order prices
  on the server, a correctly signed verify or webhook applies a capture
  exactly once, refunds reach the gateway for the right figure against the
  right payment, and a refusal is recorded as one.
  **A replayed verify is a no-op.** `/api/razorpay/verify` used to run the
  confirmation again on a resent callback, which re-stamped `paid_at` -- the
  column that answers "when did this money arrive" -- every time the button
  was pressed again or the browser arrived after the webhook. A booking
  already paid by that very payment, and still live, is now answered as the
  success it is without the write; the idempotent capture, invite and
  approval steps still run.
  **A refused partial refund puts the session back exactly as it was.** The
  revert in `refund-session-partial` used to blank `refund_reason` and leave
  the refused attempt's `refunded_at` / `refunded_by`, so a refused second
  refund erased why the first one was made and dated it to a refund that
  never happened. It restores all three now.
- **A refund is shown wherever a payment is.** Money going out was recorded
  and never displayed: an admin refunded a session from a patient's profile,
  the route worked, the audit row was written, and the session row went on
  looking exactly as it had -- `ProfileSessionList` rendered `payment_status`
  and nothing about `refund_status` at all. The one question that screen
  could not answer was whether the patient had had their money back.
  `src/lib/refundState.ts` is the single reading of those columns -- state,
  label, tone, whether anybody is waiting -- so the chip on a row, the panel
  in the drawer and the export column cannot describe it four ways. Four
  states, and the difference is who is waiting for what: `processed` is done,
  `manual_pending` is cash somebody has to hand over, `failed` is the gateway
  refusing and is the most urgent precisely because nothing was watching it,
  and `not_eligible` is a decision that nothing is owed -- recorded rather
  than left blank, because "no refund due" and "we never looked" read
  identically when both are empty and mean opposite things. `none` renders
  **nothing**, not an empty chip on every unrefunded session.
  **`refund_amount_paise` is a running total, and `refund_status` is only
  the latest decision.** The total is money committed back -- gone back, or
  decided and waiting on a person -- and a later `failed` or `not_eligible`
  does not erase it: a refused attempt refunded nothing and adds nothing, and
  a forfeiture keeps what earlier partial refunds returned rather than
  writing 0 over it. `describeRefundPosition()` in `refundState.ts` is that
  reading -- paid, refunded, owed back, still refundable (`paid - total`),
  failed -- and the drawer's cancellation line, its refund panel, the
  partial-refund form's ceiling, `refund-session-partial`'s own cap,
  `cancelAppointmentAndRefund` and the revenue figures (`refundedPaiseOf`,
  in `moneyLineFor` and `hospitalSessionLine`) all read it. QA F-22 was the
  four disagreeing: a ₹1,999 session refunded ₹200 and ₹100 asked the
  gateway for **₹1,999** on cancellation -- more than was left, so it was
  refused -- and the drawer then said "Paid / Refund failed", "₹1,699
  refundable" and "No payment to refund", while net revenue dropped the ₹300
  that had gone back. A cancellation now asks for only what is left (and
  sends nothing when partials already returned everything), writes the new
  total on success, and the line reads "₹300 refunded earlier; the refund of
  the remaining ₹1,699 failed". Guards: `refundPosition.test.ts`,
  `e2e/gateway-cancellation-refund.spec.ts` CR-003,
  `e2e/admin-session-drawer-money.spec.ts` ASD-002.
  **`refunded_at` and `refunded_by` are the other half.** `paid_at` has
  existed since the first payment shipped; money going out had no equivalent,
  so "when was this refunded, and by whom" was answerable only from the audit
  log, which no session screen reads. Every writer stamps them --
  `cancelAppointmentAndRefund` on all four outcomes, including the failure
  and the forfeiture, because those are decisions too; `refund-session-
  partial`; and `mark-cash-refund-returned`, which stamps the moment the cash
  actually changed hands rather than when it became owed. Neither column is
  backfilled: a refund issued before they existed has no recorded time, and
  inferring one from `updated_at` would put a confident wrong date on a money
  record. They are the newest columns on `appointments`, so they are read in
  their own isolated query and merged, per the migration-dependent rule.
  **The patient reads the same refund in a different voice.**
  `describeRefundForPatient()` is the `voice` rule applied to money: the two
  readings differ in what they are *for*, not only in register. The admin
  chip answers "what happened to this money"; the patient's line answers "am
  I getting my money back, and when" -- so `manual_pending` is a work queue
  to one and a promise to the other, `failed` is a broken row to one and
  "our team is sending it by hand" to the person who is out of pocket (it was
  "please contact us", which handed the clinic's job to the patient while
  Money's alert strip already counted it as urgent work), and `not_eligible`
  says **nothing** to the patient, because the cancelled card already
  explains the window and repeating it as a refund line announces a refund to
  somebody who is not getting one. It renders on the session card (with the
  date and the clinic's own stated reason), on every Payments row and in that
  receipt's detail, and a failed refund is a pinned `needsYou` feed item --
  the one refund state nothing in the clinic's screens will move without the
  patient. A **partial** refund on a completed session reached none of these
  before, because `BookingReceipt.stage` has no honest value for a delivered
  session that was partly refunded; the refund is its own field beside the
  stage rather than folded into it, or a delivered session would read
  "Refunded".
  **A refund that is owed is a queue, and both tables are in it.** Money ->
  the alerts strip and Today's inbox count `manual_pending` across **cash
  visits and sessions alike** -- the count was home-visit rows only, so a
  session refunded by hand was work no screen could see -- and they count
  `failed` as its own row, which nothing in the app was watching at all. The
  two are separate because the work is: one is "go and hand over cash", the
  other is "find out why the gateway said no". A failed refund's row belongs
  to **Sessions**, not Money, because that is where it is fixed, which is
  also why `MoneyAlertsStrip` takes `workableSections` rather than
  `allowedSections`: Finance reads Sessions without being able to change one,
  so counting a failed session refund on their strip would put a figure on
  their screen that nothing they could do would bring down -- the same rule
  `visibleQueueTotal` already follows. Both counts run over the **appointments
  read alone**: `homeVisitRows` is that same table with a `visit_mode` filter,
  not a second table, so summing the two counted every cash home visit twice
  and put a figure on the Money strip that the Cash Ledger beneath it
  disagreed with -- the "a count agrees with the rows it counted" rule broken
  by arithmetic rather than by filtering. `refund_status` lives on the
  appointment for both delivery modes; nothing writes it on a purchase row.
  `AdminAllSessionsTab` takes
  `refunded`, `refund_pending` and `refund_failed` presets so each count
  opens exactly the rows it counted. **Its export follows `canSeeMoney` too.**
  The amount and the refund never render in that table at all, so Operations
  and Clinical could not read either on screen and could download both: a
  scope enforced in the markup and not in the file the markup produces is not
  enforced, and an export is the easiest place to forget it. Its **Refunded** payment-filter option
  matched nothing at all before this: `payment_status` is CHECKed to
  `unpaid` / `paid` / `failed` and can never hold `refunded`, so the filter
  silently returned an empty table. A refund lives on `refund_status`.
  **Every refund states why.** `refund_reason` was written by the partial
  refund route alone, so the commonest refund in the app -- a cancellation
  outside the window -- reached both the patient's Payments screen and the
  admin's drawer with that line blank. `cancelAppointmentAndRefund` records
  one on all four outcomes: the cancellation's own reason where the person
  cancelling gave one, and otherwise a sentence naming the rule that produced
  the outcome, matching what the credit ledger already writes for the same
  event. The **forfeiture** is the exception and takes the rule's sentence
  *always*, never the cancellation's reason -- this line is read as "why this
  money moved" and no money moved, so the answer has to be the window that
  withheld it, which is also the thing a patient disputes. It names the
  window that actually applied, which is why the patient card's no-refund
  hover reads it rather than printing `CANCELLATION_FULL_REFUND_HOURS`: a
  home visit has its own window, so the constant was quoting the wrong number
  of hours on every cancelled visit.
- **A programme refund claims the purchase before it counts what was
  delivered, and closes every live session it leaves behind.** Both package
  refund routes used to count completed sessions first - dropping the
  count's error, so a failed read refunded delivered treatment in full - and
  then claim; a session completed in the window was refunded too. Now the
  purchase is claimed `refunded` first, `countDeliveredSessions` runs
  second (a failed count releases the claim and refunds nothing), and
  `/api/appointments/complete-session` refuses any session on a refunded
  programme, so the count cannot move. After the gateway succeeds,
  `closeRefundedPurchaseSessions` (`src/lib/packageRefundServer.ts`)
  cancels each live session, checks each write, then removes its Meet
  event; anything it could not close comes back as a `warning` the purchase
  modal shows, instead of a success over sessions that are still joinable.
- **A refund records what it is about to do, before the gateway is called.**
  Every gateway refund here claims its local row *first* and calls Razorpay
  second, deliberately: a refusal must leave no trace claiming money went
  back, and every one of these routes reverts its claim when Razorpay says
  no. What that ordering cannot cover is the opposite failure -- Razorpay
  accepts the refund and the write recording what came back fails. The money
  is gone, `refund_id` is null, and on every screen that is indistinguishable
  from a refund which was claimed and never sent. All four refund writers had
  that window -- `refund-session-partial`, `refund-package`,
  `refund-home-visit-package` and `cancelAppointmentAndRefund` -- and in all
  four the only thing that noticed was a `console.error`, which is not a
  place a clinic owner looks.
  `refund_attempts` closes it, through `src/lib/refundAttempt.ts`: a row
  lands as `processing` carrying the subject, the payment, the amount, the
  reason and who asked; the gateway is called; the row is resolved to
  `succeeded` with the gateway's own refund id, or `failed` with what it
  said. Every outcome is then either a resolved row or a row stuck at
  `processing`, and the second is exactly the state a person has to look at.
  What the gateway said is also what the admin is told: every refund
  refusal, and an admin cancellation whose refund was refused, answers with
  `refundRefusalForAdmin()` -- Razorpay's own reason in quotes, plus "refunds
  come out of your Razorpay balance, wait for settlement or add funds" when
  the reason is the balance. It used to say "check Razorpay", so an unsettled
  balance read the same as a broken key. The patient never sees the reason.
  Six rules:
  1. **A refund that cannot be recorded is not attempted.** The three admin
     routes put their claim back and answer 503 rather than calling Razorpay
     -- the same posture `/api/therapist/reveal-contact` takes on its reveal
     log and the care-plan review takes on its decision row. Proceeding
     anyway defeats the thing being built.
  2. **`cancelAppointmentAndRefund` is the one exception, and it cannot
     refuse.** The cancellation is already committed and the slot is
     legitimately freed either way, so the refund is *not attempted* and the
     session is recorded `refund_status = 'failed'` -- already a counted item
     on Money's alert strip and a pinned item on the patient's own feed, the
     one refund state nothing in the clinic's screens moves without a person.
  3. **Resolving never throws.** By then the money has moved, and turning a
     completed refund into a 500 that reads as "nothing happened" is the
     worse error. It leaves the row at `processing`, which is what the health
     check is for.
  4. **Append-only by trigger, not by RLS.** Every route here writes with the
     service-role client, which bypasses RLS entirely, so for a table whose
     whole value is that it records what was attempted *before* the attempt
     was made, "no route rewrites it" is not the guarantee. It permits
     exactly one transition (`processing` -> `succeeded` | `failed`), once,
     plus the two columns resolution fills in, and nothing is ever deletable:
     a row that can be removed makes the stuck-at-processing state
     meaningless.
  5. **Every foreign key is `on delete restrict`**, including `requested_by`.
     Not symmetry -- `set null` is an UPDATE on this table, which the trigger
     above refuses, so the row's own subject could never be deleted and the
     refusal would name a trigger rather than the record standing in the way.
     `cascade` would silently destroy the record of money moving.
     `account_blocking_references()` counts restrict keys, so a delete is
     refused with this table named and suspension offered beside it.
  6. **A new refund writer opens an attempt.** There is no second way to
     record one, the same rule `record_payment_capture` holds for the other
     direction of money.
  Checked by `scripts/refund-attempt-sql-checks.sql` (both halves of every
  guard, plus a negative control) and `e2e/refund-attempts.spec.ts`, which
  drives the database rather than the routes because the routes are what was
  wrong.
- **One purchase cannot hold two sessions at the same instant.**
  `record_payment_capture` is idempotent by construction; the booking *below*
  it was not, so a retried `/api/home-visit/verify` -- a double-tapped Pay, a
  resent browser callback, Razorpay's own at-least-once delivery racing the
  webhook -- booked a second visit at the same slot and spent a second credit
  against the same purchase. `appointments_one_per_home_visit_purchase_slot`
  and `appointments_one_per_package_purchase_slot` are partial unique indexes,
  never a check in the route, for the reason `session_suggestions` already has
  one: a double tap defeats SELECT-then-INSERT, and every writer here holds the
  service-role client so RLS is not the guarantee. They key on the purchase and
  the **instant** (two visits from one purchase at two different times is
  ordinary; two at the same time is a person booked against themselves) and
  they exclude cancelled rows, since cancelling and rebooking the same slot is
  something patients do and refusing it would turn an idempotency guard into a
  scheduling rule nobody asked for.
  **A refusal from one of them is not a failure to report.** Both helpers
  return a named `duplicate` outcome on `23505` and the claimed credit is given
  back by the revert already there, so `verify` answers **success** and
  `respond-suggestion` leaves the suggestion accepted rather than reverting it
  and asking somebody to accept a time they already have. Telling a patient
  whose money has moved that their session was not booked is the one thing
  these routes must never say wrongly; the bulk scheduler reports per slot, so
  there the plain sentence is honest. `home_visit_purchase_events`' `purchased`
  row is guarded the same way -- two of them read as two purchases on the
  timeline an admin opens to find out what happened. Checked by
  `scripts/booking-idempotency-sql-checks.sql`, both halves plus a negative
  control.
- **Cancellation/refund**: full refund only outside the 24-hour window in
  `src/lib/pricing.ts`; inside it, none. That constant is the **fallback**,
  never the answer -- the live window is
  `site_settings.online_cancellation_refund_hours`, and a screen printing the
  constant quotes the wrong number at every patient the moment a clinic
  changes it. Home visits use their own window
  instead (`home_visit_cancellation_refund_hours`, `cancelAppointmentAndRefund`) -
  see the Home Visit bullet below.
  **The payment screen names the deadline, not the rule**, and that is the
  difference between a policy and something a patient can act on.
  `describeCancellationWindow` (`src/lib/cancellationWindow.ts`) is
  the one judgement, dependency-free because it is a promise about money with
  a boundary: it answers `deadline` (free until an instant the screen prints
  through `formatClinicDateTime`), `already_inside`, or `rule_only` when no
  slot is chosen. Two rules hold it. It is judged against the wizard's own
  `nowMs` -- the same clock the picker measures the lead time from, and the
  one the debug bar's simulate-time box moves -- so the screen cannot offer a
  slot as bookable and describe its terms against a different "now". And it
  is refundable at **exactly** the boundary, because `cancelAppointment.ts`
  refuses on `hoursUntilSlot < refundWindowHours`; a screen that said "no
  refund" one millisecond early would promise less than the route delivers.
  `already_inside` is not an edge case: the booking lead time is 12 hours and
  this window defaults to 24, so **every booking made between those two is
  non-refundable from the moment it is made**, and the old sentence told
  exactly those patients they had free cancellation. They read it at the
  point where they can still pick another slot.
  A **free** booking and a **pay-later** one get their own sentences ahead of
  all three, the same rule `describeRefundForPatient` follows: a refund
  window is not a fact about a session nobody paid for, and quoting one
  describes money the patient never handed over.
  `cancellationWindow.test.ts` holds the boundary; `e2e/booking-rules.spec.ts`
  BR-CANCEL-001/002 hold what is on the screen, because none of the three
  regressions here (a fused "24hours", a constant quoted in place of the
  setting, a false promise of free cancellation) produces an error, a failed
  request or a wrong row.

- **Outside India the visitor reads a local price and Razorpay takes its
  rupee equal - worked out on the server, from the request.** Catalog ->
  Countries & currency (`country_pricing`, three `site_settings` switches)
  gives each listed country an on/off, an "increase by %" and a stored rate.
  For a priced country `priceForCountry` (`src/lib/countryPricing.ts`,
  dependency-free and unit-tested) raises the rupee price by the markup,
  converts it, **rounds up** to .99 (a currency without cents ends in 9, a
  three-decimal one in .990 - never down) or to the country's own step
  (0.10, 0.50 or a whole unit, `price_rounding` - for the high-value
  currencies), then converts that shown figure
  back to the paise Razorpay is asked for, rounded up so the charge never
  reads as less than the price. The owner's example is the test: ₹499,
  +100% -> ₹998 -> $10.35 -> **$10.99** -> 105,979 paise.
  - The country is decided on the server (`countryPricingServer.pricingForRequest`):
    the debug bar's `mr_debug_country` while the bar exists, else **the
    signed-in patient's own country** -- the calling code of the phone on
    their account (`accountCountry.ts`; every pricing route passes
    `{ patientId }`) when it is a listed country -- else the visitor's choice
    (`mr_country`, only while the picker is allowed), else the host's geo
    header or the `mr_geo` cookie the proxy copies it into, else India. Never
    a body field. The account comes first because an IP is a poor witness:
    the staging test charged an Indian test patient the US price (+100%)
    because the tester's browser sat in the US, and a patient on a VPN or
    travelling would have been charged the same way.
  - **The therapist's share is worked out on the Indian list price** (owner's
    decision). The quote carries `homeListPricePaise`, and
    `recordPricingSnapshot` (`pricingSnapshotServer.ts`) writes it with the
    country, currency and markup onto the booking
    (`home_list_price_paise`, `pricing_country`, `pricing_currency`,
    `pricing_markup_percent`) in its own best-effort write after the order's,
    so a database without the columns cannot refuse a payment.
    `shareBasePaise` (`shareBase.ts`) scales the amount paid by home / list,
    and both `moneyLineFor` and `sessionTherapistCutPaise` take the share of
    that, so Money's split, every payout screen and the settle route agree.
    The markup stays with the clinic. A rupee booking, or a row priced before
    the columns existed, is unchanged. The facts reach every reader through
    `readFrozenTherapistRates` / `frozenShareFacts` and, on the admin page,
    `readAllShareBases`.
  - **An online programme bought from abroad carries the same facts.**
    `care-plan/create-order` records them on `patient_package_purchases`
    (`recordPurchasePricingSnapshot`), and `bookPackageSession` -- the one
    path every programme booking takes -- copies each session's share of
    both prices, the country and the markup onto the session
    (`copyPurchasePricingToSession`). So a programme session's therapist
    share is on the Indian price too, and System Health checks it. Both are
    best-effort writes after the order or the booking. A home-visit
    programme is priced in rupees and has nothing to record.
  - **System Health checks the price.** `pricingFindings` (`pricingHealth.ts`,
    tested), read by `loadAccountingHealth`, lists **Prices that don't add up**:
    a booking priced abroad in the last 180 days whose charge is below its
    Indian price plus markup, or more than a quarter above it (rounding up to
    .99 in a high-value currency stays inside that), one whose facts were not
    recorded, or one whose patient's account is Indian. It feeds the
    accounting card's count and headline, so the screen no longer reads
    "Everything adds up" past the staging finding. Report only, never repair. Every route that prices a booking threads
    it into `resolveCheckoutQuote` - quote, create, create-order,
    confirm-free, confirm-pay-later, and the promo preview - so the quote,
    the order and a free confirmation cannot disagree; the online care-plan
    order prices the same way.
  - Discounts work on the figure being charged, exactly as for rupees. The
    quote returns its `pricing` row and the wizard formats every figure with
    it, plus one line naming the rupee amount the card will show.
  - **A home visit is priced in rupees wherever the patient is** - it is
    delivered and charged in India. Receipts, pay-later balances and every
    staff screen stay in rupees: they are records of what was taken.
  - A failed read of the switches or the rows is "rupees for everyone",
    which is how the app behaved before any of this existed.
- **A refund is followed until Razorpay says it is done, wherever it was
  started.** The webhook acts on `refund.created`, `refund.processed` and
  `refund.failed` as well as `payment.captured`
  (`src/lib/razorpayRefundSync.ts`, `razorpayRefundSyncServer.ts`). Each is
  mirrored in `razorpay_refunds`, one row per refund id, whose status only
  moves forward (`nextRefundStatus`: a late `created` never undoes a
  `processed`). Who started it is decided on the first event and kept --
  recording a website refund writes its id onto the session, and a later
  event reading that id back must not take it for one the app started. Then:
  a website refund against one session's payment is recorded on the session
  when processed (the same fields an in-app partial refund writes, the total
  of every processed refund on that payment capped at what was paid, reason
  "Refunded on Razorpay (rfnd_...)"), and the session is **not** cancelled;
  an app refund the bank fails turns `refund_status` to `failed`; a
  programme refund, or a payment with no booking, is `needs_review` on Money
  -> Refunds, because a programme refund decides sessions, credits and a
  therapist's pay and is not a thing to infer from an amount. A step that
  fails marks the event retryable, so Razorpay's next delivery tries again.
  Guard: `e2e/razorpay-refund-webhook.spec.ts` RFD-001..004.
- **A payment is found by its Razorpay ID from the admin's top search.**
  Money scope only (the ids reach the browser only for it): a `pay_`/`order_`
  id is a Payment result linking to Transactions with `?view=ref:<id>`, which
  clears that screen's other filters and narrows to it; the Transactions
  filter also matches every receipt's references (`receiptReferences` in
  `src/lib/receipts.ts`, failed attempts included). IDs are shown with
  `CopyText` wherever a payment is.

## What the gateway account is doing (QA Payment section K)

Razorpay does not let an integration read the account's capture mode or its
balance, so the app watches what the gateway *did* about them, from rows it
already keeps. The judgements live in `src/lib/moneyWatch.ts`
(dependency-free, `moneyWatch.test.ts`); `moneyWatchServer.ts` only reads.
Decisions and reasons: `docs/audit/PAYMENT-QA.md`.

- **A payment authorized and never captured is a finding after an hour**
  (K1, K2). `payment.authorized` is a hold, and the webhook deliberately
  applies nothing for it, so under manual capture patients pay and bookings
  stay unpaid. `findStaleAuthorizations` lists a stored `payment.authorized`
  event older than 60 minutes whose payment has no `payments` row, no stored
  `payment.captured` event, and no processed refund. `captureModeVerdict`
  names *manual capture suspected* only when nothing was captured since the
  oldest waiting one. Shown on System Health (**Payment capture**) and as the
  Money alert "Payments held and never captured". It clears itself when the
  capture arrives.
- **A refund with no answer is a named queue, not a count** (K3, K4). Money ->
  Refunds opens with every `refund_attempts` row still at `processing` past
  ten minutes, with an age badge. **Check with Razorpay**
  (`/api/admin/refunds/resolve-stuck`, `money` scope) asks the gateway what
  happened and acts on *its* answer: a refund of that amount exists -> the
  attempt is recorded as succeeded and mirrored onto the session or purchase
  as a webhook would; none exists -> the attempt is closed as failed
  ("Released by an admin") so the session can be refunded again; Razorpay
  could not be asked -> 503 and nothing changes. It never sends money. The
  alert limit is `site_settings.stuck_refund_alert_minutes` (5 to 10,080,
  default 60, no zero), edited on that screen by a scope that can change
  settings, read through `readStuckRefundLimitMinutes`. The alert is
  in-app and derived, so it clears when the refund is resolved; the app has
  no admin email.
- **A refund refused for balance is named, and clears by itself** (K5, K6).
  `isBalanceFailure` recognises the gateway's wording in
  `refund_attempts.failure_detail`; `balanceWatch` raises the warning while
  the newest such refusal has no *later* succeeded refund. Shown on Money ->
  Refunds, as the System Health check **Refund balance**, and as a Money
  alert. The retry is the existing "refund again" on the session.
- **A price states the country and currency it was made for** (K7, K8).
  `/api/appointments/quote` and `/create` return `country` beside `pricing`,
  and the payment step prints `priceCountryLabel` ("Price for India (INR)")
  with a **Wrong country?** link to the patient profile. The account's
  country is its phone's calling code, so the correction is a phone change,
  which is already a gated, admin-reviewed `profile_change_requests` row with
  an activity-log entry -- that is the audit trail; no second flow exists.
- Guard: `e2e/payment-qa-watch.spec.ts` PQ-K1..K8.
