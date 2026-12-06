# Handoff - branch `claude/vibrant-mccarthy-pbx8dv`

`git rm` this file before the PR merges to `staging`.

## Where things are

The December UX pass (patient, therapist, hospital) and the booking wizard's
"5 yesses" are committed and pushed. Instant confirmation is **on hold**
(owner's decision): the booked time stays a request.

Booking pass, in order of commits:

- Consent remembered per service until the terms change
  (`consent-on-file` route, context `booking_on_file`, schema CHECK widened at
  the end of `schema.sql`).
- Unassigned requests count against the roster; a wizard draft holds its
  hour for 10 minutes, with a countdown on Step 3.
- Home's "Same day and time" carries the hour and language and opens the pay
  screen (`go=pay`): card, Pay, UPI.
- A new patient's phone is optional before Pay and asked on the confirmation.
- Hindi switch for the wizard's own words (`src/lib/bookingCopy.ts`); legal
  text stays English. The Hindi needs a native speaker's read.

Taps scorecard: `docs/audit/UX-TAPS-2026-12.md`.

## Gate

All eight runners ran locally on 19767f9 (before the booking pass):
everything green apart from PST-003 (scheduler Remove loop timed out; looks
like a flake, rerun alone) and SS-020 (a real test bug, fixed in aeb8c07).
The booking pass changes the schema, so **every runner reruns on the latest
commit**, then `npm run test:a11y`.

## Next step

Rerun all eight runners on the branch head in `/home/user/gate`, fix any red,
run `npm run test:a11y`, then report to the owner. No PR unless asked.
