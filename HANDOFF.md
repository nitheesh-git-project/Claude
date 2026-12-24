# Handoff

**Goal.** Owner asked (24 Dec 2026): fix everything from the design review except the team page. Easier flows, no new features.

**Current state.** Built and committed on `claude/gallant-ramanujan-cbg7ik`. Unit tests, lint, build and `test:a11y` pass; the affected browser specs were run on a local stack.

**What changed.** Patient Home says each thing once (`patientNextStep.ts`, `HomeSessionCard`); admin draws a screen when first opened and Today names a job once (`splitUrgentJobs`); therapist Home leads with Next up; Refresh is an icon, short lists have no pager and the notebook tip is gone on phones; patient Book asks video or home first (`BookingModeSwitch`); the public site names the home-visit towns, hides home visits abroad and never says UPI; one colour per session status; earnings cards on phones.

**Tested start to end (24 Dec).** Full CI gate by manual run (`workflow_dispatch`, tier full) plus a hand walk on a local stack: sign-up, pay, assign, session, note, rating, payout; hospital referral to paid patient; home visit; cancel and refund. Fixed from it: referral form suggested an hour nobody works, the home-visit Cancel box spoke of a "programme", "last time" on a future session, wording at zero owed.

**Home visit refunds (owner said yes, 24 Dec).** A visit bought on its own is refunded in full, travel included, when cancelled in time; a pack keeps the visit. `src/lib/homeVisitRefund.ts` decides, `homeVisitRefundServer.ts` sends; rule in the last bullet of `docs/rules/home-visit.md`; specs CR-004 to CR-006.

**Not tested here.** Real Razorpay money, real Meet links, real emails: one real booking on staging.

**What failed / do not repeat.** Do not touch /team. Do not flip `auto_assign_therapist_enabled` (owner's switch: it is what would confirm a booking at once).

**Next step.** Owner said no PR yet (24 Dec). Open one into `staging` only when asked. `git rm` this file before that merge.
