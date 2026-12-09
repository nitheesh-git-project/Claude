# Handoff - booking & money batch (PR1 of 3)

Branch `claude/vibrant-mccarthy-pbx8dv`, off `staging`. Owner's 13-item list,
delivered as three PRs: PR1 booking & money (items 1-6), PR2 guided check
(7-10), PR3 camera measurement (11-13).

## PR1 - done, walked on staging with the local server + fake gateway
1. Step 2 details survive a refresh, stay editable until paid
   (`/api/patient/booking-account`), Start over removes the unpaid account.
2. Promo codes for new patients: switch + "Bigger one only / Both add up"
   on Money -> Costs, warning pop-up when both discounts are open
   (`firstTimerPromoWarning.ts`). Schema: two `site_settings` columns at
   the end of `schema.sql` (applied to staging by hand for the walk).
3. Free / discounted sessions read right (breakdown line, "Free"); the
   therapist's share is worked on list price for marketing discounts.
4. Calendar invites hide the guest list.
5. Dashboard refreshes after a booking.
6. Invites: a friend's code can be entered on the pay step; Share invite
   link (`/book?invite=CODE`). Inviter reward verified on capture.

## Next step
Push, open the PR to `staging`, watch CI (no E2E_QA_PASSWORD here; CI runs
`acquisition-codes` PRC-009..011 and `booking-details-editable`). Run
`npm run test:a11y` before merge. Then clean staging walk rows (e2e.walk-*,
e2e.repro-*, temp admin 3658f7c9..., code WALKQA20 paused) and start PR2.

`git rm` this file before the PR merges.
