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

Full run of all eight runners on a5fe924: therapist, session, hospital,
money and integrity green. Fixed since, each from that run:

- Book page 9px wider than a 360px phone: the catalog grid had no column
  template (6fdede9).
- Step 2 was skipped on any Continue once consent was on file; now only
  from Home's go=pay link. The tick helper accepts consent on file (a71b6e6).
- The loader's escape buttons sat under the cookie banner on a phone
  (CHROME-006b, 353118d). HS-008 race (ed29954).

Rerunning patient, platform and admin on the head. The gate worktree's
`provision-local-stack.sh` carries a local-only `return 0` in `prepull()`
(QUALITY-GATE.md, IPv6); never commit it, and reapply it after a reset.

## Next step

When patient, platform and admin are green: `npm run test:a11y`, then report
to the owner. No PR unless asked.
