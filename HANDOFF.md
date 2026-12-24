# Handoff

**Goal.** Owner asked (24 Dec 2026): fix everything from the design review except the team page, then make the guided check easy for both users ("10/10 for all the users").

**Current state.** Built and committed on `claude/gallant-ramanujan-cbg7ik`. Unit tests, lint, build, `test:a11y` and the affected browser specs pass on a local stack.

**What changed.** Patient Home says each thing once (`patientNextStep.ts`, `HomeSessionCard`); admin draws a screen when first opened and Today names a job once (`splitUrgentJobs`); therapist Home leads with Next up; Refresh is an icon, short lists have no pager and the notebook tip is gone on phones; patient Book asks video or home first (`BookingModeSwitch`); the public site names the home-visit towns, hides home visits abroad and never says UPI; one colour per session status; earnings cards on phones.

**Tested start to end (24 Dec).** Full CI by manual run (`workflow_dispatch`, tier full), a hand walk of every role on a local stack, and staging's live Razorpay, Meet and reminder emails. All test rows were removed. Booking and cancellation emails use the same sender but were not sent live.

**Home visit refunds (owner said yes, 24 Dec).** A visit bought on its own is refunded in full, travel included, when cancelled in time; a pack keeps the visit. `src/lib/homeVisitRefund.ts` decides, `homeVisitRefundServer.ts` sends; rule in the last bullet of `docs/rules/home-visit.md`; specs CR-004 to CR-006.

**Fixed on staging (24 Dec).** Assigning a physiotherapist failed there: the unmerged branch `claude/practical-goldberg-1j1zze` had applied its 13-argument `claim_therapist_slot`, and a later schema apply put the 10-argument one back beside it, so PostgREST could not choose. The 13-argument copy was dropped (its source is on that branch). Production has one copy and is fine. After that, assign, move and cancel were run against real Google: event made, removed on move, nothing left after cancel.

**Fixed from the Razorpay test.** Finance is told about *Refunds that failed* and has *Send the refund again* on the session; the drawer no longer shows Finance two controls that answer 403; a cancelled-in-time refund no longer reads "Cancelled outside the refund window".

**Refunded figures.** The owner stats and a patient's data download now read refunds through `withRefunds` (`src/lib/paymentRefunds.ts`); no schema or data change.

**Measuring on the call (owner chose "option 1").** On a laptop the knee bend and knee straightening steps read the Meet tab on the physiotherapist's computer and draw the angle live (`CALL_MEASURE_MOVEMENTS`); rules in `docs/rules/clinical.md` "Measuring on the call". A reading now counts only when the body is still too, a slow laptop keeps the accurate tracker, and after *Use this* the picture stays up so a dot can be dragged (`CheckDots`). On a test clip of a still leg bent about 10 degrees it read 11 to 12, on a computer with no graphics chip. Tried with a stand-in call page, not yet on a real Meet call.

**The guided check, easier for both (owner: "10/10 for all the users", 24 Dec).** Built on this branch, no PR. *Patient:* answers the 20 everyday questions on their phone before the call (`EverydayQuestions`, table `session_prep_answers`, applied to staging); a Hindi button on their screen; with one phone they see the whole check inside Meet through one shared *Patient view* window. *Physiotherapist:* a test step shows what to say, the live angle and Save, with the painful side and Active already picked and the rest under More; the patient's answers open filled in; a first knee check is 5 tests, about 8 minutes, ordered sitting, lying, standing. A laptop without a graphics chip now measures twice a second from the start instead of after half a minute. Rules in `docs/rules/clinical.md`.

**The pictures and the patient's screen, redrawn (owner, 24 Dec: "production and release grade", "very clear to the user").** Every check step now shows its own movement, not a sitting or lying figure: 161 pictures of one person, moving on the patient's screen, in the Meet patient view and on an opened home exercise (`src/components/exercises/`, `src/lib/stepPictures.ts`). The screen itself has a progress trail, the picture beside or above one big line, a clock in an emptying ring and *Pause the picture*. Rule 10 under the guided check in `docs/rules/clinical.md`.

**One whole session walked, both sides, then all eight findings fixed (24 Dec, owner: "go ahead and fix all").** The patient's recap is in their own words (`src/lib/patientReading.ts`); what a step saved is said in the cockpit's action bar (`action-saved`), so nothing covers Stop test or Save on a phone; the 0 to 10 scale is sized by its box; the patient's screen reads as open within seconds; the pain step opens on the known side; the wrap-up shows the required fields and folds the rest (`note-more`); Home never says "Book your first session" once one is booked; lines match the moment. Rules in `docs/rules/clinical.md` and `dashboards.md`; specs AC-008, HS-009, FS-003, GR-008.

**The patient dashboard, seven fixes (24 Dec, owner: "go ahead and fix all seven").** *My progress* opens with the home exercises, asks "Am I getting better?" once with the graph in the same card, and says how many answers are in instead of a tick over 0 of 7 (`src/lib/patientProgress.ts`); signs read as what was seen, Yes or No; Home has one main booking button and no Quick actions; Sessions says its counts once and opens on Past when nothing is ahead; the notebook steps aside for words, not only buttons. Rules in `docs/rules/dashboards.md` and `clinical.md`.

**Two more on My progress (owner: "go ahead and fix both").** *Your measures* is a card per measure on a phone, latest reading first (`MeasuresTable`, by container width); the pain result is said once in the open page instead of about four times (`quotedAbove`, `painSaidAbove`). Spec HPL-008.

**Needs a person.** A physiotherapist should look through the pictures once for correct form. They should also agree to the shorter first check, the order of the tests and the questions' wording. A native speaker should read the Hindi (`src/lib/sessionHindi.ts`). The home exercises are in Hindi too, as a first draft (`src/lib/exerciseHindi.ts`, 774 lines; button on the patient's Home exercises card and session screen). The 20 questions stay English: Hindi versions of the LEFS have been studied (a 2024 Brazilian journal paper, journals.bahiana.edu.br article 5736; an Indian runners' study at World Physiotherapy), so ask the authors for the wording and leave to use it, never write our own. Compare the angle with a goniometer on a real Meet call.

**Before going live.** Refunds are paid out of the Razorpay balance, so the live account needs money left in it. The owner should replace the keys pasted into chat.

**What failed / do not repeat.** Do not touch /team. Do not flip `auto_assign_therapist_enabled` (owner's switch: it is what would confirm a booking at once).

**Next step.** The owner looks at the before and after on the canvas and tries the knee bend and straightening on a real Meet call; other joints only with real footage to prove them on. Our own video call: the owner said no. Owner said no PR yet (24 Dec). Open one into `staging` only when asked. `git rm` this file before that merge.
