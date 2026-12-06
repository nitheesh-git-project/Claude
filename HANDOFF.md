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

Every runner green locally on the branch head (bc56c68 + the JL-003 seed
fix): patient 160, therapist 148, session 80 (+ join-link 3 run with a
throwaway JOIN_LINK_SECRET), platform 177, admin 231, hospital 27, money
119, integrity 47. `npm run test:a11y` 26/26.

Fixed on the way: Book page 9px overflow at 360px (catalog grid), Step 2
skipped on any Continue (now only go=pay), the loader's escape under the
cookie banner, a patient's own held hour closing to them after a reload,
SS-020, HS-008, JL-003's seed.

The gate worktree's `provision-local-stack.sh` carries a local-only
`return 0` in `prepull()` (QUALITY-GATE.md, IPv6); never commit it.

## Next step

Report to the owner. No PR unless asked; `git rm` this file before a merge
to `staging`.
