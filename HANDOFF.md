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

## Done (second commit)

- Goodwill on a pay-later booking must lower the due or is refused (409);
  when it wins it releases the promo claim / invite half it beat; write is
  guarded on the due read (`decideGoodwillOnPayLater`).
- `confirm-pay-later` writes `pay_later_approval = 'pending'` inside the
  booking claim; a repeat call is idempotent (no reset of an approval).
- e2e: ABF-005 (smaller goodwill refused), pay-later journey (idempotent
  confirm). Docs: discounts.md, pay-later.md.

## Next step

CI runs the suite on push; then open a PR to `staging` when the owner says so
(`git rm HANDOFF.md` before it merges).
