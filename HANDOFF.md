# Handoff

**Goal.** Owner asked (24 Dec 2026): fix everything from the design review except the team page. Easier flows, no new features.

**Current state.** Built and committed on `claude/gallant-ramanujan-cbg7ik`. Unit tests, lint, build and `test:a11y` pass; the affected browser specs were run on a local stack.

**What changed.** Patient Home says each thing once (`patientNextStep.ts`, `HomeSessionCard`); admin draws a screen when first opened and Today names a job once (`splitUrgentJobs`); therapist Home leads with Next up; Refresh is an icon, short lists have no pager and the notebook tip is gone on phones; patient Book asks video or home first (`BookingModeSwitch`); the public site names the home-visit towns, hides home visits abroad and never says UPI; one colour per session status; earnings cards on phones.

**Tested start to end (24 Dec).** Full CI gate by manual run (`workflow_dispatch`, tier full) plus a hand walk on a local stack: sign-up, pay, assign, session, note, rating, payout; hospital referral to paid patient; home visit; cancel and refund. Fixed from it: referral form suggested an hour nobody works, the home-visit Cancel box spoke of a "programme", "last time" on a future session, wording at zero owed.

**Home visit refunds (owner said yes, 24 Dec).** A visit bought on its own is refunded in full, travel included, when cancelled in time; a pack keeps the visit. `src/lib/homeVisitRefund.ts` decides, `homeVisitRefundServer.ts` sends; rule in the last bullet of `docs/rules/home-visit.md`; specs CR-004 to CR-006.

**Live services on staging (24 Dec).** Full CI green on `065b7a9` (24 of 24 jobs). Staging's own scheduler made two real Meet links (open access on, on the clinic calendar) and sent both reminder emails, delivered to the test inbox; the test rows were removed. Booking and cancellation emails use the same sender but were not sent live.

**Fixed on staging (24 Dec).** Assigning a physiotherapist failed there: the unmerged branch `claude/practical-goldberg-1j1zze` had applied its 13-argument `claim_therapist_slot`, and a later schema apply put the 10-argument one back beside it, so PostgREST could not choose. The 13-argument copy was dropped (its source is on that branch). Production has one copy and is fine. After that, assign, move and cancel were run against real Google: event made, removed on move, nothing left after cancel.

**Razorpay live in test mode (24 Dec).** Through the real checkout, on this branch run locally against staging: a home visit paid, booked, cancelled by the patient and refunded in full (₹1,650, travel included); the webhook delivered every event. A refund Razorpay refused for low balance was sent again by a Finance admin and went through. All test rows were removed. Fixed from it: Finance is now told about *Refunds that failed* and has *Send the refund again* on the session (a single visit is on no Programmes list); the drawer no longer shows Finance two controls that answer 403; a cancelled-in-time refund no longer reads "Cancelled outside the refund window"; Razorpay's bare "invalid request sent" names the balance as the usual cause.

**Refunded figures (owner said yes, 24 Dec).** Nothing writes a refund onto `payments`, so the owner stats' *Refunded* figure and a patient's data download showed none. Both now read it through `withRefunds` (`src/lib/paymentRefunds.ts`), the map Transactions uses; no schema or data change, so past refunds are right too. The download also called every home visit "Video"; fixed.

**Measuring on the call (owner chose "option 1", 24 Dec).** The owner disliked how the guided check measures angles. On a laptop the knee bend step now offers *Measure on the call*: it reads the Meet tab on the physiotherapist's computer, draws the angle on the patient beside the reading box, holds the number when they are still, and *Show the patient* opens a clean window to present in Meet. Trial of the knee bend only (`CALL_MEASURE_MOVEMENTS`); rules in `docs/rules/clinical.md` "Measuring on the call". Tried in a real browser with a stand-in call page, not yet on a real Meet call; readings there jumped by several degrees and for a moment the lines sat on the body, so the panel says to use the number only when they sit on the leg. Option 2 (our own video call) waits for the owner's word.

**Before going live.** Refunds are paid out of the Razorpay balance, so the live account needs money left in it. The owner should replace the keys pasted into chat.

**What failed / do not repeat.** Do not touch /team. Do not flip `auto_assign_therapist_enabled` (owner's switch: it is what would confirm a booking at once).

**Next step.** The owner tries the knee bend on a real Meet call and says what to change; then more movements, or option 2. Owner said no PR yet (24 Dec). Open one into `staging` only when asked. `git rm` this file before that merge.
