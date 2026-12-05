# Booking QA - scenarios run end to end

Source: `QA-Booking-Scenarios.pdf` (prepared 4 Dec 2026): sections A-L describe
current behaviour, M1-M8 are proposals pending a decision. Every row was
classified, executed against the staging Supabase project, and either
confirmed, fixed or recorded here. The row-by-row result is
`docs/audit/QA-Booking-Results.pdf`, in the same layout as the input.

Staging only. The production project was not touched, `ALLOW_DEBUG_DATA_RESET`
stays unset, the debug bar is unchanged, and nothing was merged to `main`.

## How results are labelled

| Result | Means |
| --- | --- |
| **Pass** | Confirmed by a live run this session: a Playwright spec against staging (with the fake gateway), named in the row's note. |
| **Pass\*** | Enforced in code and covered by a unit test or by a spec that was not re-run here, but not driven live this session. The note names which. |
| **Fail** | A defect. The note says whether it is fixed and retested. |
| **Blocked** | Needs the owner. None of the booking rows were blocked; the owner's to-dos are listed in the PDF and below. |

## Defects found, fixed and retested

Each was reproduced with a failing test first.

| Row | Defect | Root cause | Fix | Retest |
| --- | --- | --- | --- | --- |
| D2 | A forced call booked a cash or paid-programme home visit 22 hours out | The home-visit lead time was only applied by the calendar that hides slots. `book-cash` and `book-visits` never checked it | `src/lib/homeVisitLeadTime.ts`, enforced in both routes (409 with the clinic's own number) | HVQ-004, HVQ-007 |
| F4 | A therapist could close an unpaid cash home visit with no cash recorded | `paymentAllowsTherapistCompletion` read any home-visit purchase as "a programme is behind it" | `src/lib/completionPaymentRule.ts`: a prepaid or programme-backed session passes, a cash visit needs `record-cash-collection` first; an admin correcting the record is not stopped | BQO-001 |
| E7 | Two verify callbacks at once: the loser told a paid patient "could not reserve a visit" | `bookHomeVisitSession` treated a lost claim as a failure even when the winner had booked that exact slot | On a lost claim, if the purchase already has a live appointment at that slot it returns `duplicate: true` | HVQ-006 |

## Owner decisions the PDF left open (recorded here)

| Row | Decision |
| --- | --- |
| M1 | A paid, unassigned, `requested` home visit is "cannot be served" when the switch is off, its area is deactivated or no longer exists, nobody is free at the time, or the time has passed. It appears on Admin Home as *Paid visits we cannot serve*, as an All Sessions filter, and as a chip with its age (neutral under half the response window, amber past half, red past the window). |
| M2 | One tap on the drawer's **Tell the patient** emails the patient both options and opens a choice on their card: a new time of their own, or a full refund. The window is `paid_visit_response_hours` (default 24 h). Nothing changes until the patient answers. No second refund button was added: the existing admin Cancel already refunds a paid visit in full and stays the clinic's override. Telling twice does not restart the window. |
| M3 | The patient's status says "(usually within N hours)", N being `programme_confirmation_hours` (default 24). The admin queue row has an amber chip past it. |
| M4 | Past `programme_offer_after_hours` (default 48, never sooner than the usual wait) the patient may move the session themselves. It is a move only; a refund stays the clinic's decision. There is no scheduler in this app, so the state is derived at render time and "admin alerted once" is the red chip and the queue count, not a push or an email. If the owner wants a pushed alert, it needs a cron. |
| M5 | When an admin reassigns a programme's therapist, the patient is emailed. Nothing reassigns automatically, so a patient is never silently moved. |
| M6 | `therapist_cash_limit_paise`, blank by default (no limit). Within 20 percent of the limit or over it, the Cash Ledger card shows a flag and the therapist's Home shows what they hold with a prompt to hand it over. Nothing is blocked. |
| M7 | "Pay at the visit" is the one patient-facing phrase for a cash visit, on the wizard, the package widget, the detail modal and the session card. "Cash" stays for the therapist and the ledger. |
| M8 | Verified by code: quote and charge come from one builder (`resolveCheckoutQuote`), so they agree. A referral home visit is the condition's session price plus the area's travel fee, the fee never discounted. There is no separate referral rate. Follow-up for the owner: a negotiated partner rate would need a per-hospital price. |

## Observations (not defects in this change)

- `verify_entitlement_balances()` on staging shows one older disagreement, for
  patient `qa.nspolb...` (`8c988ac8-...`). It predates this run and is not
  caused by it; the fixtures this run created all agree.
- The append-only credit and settlement ledgers pin any account that used a
  real booking or completion route, so a throwaway fixture account that booked
  can never be deleted. The new specs use stable accounts
  (`e2e.bq-<key>@example.test`) that are released and reused.
- `verify` still does not re-check the switch, area or slot after payment. That
  is deliberate (the visit is paid), and is why M1 exists.
- The PDF's "catalog scope" is the `operations` scope, which owns the catalog.
  BQO-004 asserts finance, clinical, patient and signed-out callers are refused.
- The patient CI runners are saturated (about 297 s of the 300 s budget), so the
  new specs sit on the hospital and integrity runners.
- Two older reds surfaced while running the neighbouring specs, both present on
  the baseline commit, both fixed here: `A11Y-002` (the country picker on
  `/book` had no visible keyboard focus) and `K-004` (the Money summary's
  Category select was as wide as its longest condition name and pushed the page
  6 px past a 360 px phone).
- A manual device pass for mobile targets and a human screen-reader pass were
  not done; the automated axe and keyboard walk was. Signed-in wizard steps and
  the scheduler are not in the axe scan.

## What was not run

- Razorpay test mode against the real gateway and its webhook (the fake gateway
  stands in).
- Google Calendar and Meet against live Google (the sync is exercised against
  the local fake).
- Email sent by the app itself. The two new templates (needs a new time, therapist changed) were rendered by the real code and sent through Resend to the owner's test inbox on 5 Dec 2026; the first was delivered, the second left Resend as `sent` at the last check. The app's own send path, its `after()` hook and the staging mail settings were not exercised.
- Anything against production.

## What the owner needs to do

1. Apply `supabase/schema.sql` to the production Supabase project when
   releasing. It is re-runnable and the new block is at the end: four
   `site_settings` columns with range checks and `appointments.new_time_offered_at`.
   Staging already has it, applied twice.
2. Merge the pull request into `staging`, then release to `main` by hand when
   satisfied.
3. Decide whether "admin alerted" should become a pushed alert (needs a cron),
   and whether referral partners need their own home-visit price.
4. For the not-run items above: Razorpay test keys and webhook, a Google
   account, and a mailbox to read the new emails.

## Tests added

| Spec | Tests | Covers |
| --- | --- | --- |
| `e2e/booking-qa-home-visit.spec.ts` | HVQ-001..007 | Sections A-F, H |
| `e2e/booking-qa-programme.spec.ts` | BQP-001..004 | Sections I-K |
| `e2e/booking-qa-visit-ops.spec.ts` | BQO-001..005 | Sections F-H, L |
| `e2e/booking-qa-followups.spec.ts` | BQF-001..002 | M1, M2, M3, M4, M6 |
| `src/lib/*.test.ts` | homeVisitLeadTime, completionPaymentRule, payAtVisit, paidUnservableVisit, programmeWait, cashHeldLimit, visitOptionEmails | Pure rules behind the above |
