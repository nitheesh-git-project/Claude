# Payment QA: scenarios run, defects fixed, decisions taken

Source: `QA Test Scenarios: Payment` (5 Dec 2026), sections A to K, run against
the **staging** Supabase project, Razorpay test mode through the loopback fake
gateway (`e2e/fake-razorpay.mjs`), the QA fixture accounts, and the debug
bar's simulated clock. The production project was never touched.

The row-by-row results are in the results PDF delivered with this change
(same layout as the input, one Result column per row). This file records what
the PDF cannot: the decisions, their reasons, the defects and what changed.

## How a row was classified

- **(a) current behaviour to verify** - driven live by a spec, or enforced in
  code with a unit test (`Pass*`).
- **(b) proposed behaviour to build** - section K, built in this change.
- **(c) needs something only the owner has** - a mailbox, a real-money account
  or a credential. Marked `Blocked`; none of the rows was blocked for being
  hard or slow.

## Owner decisions taken (the PDF left them open)

| # | Open question | Decision | Reason |
| --- | --- | --- | --- |
| 1 | Should `verify` and the webhook be rate limited (J6)? | **No.** Create-order, log-payment-failure and payment-try are limited per account; verify and the webhook are not. | Verify is the browser's confirmation that money already moved, and the webhook is Razorpay's own delivery: a 429 on either leaves a patient paid and unconfirmed, or a capture unrecorded until Razorpay's next retry. Both are authenticated (session, signature) and idempotent, so a flood costs a refused signature, not money. |
| 2 | How does the app know the account's capture mode (K1)? | **From evidence, not the account.** Razorpay's API does not expose the capture setting. A payment authorized and not captured an hour later is listed; "manual capture suspected" only when nothing was captured since the oldest waiting one. | A check that guesses the setting would be wrong in both directions. The stored webhook events are append-only, so the evidence cannot be rewritten. |
| 3 | How is the Razorpay balance shown (K5)? | **Inferred from refusals.** Razorpay does not expose the payments balance through the key the app holds. A refusal for balance raises the warning naming the sum needed; a later successful refund clears it. | A figure the app cannot read must not be displayed as though it could. The warning is tied to the failures that matter, and clears on the proof the balance was topped up. |
| 4 | Alert "sent once" (K4) | **In-app, derived, one line per refund.** The app has no admin email infrastructure. The alert appears on the Money strip and System Health while the refund is past the limit and disappears when it is resolved. | Nothing is "sent" that could be lost or repeated, and the alert cannot outlive its cause. |
| 5 | Limit for a stuck refund (K4) | **Clinic-configurable, default 60 minutes** (`site_settings.stuck_refund_alert_minutes`, 5 to 10,080, no zero). Shown beside the queue to a scope that can change settings. | The same shape as `pay_later_aged_after_days`: zero is ambiguous, and a ceiling stops a typo from switching the alert off. |
| 6 | Retry or resolve for a stuck refund (K3) | **Resolve by asking Razorpay.** A refund of that amount exists: record it. None: release it so it can be sent again. Razorpay unreachable: 503, nothing changes. Never sends money. | An admin's say-so is not evidence; the gateway's answer is. Releasing is safe only because Razorpay confirmed it never received the request. |
| 7 | "Wrong country?" correction flow (K8) | **Reuse the gated phone change.** The account's country is its phone's calling code; a phone change is already an admin-reviewed `profile_change_requests` row with an activity-log entry. The label's link goes to the profile. | That is the audit trail the PDF asks for. A second correction path would be a second place to get it wrong. |
| 8 | Payment taken twice on one order (E6) | **Surfaced, never auto-refunded.** System Health lists it with the payment id, amount and order; it clears once a refund of at least that amount is processed. | Refunding money without a person is a decision about someone's money. |

## Defects found and fixed

| Id | Row | Defect | Fix | Retest |
| --- | --- | --- | --- | --- |
| D-1 | A6 | `create-order` did not pass `no_show`, `package_purchase_id` or `home_visit_purchase_id` to the pay-after-completion rule, so a completed no-show or programme session was offered an order. | The select and the rule's input now carry them. | PQ-A3 |
| D-2 | E6 | A second, different payment on an order already captured was answered "already captured" and recorded nowhere. | `duplicatePayments.ts` finds captured payments with no `payments` row from the stored events; System Health and the Money strip show them until refunded. | PQ-E1, `duplicatePayments.test.ts` |
| D-3 | C5 | Two simultaneous Pay taps minted two Razorpay orders and the booking pointed at whichever wrote last. | Compare-and-set on `razorpay_order_id` when saving the order; the loser returns the winner's order, or 409 if it cannot. | PQ-C6 |
| D-4 | F3 | The refund window was judged with the real clock in `cancelAppointment` while the screen and the debug clock used the simulated one, so a cancel a minute either side of the window could be decided differently from what was shown. | One pure rule, `isInsideRefundWindow`, used by the route, the screen text and the admin cancel (which now honours the debug clock). | PQ-F1, `cancellationWindow.test.ts` |
| D-5 | J1 | `log-payment-failure` answered a signed-out caller 403. | 401, like every other payment route. | PQ-E2 |
| D-6 | J6 | The checkout rate-limit message was a bare refusal. | "We couldn't start that payment just now. Please wait a few minutes and try again." | PQ-J3 |
| D-8 | J8 | The country picker on /book removed its focus outline and only changed its border colour, so a keyboard user could not see where focus was (A11Y-002). | `focus-visible` ring in `CountryPicker.tsx`. | A11Y-002 Pass |
| D-9 | F11 | (Spec) PQ-F5 used the shared QA therapist, whose completed session from an earlier run held the slot. | PQ-F5 creates its own therapist. | PQ-F5 Pass |
| D-7 | K3 | (found while building) A recorded stuck refund was mirrored but not written onto its session, because the webhook mirror treats an app-started refund as already recorded. | The resolve route writes the session or purchase itself, only where it carries no refund id. | PQ-K3 |

## Observations (no change made)

- On a capture-created `payments` row, `amount_paise` is the gateway's figure,
  not the booking's. That is the design (the row records what Razorpay took);
  PQ-C3 asserts it so a change is deliberate.
- A forfeiture re-stamps `refunded_at` even when an earlier partial refund is
  kept. The partial's own time and words live on its `refund_attempts` row.
- `appointments.razorpay_payment_id` has no unique index; uniqueness is on
  `payments.razorpay_payment_id` (PQ-C4 drives the one that exists).
- One create-order race can still leave an unused, unpaid Razorpay order at the
  gateway (the loser's own). It is never offered to anyone and Razorpay expires
  it.

## Schema

One additive block at the end of `supabase/schema.sql`:
`site_settings.stuck_refund_alert_minutes` with a CHECK (null or 5 to 10,080).
Applied twice to staging with no error. **Production needs the same block
applied by a person**; the app reads the column in its own call and falls back
to 60 minutes if it is missing, so nothing breaks before then.

## Known limits

- Section K reads the last 14 days of webhook events and refund attempts, and
  at most 200 of each.
- The balance warning is only as good as Razorpay's refusal wording
  (`isBalanceFailure`).
- A refund released as "never received" is final for that attempt; the session
  is refunded again from its own screen.

## Totals (results PDF: `docs/audit/PAYMENT-QA-Results.pdf`)

122 rows: 73 Pass, 30 Pass* (code plus unit test, not driven live), 7 Fail
(defects D-1 to D-6 and D-8, all fixed and retested), 0 Blocked, 12 Not run
(each says why: destructive specs that run on CI's database only, or no test
forces the condition).

Whole-suite sweep on staging: 811 passed, 23 failed across eight runners; none
of the failures is in payment code (slow admin pages, rows left on shared
staging accounts, one unseeded QA account, long fixture names tripping the
phone-width layout check). They need CI's fresh database to confirm.

The gateway watch adds about 3 s to an admin dashboard load in dev against
staging (the watch itself takes about 1.2 s, in four reads); the rest of the
gap was not isolated.
