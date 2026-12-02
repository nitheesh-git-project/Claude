# Handoff

**Branch:** `claude/practical-shannon-wwwnbt` · **Task:** audit goodwill, pay
later and promo codes end to end (admin / patient / therapist) after a tester
reported "pay-later pending payments are not shown to patients".

## Done (committed)

- Patient pay-later widget lists **Coming up on pay later** (booked, not yet
  delivered; "waiting for approval" / "nothing to pay yet"), never in the owed
  total. Owner picked this option.
- Feed: a delivered owed pay-later session says "Added to what you owe", not
  "Nothing to pay up front... once it has happened".
- Abandoned **Pay now** sheet left a `confirmed` online `pay_later_payments`
  row with no gateway id -> fake receipt + inflated Money in. Filtered via
  `isReceivedSettlement` / `RECEIVED_SETTLEMENT_OR`.
- Docs: `docs/rules/pay-later.md`, rules index. e2e: PL-UI-003, PL-UI-005.

## Verified

`npm run verify` green. e2e not run here (no test Supabase credentials).

## Open findings (reported, not fixed)

- Goodwill on a booking that already carries a promo discount overwrites the
  discount facts while `amount_due` keeps the lower promo figure, and
  `promo_code_id` stays: list - discount != due.
- `confirm-pay-later` marks approval `pending` in a best-effort second write;
  if it fails the booking is pay-later with no approval gate.

## Next step

Push, CI runs the suite; owner decides on the two open findings.
