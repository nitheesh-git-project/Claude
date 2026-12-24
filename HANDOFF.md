# Handoff

**Goal.** Owner asked (24 Dec 2026): fix everything from the design review except the team page. Easier flows, no new features.

**Current state.** Built and committed on `claude/gallant-ramanujan-cbg7ik`. Unit tests, lint, build and `test:a11y` pass; the affected browser specs were run on a local stack.

**What changed.** Patient Home says each thing once (`patientNextStep.ts`, `HomeSessionCard`); admin draws a screen when first opened and Today names a job once (`splitUrgentJobs`); therapist Home leads with Next up; Refresh is an icon, short lists have no pager and the notebook tip is gone on phones; patient Book asks video or home first (`BookingModeSwitch`); the public site names the home-visit towns, hides home visits abroad and never says UPI; one colour per session status; earnings cards on phones.

**Tested start to end (24 Dec).** Full CI gate by manual run (`workflow_dispatch`, tier full) plus a hand walk on a local stack: sign-up, pay, assign, session, note, rating, payout; hospital referral to paid patient; home visit; cancel and refund. Fixed from it: referral form suggested an hour nobody works, the home-visit Cancel box spoke of a "programme", "last time" on a future session, wording at zero owed.

**Home visit refunds (owner said yes, 24 Dec).** A visit bought on its own is refunded in full, travel included, when cancelled in time; a pack keeps the visit. `src/lib/homeVisitRefund.ts` decides, `homeVisitRefundServer.ts` sends; rule in the last bullet of `docs/rules/home-visit.md`; specs CR-004 to CR-006.

**Live services on staging (24 Dec).** Full CI green on `065b7a9` (24 of 24 jobs). Staging's own scheduler made two real Meet links (open access on, on the clinic calendar) and sent both reminder emails, delivered to the test inbox; the test rows were removed. Booking and cancellation emails use the same sender but were not sent live.

**Fixed on staging (24 Dec).** Assigning a physiotherapist failed there: the unmerged branch `claude/practical-goldberg-1j1zze` had applied its 13-argument `claim_therapist_slot`, and a later schema apply put the 10-argument one back beside it, so PostgREST could not choose. The 13-argument copy was dropped (its source is on that branch). Production has one copy and is fine. After that, assign, move and cancel were run against real Google: event made, removed on move, nothing left after cancel.

**Not tested live.** A Razorpay test-mode payment and refund. The test key itself is right; the network secret saved for `api.razorpay.com` on the cloud environment is an old one and replaces it on every request (401). Owner removes or updates that secret, then run it on this branch, whose refund behaviour is newer than staging's.

**What failed / do not repeat.** Do not touch /team. Do not flip `auto_assign_therapist_enabled` (owner's switch: it is what would confirm a booking at once).

**Next step.** Owner said no PR yet (24 Dec). Open one into `staging` only when asked. `git rm` this file before that merge.
