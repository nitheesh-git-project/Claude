# The clinical record

Per-specialty intake, the Pain Map, care plans and their review, session notes, patient files, who may read a record, and the vocabulary all three roles share.

**Mostly lives in:** src/lib/checkLibrary.ts · checkPlan.ts · findingRules.ts · src/lib/conditionIntake.ts · painMap.ts · neuroExam.ts · outcomeMeasures.ts · milestones.ts · patientDiary.ts · careStatus.ts · geriatricRisk.ts · cardioSafety.ts · sessionProtocols.ts · assessmentRun.ts · poseMeasure.ts · cameraCapability.ts · cameraMeasure.ts · exerciseLibrary.ts · exercisePlan.ts · carePlanAuthoring.ts · clinicalAccess.ts · healthProfileSummary.ts

> Part of `docs/rules/`. `CLAUDE.md` says which file a task needs; this one
> is the detail. Keep it current in the same change that makes it wrong --
> see the docs rule in `docs/rules/testing.md`.

---

- **A Master Admin can change a patient's condition type, and only the
  type.** People -> Patients -> the profile shows "Condition type" with
  **Change** to a full-scope admin (`/api/admin/set-patient-condition-type`).
  The admin has not seen the patient, so nothing is answered for them: every
  answer on file is kept (they are keyed per type) and the therapist answers
  the new type's questions at the next session. Refused before onboarding
  (the therapist chooses the type first), for a type switched off, and while
  a submission awaits review. Recorded as an approved
  `condition_change_requests` row (role `admin`) and in the activity log.
  Guard: `admin-type-changes` ATC-002/003.
- **An exam is never recorded on a guessed side** (owner's decision).
  `PainExamDialog` opened on the LEFT whenever its caller passed no side, and
  two of its three callers passed none: a patient who marked their right knee
  was examined "left", and the auto-written summary copied it. Now the form
  opens on the caller's side, else the one side the patient marked on their
  intake (`area_pain`), else none (`defaultExamSide`, `examSide.ts`, tested);
  a side must be chosen to save; and an exam on a side the patient did not
  report needs the therapist to tick a confirmation. Both submit routes
  enforce it (`examSideRefusal`, `examSideServer.ts`: 409
  `exam_side_unconfirmed` unless `sideConfirmed`), so a form that did not
  have the intake answers still asks. An unreadable intake lets the exam
  through -- the form already applied the rule whenever it could.
- **Patient Care Intake and Pain Map are two separate data layers**, and
  the intake is **per specialty**. A `patient_condition_profiles` row
  carries `specialty` - `ortho`, `neuro`, `pediatrics`, `geriatric` or
  `cardiopulmonary` (the last two since phase 6a, below) - and that
  decides its question set (`src/lib/intakeOrtho.ts` / `intakeNeuro.ts` /
  `intakePediatrics.ts` / `intakeGeriatric.ts` / `intakeCardio.ts`,
  assembled in `conditionIntake.ts`), its summary card, its snapshot strip
  and its progress line. Four things about this are load-bearing:
  1. **Question keys are globally unique across the five sets and `data`
     stays flat.** Ortho keys are unchanged, neuro keys are all `neuro_*`,
     peds keys all `peds_*`, geriatric keys all `geri_*`, cardiopulmonary
     keys all `cardio_*`. That is what lets a re-triaged patient keep
     the previous specialty's answers in the same blob (hidden, never
     deleted) with no jsonb migration inside a re-runnable file. A
     module-load assertion in `conditionIntake.ts` throws if the rule is
     ever broken - violated silently it cross-contaminates two patients'
     charts.
  2. **Applying an approved change MERGES, it does not replace.**
     `mergeSpecialtyAnswers()` keeps every key the incoming specialty does
     not own. The approve path used to write `data: proposedData`
     outright, which under re-triage deletes a patient's whole
     orthopaedic record the moment a neurological one is written. **And
     what is kept is offered back:** a therapist taking a patient back to a
     condition type they had before gets that type's latest answers
     prefilled, ready to edit (`intakePrefillAnswers()`: a same-type draft
     first, then the answers on file, only that type's keys, never a
     blank). It used to open blank while the answers sat hidden in the same
     blob. Saving is an ordinary `/onboard` write -- one new approved
     history entry, nothing earlier rewritten.
  3. **`schema_version` is per specialty**
     (`INTAKE_QUESTIONS_VERSION_BY_SPECIALTY`), so it means "version of
     *this profile's own* set". One shared scalar bumped to 3 would have
     fired the "we've changed some of these questions" banner at every
     existing patient even though ortho's seven are byte-identical.
  4. **Pain Map is ORTHOPAEDIC and stays so; the neurological exam is its
     own layer.** A non-ortho page does not merely hide the body map - it
     never queries `pain_assessments` (both health-profile pages do a
     two-phase read to know the specialty before choosing what to fetch),
     and both Pain Map submit routes 400. The neurological layer was built
     exactly as this rule said it would be: a **new table**
     (`neuro_assessments`), its own module (`src/lib/neuroExam.ts`), and one
     more arm on `SpecialtyExamPanel` (`NeuroExamPanel`) - never a
     `specialty` column on `pain_assessments`. Its components import
     nothing from `painMap.ts` (no `PAIN_MAP_REGIONS`, no `parseAreaPain`);
     that import boundary is what keeps the rule true in practice. The
     paediatric layer followed the same shape (phase 5a, below): its own
     table (`peds_assessments`), its own module (`src/lib/pedsExam.ts`),
     nothing imported from `painMap.ts` or `neuroExam.ts`.

  **The therapist owns the first fill, and it is not reviewed.** A
  patient's record does not exist until a therapist triages them
  (`ConditionTriageDialog`, four questions in
  `src/lib/conditionSpecialty.ts` that *suggest* a specialty with its
  reason shown, never auto-accepted) and fills that specialty's set.
  `/api/therapist/condition-profile/onboard` needs only
  `isTherapistAssignedToPatient` and writes **live**. Both halves matter:
  the access-grant queue cannot sit in front of the first record ever
  existing (the exact failure the Pain Map gate was changed to avoid),
  and the patient is locked out of their own health profile until it
  lands, so an admin approval in between would leave them on a read-only
  screen after their session with nothing happening. Live is not
  unrecorded - every onboarding and re-triage writes an
  already-`approved` `condition_change_requests` row, the pattern
  `ConditionDirectEditForm` already uses, so it appears in the ordinary
  Review History with no new concept and no queue. **Only creating the
  record and changing its type ride on the assignment alone.** A same-type
  write to a record that already has a type is an edit, and needs the
  approved `condition_access_grant` that `/submit` and `/save-draft`
  require (403 otherwise; an identical resubmission is still a quiet
  no-op): assignment alone must not overwrite a patient's live intake.
  The re-triage dialog follows it: for a therapist without the grant the
  current type is listed, labelled with why, and not selectable
  (`ConditionTriageDialog` `currentLocked`), so nobody fills a whole
  questionnaire for a 403 at the end. Specs that onboard one fixture
  several times seed the grant (RT-003, PDP-001, GC-001); ON-012 is the
  refusal.

  **And it writes exactly one, which took two goes to get right.** The claim
  is a compare-and-swap so only the caller whose write lands writes the
  history entry -- that took ten taps down from ten entries to **two**, not
  to one, and the audit found the remainder. The route has two paths, an
  INSERT when no record exists and an UPDATE when one does, and they guard
  different races: a burst splits across both, so one caller wins the insert
  and another wins the first update, and each believes it was first. Both are
  right from their own view, which is why guarding the paths harder cannot
  fix it. The honest test is whether the request changed anything clinical,
  so an identical resubmission now writes **nothing at all** -- no record
  update, no history entry (`isSameIntakeSubmission`, keyed on the thing that
  happened rather than on who got there first, the same rule the credit
  ledger's idempotency keys follow). It compares the answers, the triage
  answers and the condition type, and deliberately not `updated_at` or
  `last_submitted_by`, which are bookkeeping and identical on a double-tap
  anyway. `e2e/health-profile.spec.ts` SPAM-001 is the guard; a record that
  is not yet `active` is never a no-op, since a draft going live is exactly
  what onboarding does.

  **The line is create versus edit.** Deciding what kind of patient this
  is, and writing down what they told you in a session you ran, is the
  therapist's own clinical record - the same kind of thing a Pain Map
  exam or a session note is, and gated the same way. *Editing* a live
  record on the patient's behalf is editing their own account of their
  history and still needs an admin-approved `condition_access_grants`
  request plus review (`/api/therapist/condition-profile/submit`).

  **The patient is read-only until that first fill**, computed once by
  `patientIntakeGate()` - a four-state union, not a boolean, because "not
  yours to do" and "yours, but not right now" need different copy. It is
  enforced in `submit` *and* `save-draft` (which flips `status` to
  `draft`, one of the gate's own inputs) and in
  `condition_change_requests_insert_gated`, without which the lock is
  cosmetic: `revoke` on that table only ever covered `update`. While
  locked, the CTA and the answered counter are **absent**, not disabled;
  the amber dashboard banner is dropped entirely rather than recoloured;
  the overview cell reads `-` on slate rather than `0%` on amber; and the
  reports uploader stays **open**, because it is the one useful thing the
  patient can do beforehand.

  **A draft
  never undoes a submission:** both `save-draft` routes write through
  `saveIntakeDraft` (compare-and-set on `updated_at`, which only a submission
  moves; a late one is a 409), `/onboard` writes over a row that holds only a
  draft instead of refusing, and the wizard waits for its own autosave before
  Save. An autosave a moment behind Save used to put a finished record back to
  `draft`, and the patient read "You started this and haven't sent it in yet";
  screens show `effectiveIntakeStatus`, so rows left that way read right.
  Spec SPAM-006.

  Patient Care Intake is filled through a one-question-at-a-time pop-up
  (`ConditionIntakeWizard.tsx`), never as a form rendered on the
  dashboard: a wall of seven fields is what patients read as paperwork
  and abandon. A new question therefore needs `helpText` (why this answer
  matters, in the patient's words) and a `shortLabel` alongside its
  `label`. The therapist's own surfaces invert that pacing on purpose -
  the triage dialog shows everything at once with headings, the same rule
  `PainExamDialog` follows: a clinician filling this after every
  assignment wants to scan it, and the gentleness is for the patient who
  does it once. Once answered, the dashboard shows the answers, never
  inputs, and every reading figure on the page is derived in
  `src/lib/healthProfileSummary.ts`, not inside a component - that module
  now carries `orthoSnapshot` / `neuroSnapshot` / `pediatricsSnapshot`
  plus `intakeTrendSeries()`, which gave the two specialties that had no
  exam layer a progress line read back out of the approved submissions
  already on file (no new table, no cron).

  Pain Map (`pain_assessments`, `pain_map_question_templates`, region and
  question logic in `src/lib/painMap.ts`) is therapist-only, per-region
  clinical exam data that posts live immediately with no review step, and
  is append-only (a re-assessment is a new row, never an edit) so the UI
  can show a trend against the previous visit. Recording one requires
  only that the therapist is **assigned** - enforced by
  `pain_assessments_insert_assigned_therapist` and mirrored in the submit
  route by `isTherapistAssignedToPatient`. *Read* access needs no request
  either way and is automatic for the assigned therapist. Both layers
  render on **one** body-map surface (`PainMapExplorer.tsx`), and that
  same surface is where an exam gets recorded - via `PainExamDialog`, not
  a form beneath the map. The region is chosen by tapping the figure (or
  a chip in the dialog), never a `<select>`, and it stays in the dialog
  header while the clinician types. Questions are grouped by
  `PAIN_EXAM_GROUPS` rather than listed flat.

  **The paediatric caregiver is a pre-step, not one of the seven.**
  `peds_caregiver_name` and `peds_caregiver_relationship` are ordinary
  flat keys - so the wizard, the required check, the admin's question
  bank and the PDF all handle them with no special case - but they are
  excluded from the seven-question count, because who is speaking for the
  child is provenance rather than a clinical question.

  **Admin edits wording per specialty, and can switch one off.**
  `intake_question_templates` is keyed `(specialty, question_key)`;
  Manage Questions has one tab per specialty (tabs, not stacked
  sections - twenty-odd textareas is the wall-of-fields shape this
  codebase keeps correcting). `enabled_intake_specialties` removes a
  specialty from **triage only**: an existing profile carrying it must
  keep rendering, and a therapist re-triaging such a patient is still
  offered it. Ortho can never be switched off. **Geriatric and
  cardiopulmonary are off until an admin switches them on**: the setting
  is the list of what triage offers, its default (and what an unreadable
  read fails open to) is the three original types, and a type the clinic
  has not staffed must not appear in a therapist's picker on deploy.

  **"None of these" means none of the others.** A `multi_select` whose list
  carries a "None" answer declares it in `exclusiveOptions`, and every tap
  goes through `toggleMultiSelectOption()` (`conditionIntake.ts`): ticking
  it clears the rest, ticking anything else clears it. Triage used to
  toggle each option on its own, so "None of these" and "Weakness on one
  side" both stayed ticked and the record contradicted itself. `/onboard`
  and `/save-draft` refuse the pair with a 400
  (`findContradictoryMultiSelects`) rather than guessing which half was
  meant, and both now store only known triage keys with string values
  (`sanitiseTriageAnswers`). `multiSelectExclusive.test.ts` fails on a new
  multi-select with a "None" option that forgot to declare it.
- **One authoring implementation, three doors.** A therapist writes their own
  recommendation from the session note dialog; an admin writes one on their
  behalf from Sessions → Programmes → Recommendations when that therapist cannot reach the
  dashboard (on leave, off sick, gone, with a patient still waiting to hear);
  and an admin approving a queued one with different numbers writes a third,
  which is the same act again rather than an edit. All three call
  `authorCarePlanVersion()` in `src/lib/carePlanAuthoring.ts`, which
  is what stops the later doors growing weaker rules than the first: the
  price is still the condition's per-session price times the count, resolved
  server-side, the source still has to be a **completed session that
  therapist ran**, the text is still scanned, and there is still no price or
  discount field for anyone.
  Attribution is split rather than fudged - `authored_by` stays the clinician
  whose judgement it is, `entered_by` records the admin who typed it. Naming
  only the therapist would be a quiet lie about who was at the keyboard;
  naming only the admin a louder one about whose judgement it is.
  `/api/admin/author-care-plan` takes `requireAdminScope("programmes")`, a
  mandatory reason, and writes a `care_plan.author_on_behalf` audit row.
  **A version is published in one transaction, and only by the plan's own
  therapist.** The new version is inserted with `is_current = false`, and
  `publish_care_plan_version()` (schema.sql) moves both current flags and
  the plan's pointer together under a row lock - the old order (retire,
  insert, repoint, with the repoint's failure only logged) could leave a
  plan with no current version or pointing at one it did not hold. A new
  thread whose first version fails to publish is withdrawn, so it neither
  shows empty nor blocks the retry. An open plan belonging to another
  therapist is refused (409) rather than revised under their name.
  The admin's panel matches the therapist's dialog: both use
  `CarePlanFields.tsx` over the same `loadRecommendableRates()` list - every
  active online condition, starting on the chosen session's own - and the
  admin's draft is dropped when the chosen session changes. And whose name it goes out in is stated at the
  button rather than in a subtitle two screens up. It renders even with no session
  to write against or no recommendable package, saying which of the two is
  missing -- an admin opens this screen because a patient is waiting, and a
  panel that is simply absent reads as a feature that does not exist.

- **A recommendation is reviewed before it is published, and the review is
  evidence.** A therapist's submission lands `status = 'pending_review'` and
  the patient is shown nothing - not a greyed-out card, nothing: the plan is
  absent from `loadActiveCarePlan`, `loadCarePlanHistory` drops it unless a
  caller passes `includeUnapproved`, and `/api/care-plan/create-order`
  refuses it, because hiding a card is presentation and refusing the order
  is the rule. Seven things hold it together:
  1. **Three outcomes, one route each.** `/api/admin/review-care-plan`
     approves or turns one down; `/api/admin/edit-and-approve-care-plan`
     publishes different numbers. All take `requireAdminScope("programmes")`
     and write `care_plan.approve` / `care_plan.reject` /
     `care_plan.edit_and_approve` audit rows. A ten-character reason is
     required for the two that take something away from somebody - a
     rejection the therapist has to act on, and an approval whose numbers
     are not the ones they wrote - and **not** for a plain approval, which
     is one tap. Approving is the outcome this queue exists to reach;
     taxing it with a sentence meaning "fine" is how a reason column fills
     up with "ok" and stops being worth reading, and how a patient waits
     longer for a recommendation nobody objected to. A plain approval's
     evidence is who and when, both already on the row. An optional note on
     one is still **none or ten characters**, the column's CHECK, and
     `validateReviewReason()` refuses a short one with a 400 - it used to
     fail the insert inside `approve_care_plan()` and roll the approval back
     as a 500. The review card's plain Approve sends no reason at all, Cancel
     discards what was typed, and its error renders in the idle card too: a
     reason left over from a cancelled "Turn it down" once kept a
     recommendation pending with nothing on screen (QA F-19).
  2. **Approve-with-changes is not an edit.** It writes a new version
     through `authorCarePlanVersion()` with `authored_by` still the
     therapist and `entered_by` the admin, leaving the original in the
     thread as superseded. Rewriting a version under a clinician's name
     would be a lie about who decided what, and the append-only trigger
     refuses it anyway.
  3. **Every decision is recorded, and a failure to record it un-publishes
     the plan.** `care_plan_reviews` is append-only by trigger - the routes
     write with the service-role client, so RLS is not the guarantee - and
     both decisions revert their own status change when the insert fails.
     Same posture as `/api/therapist/reveal-contact`, and the opposite of
     the audit log's: an approval nobody can trace to a person is the one
     outcome these routes must not produce.
  4. **The offer is re-checked against the live catalogue before it is
     published, never only at checkout.** Checkout re-reads the package and
     refuses on a mismatch, which is right - but on its own it means an
     admin approving a recommendation whose package has since been
     re-priced, deactivated or made unrecommendable publishes an offer that
     fails at the last step of the patient's checkout, and the patient
     discovers the clinic's stale data by having their payment refused.
     `describeOfferDrift()` compares the two figures a patient reads and
     pays - session count and price - and blocks the approval with a
     sentence naming the drift. A **rejection** is deliberately not checked:
     refusing to let an admin close a thread because its package moved
     would trap exactly the recommendation that most needs closing.
  5. **The offer window is stamped at approval, not at authoring.** A
     version is written with a null `expires_at`; the approval sets it. The
     append-only trigger permits exactly that one transition, one-way, so a
     window can be stamped once and never moved after the patient has read
     it. Stamping at authoring meant the plans the clinic took longest over
     reached the patient with the least time on them.
     **Approval is one transaction** (`approve_care_plan()`): lock the plan,
     check it is still pending, stamp the window if the version has none,
     publish, record the review -- all or nothing. It was three writes, and a
     failed stamp was only logged, publishing an offer with no expiry; a
     failed review record put the plan back in the queue with a window the
     retry could not restamp. A version already stamped and lapsed is refused
     (409) rather than published expired. The admin's review queue reads
     every `pending_review` plan in full and only caps the decided history at
     the newest 200 -- a single newest-200 read across all statuses hid older
     plans still waiting for a decision.
  6. **A new version on a published thread sends the whole thread back.**
     Deliberately, even though it takes a live offer off the patient's
     screen: what they can now see is a version nobody approved.
  7. **The rejection reaches the therapist, twice over.** It is a `needsYou`
     feed item carrying the reason, and it is on the patient's chart beside
     the thread - the feed scrolls away, and the chart is where a clinician
     goes to rewrite. The reason is the actionable half: "Not approved"
     says the recommendation is gone, and only the reason says what to
     write instead. They rewrite - an admin editing a clinician's judgement from
     the back office is what door three is deliberately narrow about.
  The queue itself reads as work rather than as a record: **oldest first**,
  aged in words rather than dated (`formatWaitingFor`, with
  `isQueueStale` colouring anything past four hours -- and Today's inbox row
  is urgent on **that** count, never on the queue merely being non-empty: a
  badge that is always on is a badge nobody reads, which is how the one
  queue with a patient waiting behind it stops being looked at), and each
  card states how many sessions or visits that patient already has unused,
  read through `applyLedgerSessionBalances` / `applyLedgerVisitBalances`
  like every other balance surface -- reading `sessions_used` raw would make
  this figure disagree with the Programmes screen the moment the ledger
  switch is flipped, in the one place it is read as a reason to refuse
  somebody treatment - the commonest reason
  to turn one down, and previously invisible without leaving the queue.
  Stated, never acted on: a patient with sessions left may well need a
  different programme, and the clinician has seen them.
  One switch, `site_settings.care_plan_requires_approval`, on by default,
  read in its own call -- deliberately **not** in `SITE_SETTINGS_SELECT`,
  the same treatment `therapist_suggestions_enabled` gets, because it is the
  newest column on that table and a shared select that fails takes every
  other setting down to its default with it -- and failing **closed** - the opposite direction from
  `contact_scan_mode`, because the safe answer to "I could not read the
  setting" is to hold a recommendation, never to publish one unreviewed.
  With it off, a therapist's submission publishes on save exactly as before.

- **A recommendation that needs no decision can be fast-tracked, and the
  fast-track is still a review on the record.** A therapist cannot set a
  price, so what a review catches a rule can check as well: the programme
  changed since it was written (`describeOfferDrift`) and the patient still
  has sessions or visits unused (the commonest refusal, read through the same
  ledger helpers as the queue's "already has N unused" line). With
  `care_plan_requires_approval` on and **`care_plan_fast_track_enabled` on
  (default off - the owner opts in, Settings -> Programmes & home visits ->
  When a therapist recommends a course)**, `/api/therapist/care-plan/submit` calls
  `tryFastTrackCarePlan` (`carePlanFastTrackServer.ts`) after the version is
  written; `fastTrackVerdict` (`carePlanFastTrack.ts`, tested) publishes only
  when the switch reads on, the version is readable, there is no drift and
  the unused count is a readable zero. Anything unreadable is a reason to
  wait, never a pass. Publishing is `fast_track_care_plan()`: the same
  transaction as `approve_care_plan()` (lock, pending check, stamp the
  window, publish) with **no reviewer** and `care_plan_reviews.automatic =
  true`, the rule written as the reason (`FAST_TRACK_REASON`); a CHECK
  (`care_plan_reviews_automatic_shape`) holds an automatic row to an
  approval with no reviewer and a real reason, so a person's decision always
  names who made it. The timeline reads it as "Approved" with that reason.
  The route returns `published`, and the therapist's toast says whether the
  recommendation is with the patient or with the clinic. An admin authoring
  on a therapist's behalf already publishes directly and never reaches this.
  `e2e/care-plan-fast-track.spec.ts` FT-001..003.

- **The clinic can also see every recommendation, and stop one.** Programmes →
  Recommendations lists them all and `/api/admin/withdraw-care-plan`
  (`requireAdminScope("programmes")`, mandatory reason, CAS on either open
  status, `care_plan.withdraw` audit row) closes one whose author cannot -
  on leave, gone, or the reason it is wrong. It covers a **queued** plan
  too: refusing would leave the queue holding a thread nobody intends to
  approve while the patient's one-plan slot stayed taken. A **purchased**
  plan cannot be withdrawn at all - the patient has paid and the sessions
  exist, so the honest lane is a refund or a credit adjustment, both of
  which have their own screens.

- **A therapist recommends; the clinic prices.** A care plan
  (`care_plans` + `care_plan_versions`) is what a therapist proposes after a
  session, and it is the only route by which a patient buys a programme once
  the consultation-first flow is on. Five rules hold it together:
  1. **A therapist picks a condition and a number, never a price.** The
     price is that condition's per-session price times the count
     (`buildCourseSnapshot()` in `src/lib/carePlans.ts`): the condition's
     own `treatment_categories.price_paise` for video sessions, the
     condition's home-visit price (`src/lib/homeVisitRates.ts`: its own
     price, else the clinic-wide one, set under Prices & areas -> Conditions & prices -> Home
     visits -- never another condition's) when **Needs hands-on treatment**
     is ticked - which is the *only* switch between video and home visits
     (`offerKindFor()`), so a plan can never say hands-on and sell video.
     The count is 1-30. All of it is resolved by `loadRecommendableRates()` /
     `resolveCourseRate()` on the server, never taken from the body, and
     there is no price or discount field anywhere. Admin programmes are no
     longer what a recommendation sells. A purchase still needs a catalog
     row behind it, so each condition gets one hidden **course row** per
     delivery mode (`care_plan_course = true`, created on demand by
     `ensureCourseTemplate()`, left out of every catalog list); the count and
     amount live on the purchase. Checkout (`/api/care-plan/create-order`)
     and approval (`describeOfferDrift()`) re-price a course from the live
     rate and refuse on a change; a version written against a programme
     before this keeps the old path. The snapshot carries the condition's
     photograph, which the patient's card shows. The other fields they choose
     (`hands_on_required`, `frequency_per_week`, `clinical_rationale`,
     `instructions`) are clinical judgement.
  2. **A version needs a completed session that therapist ran.**
     `source_appointment_id` is NOT NULL, and the route re-derives the
     appointment rather than trusting the body. That is what makes
     "recommend to everyone and see who bites" impossible rather than
     discouraged.
  3. **The clinic approves it before the patient sees it.** This used to
     write live, on the same reasoning as `condition-profile/onboard`: a
     queue in front of a clinician's own judgement means the patient hears
     nothing for hours after a session that just ended. That reasoning held
     while a recommendation was one clinical record among several, and
     stopped holding once a care plan became the only route by which a
     patient buys a programme - what is written is now a bill, and the
     clinic that carries it sees one before the patient is asked to pay it.
     See the review rule below for the whole of it.
  4. **Versions are append-only, by trigger.** Only `is_current` may
     change; every other column raises on update, and delete raises
     outright. A recommendation that changed is a new version.
  5. **A purchased plan is never re-versioned.** Once `status = 'accepted'`
     the thread is closed and a later recommendation opens a new one with
     `supersedes_id` set, because editing a purchased plan would change the
     description of something already paid for. `care_plans_one_open_per_patient`
     keeps at most one **open** plan - `active` or `pending_review` - so a
     patient never sees two competing recommendations, and a queued one
     cannot go live beside a published one. Scoping that index to `active`
     alone, as it was before the review step, is exactly how that happens.

  One record, two readers: `CarePlanHistory` renders the same
  `care_plan_versions` rows on the therapist's chart and the patient's
  Health Profile, branching on `voice` rather than keeping a copy per
  surface. Read them through `src/lib/carePlanServer.ts`, never with your
  own query.

- **One word for the record, one for the condition type, one for the
  reviewer.** The clinical counterpart of the money-word rules below, added
  after an audit found **ten** user-facing names for the health profile and
  **eight** for the condition type - four of the ten on one screen. The
  words multiply whenever someone extends a surface rather than naming a
  concept, and every extra one is a patient wondering whether "your chart"
  and "your health profile" are two different things.
  - The record is **Health Profile**, to all three roles. Not "Patient Care
    Intake" (a code and docs term now), not "condition data", not "the
    questionnaire". "chart" is clinician register: fine on a therapist or
    admin screen, never on a patient's.
  - The kind of patient is a **condition type** to clinicians and admins.
    Never "specialty" (that is the column name), never "case". A patient is
    never shown a category word at all - name the care instead
    ("Paediatric physiotherapy", not "pediatrics"), and keep "triage" and
    "onboarding" off their screens entirely. The clinician word and the
    patient word are separate fields (`label` / `patientLabel`) and may
    differ, but where the clinic has settled on one name for a service, both
    say it: the catalogue, the condition picker and the exam panel calling
    the same care three things is the confusion this rule exists to stop.
    Spelling is British throughout - "Orthopaedic", "Paediatric" - so an
    American spelling in one label reads as a typo beside the others.
  - Whoever approves a change is **the clinic** to a patient, and **admin**
    on admin screens. Not both, and not "us".
  Before adding a noun to any of these screens, check it is not a fifth name
  for something already named.

- **One pain scale on screen, whatever the column says.** Assessments are
  stored 0–100 and a patient rates their own pain 0–10; both used to be
  printed raw, so "How you rate it 6/10" sat beside "Last exam found 34%"
  in the same strip and read as two different measurements. Every
  user-facing exam figure goes through `formatPainOutOfTen()`
  (`painMap.ts`). Storage is unchanged - this is display only, and new
  surfaces must use the helper rather than printing `pain_percent`.
  **Entering it is eleven buttons, 0 to 10** (`PainScaleButtons`,
  `painScale.ts`), each at least 44px, in the Pain Map exam dialog and the
  guided assessment's pain step alike, stored times ten exactly as the old
  slider's stops were; an older in-between reading (34) is still shown as
  3.4/10, never rounded onto a button. Nothing is preselected: the slider
  sat at 0 and saved "no pain" for an area nobody had scored, so the dialog
  now asks for the number before it saves.
- **The exam dialog is mostly taps, and opens where you tapped.** Six
  questions show up front (`PAIN_EXAM_CORE_KEYS`: where, when it started,
  kind of pain, worse, better, range); the other fourteen fold under "More
  questions (n)", counted when answered - folded, never dropped, and an
  admin-added question lands there too. Every free-text question offers
  ready answers as chips (`presets` on the question template, code-defined
  like `options`; an admin override changes only the wording). A chip adds
  its words to the typed answer or takes them back out
  (`togglePresetAnswer`), so the answer stays plain text and the box stays
  editable for whatever the chips don't say. The way in is the figure: the
  dialog opens on it, the guided check's pain step shows it ("Tap where it
  hurts to add details") and a tap opens the dialog on that area and side,
  and on the chart a tapped point's popup gains "Record an exam here" while
  keeping its history.
- **A permission gate belongs beside the thing it gates.** The therapist's
  "Request access to edit" card sat three sections above the Pain Map, the
  only thing it unlocks; it is now inside that card, stating what is
  readable regardless and what needs approval - if a third view of this data is ever needed, add a mode to
  that switch rather than another card. The figure itself
  (`BodyMapDiagram.tsx`) is an anatomical human silhouette built from
  cross-section nodes (`silhouettePath`), one `<svg>` per view so front and
  back stack on a phone instead of shrinking each tap target below a
  fingertip. The **front figure faces the reader**, so the patient's left is
  on the reader's right (an `R`/`L` marker sits under each figure), and the
  surface detail tells the views apart: collarbones, chest, abdominal line
  and navel on the front; spine, shoulder blades and glute cleft on the
  back. Both used to place "left" on the reader's left, and the back's
  shoulder-blade arcs read as a chest, so the two views looked swapped.
  Every tap point is a named, focusable control worked by Enter or Space
  (checkboxes in the intake's picker, toggle buttons on the read-only map)
  -- see the SVG-controls rule in `frontend.md`. See the "Patient Care Intake and Pain Map" section in docs/PRODUCT-GUIDE.md
  for the full flow.
- **A patient's own record leaves the app as a PDF, not as JSON.**
  `/api/patient/condition-profile/export` returns a typeset document named
  `Name_PatientCode.pdf`, built by `src/lib/healthProfilePdf.ts` - the
  thing a patient does with an export is hand it to another clinician, and
  a JSON file is only readable by a developer. `?format=json` still serves
  the raw structure for genuine portability; nothing in the UI links to
  it. pdf-lib's standard fonts encode **WinAnsi only**, so every string
  goes through that module's `toWinAnsi()` before it is drawn - a
  Devanagari name would otherwise throw at draw time and 500 the whole
  export rather than degrading. Session notes stay excluded from every
  format, same rule as before. **An export is complete or it is refused**:
  every read carrying part of the record is checked and its lists are
  paged, and a failure answers 503 rather than a document missing a
  section. The button fetches the file instead of linking to it, so that
  refusal reads as a sentence beside the button, not a page of JSON.
- **Clinical access follows live or delivered care - never a cancelled
  session or a lapsed programme.** A therapist reads a patient's health
  profile, Pain Map exams, reports, addresses and other clinicians' session
  notes while named on one of their `requested`, `confirmed` or
  `completed` appointments, or while holding the lock on a programme that
  is paid, active and unexpired. The policies used to match *any*
  appointment row, so a therapist attached only to a session cancelled
  before it happened kept reading the record for good. The rule lives in
  the RLS policies appended at the end of `schema.sql`, in
  `CLINICAL_ACCESS_APPOINTMENT_STATUSES` / `programmeLockGrantsClinicalAccess`
  (`src/lib/clinicalAccess.ts`, which the admin's "who can see this"
  panel reads) and in `isTherapistAssignedToPatient`; change all three
  together. **A Pain Map exam also needs a session that has started**
  (`hasStartedSessionWithPatient`: completed, or confirmed and inside its
  join window) - it records an observation from a session the therapist
  ran, so being assigned to a future session is not enough. "Started" is
  read on the debug bar's simulated clock while the bar is on, like the
  session card that offers the exam (see the simulated-clock gotcha in
  `ops-security.md`), so `nowMs` is a required argument, never a
  `Date.now()` default.
- **The neurological examination is a chart of published scales, and "not
  tested" is never "normal".** QA F-17: a neurological patient's record
  sent clinicians to their session notes because the chart was "still being
  built". It is now `neuro_assessments` - one append-only row per
  examination (trigger, like `pain_assessments`), `findings` jsonb in the
  shape `validateNeuroFindings()` (`src/lib/neuroExam.ts`) accepts, and
  `schema_version` = `NEURO_EXAM_VERSION`. Seven rules:
  1. **Every score is one of its scale's own grades.** Tone is the Modified
     Ashworth Scale (0, 1, 1+, 2, 3, 4), power Oxford/MRC 0-5 per myotome,
     reflexes 0 to 4+ plus the plantar response, sensation intact /
     impaired / absent for light touch, pinprick and proprioception,
     coordination normal / impaired - all left and right. Balance is
     Romberg, sitting and standing grades and the Berg Balance Scale (total
     0-56, with optional item scores 0-4); gait is pattern and aids from
     fixed lists plus the 10-metre walk and Timed Up and Go in seconds. The
     dialog renders its controls from the same tables the route validates
     against, so a value the screen cannot offer is a 400, never rounded
     into shape - and there are no number boxes where a scale exists.
  2. **"Not tested" is the absence of a key.** A row or a side nobody
     examined is not stored; the first segment of every control is a dash
     meaning exactly that. A form that can only say "not tested" by leaving
     a blank is how it gets read as normal.
  3. **Severity is derived, never stored.** Each grade knows its distance
     from normal, and asymmetry (one grade between sides is enough - the
     scales are coarse), the abnormal counts and the better/worse arrows
     all read that one number. A Berg total disagreeing with its fourteen
     item scores is refused; all fourteen with no total are summed.
  4. **Change is only between findings recorded both times.** "Not tested
     last time" is not "got worse"; `compareNeuroExams()` leaves a finding
     new to this exam out rather than reporting it against a blank.
  5. **Same gate as a Pain Map exam.** A therapist needs to be assigned and
     to have a started or delivered session with the patient
     (`hasStartedSessionWithPatient`, on the debug bar's clock), no access
     grant; `/api/therapist/neuro-assessments/submit` mirrors
     `neuro_assessments_insert_assigned_therapist`. An admin records one
     through `/api/admin/neuro-assessments/submit`
     (`requireAdminScope("people")`, `neuro_assessment.create` audit row),
     and the button renders only for a scope that route accepts. Both 400
     a patient who is not recorded as neurological. Reads follow the
     clinical-access rule (`neuro_assessments_select_assigned_therapist`,
     plus the patient's own and the admin's).
  6. **The patient reads it, notes included.** It is on their Health Profile
     in their own words (`voice`) and in their PDF export, so the notes are
     scanned at write time (`neuro_assessment_note` surface) and the dialog
     says that colleagues-only remarks belong in the session note.
     **A neurological patient's Done requires one** (owner's decision), the
     way an orthopaedic patient's requires the Pain Map: `complete-session`
     refuses 409 `neuro_exam_required` without a `neuro_assessments` row this
     therapist recorded since an hour before the slot - the same
     `sessionExamWindowStartMs` window, shifted by the debug clock the same
     way - and the note dialog's exam step becomes the neurological one
     (`SessionExamStep` -> `SessionNeuroExamStep`). Which layer is required
     is one decision, `requiredSessionExam()` / `missingSessionExam()` in
     `sessionCompletion.ts`: Pain Map for ortho, neurological exam for
     neuro, the paediatric exam for paediatrics (phase 5b: its dialog step
     shipped and `PEDS_EXAM_REQUIRED_FOR_DONE` is true), **none** for
     geriatric and cardiopulmonary (phase 6a, the owner's decision: their
     progress is recorded measurements, and no layer means "examined"), and
     no layer stands in for another. A failed read of the required layer answers 503, never a pass.
  7. **Every read of it is its own call**, so a database without the table
     costs the card - which says it could not load, rather than "nothing
     recorded" - and not the page. `e2e/neuro-exam.spec.ts`,
     `src/lib/neuroExam.test.ts`.
- **Every standardised test goes in one shared measurement table, and the
  layers that already own a measure keep it.** The Health Profile redesign
  (phase 1: modules and schema; phase 2a: the routes and loaders below; no
  screen draws them yet) records
  walking speed, Timed Up and Go, LEFS, the six-minute walk and the rest in
  **one** append-only `outcome_measurements` table for every condition type -
  the owner's decision, because the graph, the status pill and the milestone
  maths all ask the same question of every measure. Seven rules:
  1. **One registry decides what a measure is.** `src/lib/outcomeMeasures.ts`
     holds every measure in the assessment handbook's summary table: unit,
     range, which direction is better, MDC/MCID, cut-offs per profile kind,
     norms, licence, where it may be done (video, with a helper, home device),
     trial rule, score sheet. The future dialog renders from it and the future
     route validates with `validateMeasurement()`, so a value the screen
     cannot offer is a 400. A module-load assertion throws on a duplicate key.
     **Every threshold in it is marked "to be verified by a senior
     physiotherapist against its source"** and none reaches a patient before
     that review; a cut-off means "higher risk", never a diagnosis.
  2. **The Pain Map and the two exams are not copied.** Pain stays
     on the Pain Map (orthopaedic only, `source: "pain_map"`); Berg and its
     item scores, the Modified Ashworth and MRC grades, and a neurological
     patient's 10-metre walk and TUG stay in `neuro_assessments`
     (`neuroExam` on the entry); a child's WHO milestones and GMFCS level stay
     in `peds_assessments` (`source: "peds_exam"`, phase 5a), while standing
     time and independent steps are measurements. `measurementSource()` says where a graph
     reads each one, and `validateMeasurement()` refuses to store a measure
     another layer owns - two sources for one line is a "change" that is only
     a change of table.
  3. **Parkinson's is a neuro sub-profile, not a condition type.** Six
     profile kinds exist in the registry and the milestone templates -
     `ortho`, `neuro`, `neuro_parkinsons`, `pediatrics`, `geriatric`,
     `cardiopulmonary` - and the neurological intake's condition group
     decides Parkinson's (phase 4a, below). Geriatric ("Strength and balance
     care") and cardiopulmonary ("Heart and lung rehabilitation") became
     condition types in phase 6a, each resolving to its own kind. On a
     Parkinson's measurement ON/OFF and the last dose time are required.
  4. **A licensed scale exists and is switched off.** Barthel, Oswestry, NDI,
     QuickDASH, KOOS-12, GMFM, AIMS, Peabody, CAT, both Borg scales,
     MDS-UPDRS III (and NFOG-Q until checked) are `licence: "licensed"`,
     `enabledByDefault: false`; the module throws at load if one is on, and
     `validateMeasurement()` refuses one the clinic has not enabled - the
     admin's `enabled_licensed_measures` switch (`admin.md`), read failing
     closed. Never
     reword a licensed scale to avoid paying: it is no longer the validated
     scale. The Parkinson's symptom profile is the physiotherapist's own
     rating and is labelled so.
  5. **A change below the MDC is "no change".** `changeDirection()` uses the
     MDC (falling back to the MCID, the conservative end of a range, and the
     between-tester allowance when testers differ); a measure with no
     direction or no known threshold answers "changed", never "better".
     `riskBand()` answers "unknown" when a line needs an age, a sex or the
     patient's own limit that was not supplied. Calculators
     (`clinicalCalculators.ts`) refuse rather than guess - the six-minute walk
     equation is a named table and **the clinic's choice is a setting**
     (phase 3a, below): the placeholder entry refuses, and nothing falls back
     to the US equation, Karvonen refuses a beta-blocker or an unknown, and a
     score sheet with too many blanks has no total. STEADI keeps two falls (or
     one injurious fall) in 12 months **high** whatever the tests show.
  6. **Same gate and posture as the neurological exam.** Read by the patient,
     the clinical-access therapist and an admin; inserted by an active
     assigned therapist with a started or delivered session, and only against
     their own session when one is linked; therapist or admin, never the
     patient - what a patient reports goes in the diary (phase 4a, below),
     never in this table. Append-only by trigger; the one
     permitted change is `appointment_id` cleared by `on delete set null`.
  7. **Milestones are a plan, and "reached" is the one fact in it.**
     `care_goals` (the patient's goal in their own words, one active at a
     time) and `care_milestones` (title, measurable criterion, optional linked
     measure, target and baseline) are edited by the assigned therapist under
     the same rule. `reached_at` is written once and a reached milestone stays
     reached (trigger and CHECK); a regression is a new milestone.
     `deriveMilestone()` (`milestones.ts`) suggests "reached" when the linked
     reading meets the target and names it as the proof, but only the
     physiotherapist marks it; planned to working is theirs too. Starter
     templates (`milestoneTemplates.ts`, at least six per profile kind, each
     with a measurable bar) are copied and edited, never read back. **Goals
     and milestones are therapist-authored, and the back office does not
     edit them** (the owner's decision, phase 3a): an admin reads them, and
     the one admin door is reopening a milestone marked reached by mistake.
  `src/lib/outcomeMeasures.test.ts`, `clinicalCalculators.test.ts`,
  `milestones.test.ts`; `scripts/append-only-sql-checks.sql` for the triggers.
  **Phase 2a, the server side.** Five POST routes, every body through
  `parseJsonBody`, every role, patient and profile kind re-derived on the
  server (the request contracts are in each route's header comment):
  - `/api/therapist/measurements/submit` and `/api/admin/measurements/submit`
    share `prepareMeasurement()` / `insertMeasurement()`
    (`src/lib/outcomeMeasurementRoute.ts`), so neither door stores what the
    other refuses. The therapist's gate is the neurological exam's
    (`therapistClinicalGate.ts`: active, a therapist, assigned, and a started
    or delivered session on the debug clock); a linked `appointmentId` must
    be this patient's and, for a therapist, their own. The admin's is
    `requireAdminScope("people")` with an `outcome_measurement.create` audit
    row. The free-text conditions are scanned
    (`outcome_measurement_condition`).
  - **The profile kind comes from `profileKindFor(specialty, intake)`**
    (`src/lib/profileKind.ts`): `neuro_parkinsons` when the intake key
    `neuro_subtype` reads "Parkinson's disease" (apostrophe and spacing
    normalised), else the specialty's own kind. The question arrived with
    the neurological set's `schema_version` 2 (phase 4a) and is optional, so
    a record without it is `neuro`. **No profile on file is a 409, an
    unreadable one a 503** - never the column's ortho default, which is how a neurological
    patient would be measured against the wrong thresholds.
  - **For a Parkinson's patient TUG and the 10-metre walk are stored here**,
    not in the neurological exam (the registry's `ownsFor: ["neuro"]` makes
    the sub-profile the exception), with ON/OFF, the last dose and **all
    three trials** (`trialsRequired()`): a timed test's trials travel in
    `items` as a list in the measure's own unit and the value must equal the
    keep rule (average, best or median) over them. An ordinary
    neurological patient's TUG posted here is a 400 naming the exam.
  - `/api/therapist/care-goals/save` (create, or edit the keys sent; a
    second active goal is a 409 `active_goal_exists` naming the one in the
    way, never a silent close) and `/api/therapist/care-milestones/save`
    (`create` under the active goal, `update` an unreached milestone's plan,
    `mark_reached`) gate on the assignment alone, like their RLS policies -
    except `mark_reached`, which is an observation and needs a started
    session. A milestone with a measurable target held in
    `outcome_measurements` is reached only with its proving measurement
    (`measurementProvesMilestone()`: this patient's, the same measure,
    variant and side, meeting the target), and `reached_at` is that
    measurement's `measured_at`; one described in words, or linked to a
    measure the Pain Map or the exam holds, is reached on the clinician's
    judgement with no id. A reached milestone is not edited (409
    `milestone_reached`). Goal and milestone text is scanned
    (`care_goal_text`, `care_milestone_text`); writes are compare-and-set on
    `updated_at` when the screen sends `expectedUpdatedAt`.
  - **A milestone marked reached by mistake is reopened by the clinic, never
    edited.** `/api/admin/care-milestones/reopen`
    (`requireAdminScope("people")`, a reason of at least 10 characters,
    `care_milestone.reopen` audit row) calls `reopen_care_milestone()`, which
    in one transaction writes an append-only `care_milestone_events` row
    (the `reached_at` withdrawn, the proving measurement, who, why) and moves
    the milestone back to working or planned. The newest
    `care_milestones_guard()` lets `reached_at` go only when that event, for
    exactly that `reached_at`, was written in the same transaction
    (`xact_id = txid_current()`) - two PostgREST calls cannot do it, so the
    guarantee still holds for every route and the service role. Loosening
    the guard for the service role was the rejected alternative: every route
    is the service role. The events are admin-read only.
  - **Reads** (`src/lib/outcomeServer.ts`) are one call each and answer a
    discriminated result: `loadMeasurements()` (paged through `readAllRows`,
    "unreadable" past 5,000 rows rather than a short graph),
    `loadGoalAndMilestones()` (both reads or neither), `loadPatientProfileKind()`,
    `loadEnabledLicensedMeasures()` (see `admin.md`). Shaping is pure and
    tested: `outcomeSeries.ts` (one line per measure, variant, side and - on
    the Parkinson's sub-profile - ON/OFF; one point per review, the session
    or else the clinic-zone day, newest reading kept; the measures table's
    first / now / goal, the goal being the target of the last step planned
    on exactly that line) and `careGoals.ts` (row shapes, validation, the
    milestone views). The three tables are on the realtime publication for
    the screens phase 2b adds. `e2e/measurements.spec.ts`,
    `src/lib/profileKind.test.ts`, `outcomeSeries.test.ts`,
    `careGoals.test.ts`, `licensedMeasures.test.ts`.
- **The shared progress screens, timers and export (Health Profile redesign,
  phase 2b; no page draws them yet - phase 3 wires the orthopaedic page).**
  Components live in `src/components/profile/progress/`; every figure they
  draw is computed in a tested, dependency-free module, never in JSX.
  - **Graph and tiles.** `ProgressGraph` (tabs as `aria-pressed` buttons, one
    dot per review spaced evenly, goal as a green band, a dotted risk line only
    when near the data, `role="img"` summary plus a visually hidden table),
    `KeyNumbers`, `MeasuresTable`, `PhaseBar`, `MilestoneCards`,
    `WhereThingsStand` and `ProfileStatusPill` take `voice: "patient" |
    "clinician"` and read `MeasureSeries`/`MilestoneView` from
    `outcomeSeries.ts`/`careGoals.ts`. Geometry is `progressChart.ts`, words
    and picks are `progressView.ts`, the pill's rule is `profileStatus.ts`
    (Improving = MCID reached since first and not worse than the previous review
    beyond the MDC; Needs attention = worse beyond the MDC, a new fall or a red
    flag; a physiotherapist override with a reason is stored data, applied by the
    pill). `--chart-good` tokens colour the band. A failed read, nothing
    recorded and a single reading are three different states.
  - **Recording.** `RecordTestDialog` offers only what `recordableMeasures()`
    allows (never a Pain Map or exam measure; a licensed scale that is off is
    listed but unselectable, "we couldn't check" when the switch was
    unreadable), validates with the route's own `validateMeasurement`, and
    posts to the therapist route (or the admin route with `asAdmin`). Refusals
    go through `progressErrors.ts`: 503 is "couldn't check", 429 is "wait",
    409 `stale` says reload. The test time is the debug clock's now; there is
    no backdating. When that time is later than the database's clock (the
    debug clock ahead, or a phone clock running fast), the table's
    `outcome_measurements_not_in_future` CHECK refuses the row and the route
    answers 409 `measured_at_ahead` with a question, not a dead end: the
    dialog asks "Save anyway?" once, and on yes sends the reading again with
    `saveAnyway: true`, which the route times at the server's own clock. The
    CHECK stays as it is; the rest of that sitting's readings (a walk's
    vitals, the next guided step) go the same way without asking again. `GoalMilestonePlanner` (therapist only) sets the goal and
    steps, templates are suggestions that fill the form, and Mark reached asks
    for the proving reading (`proofCandidates`) or says it is on clinical
    judgement. `ReopenMilestoneDialog` is mounted by `MilestoneCards` only when
    the parent passes `reopen`, which it must do only for
    `scopeCanManage(scope, "people")`.
  - **Timers** (`timers/`: `TapTimer`, `CountdownCounter`, `BalanceHolds`,
    `SixMinuteWalkGuide`). The logic is `testTimers.ts`: a timer stores its
    start timestamp (`performance.now()` via `useRunClock`) and derives elapsed
    time, so a throttled tab cannot lose time; there is no pause (a clinical
    test that was interrupted is discarded); a hidden page or a device that
    slept is flagged, not silently recorded. Trials are rounded to the
    measure's precision before they are kept, so the route's re-derivation
    agrees. The six-minute walk needs every safety box ticked, shows the five
    standard phrases word for word, and names the predicted-distance equation -
    saying so when the clinic has not chosen one.
  - **Export.** `progressExport.ts` shapes the goal, steps and a first / now /
    goal table as text for `healthProfilePdf.ts` ("Goal and progress"); the
    export route reads measurements and goals with the patient's own client and
    answers 503 if either read fails ("complete or refused"). The JSON format
    includes the three tables too. `healthProfilePdf.test.ts` builds one.
    **Deployment: `supabase/schema.sql` must be applied to staging's database
    before this branch merges** (`STAGING.md`) - on a database without these
    tables the export answers 503 rather than a shorter document, which is
    the rule working, not a bug.
- **The phase, the status override, used arms and the walk equation
  (Health Profile redesign, phase 3a, server side; the orthopaedic page that
  draws them is phase 3b).**
  - **The phase and an override of the status pill are history, not a
    cell.** The assigned therapist (assignment alone, like a goal) or an
    admin (`requireAdminScope("people")`, a `care_status.set` audit row with
    from and to) sets the current phase - one of the profile kind's four,
    `PHASES_BY_PROFILE_KIND` - or overrules the computed pill (Improving /
    Holding steady / Needs attention) with a reason of at least 10
    characters (`validateStatusOverride`), or clears the override. Each
    change is a row in the append-only `care_status_events` (kind `phase` |
    `status_override` | `override_cleared`, value, reason, profile kind,
    who, role, when); a shape CHECK and a trigger hold it for every caller.
    `careStatus.ts` shapes what is in force: the latest phase for this
    profile kind wins (a phase chosen under another kind is passed over),
    the latest override wins, a clear ends the one before it, and an
    override older than the latest review is `stale` so the screen asks the
    physiotherapist to look again. **An override never hides a safety signal
    that came after it:** a computed Needs attention for a red flag or a new
    fall whose time (`StatusResult.signalAt`, the latest of the two) is later
    than the override's `setAt` wins, `effectiveStatus()` says
    `overrideSuperseded`, and the clinician is told why on the pill; a
    signal or an override with no known time counts as newer (we could not
    tell is not "already seen"). A measure-based Needs attention (worse than
    the first or previous review) is exactly what an override is for, and
    stays overridable. `inferPhase()` is only the fallback when
    no phase is set. The reason reaches the patient and is scanned
    (`care_status_reason`). Read by the patient, the clinical-access
    therapist and an admin; on the realtime publication.
  - `/api/therapist/care-status/set` and `/api/admin/care-status/set` share
    `applyCareStatusChange()` (`src/lib/careStatusRoute.ts`): every body
    through `parseJsonBody`; the role, assignment and profile kind
    re-derived; 409 `no_condition_profile` with no profile on file, 503 when
    it or the current state cannot be read (never "no override"); the same
    phase or the same override again is 200 `unchanged` with no row; a clear
    with nothing in force is 409 `no_override`. `loadCareStatus()`
    (`outcomeServer.ts`) answers ok with the events, the phase and the
    override, or "unreadable".
  - **Used arms on the 30-second chair stand.** Per the CDC method a stand
    that needs the arms scores 0: `conditions.usedArms` (only on a measure
    with `usedArmsScoresZero`, today the chair stand alone) true means the
    value must be 0 and the stands done with the arms travel in `items` as
    `{ standsWithArms }` (`validateUsedArms`, `usedArmsEntry`); false means
    no items. The countdown's tick records it; nothing goes in a session
    note. The chair stand is a geriatric measure, reachable at the route
    since phase 6a made geriatric a condition type.
  - **The six-minute walk equation is the clinic's choice.**
    `site_settings.six_minute_walk_equation` (nullable text) is set on
    Settings -> How the clinic runs -> Clinical questions (`admin.md`). Null, an unknown key and
    the placeholder all mean "formula not chosen yet": the guide says so and
    shows no percentage of predicted; an unreadable setting says "we
    couldn't check". `predictedSixMinuteWalk()` takes the key with no
    default and `DEFAULT_SIX_MINUTE_WALK_EQUATION` is the placeholder, so
    nothing silently uses Enright and Sherrill, which stays selectable and
    is labelled "US adults".
  `src/lib/careStatus.test.ts`, `sixMinuteWalkEquation.test.ts`,
  `outcomeMeasures.test.ts`, `recordTest.test.ts`, `testTimers.test.ts`;
  `e2e/measurements.spec.ts` MS-006 to MS-008;
  `scripts/append-only-sql-checks.sql` for the trigger.
- **The orthopaedic Health Profile (Health Profile redesign, phase 3b).** For
  a patient whose specialty is `ortho` - and only then - the patient's page,
  the therapist's chart and the admin's condition detail share
  `OrthoProfileTop` (`src/components/profile/ortho/`): header (name,
  condition line, `ProfileStatusPill`, `PhaseBar`) -> `WhereThingsStand` ->
  `KeyNumbers` -> body map card -> `ProgressGraph` -> `MilestoneCards` ->
  `MeasuresTable`. Every page keeps what it had (condition record, reports,
  care plan history, notes, banners, gates) and places it around that.
  Neurological and paediatric pages have their own layouts (the next rules);
  neither **makes these reads** (same two-phase
  rule as `pain_assessments`).
  - **Every figure is computed in a tested module.** `orthoProfile.ts` (pain as
    a line, per-area first/now/change, the knee and strength picks, extension
    lag, status input, summary sentences), `orthoProfileView.ts` (one shaper
    for all three pages), `rangeGauge.ts` (dial and bar geometry),
    `jointLandmarks.ts` (how to measure each movement; the handbook table), `angleMeasure.ts` / `angleFraming.ts` / `angleView.ts` (the image-angle tool's maths, camera guide and picture geometry).
  - **Pain is not a measurement.** The Pain Map owns it; it is drawn as one
    more line by `painMapSeries()` (average of each area's latest score after
    each exam, 0-10, one decimal) and is the main measure for the status rule
    when an exam exists. Nothing is written to `outcome_measurements` for it.
    Falls and red flags are not collected for an orthopaedic profile, so the
    rule never gets them.
  - **Three reads, each its own call** (`loadOrthoReads`): measurements, goal
    and steps, phase and status history. A failed one degrades only its card
    ("We couldn't load ... They are not missing"); an unreadable measurement
    read keeps the Pain Map line and the body map; an unreadable status read
    shows the computed pill with a line saying the override could not be
    checked. Unreadable is never "none yet". The realtime tables gain
    `outcome_measurements`, `care_goals`, `care_milestones`,
    `care_status_events` for an orthopaedic page.
  - **Who may do what.** *Record a test*, *Goal and steps* and *Phase and
    status* render for the assigned therapist (the neurological exam
    button's rule: assignment; the measurement route adds its started-session
    check). On the admin's condition detail, *Record a test*, the phase and
    status controls and the milestone reopen need `scopeCanManage(scope,
    "people")`, matching the routes. A patient has none. A control the route
    would refuse is absent, not disabled.
  - **Record a test** offers the registry's orthopaedic tests: goniometry
    (movement chosen from `JOINT_MOVEMENTS`, active or passive, side; the
    handbook's landmarks under "How to measure"; the other side's latest
    reading and the last reading of the same line beside the entry; typing a
    knee-straightening reading shows the extension lag against its partner
    line), limb symmetry from three trials a side, the LEFS score sheet, and
    KOOS-12 (licensed and off by default since it moved to a paid licence).
    Licensed scales are listed and unselectable while off.
    The spine's modified Schober (centimetres) is **not** in the registry yet.
  - **An angle taken from an image is an estimate, and the image is never
    kept.** Goniometry's "Measure from an image" (`AngleTool.tsx`, maths in
    `angleMeasure.ts`) draws the joint angle from three taps on a screenshot of
    the video call, in the goniometer's own convention (straight knee 0, short
    of straight negative). The picture is drawn to a canvas in the browser and
    is never uploaded, stored or logged, and neither are the landmark
    positions: "Use this angle" hands back one whole-degree number, which the
    dialog files as `conditions.estimatedFromImage` over video. That mark is
    labelled everywhere a video estimate is shown (hollow dots on the graph,
    the measures table's First and Now, the PDF), a goniometer reading taken
    at the same review is kept in front of it, and the route refuses the mark
    on anything but a joint range over video. Photo error is about 5 to 10
    degrees and grows off side-on, so never word it as equal to a goniometer.
    Placing is not pointer-only: the photo is a tab stop, the arrow keys move
    a cross (Shift for bigger steps, with the magnifier), Enter or Space puts
    the next point there, and a placed point is moved with the arrow keys as
    before.
    The screen shows one step, one big number and at most one warning at a time.
  - **"Where things stand" is the physiotherapist's written text** when
    there is one (phase 4a, below); the sentences generated from the numbers
    are only a draft for the writing box and, with nothing written, a
    fallback labelled as worked out automatically. Either way it is wording,
    not a judgement - the status pill and the overrule are the judgement.
  - **The PDF export** prints the current phase and any active overrule with
    its reason and date under "Goal and progress"; the export refuses (503) if
    the status history cannot be read ("complete or refused").
  `src/lib/orthoProfile.test.ts`, `orthoProfileView.test.ts`,
  `rangeGauge.test.ts`, `jointLandmarks.test.ts`, `recordTest.test.ts`,
  `progressExport.test.ts`; `e2e/ortho-health-profile.spec.ts`; QA
  `THR-HP-005c` to `005f`, `PAT-HP-020`.
- **Parkinson's is a sub-profile of neurological care, and its server side
  is three layers (Health Profile redesign, phase 4a; the screens are the
  next rule, phase 4b).**
  - **The condition group opens the follow-ups; a hidden question is never
    unanswered.** The neurological set gains `neuro_subtype` (*Condition
    group*: Stroke or brain injury, Spinal cord injury, Parkinson's disease,
    Multiple sclerosis, Nerve injury or neuropathy, Other or not sure) and
    five follow-ups asked only when it reads Parkinson's:
    `neuro_pd_year_diagnosed` and `neuro_pd_freezing` (how often the feet
    feel stuck) required, `neuro_pd_medication_times`,
    `neuro_pd_falls_worry` and `neuro_pd_main_difficulty` optional, each
    with patient-plain `helpText` and a `shortLabel`, all `neuro_`-prefixed
    and flat. Visibility is `showWhen` on the question, decided by **one**
    pure function, `visibleQuestions()` (`conditionIntake.ts`, apostrophe
    and spacing normalised): the wizard (the follow-ups are the very next
    steps), triage, the summary panel, the required check, every "N of M"
    counter (`countedQuestions(questions, answers)` now takes the answers),
    the patient dashboard's total, the admin's direct-edit form and question
    bank (which notes "Asked only when ...") and the PDF all go through it.
    A follow-up the group has since closed keeps its stored answer (the flat
    blob never deletes) and is neither listed, counted nor required. The
    module-load assertion also refuses a `showWhen` naming a later or
    unknown question, or an answer the controller cannot give.
  - **Only the neurological `schema_version` moved (to 2), and nobody is
    nagged for it.** The group is **optional** and every follow-up hidden
    until it opens, so an existing record is exactly as complete under v2;
    and the "we've changed some of these questions" banner now needs a
    *required, visible* question unanswered as well as an older version
    (`intakeNeedsAnotherLook`). Both, because either alone leaves a door
    open: a required group would refuse every existing patient's next
    unrelated edit and raise the banner for all of them, and a banner on
    version alone fires at records that are complete. An admin who makes the
    group required gets the banner shown to the records missing it - an
    honest consequence. No template rows are seeded in `schema.sql`, so the
    question bank lists the new questions from the code.
  - **The diary is the patient's own account, append-only.**
    `patient_diary_entries` (one generic table: `freezing`, `fall`,
    `near_miss`, `active_minutes`; `details` validated key by key by
    `validateDiaryDetails()` in `src/lib/patientDiary.ts`; the free text in
    its own `note` column, scanned as `patient_diary_note` and recorded, never
    blocked - the booking-note posture). Which kinds a patient keeps follows
    the server-derived profile kind (`DIARY_KINDS_BY_PROFILE_KIND`: freezing
    for Parkinson's only; falls and near-misses wherever falls are the risk,
    geriatric included; active minutes for cardiopulmonary, reachable since
    phase 6a). `/api/patient/diary/add` takes the patient, author and role from
    the session (never the body), is rate limited (`patientDiary`), refuses
    a future time and one older than 92 days, and answers a double tap as
    `duplicate` (a unique index over the content). RLS: the patient reads
    and inserts their own, the clinical-access therapist and an admin read.
    **A physiotherapist confirms an entry once and never edits it**
    (`/api/therapist/diary/confirm`, the assignment alone, compare-and-set):
    the trigger permits exactly that stamp on a patient's own entry and sets
    its time itself. Everything shaped from it says **"Patient reported"**
    (`diaryProvenance`); weekly totals are clinic weeks, Monday start
    (`weeklyDiaryTotals`, `freezingWeeklySeries` - an empty week is "nothing
    written down", not "no freezing"; `fallsSince`). Reads are
    `loadDiaryEntries` / `loadDiaryEntry` (`patientDiaryServer.ts`, ok or
    unreadable). The registry's therapist-entered `freezing_episodes`
    measure is unchanged and separate.
  - **"Where things stand" is written, and kept as history.** A fourth
    `care_status_events` kind, `summary` (the text in `value`, up to 1,200
    characters, line breaks kept), set through the care-status routes with
    `{ action: "set_summary", text }` - the assigned therapist, or an admin
    with `requireAdminScope("people")` and a `care_status.set` audit row
    carrying from and to - scanned as `care_status_summary`, the same text
    again `unchanged`. `shapeCareStatus()` returns the latest summary
    whatever profile kind it was written under, `stale` once a review is
    newer. The card (`WhereThingsStand`, shaped by `whereThingsStand.ts`)
    shows the written text with its byline - the physiotherapist's name and
    the date ("Dr Farhan Sheikh, 12 Oct"), "The clinic" for an admin's text,
    "Your physiotherapist" when the name could not be read; the generated sentences are a **draft** the
    writing box starts from, and with nothing written a fallback labelled as
    worked out automatically - never presented as the physiotherapist's
    view. The PDF prints only a written summary. The box sits in the *Phase and
    status* panel of the orthopaedic and the neurological chart. The name is
    looked up with the admin client by the id on the event
    (`careStatusAuthor.ts`, the care plan cards' rule: a therapist's name is not
    readable through anyone's own session), never for the clinic's own text, and
    its failure only costs the name.
  - **Parkinson's tests compare like with like.** TUG, the 10-metre walk,
    five times sit-to-stand and the Mini-BESTest (and every measure marked
    `medicationStateRequired`) need ON/OFF and the last dose on the
    sub-profile at both measurement routes, and `pointsAreComparable()`
    (`outcomeSeries.ts`) joins only readings in the same **known** state. A
    line whose state was not recorded (readings from before the record
    became Parkinson's) has `joinPoints: false`: dots with no line, and no
    change claimed in the table.
  `src/lib/intakeVisibility.test.ts`, `patientDiary.test.ts`,
  `careStatus.test.ts`, `whereThingsStand.test.ts`, `medicationState.test.ts`;
  `e2e/parkinsons-profile.spec.ts`; `scripts/append-only-sql-checks.sql`.

- **The neurological and Parkinson's Health Profile (Health Profile
  redesign, phase 4b).** For `specialty === "neuro"` - and only then - the
  patient's page, the therapist's chart and the admin's condition detail render
  `NeuroProfileTop` (`src/components/profile/neuro/`), the orthopaedic
  skeleton with the neurological parts in its slots (`ProfileHeader`,
  `ProfileProgressSection`, `ProfileStatusControls`, `KeyNumbers` are shared
  with `OrthoProfileTop`): header (name, condition line from
  `neuro_diagnosis`, condition group, **Tested in ON time**, status pill, phase
  bar, "filled in with ...") -> *Where things stand* -> **four key numbers** ->
  the **condition picture** -> [Parkinson's: symptom profile, stage] -> the
  **diary** -> graph -> steps -> measures. `profileKindFor` decides plain
  neurological or Parkinson's; the page is the same with the Parkinson's parts
  switched on. A neurological page makes the progress reads
  (`loadNeuroReads`, each its own call: measurements, goal and steps, phase and
  status, the diary, the intake history, the licence switch) and a
  non-neurological one makes none of them; realtime gains
  `outcome_measurements`, `care_goals`, `care_milestones`,
  `care_status_events` and `patient_diary_entries`.
  - **Two stores, one graph, and each measure has one owner** (the registry's
    `neuroExam.ownsFor`, `measurementSource`). For a neurological record Berg,
    the 10-metre walk (as m/s) and Timed Up and Go are drawn **from the
    exams**, one point per exam, and a recorded copy is dropped; on the
    Parkinson's sub-profile the exam owns none of them (they are ON/OFF
    measurements) so no exam point is drawn for them. FAC, Fugl-Meyer, the
    Parkinson's tests and the rest come from `outcome_measurements`. The
    freezing line is **one point per clinic week**: the therapist's weekly
    count and the patient's diary weeks, the therapist's count winning for a
    week they share; the week in progress is never a point (it would read as an
    improvement before it is over), and a week nobody wrote in is no point
    (`neuroProfile.ts`). The stage (Hoehn and Yahr) is a card, not a graph tab.
  - **The four key numbers are always four** (`neuroKeyTiles`): independence,
    balance, walking speed, falls - or, for Parkinson's, Up-and-go (the ON
    line), freezing per week, walking speed, falls. Independence is the
    **Barthel Index only when its licence is on and it has a reading**
    (an unreadable licence switch does not hide a Barthel line already on the
    record), otherwise the intake's 0-10 answer over time. A tile with no
    reading says "Not yet"; one whose source could not be read says
    "Unavailable" - never the same words.
  - **A fall moves the pill only when a person stands behind it** (owner's
    decision). The status rule's `newFall` is a fall entry a physiotherapist
    **confirmed** (or a clinician recorded) after the last review (a recorded
    measurement or an exam - never a diary week); a patient's unconfirmed
    report is shown as *patient reported* and changes nothing. The main measure
    is the first of the kind's preference list that can be compared, and a
    Parkinson's line is only ever a single ON or OFF line whose state was
    recorded. An unreadable diary says so under the pill and does not pretend a
    fall check was made.
  - **The condition picture is the examination.** `NeuroPicture` holds the
    existing `NeuroExamPanel` (the dialog, the Done gate's exam, the change
    since the exam before) with a **First exam / Latest** switch (the panel's
    `snapshot`, mirroring the Pain Map's), beside the affected-side figure
    (drawn only from the intake's `neuro_affected_side`; "Not sure" is not drawn
    as "nothing affected"), the **walking ladder** (FAC 0-5, therapist-entered) and
    the **walking-speed zones** (under 0.4, 0.4-0.8, 0.8 and over m/s, the
    exam's own bands). The quick-look column is sticky only from `lg`.
  - **Parkinson's extras draw only what exists.** The symptom profile is the
    registry's `pd_symptom_rating` (the clinic's own six-part 0-4 rating,
    labelled as such - not the MDS-UPDRS) and appears only when one has been
    recorded; the stage only when recorded; "Tested in ON time" only when every
    ON/OFF reading was ON, with the hours after the dose when it was recorded.
    A line whose medication state was not recorded draws as unjoined dots with
    **State not recorded** (graph heading and tab), and its tile and graph claim
    no move.
  - **The diary screens.** The patient's page has **Log feet getting stuck, a
    fall or a near miss** (`DiaryLogDialog`: only the kinds `diaryKindsFor` gives
    the profile kind, checked with the route's own `validateDiaryEntry` first,
    real radios, 44px targets, every refusal worded for the patient -
    `progressErrorMessage(..., "diary")`; 503 is "nothing was saved", 429 "wait",
    never "not allowed"). The assigned therapist's chart has **Confirm** on each
    entry waiting for them (`entriesAwaitingConfirmation`); an **admin reads the
    diary and nothing more** - neither control is mounted, there is no admin
    write or confirm door. The Parkinson's card draws twelve clinic weeks of
    freezing (a blank week is "nothing written down", an open dot is the
    patient's own account, a filled one a confirmed week) and the triggers.
  - **The PDF export carries the diary as counts** (`diaryExport.ts`: falls,
    near-misses and freezing episodes, split into patient reported and
    confirmed, and the weeks with a freezing entry - never a note) for a record
    whose profile kind keeps a diary, under "complete or refused": an unreadable
    diary refuses the export (503), and the JSON export gains
    `patient_diary_entries`.
  - **Who may do what** is the orthopaedic rule: *Record a test* (neuro-aware:
    FAC, Fugl-Meyer and, for Parkinson's, the ON/OFF measures - never what the
    exam owns), *Goal and steps* and *Phase and status* (with the summary box)
    for the assigned therapist; on the admin's detail the test, phase and status
    and milestone reopen need `scopeCanManage(scope, "people")`. The "Record a
    neurological examination" button, the exam dialog and the Done gate are
    unchanged. The neurological summary card has a designed Parkinson's block
    (condition group chip, year diagnosed, usual medicine times, how often the
    feet feel stuck, worry about falling, the hardest thing), shown only while the
    group still reads Parkinson's.
  `src/lib/neuroProfile.test.ts`, `neuroProfileView.test.ts`,
  `patientDiaryForm.test.ts`, `diaryExport.test.ts`; `e2e/neuro-health-profile.spec.ts`;
  QA `THR-HP-005i`, `THR-HP-005j`, `PAT-HP-022`.
- **The paediatric examination is a milestone chart, and "not assessed" is
  never "not yet" (Health Profile redesign, phase 5a: the server side; the
  screens are phase 5b, the next rule).** `peds_assessments` - one append-only row per
  examination (trigger, like `neuro_assessments`), `findings` jsonb in the
  shape `validatePedsFindings()` (`src/lib/pedsExam.ts`) accepts,
  `schema_version` = `PEDS_EXAM_VERSION`. Eight rules:
  1. **Six WHO milestones, one table of windows.** The windows (1st to 99th
     percentile) and the "counts as reached when" definitions live once, in
     `WHO_MOTOR_MILESTONES` (`outcomeMeasures.ts`); `pedsExam.ts` refuses to
     load if its keys drift from it. Each milestone is `not_yet` /
     `emerging` / `achieved`; emerging and achieved need **who saw it**
     (`seen` - in a session or on a parent's video - or `reported`, the
     handbook's "parent reports"), achieved needs the **date first seen**
     (never after the clinic's today, never before the date of birth), and
     not yet has no date. A milestone nobody looked at is **absent**; "not
     yet" means looked for and not there. GMFCS (Level I-V, for a child with
     cerebral palsy) classifies and is never better or worse; the orthoses
     and equipment note and the note are free text.
  2. **One owner per measure.** The exam owns the WHO milestones and GMFCS
     (the registry's `who_motor_milestone` and `gmfcs` are `source:
     "peds_exam"`, so the measurement route refuses them). **Standing time
     and independent steps stay in `outcome_measurements`**, where their
     three-try best-kept rule, the Record a test timer and the starter
     milestones that link to them already live; the exam refuses them by
     name and points at Record a test. Two tables for one line is a change
     that is only a change of table.
  3. **Change is only between findings recorded both times**
     (`comparePedsExams()`): along not yet -> emerging -> achieved is better,
     back is worse, a parent's report now seen in a session is "changed".
  4. **Corrected age is derived, never stored** (`pedsAge.ts`): the date of
     birth is the patient record's own `profiles.date_of_birth` (the
     patient is the child; the intake does not ask again), weeks at birth is
     the paediatric intake's optional `peds_weeks_at_birth` (22-44, the
     set's `schema_version` 2, at the end of the set, so nobody is nagged -
     `intakeNeedsAnotherLook` needs a required question). Corrected only
     below 37 weeks and under 24 months chronological; no weeks is
     chronological age, said so; no date of birth is "not on file"; one that
     makes the patient an adult is implausible and never charted. "Today" is
     the clinic's day (`pedsTodayIso`).
  5. **Where a milestone sits is derived** (`pedsMilestoneWindows.ts`): an
     achieved one by the corrected age on the day first seen (within, or
     later than most; earlier than most is still within), one not there by
     the age today (before, within or past its window). The parent's words
     are gentle and never diagnostic ("Came a little later than most
     children"); **the referral prompt - not walking alone by 18 months
     corrected - is for clinicians only** (`referral` is null in the
     patient's voice and never printed in the family's PDF). Every window
     and line is marked *to be verified by a senior physiotherapist*.
  6. **Same gate and posture as the neurological exam.** Assigned, active,
     with a started or delivered session on the debug clock
     (`/api/therapist/peds-assessments/submit` mirrors
     `peds_assessments_insert_assigned_therapist`; the note and equipment
     note are scanned, `peds_assessment_note`); an admin through
     `/api/admin/peds-assessments/submit` (`requireAdminScope("people")`,
     `peds_assessment.create`). Both share `pedsExamRoute.ts`, 400
     `not_paediatric` for a patient not recorded as paediatric (503 when
     that cannot be read), validate against the child's date of birth, and
     503 on a database without the table. Reads follow the clinical-access
     rule plus the family's own and the admin's.
  7. **Done requires it** (phase 5b). A paediatric Done needs this exam like
     the other two: the 409 `peds_exam_required`, the `sessionExamWindowStartMs`
     window and the complete-session read. `SessionPedsExamStep` ("Record the
     paediatric exam", in the note dialog) is mounted as the `"peds_exam"` arm
     of `SessionExamStep` and `PEDS_EXAM_REQUIRED_FOR_DONE` is true in that
     same change; a unit test fails if it is on without that arm. A failed read
     of the exams, or of the condition type, says so and is never "recorded",
     and the record button stays pressable - nobody faces a gate with nothing to
     press.
  8. **What the screens get** (5b): `loadPedsReads()` / `loadPedsExams()`
     (`pedsProfileServer.ts`, each ok or unreadable - an unreadable exam
     read is never "nothing recorded"; the date of birth is read with the
     admin client and never leaves the server, only the ages do) and
     `shapePedsExamView()` (`pedsProfileView.ts`): the header's provenance
     from the caregiver pre-step (*Told by Priya Sharma, her mother*,
     "their" when the child's gender is not on file; a relationship it does
     not know stays in the caregiver's words) - while **"Where things
     stand" keeps the physiotherapist's byline**; the latest and first
     exams with a chart for each, the tally and the change. **No paediatric
     diary** (`DIARY_KINDS_BY_PROFILE_KIND.pediatrics` stays empty). The PDF
     export prints the latest exam with the age line and the age each
     milestone came at, complete or refused; the JSON export carries every
     row.
  `src/lib/pedsExam.test.ts`, `pedsAge.test.ts`, `pedsMilestoneWindows.test.ts`,
  `pedsProfileView.test.ts`, `sessionCompletion.test.ts`;
  `e2e/peds-exam.spec.ts`; `scripts/append-only-sql-checks.sql`; QA
  `THR-HP-005k`, `PAT-HP-023`.
- **The paediatric Health Profile is the milestone-window chart (Health
  Profile redesign, phase 5b).** One layout in three places (`PedsProfileTop`;
  see dashboards.md). Rules:
  1. **Every figure is computed in a tested module**: `pedsChartGeometry.ts`
     (axis, bars, markers, the text for every row and the legend),
     `pedsProfile.ts` (the milestones-achieved line, the four tiles, the
     status input, the generated "where things stand", equipment chips),
     `pedsProfileView.ts` `shapePedsView()` (all of it for any reader),
     `pedsExamForm.ts` (the dialog's state, what it posts, every refusal
     worded). The milestones-achieved line is the registry's
     `peds_milestones_achieved` (`source: "peds_exam"`, so Record a test and the
     measurement route refuse it): the count of the six achieved as at each
     exam, a skill staying counted when a later exam did not look at it. GMFCS
     and the six WHO milestones are never in Record a test; standing time and
     independent steps always are.
  2. **Marker encodings** are never colour alone: a **dot** is a skill that came
     (solid = seen by the physiotherapist, hollow = told by parents, **dashed
     ring** = the date is approximate); a **diamond** is a skill not there,
     placed at the child's age today (half-filled = emerging); nothing for one
     nobody checked ("not checked yet" is a gap). Each row is a real button
     named by a full sentence; "Show as a table" is the text alternative. Phones
     stack the name above a full-width track; a name column from `sm`.
  3. **A rough date** (`approximate: true`, in the findings jsonb; no schema
     change, `schema_version` unchanged - old rows are valid): only a parent's
     report with a date; a seen date is exact. Said "about" in the chart, the
     table, `describePedsExamForText` and so the PDF. It is not a change
     between exams.
  4. **An implausible date of birth is not charted** (age 19 or more, or in the
     future): the clinician gets a "Check the date of birth" card, the family a
     neutral "We're checking your child's date of birth". The gap: **there is
     no screen where a therapist or an admin edits a date of birth** - only the
     patient's Profile, as a reviewed change request. Add one deliberately
     before relying on this card.
  5. **Walking alone never assessed** past 18 months corrected is, to a
     clinician only, "Walking alone not assessed yet" (`walkingNotAssessed`); the
     doctor's-review prompt still needs a finding that the child is not walking.
  6. **The parent's voice**: the shared progress components take `subject`
     (`"self" | "child"`, `ProfileSubject` in `childVoice.ts`; it replaced a
     boolean `child` in phase 6a) and speak "your child's ..." through
     `subjectWords(subject, voice)`, which rewrites patient-voice text only.
     A new patient-voice sentence there is covered by its rules (a unit test
     walks the status reasons).
  7. **Realtime**: the paediatric pages refresh on `peds_assessments`
     (appended to the publication at the end of `schema.sql`),
     `appointments` (the sessions tile) and the progress tables.
  `src/lib/pedsChartGeometry.test.ts`, `pedsProfile.test.ts`,
  `pedsExamForm.test.ts`, `childVoice.test.ts`; `e2e/peds-exam.spec.ts`
  PE-005 to PE-008; QA `THR-HP-005l`, `PAT-HP-024`.
- **Strength and balance care and Heart and lung rehabilitation are
  condition types of their own (Health Profile redesign, phase 6a: the
  server side and the data; phase 6b draws the screens).** `geriatric` and
  `cardiopulmonary` join `ConditionSpecialty` and `CONDITION_SPECIALTIES`
  (sky `fa-person-cane` and rose `fa-lungs`, the same icon and colour as
  the therapist specialisations of those names). Parkinson's stays inside
  neuro. Eight rules:
  1. **The words.** The clinician's `label` is **Geriatric** /
     **Cardiopulmonary**; the patient's `patientLabel` is exactly **Strength
     and balance care** / **Heart and lung rehabilitation**
     (`PROFILE_KIND_LABELS` agrees). A patient never reads "geriatric",
     "elderly" or "cardiopulmonary".
  2. **Two intake sets, seven counted questions each**, `schema_version` 1,
     every key prefixed (`geri_*`, `cardio_*`), each question with a
     patient-plain `helpText` and a `shortLabel`. Geriatric
     (`intakeGeriatric.ts`): main concern; the three **STEADI screening
     questions**, required - falls in the last 12 months (*No falls / One
     fall, without an injury / One fall, with an injury / Two or more
     falls*), unsteady standing or walking, worried about falling; walking
     aid; **which of the Katz six they need help with** (`multi_select`,
     "None - I manage all of these on my own" exclusive); goal. An
     **optional carer pre-step** (`geri_carer_name`,
     `geri_carer_relationship`) is the paediatric caregiver pattern, but
     optional and excluded from the count. Cardiopulmonary
     (`intakeCardio.ts`): condition (open-heart surgery, heart attack,
     stent, heart failure, COPD, another lung condition, other) and when;
     beta-blocker (*Yes / No / Not sure*); breathlessness today as the
     **mMRC grade 0-4 in plain words** (the option index is the grade);
     home oxygen; the doctor's oxygen stop limit (a select, *No limit given,
     or not sure* or 85-94%, so the answer is always a number); goal.
     Three follow-ups ask only when they apply (`showWhen`, the Parkinson's
     precedent): the surgeon's breastbone precautions and their end date
     **only after open-heart surgery** (a COPD patient is never asked about
     a breastbone), the oxygen prescription only with home oxygen. No
     template rows are seeded; the question bank lists them from the code.
  3. **Triage suggests them, never picks them.**
     `suggestSpecialtyFromTriage(answers, { offered })` (presenting problem
     *Falls, unsteadiness or getting weaker with age* and *A heart or lung
     condition, or after heart surgery or a heart attack*) suggests
     Cardiopulmonary for a heart or lung referral (adults; before any sign),
     neuro for a stroke or long-term neurological referral, Geriatric for a
     falls referral with at most the balance sign, or **65 or older whose
     only sign is balance or walking**, then neuro for any other sign. Never
     for a child. **It only suggests what the dialog offers** (the enabled
     types plus the profile's own): a rule whose type is switched off is
     passed over and the reason says so ("Geriatric would fit, but it is
     switched off in Settings") - which also stopped a switched-off
     neurological type being pre-selected. Still arrives pre-selected and is
     never auto-accepted. `triageSuggestion.test.ts`.
  4. **No exam before Done** (owner's decision): `requiredSessionExam`
     answers null for both, so Done needs the session note alone. Both have
     no exam layer; `SpecialtyExamPanel` renders nothing for them (no
     "still being built" notice for a chart that is not coming).
  5. **The fall-risk level is STEADI's, with the rule that decided it**
     (`geriatricRisk.ts`, over `steadiFallRisk`). Two or more falls, or one
     with an injury, in 12 months is **high whatever the tests show**, until
     those falls are a year old; "Tests in the safer range: n of 4" is a
     separate line, never folded into the level (the handbook's fix for the
     mockup). Without that history a fully negative screen is low, and
     otherwise the four tests (TUG at 12 s, the chair stand against the CDC
     age-and-sex norm - 0 when the arms were used, unjudged with no age or
     sex - the heel-to-toe stage, walking speed under 0.8 m/s) decide low or
     moderate; with no test it is "not known yet", never low. **Falls come
     from two places and are never counted twice**: the intake's answer,
     dated when that answer was **first** given (`answerFirstGivenAt` - a
     re-save of the same answer does not move it; an unreadable history
     dates it today, the conservative way) and counting for a year after;
     and diary falls **after** that answer that a physiotherapist confirmed
     or a clinician entered. A patient's unconfirmed report is shown as
     patient reported and decides nothing. Katz is the physiotherapist's
     score sheet when there is one, else six less the intake's ticks;
     standing blood pressure is re-derived from the three stored readings
     (positive at 20 top or 10 bottom: "for the patient's doctor").
  6. **The heart and lung safety rules** (`cardioSafety.ts`). The oxygen stop
     limit is **the patient's own**: the doctor's figure, else the default
     for the condition - **88% for a lung condition, 90% (or a 4-point fall
     from the resting reading) for a heart one and for no answer** - always
     labelled as a default. Before exercise, resting heart rate over 120,
     blood pressure over 180/100 or resting oxygen below the limit is "do not
     exercise today, tell the doctor" (patient: *Please don't exercise today.
     Rest, and tell your physiotherapist and your doctor about this
     reading.*; clinician: *Do not exercise or test today. Contact the
     patient's doctor.*); a reading not taken is "not checked", never clear.
     **Each blood pressure number is judged on its own:** a top number over
     180 or a bottom number over 100 is a stop even when the other was never
     taken (the missing one is still listed as not checked, and a stored top
     number with no bottom is judged the same way). A half-entered pair
     cannot be saved as a reading, so the Safety check and the walk's
     vitals say "not saved: needs both numbers" rather than toasting saved
     (`walkMeasurements.unsavedBloodPressure`).
     Karvonen only for a patient recorded as **not** on a beta-blocker with
     an exercise-test maximum (never 220 minus age); "Yes", "Not sure" and
     no answer are the talk test. The surgeon's precautions are active
     through their end date in the clinic's zone (`parseClinicDate` reads
     ISO, "20 Sep 2026" and day-first "20/09/2026"; anything else is "end
     date unknown", never passed). The six-minute walk's % of predicted uses
     the clinic's equation setting: "formula not chosen yet", "we couldn't
     check", or - height and weight not being on the record yet - "needs the
     patient's height, weight".
  7. **New free measures, no licensed ones switched on.** The registry gains
     `blood_pressure` (rest / after exercise; both numbers in `items`, the
     top one the value), `resting_spo2` (against the patient's limit) and
     `talk_test` (0 too easy, 1 just right, 2 too hard; a classification).
     Borg (both), CAT and Barthel stay licensed and off. Diary:
     `DIARY_KINDS_BY_PROFILE_KIND` gives geriatric falls and near-misses and
     cardiopulmonary active minutes; `activeMinutesWeeklySeries` totals
     clinic weeks against the WHO's 150 (light minutes apart; the week in
     progress marked, never a fall).
  8. **What 6b draws** (`geriatricProfile.ts` `shapeGeriatricView`,
     `cardioProfile.ts` `shapeCardioView`, over `progressProfileBase.ts`;
     reads by `loadGeriatricReads` / `loadCardioReads`, each its own call,
     ok or unreadable). Status: a confirmed fall since the last review is
     *Needs attention* (the neurological rule); a pre-exercise red flag from
     the **latest review's** vitals is the pill's red flag; the main measure
     is walking speed then TUG, chair stand, balance (geriatric) or the
     six-minute walk then the sit-to-stand, mMRC, breathlessness
     (cardiopulmonary). Both speak to the patient (`subject: "self"`); a
     named carer is a header line ("Ramesh, your son, helps at home"), not a
     voice. **Goals and milestones stay therapist-only.** The PDF export adds
     "Fall risk and daily living" or "Safety limits and vitals" and the carer
     line, under complete or refused (phase 6b adds the home safety check, and
     height and weight and the highest heart rate when present). The catalogue's condition-type tag
     (`treatment_categories.specialty`) takes both too. Every threshold is
     **to be verified by a senior physiotherapist against its source.**
  9. **Phase 6b draws the two pages** (`GeriatricProfileTop`,
     `CardioProfileTop`, shared by the patient, the therapist and the admin;
     `ProfileHeader`'s `carerLine` and `safetyRow`). Geriatric: the dial
     (`FallRiskDial`) names the STEADI level AND the rule that decided it,
     with "Tests in the safer range: n of 4" as its own line; four test cards
     (`steadiCards.ts`: In the safer range / Close / Not yet / Not done yet /
     Recorded, not judged - "Close" is a margin this module chose, to be
     verified); daily living (Katz); the home safety check; the standing blood
     pressure, whose positive result says "tell the patient's doctor" (whether
     the doctor was told is NOT recorded: the registry has nowhere for it
     without a schema change); the falls diary; the graph of the Up and Go,
     chair stand (its risk line is the person's age-and-sex norm,
     `riskOverrides`) and walking speed. Cardiopulmonary: the safety-limits
     chip row in the header (the patient's own oxygen limit labelled default or
     set by the doctor, the beta-blocker note, the precautions and their end
     date), the six-minute-walk track, the oxygen bar with the patient's own
     limit, the talk test, the vitals strip (rest and after), the mMRC grade,
     the weekly active minutes against 150 (the diary dialog takes active
     minutes), a gentle red "Stop and tell your physiotherapist" box that
     names the patient's own limit, the precautions end date beside the plan's
     steps, and the graph of the walk, breathlessness and resting heart rate.
     The physiotherapist's controls (Record a test, the guided falls check,
     the guided walk, the pre-session safety check, height or weight, highest
     heart rate) are absent, not disabled, for anyone else; an admin with
     People scope can record and set the status; the diary is confirmed by the
     assigned therapist only. **Free measures added:** `height_cm`,
     `weight_kg` (latest wins), `max_hr_bpm` (variant *from an exercise test*
     or *estimated*, never 220 minus age) and `home_safety_check` (one 1 or 0
     per item in `items`, the value how many are done, a re-check is a new
     row; `checklist` on the registry draws ticks). The predicted walk shows a
     percentage only when sex, age, height, weight AND the admin-chosen
     formula exist; otherwise a line names exactly what is missing
     (`predictionNeedsList`), and an unreadable read is "we couldn't check",
     never "needs". A heart-rate range (40-60% of reserve, to be verified) is
     offered only off a beta-blocker with a recorded maximum; everyone else is
     talk-test paced and never shown a target. **The pre-exercise refusal is
     enforced on the screen, not at a route** (outside a guided video
     assessment - inside one, phase 7a enforces it at the route): the guided six-minute walk
     cannot start while `preExerciseCheck` says stop (the clinician wording),
     and the route still stores a flagged reading as a fact. The walk saves its
     before and after vitals and the talk test as readings through the
     existing route (`walkMeasurements.ts`); the heart rate straight after a
     walk has no measure and is not stored. Every sign-off item stays "to be
     verified by a senior physiotherapist". Tests: `phase6bProfile.test.ts`,
     `steadiCards.test.ts`, `cardioPicture.test.ts`;
     `e2e/geriatric-cardio-profile.spec.ts` (written, not run); QA
     `THR-HP-005n`, `THR-HP-005o`, `PAT-HP-026`.
  `src/lib/triageSuggestion.test.ts`, `intakeGeriatricCardio.test.ts`,
  `geriatricRisk.test.ts`, `cardioSafety.test.ts`,
  `geriatricCardioProfile.test.ts`, `sessionCompletion.test.ts`;
  `e2e/geriatric-cardio-intake.spec.ts`; QA `THR-HP-005m`, `PAT-HP-025`,
  `ADM-SET-020a`.
- **The guided video assessment is live, therapist-led, and gated by the
  server (Health Profile redesign, phase 7a: the server side; phase 7b: the
  therapist's session cockpit and the patient's companion screen).** The
  owner's decisions:
  every measurement in a video session happens LIVE, guided by the
  physiotherapist, and nothing relies on the patient measuring alone; the
  video stays on Google Meet (the app embeds none); the therapist works from a
  second-screen cockpit, one step at a time, with exactly three actions -
  Stop test, Skip, Save and next; the patient's companion is display-only.
  Twelve rules:
  1. **One ordered protocol per profile kind, checked at load.**
     `src/lib/sessionProtocols.ts`: `ortho_knee` (the approved cockpit's
     Safety, Pain, Everyday tasks, Knee bend, Straightening the knee, Sit to
     stand for 30 seconds, Walking speed, Summary, Home exercises),
     **one orthopaedic protocol per area since version 5** - `ortho_neck`,
     `ortho_back`, `ortho_arm`, `ortho_hip`, `ortho_ankle` - and
     `ortho_general` for anywhere else. **The area that hurts chooses it**
     (`protocolForPatient`, `loadPatientAreaHints`): the latest Pain Map
     exam's region, else the worst intake area, else the intake's own words
     (`pain_location`), else the booking's concern; nothing to go on is the
     general check, **never the knee's** (a neck was run on the knee protocol:
     "how bad is the pain in your knee", then twenty leg questions). The
     start panel lists the patient's own first; Change offers the rest. Each
     area asks only what belongs to it: the leg questionnaire (LEFS) only for
     knee, hip and ankle; the licensed area scales (NDI, Oswestry, QuickDASH, KOOS-12)
     cannot sit in a protocol, so neck, back and arm have no questionnaire
     step and are recorded from the Health Profile when switched on. The pain
     step names the area and opens on its region (`protocolFallbackRegion`);
     the patient's Get-ready list is the area's own (`prepListFor`). A score
     sheet names every item (`itemLabels`), never "Item 3"; one without names
     on file says "Question 3 of 14". Then
     `neuro`, `neuro_parkinsons`, `pediatrics`, `geriatric`,
     `cardiopulmonary`. Each step has a title, a tab label, a script of at most
     two short sentences, one patient line, a picture from a fixed set, a
     set-up checklist, a tool, the measures it may record (a variant list where
     it matters - the knee bend saves knee flexion, never a shoulder) or the
     layer that records it instead (Pain Map, neurological or paediatric exam),
     helper, exertion and skippable flags. The module throws at load on a
     duplicate id, a measure the registry does not hold, one not used on the
     kind or owned by another layer there, a licensed scale, an
     **in-person-only (`videoUse: "no"`) measure in a video protocol**, a
     helper measure on a step not marked as needing one (or a helper step with
     no helper item to tick), an exertion measure on a step not marked
     exertion, a first step that is not the red-flag check, a protocol that
     does not end with the summary and then exactly one Home exercises step
     (version 4 - see "Home exercises" below), an optional set-up item that is
     not that step's helper, a helper item marked as a tip, a safety step with
     no room check to tick, a heart and lung
     exertion step before the resting check, or
     a clinic word ("triage", "case", "patient", "geriatric"...) in what the
     patient sees, or **a tab label that is not the start of its step's
     title** (one name per step: *Sit to stand* / *Sit to stand for 30
     seconds*). **Version 3** (`SESSION_PROTOCOLS_VERSION`): the safety step's
     script is built from its own count (`safetyScript`: *I'll ask five quick
     safety questions. Just answer yes or no.*) and the questions are read
     from the list; set-up that belongs to one test lives in that test's step
     (the sturdy chair in the chair stand, the camera in the angle steps, the
     heart and lung devices in the resting check); a run on version 2 is
     `protocol_changed` and can be ended (`checkRunAbandon`). **Version 4**
     (simplification phase 3, signed off by the clinic's physiotherapist):
     **only safety is ticked** - the room check on the safety step, the helper,
     the chair against a wall (or with arms) on a stand test, the support
     beside a balance test, the rest before a heart and lung test, the
     oximeter on during exertion; every other set-up item is a **tip**
     (`SetupItem.tip`: one *Tip:* line on the card, never a checkbox, never
     required by `requiredSetupItems` or `validateSetupDetails`), and the two
     ceremony items (*Asked before any exercise today*, *The results look
     right*) are gone, so the pain step and the summary have no set-up at all.
     A step still confirms its set-up (an empty list when nothing is ticked)
     before a save, so the server's order of checks is unchanged. **Home
     exercises come after the summary**, as the last step: the step opens on a
     choice, **Teach home exercises now** or **Later** (a skip without a
     reason), and saving or skipping it ends the run; the summary ends it
     itself when nothing after it is open (a safety yes). The six-minute walk is in person only, so the heart and lung
     protocol uses the one-minute sit-to-stand (the handbook's video stand-in);
     the chair stand and the 10-metre walk were opened to the orthopaedic
     profile for the knee protocol. **Every step, script, red-flag question and
     set-up item is marked "to be verified by a senior physiotherapist".**
  2. **The gates are the server's, not the screen's.** The measurement route
     takes `runId` and `stepId`; with them it re-derives the step from the
     run's protocol and refuses (409 with a code, `assessmentRun.ts`
     `checkRunSave`) unless: the run is this therapist's, this patient's, in
     progress and on the protocol version it started on; every red-flag
     question was answered before step 2 and none was answered yes (a flag
     leaves only the summary open); the step's whole set-up was confirmed in
     this run, with its helper where the step needs one (and the reading's
     `helperPresent` agrees); the measure and variant are the step's; the
     reading was taken over video; a vital sign says it was read off the
     patient's own device; and, on the heart and lung protocol, **the
     pre-exercise check is clear before any exertion** - worked out on the
     server by `preExerciseCheck` from the resting heart rate, blood pressure
     and oxygen **saved in this run's resting step** and the patient's own
     oxygen limit, never from what the cockpit says ("not recorded" is
     `cardio_check_not_recorded`, a red flag `cardio_red_flag`). The same gate
     refuses that exertion step's set-up and its *go* on the patient's screen,
     and it is checked **before** the step's set-up and helper: under a stop
     the set-up can never be ticked, so a save sent anyway is told why
     (`cardio_red_flag`), not "tick the set-up checklist".
     This moves the 6b pre-exercise refusal, which was UI only, to the route
     for any reading inside a run; a reading outside a run keeps today's
     behaviour.
  3. **Stop test throws the reading away.** It writes one `stopped` event and
     nothing else; a stopped step is never a result.
  4. **Three tables** (`schema.sql`, phase 7a): `assessment_runs` (one in
     progress per patient by a partial unique index; ended once - the trigger
     sets the end time - and never deleted), `assessment_run_events` (kinds
     `setup_confirmed`, `safety_confirmed`, `saved`, `skipped`, `stopped`,
     `step_opened`; append-only by trigger and written only into a run in
     progress, because a save is allowed by these rows; `details` validated in
     `assessmentRun.ts`, structured answers only; one link per measurement) and
     `assessment_live_display` (one row per run). Runs and events are read by
     the clinical-access therapist and an admin; **the patient reads only the
     live display**. Nobody writes any of them from a browser session.
  5. **The companion shows patient-safe text only, chosen by the server.**
     `/api/therapist/assessment-runs/display` takes a step, a phase (`ready`,
     `go`, `done`, `rest`, `paused`) and whether the clock starts - never text.
     The words are the step's own title and patient line, the fixed phase
     lines, the step counter and a clock label (`buildLiveDisplay`);
     `validateLiveDisplay` re-checks the stored jsonb against that whitelist on
     the way in and out, and the table's CHECK refuses any other key. No
     result, score, number other than the clock and the counter, or note can
     reach the patient's screen. The clock is a start time and a length; the
     screen counts.
  5b. **A step saves fast, because the therapist is on a live call.** Each
     step used to take about ten seconds: `requireOpenRun` made some seven
     database round trips one after another, and the cockpit then called
     `router.refresh()`, re-rendering the whole patient page on the server.
     The gate now asks its independent questions side by side (sign-in with
     the run; assignment with the started session -- the session answer is
     used only once the assignment has passed), and a save, skip or stop
     updates the cockpit from its own result with no page refresh. The page
     is redrawn when the note is saved after the wrap-up.
  6. **Routes.** `/api/therapist/assessment-runs/start` (the protocol from the
     server-derived profile kind; `protocolKey` only chooses among that kind's;
     a linked session must be this therapist's video session; a second start
     is 409 `run_in_progress` with the open run; its `runId` goes to any assigned physiotherapist, and the start screen offers "End the open assessment" for another's left open), `/event`, `/display`, `/end`
     (completed, or abandoned with a fixed reason). All take the
     assigned-therapist and started-session gate on the debug clock - except
     **abandoning**, which only asks for the run's owner or a therapist now
     assigned and skips the protocol-version and started-session checks
     (`checkRunAbandon`), so a run left open across a protocol change or a
     cancelled session can always be ended. A red-flag answer of yes **stands
     until the run ends**: a second answer is 409 `red_flag_locked`. A reading
     attached to a step after the fact (`saved` with a `measurementId`) passes
     the same conditions as a save inside the run (`checkSavedRetry`). Every body
     through `parseJsonBody`, rate limited (`assessmentRun`,
     `assessmentDisplay`). **No admin door**: the admin measurement route
     refuses a `runId` (`run_is_therapist_only`). Reads: `loadRun`,
     `loadActiveRun`, `loadRunMeasurements`, `loadLiveDisplay` (the patient's
     own client) in `assessmentRunServer.ts`, each ok or unreadable.
  7. **The run leaves a draft, never a summary.** `assessmentSummaryDraft()`
     writes two to four plain sentences from what was SAVED in the run, naming
     a skipped or stopped step honestly and a red flag or early end; the end
     route returns it in the patient's voice for the writing box, and it is
     saved, if at all, through the care-status `set_summary` action as the
     physiotherapist's own text.
  8. **Vitals read on video are labelled.** `conditions.readFrom`
     (`clinic_device` in person, `patient_device_on_video` over video; vitals
     measures only, `VITALS_MEASURE_KEYS`) is required inside a run and drawn
     as "Read off the patient's own device on video" by `readFromLabel()` on
     the measures table and in the PDF.
  9. **The cockpit has three actions, always the same, always on screen.**
     `/therapist/dashboard/assessment/[patientId]` (guarded like the chart:
     the assigned therapist, anyone else a 404; the started-session half is
     the routes', on the debug clock) is the physiotherapist's second screen
     next to Google Meet: steps across the top as 44px-plus buttons (a tick
     once saved, a step the order keeps shut is disabled and says why), the
     current step as **one** card - the title with *Step n of N* beside it, *Say
     to the patient* in large type, the step's safety ticks as real checkboxes that
     must **all** be ticked (*Room ready* on the safety step, *Safety first*
     after it) and one *Tip:* line for the rest, then the step's tool - and at the bottom, sticky on
     every width, exactly **Stop test** (an emergency stop: the first tap stops
     the clock and puts Rest on the patient's screen at once, then asks for an
     optional reason; it throws this step's reading away and
     writes a `stopped` event only), **Skip** (only where the step is
     skippable, with an optional fixed reason from `SKIP_REASONS`) and one big
     **Save and next**, disabled until the set-up (the helper named on its own),
     the safety answers and a result are all in, with the line underneath
     saying which is missing (`saveReadiness`, `cockpit.ts`). **Beside Meet
     (640-800px) the card stays short:** one **safety strip** sits under the
     step bar at every width (`SafetyStrip`, T3: where the run stands on
     safety, this step's "someone beside them" rule, *Stop at once if*, the
     resting check's *no exercise today* and the *Before you start* line - one
     place, green when clear, red only when something needs action), the card
     opens on *Say to the patient* (T11) with the set-up under it, the set-up
     folds to one line (*3/3 set up ✓ · Edit*) once ticked, the tool sits
     directly under that (the result before *How it was done*, unless ON/OFF is
     required), and **the patient's screen follows the test by itself** (T2): a
     step opens on Get ready, a timer's start is Go, its end Done, the timer's
     *Redo this attempt* Get ready again, Stop test Rest - so the sticky bar
     holds one status line and the three actions, with the manual controls
     folded behind *Patient screen: Auto*. **A timer's
     Start stays off, saying why, until the step's helper is ticked and the
     resting check is clear** (`timerStartBlock`; the server is still the
     gate on the save). **Keys** (hint *N next · Esc stop · Space counts*): N is Save and next when it is on, Esc is
     Stop test - never while typing, with a dialog open, on a key repeat or
     with a modifier (`cockpitShortcut`) - and the counter takes the focus
     when it starts, so Space or Enter counts a stand; a one-line hint sits
     under the bar. **"Before you start"** (`cockpitBriefing.ts`,
     `loadBriefingReads`): the last session note's *Plan for the next session*
     and *Anything to watch*, the intake's precautions (sternal, a high risk of
     falling, cannot stand), the affected side and, on a Parkinson's run, the
     usual medicine times with "ask ON or OFF" - in full on the Start panel,
     one line in the cockpit's header that opens to the list; a failed read is
     "couldn't check", and a one-sided affected side is where tests start.
     Read only: it gates nothing. **The summary step shows today's readings
     against the first and the last review** (`summaryRows`: the same measure,
     variant, side and ON/OFF), with a *Target met* chip where a reading meets
     an unreached milestone and **Mark reached**, which calls the existing
     milestone route with that reading as the proof - the route checks it
     again; nothing is marked by itself, and a milestone read that failed is
     said. **The pain step is a quick score:** the area starts on the
     latest exam's, else the worst intake area, else the protocol's joint
     (`painStepStartArea`), on the side the check already knows where nobody
     recorded one (`knownSide`), the side where it has two, then the eleven 0-10
     buttons; Save and next records it as a Pain Map reading and names it in
     the `saved` event. *Add detail on the Pain Map* (the full exam dialog,
     opened on that area) is optional. **Non-safety facts are asked once and carried:** ON or
     OFF with the last dose, the side and active or passive start the next
     step's recorder (`CarriedFacts`, `mergeCarried`), the medication shown as
     *ON, last dose 08:30 · Change*; a safety fact never is - the helper item
     is ticked on every step that has one, worded *Helper still beside them*
     once a helper was ticked earlier in the run. The tool is the
     existing recorder inline (`RecordTestDialog` with `embedded`: the same
     timers, score sheet and angle tool, the test and its variants chosen by
     the step, always over video, the vitals marked *read off the patient's own
     device on video*), the Pain Map, neurological or paediatric exam dialog
     for a layer step (its record named in the `saved` event), or the safety
     questions. **A save is three calls, in order**: `setup_confirmed`, the
     result (the measurement route with `runId` and `stepId`, or the layer's
     route and `saved`), then on to the next step; **every refusal code is a
     sentence with the single fix** (`cockpitFailure`, one row per
     `RunRefusalCode`, so a new code fails the build until it is worded), a
     503 is "we could not check, nothing was saved", never "not allowed", and
     a 429 is a wait. The server is still the only gate: the screen mirrors it
     (`stepAvailability`, `exertionBlock`, the resting-check banner) so nobody
     is surprised, never replaces it. The patient's screen is told only a
     phase and whether the clock starts, debounced to the last tap with one
     request in flight (`latestWins.ts`); on a phone the results and the
     preview fold away under the step. **The end of a run is one wrap-up form
     in the page (T8)**: the session note and the patient's summary for the
     run's own session (`loadFinishContext`: this therapist's, never another),
     drawn inline (`SessionNoteDialog inline`: no backdrop, no Cancel) with
     Done's gates (`completeOnSave`), its **blank** fields started from the run
     - *What did you treat today?* from today's results (`treatedLineFromRun`),
     the home-exercise line, *Anything to watch* from lines the physiotherapist
     added, *What we did today* from the draft - and never over their own text
     (`fillEmptyOnly`), saved by one **Save and close session** (the note, then
     the summary, then the session closed, in that order; a refusal part-way
     says what was kept). **Only what must be filled in is open** (24 Dec
     2026): the three required fields and the patient's summary; the rest sits
     in *More for the note (optional)* (`note-more`), whose line names what is
     already filled in, so nothing prefilled is saved unseen. *Anything to
     watch* is drawn outside the fold whenever something is in it as the form
     opens: a caution is never folded away. An existing note with text in those
     fields, and *Start from last session's note*, open the fold. The same on
     the session card's dialog. **What a step saved is said in the action bar**
     (`action-saved`: *Pain score saved*), never in a toast: on a phone the
     toasts lay over Stop test and Save. The bar also sets
     `--app-bottom-inset` to its own height, so any other toast sits above it.
     **The wrap-up offers the recommendation** (the
     programmes the clinic allows, from `loadFinishContext().recommend`), as
     Done on a card does - it was passed an empty list and the section never
     showed. **A note is never lost to the network**: every keystroke is kept
     on the device (`noteDraftKey`, restored on reopen when newer than the
     saved note and different from it, cleared once the save lands or on
     Discard); a dropped connection is a sentence, never the error page; a
     retry of a save that already landed is answered as done - the note route
     and the summary route compare the words before the version
     (`sameNoteContent`), the note route answers with its new `version` for
     the next save, and complete-session answers a session already finished
     the same way as done (`alreadyCompleted`) - for Done only: a second
     no-show is still refused (400), it is recorded once. The Pain Map the pain step
     just recorded is one line in the wrap-up, not the map again. The overall *Where things stand* is optional and
     folded under it (`CareStatusControls summaryOnly`, the draft its starting
     point). **The wrap-up survives a refresh:** ending a run puts
     `?wrapup=<runId>` in the address without a reload, and the page draws the
     same wrap-up from the server for a run of this therapist's for this
     patient that ended in the last twelve hours (the note's own save
     refreshes the page, which used to land on the start panel with the
     session still open - found running a knee check on staging). Lines added
     to *Anything to watch* during the run are not rebuilt after a refresh.
     The summary table names a one-test step by the step (*Knee bend*,
     *Straightening the knee*), not the measure (both read *Goniometry*). A
     failed read says it could not check. **A yes to a safety
     question, and a stop for symptoms or a near-fall, show one line of next
     actions:** *End the assessment* and *Add to Anything to watch* (the line
     waits on this page for the note; it is not stored until the note is).
     **The heart and lung resting check is one row** - heart rate | blood
     pressure top and bottom | oxygen (`compact` recorders) - under a
     five-minute rest countdown that puts Rest on the patient's screen and
     Get ready at the end (and ticks *rested 5 minutes*, which can be
     unticked), with a preview of `preExerciseCheck` on the numbers as typed,
     labelled *Preview only: the server checks on save* (`restingPreview`);
     the server's check on the saved readings is still the only gate.
     Entry: *Start guided check* on a video session's card (from the join
     window, judged on the debug clock) and on the chart (assigned, with a
     started session).
     **A check started from the chart belongs to the session they are in**
     (`loadOpenSessionId`: this therapist's confirmed video session with the
     patient that is open now); filed to none, it ended with no note form, no
     summary and no Done. **Which area's check opens** (`patientRegion`) is
     read from the body-map answer, then the main problem, then the booking's
     concern, and the area named first wins: the body map is optional, and a
     knee patient who skipped it got the general check. **A range step offers
     only its own movements** (`allowedVariants`; any other is a 409 on save),
     and a step with two sides or several movements has *Save, then the other
     side* (`anotherReadingLabel`), which saves, clears the tool and stays:
     Save and next alone left the other side unmeasured. Spec AC-009.
     **What Save would refuse is said before Save** (`missingNow`): a number
     the test cannot give, ON or OFF for Parkinson's, and a straightening
     typed the wrong way round. 0 is straight and short of straight is a minus
     number, so a plus over `KNEE_PAST_STRAIGHT_MAX` is refused
     (`straighteningProblem`, server too): "40" meant as 40 short was kept as
     past straight, and the patient read that the knee straightens fully.
     **Every check holds the examination Done asks for** (`requiredSessionExam`;
     a test walks `SESSION_PROTOCOLS`): the Parkinson's check had no
     neurological examination step, so the demand appeared only at the note,
     after the call (`WALKING_CHECK`, shared by both neurological checks).
     **A level is said in its words** (`measureReading`: "Middle of the back",
     never "3" or "1 where it hurts") on the results, the chart, *My progress*
     and the PDF; a stage clinicians know by number keeps it. The patient's
     table says "8° short of straight" (`patientMeasureReading`), and blood
     pressure keeps its bottom number (`SeriesPoint.bottom`).
     **The patient's draft drops whole results to fit its box**, never a side
     without saying so ("The rest are on My progress."); a cap of six hid the
     second side once both sides were read.
  10. **The companion is display-only, dark and large, and counts against
     server time.** `/patient/dashboard/session`: the step name small, **one**
     big instruction, a large picture of that step's own movement, the clock in
     a ring that empties when the step has one and one calming line; no button,
     link or field in the live area while a check is live. On a phone they
     stack, picture first; on a wide screen the picture is on the left. **The
     picture is chosen by the step's title** (`src/lib/stepPictures.ts`
     `STEP_PICTURES`), so nothing new is sent to the screen; `patientPicture`
     still says the position, which is what orders the tests and what an
     unknown title falls back to. A step with two parts shows two numbered
     pictures. `stepPictures.test.ts` fails on a step with no picture, a
     picture no step uses and a movement that breaks half way. **A picture
     that moves can be paused** (WCAG 2.2.2): *Pause the picture* sits in the
     quiet row above, only while something moves; a device set to less motion
     gets the still picture, whose grey shadow is the start and orange arrow
     the way it goes. The way back to the
     dashboard is always there - at the foot of the waiting screen, and in a
     quiet row above the live area during a check (`companion-back`), so a
     patient is never stuck on the screen. Nothing but the
     server's whitelisted text reaches it (rule 5), and a row that fails
     `validateLiveDisplay` is not drawn. It follows the patient's own display
     row on realtime and **falls back to polling `/api/patient/assessment-display`
     every three seconds** whenever realtime is not reaching it; the clock is
     the row's start time and length read against the loader's `serverNow`
     (`clockShown`), never a client-trusted timer, and it never announces
     itself per second to a screen reader. With no run it says *Your
     physiotherapist will start soon* and *Keep your video call open.* (two
     lines, P4); *All done* shows for
     fifteen minutes after a run ends, then it waits again. **A read that
     failed is not "nothing to show":** when the screen has no live check to
     draw and the last read failed (or the row failed the patient-safe
     whitelist, which also drops the row on screen), it says *We couldn't load
     your screen. Trying again…* (`UNREADABLE_TEXT`, `showsUnreadable()`),
     never *will start soon*; a live check already on screen is kept through
     one failed read, and *Reconnecting* still shows after three. Every patient screen
     carries a bar to it while a check is live. The first-visit tour never opens
     over either live screen (`tutorialMayAutoStart`). **Whether it is open is
     a heartbeat, never a guess (E12):** the poll route records
     `assessment_companion_seen.last_seen_at` for the patient's own live run
     with the service role after its own checks (about once in ten seconds,
     best effort, silent on a database without the table), the screen reads
     every twenty seconds even while realtime is up, and the cockpit asks
     `/api/therapist/assessment-runs/companion-seen` (the therapist's own
     client; rate limited `assessmentCompanionSeen`) every fifteen seconds
     (`companionSeenState`), and every four for the first minute until it is
     open. A screen already open when a run starts reads once at once (the new
     run reaches it by realtime, which leaves no heartbeat), and the cockpit
     says *Checking…* for the first twelve seconds rather than *isn't open*:
     it used to say that for half a minute to a physiotherapist whose patient
     was looking at it. **The cockpit says it as one line, one dot**
     (`screenStatusLine`, T4): *Priya is following on their screen* within 45
     seconds of a heartbeat, *Priya's screen isn't open · talk them through on
     the call* otherwise - a normal way to work, not an error - *Couldn't
     check Priya's screen* on a failed read (never "not open"), and *Priya's
     screen did not update.* with Try again when the display write failed.
     The patient screen is **optional**: the Start panel (T6) shows who, the
     assessment chosen for the condition (with *Change* when the condition has
     more than one), *Before you start* as one line that opens, and one
     **Start guided check** button; *Send <name> the screen link (optional)*
     is folded under it. **Sending it is one tap** (`SendScreenLink`, the
     same on the start panel and beside the cockpit's preview): the device's
     share sheet where there is one, *Send on WhatsApp* with the message
     already written (`whatsAppShareHref`; the therapist picks the chat, no
     number is read), or *Copy message* to paste into the call's chat. The
     message (`shareScreenMessage`) is the link and nothing about the
     patient's health. The words to read aloud (`shareScreenScript`) stay
     beside it, and the panel says a patient who joined from the MoveRestore
     page already has the green bar - nothing to send. **One link
     everywhere** (T7): the start panel, the cockpit's preview and the
     patient's bar all give `/screen` (`companionShortLink`).
  11. **Answer scales are pictures (P5).** `PATIENT_PICTURES` holds two fixed
     scales besides the positions: `scale_0_10` on every step that asks for a
     number from 0 to 10 (pain, breathlessness) and `scale_0_4` on the knee's
     everyday tasks (0 unable to 4 easy). The companion draws the numbers
     large, green to red; nothing on a scale is ever picked or marked, so no
     answer reaches the patient's screen, and the picture is still the step's
     own (`validateLiveDisplay`). **A redo is not a stop (T5):** a timer's
     *Redo this attempt* (it was *Discard this attempt*) puts Get ready on the
     patient's screen (`displayForTimerEvent`), and Stop test no longer offers
     *Started again* (`STOP_OPTIONS`; the `redo` key stays valid on the server
     for the stops already recorded with it). **One name per thing (T10):**
     *Guided check* on both sides (buttons, titles, the summary draft and the
     note's prefill), *Patient screen* for the display, *Health Profile* for
     the way back.
  12. **Around the call (phase 2).** **Get ready (P1):** from two days before a
     confirmed video session until it ends (`prepWindowOpen`), the patient's
     Overview shows the few things to have to hand for their condition type's
     guided check (`src/lib/sessionPrep.ts`: one list per protocol, taken from
     its set-up items, in the patient's words, no clinic word, at most six,
     marked to be verified by a senior physiotherapist), and one **I'm ready**
     button. `POST /api/patient/session-ready` (the signed-in patient only,
     `parseJsonBody`, rate limited `sessionReady`; 404 for a session that is
     not theirs, 409 `not_open` when cancelled, not by video or outside the
     window) stores the first press in `appointments.patient_ready_at` with the
     service role; a second press answers the first time unchanged. The
     physiotherapist's start screen says *Priya is ready · ticked the
     get-ready list at 5:52 PM*, or that they haven't (a fact, not a problem),
     or *Couldn't check* on a failed read (`loadPatientReadiness`,
     `readinessLine`). It gates nothing: the set-up is still confirmed on
     camera. The day-before reminder email for a video session points to the
     list (`GET_READY_LINE`) and never lists it - what someone needs to have
     ready says something about their condition. **One device (D1):** the
     patient's bar says *Stay on your video call - your physiotherapist will
     talk you through it.*, Open is an outline, and the patient screen is the
     optional extra. **Recap (P6):** for a week after a summary is shared
     (`sessionRecap`, by its latest edit), the Overview shows *Your session
     recap*: the summary's two fields, the home exercises as a count with
     *See how*, and the next session (or *Not booked yet*: the booking card is just below) - read with
     the patient's own client, a failed read shows no card. Tests:
     `sessionPrep.test.ts`, `sessionRecap.test.ts`, `bookingEmails.test.ts`;
     `e2e/session-prep.spec.ts`.
  `src/lib/sessionProtocols.test.ts`, `assessmentRun.test.ts`,
  `assessmentSummaryDraft.test.ts`, `cockpit.test.ts`, `companionScreen.test.ts`,
  `latestWins.test.ts`, `guidedAssessmentEntry.test.ts`;
  `e2e/assessment-run.spec.ts` and `e2e/assessment-cockpit.spec.ts` (written,
  not run); `scripts/append-only-sql-checks.sql`; QA `THR-HP-005q`,
  `THR-HP-005r`, `PAT-HP-006`.
- **Measuring with the patient's camera: the picture stays on the patient's
  device, only one number crosses, and the physiotherapist decides (owner's
  items 11-13, 2026-12).** During a guided check over video the
  physiotherapist can ask the patient's own screen to measure a movement
  instead of reading it off the call. The owner's decisions: the device
  measures and the physiotherapist confirms; a phone already in the call
  either pauses the call's video for a moment or opens the check on a second
  device; the camera is explained once per check.
  1. **What the camera can measure is decided per step, in code.**
     `cameraCapability.ts` `stepCamera` answers for every test in the library
     and every step of the built-in checks: *measured* (a joint range the
     body tracker can draw, or the forward bend), *watched* (the
     physiotherapist judges it on the call), *said*, *device* (read off the
     patient's own monitor) or *hands-on* (light touch, push and pull: never
     over video). `exerciseCameraAudit` gives each of the 93 exercise
     pictures its framing. `docs/audit/CAMERA-LIBRARY-2026-12.md` is the
     generated table; `cameraCapability.test.ts` keeps it total.
  2. **The maths is the image tool's.** `poseMeasure.ts` maps the tracker's
     33 body points (MediaPipe's pose model, Apache-2.0) onto the image
     tool's landmarks and reads them through `measureAngle`, so a camera
     reading and a photo reading of the same knee agree by construction. It
     adds the trunk's side bend and extension, the straight-leg raise and the
     neck's side bend, and the forward bend's fingertip-to-floor distance,
     scaled from the patient's height and one standing pose. A reading is
     only taken once the patient **holds still** (`heldReading`: every sample
     in 1.5 s within 3 degrees), and the best held reading is the one sent.
     It refuses rather than guesses when a point it needs is hidden.
  3. **One request per run, one number back, nothing else.**
     `assessment_camera_measure` (end of `schema.sql`) holds one row per run:
     the step, the movement, the side, when it was asked, and the reading.
     The cockpit's `POST /api/therapist/assessment-runs/camera` asks (the
     guided-check gate, then `validateCameraRequest`: the step is in the run,
     the camera can measure that movement there, a side exactly when the
     movement has one) or, with `cancel`, stops asking; a new ask clears the
     old reading. The patient's `POST /api/patient/assessment-display/camera`
     takes one whole number in range (`validateCameraReading`) for the very
     ask it measured (its `requestedAt`), only while their own live screen is
     on that step. No picture, body point or text is accepted or stored. The
     patient's GET is told the ask without the reading. RLS: the run's
     therapist (and an admin) read the row; nobody writes it from a browser.
  4. **The number is a suggestion until the physiotherapist uses it.** The
     step's recorder shows *Ask the patient's camera* only for a movement
     `stepCamera` measures there (`CameraAskControl`). The reading appears
     with "an estimate, check it against what you see"; *Use this* puts it in
     the first empty reading box and marks it `estimatedFromImage` over
     video, exactly as the image tool does, and nothing is saved until the
     step's own Save. *Stop asking* closes the patient's camera.
  5. **The patient's screen asks before the camera turns on, once per
     check.** The companion's only pressable exception: the panel
     (`CameraMeasurePanel`) opens over the live screen, explains that the
     picture stays on the device and only the number goes to the
     physiotherapist, and waits for *Turn on camera*; *Not now* closes that
     ask. Later asks in the same check (`cameraNoticeKey(runId)`, session
     storage) start the camera straight away. The forward bend asks the
     patient's height once (kept on the device). When the call holds the
     camera (`NotReadableError`), it says to turn the call's video off for a
     moment and offers the second-device short link and QR
     (`cameraStartProblem`); a refused permission and a missing camera are
     said differently.
  6. **The tracker runs on the device and is self-hosted.** Its WebAssembly
     runtime is copied from `node_modules/@mediapipe/tasks-vision` (pinned
     exactly) to `public/vendor/mediapipe/wasm` before `dev` and `build`
     (`scripts/copy-pose-wasm.mjs`, gitignored: 28 MB the lockfile already
     pins); the 5.6 MB "lite" model is Google's published file, fetched once
     and cached. `next.config.ts` allows `camera=(self)` and nothing else
     embedded, and the report-only CSP lists `'wasm-unsafe-eval'` and
     `storage.googleapis.com`.
  7. **The image tool can place the points itself.** *Find the points for
     me* (`AngleTool.tsx`) runs the same tracker on the photo as shown
     (turned or flipped), on the physiotherapist's device, and places the
     landmarks (`imageToolPoints`); the physiotherapist checks and drags
     them, and Undo puts back what was there. When a point is hidden it
     says so and the points are tapped by hand.

  What the camera cannot do, and what is not built yet, is in the audit
  document. Tests: `poseMeasure.test.ts`, `cameraCapability.test.ts`,
  `cameraMeasure.test.ts`, `cameraPanel.test.ts`;
  `e2e/camera-measure.spec.ts`.
- **Measuring on the call: the physiotherapist's own laptop reads the Meet tab
  they are already watching, and nobody else has to do anything (owner's
  choice of "option 1", 24 Dec 2026; a trial of the knee bend and
  straightening).** The owner
  found asking the patient's phone, or marking a screenshot, too much work in
  the middle of a call, and wanted the angle seen on the video itself. Google
  Meet gives nobody a way to draw inside its own video (its Media API closes
  in January 2027), so the cockpit captures the tab and draws beside the step.
  1. **One button, and the other two ways fold under it.** *Measure on the
     call* (`src/components/therapist/assessment/call/`) shows where the
     browser can share a tab (`useCanMeasureOnCall`: a laptop, no phone
     browser) and the movement is in `CALL_MEASURE_MOVEMENTS`
     (`src/lib/callMeasure.ts`): the knee bend and knee straightening, until
     the owner has tried them on a real call. No other joint is added without
     real footage to prove it on. The patient's camera and *Measure from an image* are
     then under *More* at the foot of the step, with how to measure and how
     it was done; anywhere else the camera shows openly.
  2. **The tab is picked once per check.** The engine lives in
     `CallMeasureProvider` round the cockpit, not in the step, so it carries
     on from step to step and stops when the cockpit closes. It asks the
     browser to stay on the cockpit after the pick, and its clock is a worker
     (`tick.worker.ts`), because a browser slows a hidden tab's own timers to
     one a second while the physiotherapist looks at Meet.
  3. **The patient is the person whose leg can be read, then the one being
     followed, then someone large in the call** (`pickPatient`): the
     physiotherapist at a desk shows no hip, knee and ankle, and nobody is
     better than their own small tile in the patient view. Presenting
     makes the tiles small, so when nobody can be read the search looks
     closer at each corner of the tab (`lookAt`). There the finder has only a
     hint of the patient's legs (0.16 to 0.7) and next to none of the
     physiotherapist's (under 0.07): a hint is enough to try someone
     (`hinted`), and somebody who gives no reading is given up on for the
     others (`peopleBut`). *Wrong person? Switch* shows when there is more
     than one, and that choice wins. Only the part of the tab round them is
     read and drawn (`viewRegion`, never narrower than a small tile), so
     names, chat and most of what is not the patient stay out of it, and it
     stays still while they are inside it (`keepRegion`).
  4. **Two trackers, because the phone's one is not good enough here.** The
     quick "lite" model only finds who is where, a little more than once a
     second; the "heavy" one (31 MB, fetched the first time) reads the
     patient's part on every frame, one person at a time, which is also what
     lets it smooth its points. On one real clip of a still leg lite's knee
     angle ran from 2 to 76 degrees and heavy's from 5 to 20. Do not swap it
     back for speed, or read several people with it, without measuring again.
     It times itself: a computer that cannot keep up moves to the processor,
     and only then to the middle model (`READERS`, `readsTooSlowly`). The middle
     one is a last resort, not a faster equal: on a clip where heavy kept to 6
     to 9 degrees it read 16 to 26, so heavy is kept up to 650 ms a picture and
     one hiccup does not cost it, and the check of the dots says when it could
     not be kept (`rough`). A hold needs at least six readings, so a slow
     computer cannot offer a lucky three. A browser
     that only imitates a graphics chip skips it (`imitatesChip`), and a stuck
     reader stops reading while the next loads (`isStuck`): at three seconds a
     picture it kept its own replacement waiting for half a minute.
  5. **The angle is the camera's own rule; the hold is looser.** The angle is
     `measurePose`, unchanged. A call's picture wobbles more than the
     patient's own camera, so a hold here is 1.5 s (up to 4 s on a slow
     computer) within 4 degrees, the highest and lowest reading set aside,
     and losing sight for a blink does not end it. **The body must be still
     too, not only the number** (`keptStill`): a patient who leans or reaches
     drags the tracker's knee off their own, and the number can sit still ten
     degrees out. The furthest is kept; for straightening, the straightest.
     **Then the dots are checked** (`CheckDots`): *Use this* fills the first
     empty reading box and keeps the very picture the number came from up,
     with its three dots. Dragging one replaces that reading, and only that
     one; right already, it asks for nothing. Straightening also has *The knee
     goes past straight*, which a side view alone cannot tell. *Take another
     reading* starts again, and after a bend waits until the patient has moved
     away (`nextTry`). The reading is marked `estimatedFromImage` over video,
     and nothing is saved before the step's own Save. It says what would help: pin the patient in Meet, turn
     side-on, or turn round when the leg asked for is behind the other one.
  6. **The patient view is one window for the whole check, for the patient
     with one phone.** *Show it on the call* in the cockpit's bar opens
     *Patient view* (`PatientView.tsx`, a portal into a window of its own), to
     pick once in Meet's *Share screen* and leave up. It shows what the
     patient's own screen would - the step, its line, picture and clock, from
     the same whitelisted display - and on a measured step their own video with
     the lines, the number and one line of what to do. *Got it. You can relax.*
     waits for *Use this* (`taken`), never for a hold: a leg lying still before
     the bend holds just as well. Nothing else of the
     check is ever drawn there: the cockpit tab itself holds clinical notes and
     is never the thing to share. It shows wherever the browser can share a
     tab, on every step, not only the knee bend. Its clock runs on the window's
     own timer, because the cockpit's tab is usually behind Meet.
  7. **Our own view is never measured.** Once presented, the call shows the
     patient view back in the very tab being read: a mirror in a mirror. The
     view has a solid frame of one colour; `findOwnView` finds it and it is
     blacked out before the tracker looks (`pictureToRead`). The frame is
     `VIEW_FRAME_RGB` and `VIEW_FRAME_SHARE` in both places: never a colour of
     its own in the window.
  8. **The picture stays on the physiotherapist's computer.** It is drawn and
     thrown away, the one being checked as soon as they move on: no request, no storage, no recording. The physiotherapist
     tells the patient first (the button's own line says how), and the privacy
     policy says it under *Why we use it*. No new table or route.

  Tests: `callMeasure.test.ts`; `e2e/camera-measure.spec.ts` CM-005 to
  CM-008 (the picker stubbed; the tracker's model is on a host the gate's
  browser cannot reach, so the live drawing and the check of the dots are
  tried by hand).
- **Home exercises are taught live on video, watched, and only read by the
  patient (Health Profile redesign, phase 7d: the server side, then the
  screens: the cockpit's teach tool, the 93 pictures, the companion demo,
  the patient's card and the chart section).** The
  owner's decisions: everything happens in the session, led by the
  physiotherapist; nothing relies on the patient reporting back. **Home
  exercises is its own word**: `exercise_plans` is not a care plan -
  `care_plans` / `care_plan_versions` are the programme-purchase
  recommendation above and keep that name; a screen never calls one the
  other. Eleven rules:
  1. **The library is code, typed and checked at load.**
     `src/lib/exerciseLibrary.ts`: starter exercises for all six profile
     kinds (at least eight each - knee, back and shoulder basics,
     neurological, Parkinson's big steps and wide turns, play-based
     paediatric, Otago-style strength and balance, heart and lung walking and
     breathing), each with a plain name, body area, demo picture key (a fixed
     set, drawn in 7d-2), three to five one-sentence patient steps, a dose
     kind and default dose, a safety line, contraindication flags, a *needs
     helper* flag and easier / harder keys, optionally the milestone
     templates it works towards. The module throws on a duplicate key, a
     clinic word in anything the patient reads, a default dose its own
     validator would refuse, a level or milestone that does not exist, or a
     child's exercise without a parent beside them. **Every exercise is
     marked "to be verified by a senior physiotherapist".** Code-only by
     decision: the type carries `source` so a clinic-added (admin, DB-backed)
     exercise can join the same lookups later; nothing reads one today.
  2. **A plan is versions; the patient reads the active one.** One
     `exercise_plans` row per version, at most one `active` per patient
     (partial unique index); a new version turns the old one `replaced`
     (history kept) in **one transaction** - `publish_exercise_plan()`
     retires, inserts and fills the version under a per-patient lock, or
     changes nothing (the `publish_care_plan_version` pattern). Items are
     append-only and written only in the transaction that publishes their
     plan, so nothing is slipped onto a version the patient already reads.
  3. **Publishing is the server's judgement, not the screen's.**
     `/api/therapist/exercise-plans/publish`: inside a guided run (the run's
     patient, this therapist's run in progress) or, outside one, the assigned
     therapist with a started or delivered session. The profile kind and what
     the intake rules out are re-derived on the server
     (`contraFlagsFromIntake`, "where available": sternal precautions after
     open-heart surgery until the surgeon's date has passed - read by the same
     `parseClinicDate` and the clinic's `clinicDateKey` as the Cardio profile,
     so the two agree on every input including the last day, and a date that
     cannot be read keeps the precautions on - a high risk of falling, cannot
     stand); the key must be the library's and offered for the
     kind, the dose inside its kind's bounds (`validateDose`); and **an
     exercise that needs another adult beside the patient is published only
     inside a run whose Home exercises step ticked that helper**
     (`helper_needs_run`, `helper_not_confirmed`). The dose's optional note
     is the physiotherapist's own words to the patient, at most two short
     sentences, contact-scanned (surface `exercise_plan_note`). No admin
     door.
  4. **Teaching is a protocol step, and keeps the three actions.** Every
     protocol (version 4) ends with a *Home exercises* step (tool
     `teach_exercises`) after the summary - taught now or *Later*: exertion (so on the heart
     and lung protocol the pre-exercise check stands in front of it),
     skippable (with a fixed reason, or none from *Later*), its set-up the
     whole body in view and a clear space as tips and **an optional helper
     item** - the only optional set-up
     item anywhere, and required on the paediatric step, where a parent is
     beside the child for every exercise. Stop test, Skip and Save and next
     stay the only three actions; **Save and next is refused until every
     exercise in the active plan is marked in this run**
     (`exercises_not_marked`).
  5. **One mark per exercise, from what was watched.**
     `/api/therapist/assessment-runs/teach` records *performed correctly*,
     *needs practice* (exactly one cue from `COACHING_CUES`) or *not
     attempted* (exactly one reason from `NOT_ATTEMPTED_REASONS`) - keys
     only, no free text - into `exercise_teaching_events`, append-only by
     trigger and written only into **that therapist's run in progress** for
     an exercise in the patient's **active** plan (the trigger checks all of
     it again). A retry of the same mark is a success; a different plain
     mark is 409 `already_marked` - what was watched is not rewritten; a
     mistake is **corrected** as a new record (rule 11). The
     gates: the red flags answered (none raised, for a demo or a mark of
     something done), the step's set-up ticked and the pre-exercise check
     clear for the patient's turn and a performed / needs-practice mark, and
     the helper ticked for an exercise that needs one. Teaching happens only
     inside a run; there is no other door.
  6. **The demo is the library's, never the therapist's text.** The same
     route with a phase (`demo`: watch how it is done; `go`: your turn) puts
     one exercise on the companion: its name as the title, the library's
     picture key and steps, *Exercise n of N*, and the fixed phase lines
     (`buildExerciseDisplay`). `validateLiveDisplay` refuses any other key
     inside `exercise`, steps that are not that exercise's, or a title that is
     not its name, and the table's CHECK holds the key whitelist too. The
     generic display route refuses `demo`. No clock: the physiotherapist
     counts with the patient.
  7. **The patient reads, and fills in nothing.** RLS gives the patient
     their own **active** plan and its items, and their own teaching marks -
     a deliberate choice: every mark is a fixed-list key, the patient was
     there, and the plan can say *Practised with your physiotherapist on
     <date>. Remember: <the cue>* (`exercisePlanView`, `practisedLine`),
     which is coaching rather than a record to defend. The not-attempted
     reason is the clinician's wording and the patient's plan does not show
     it. **Column privileges** give a browser session only the original
     columns (`EXERCISE_TEACHING_EVENT_SELECT`): never `kind`,
     `corrects_event_id` or `correction_reason` - the patient's plan shows the
     latest outcome and never why a mark was corrected. The rows themselves
     stay readable to the patient over the API (the original and its
     correction both), so the guarantee is the reason and the link, not that
     a correction is invisible. The clinical-access therapist and an admin read every version and
     mark. Nothing on the patient's side writes to any of the three tables.
  8. **The run's draft says what was taught, honestly.** The summary draft
     (rule 7 above) adds one sentence from this run's marks - *We practised
     2 home exercises together: sit to stand went well, and heel raise needs
     more practice. We will try heel-to-toe stand next time.* - and says so
     when the step was skipped; the step is never counted as one of the
     checks. A failed read of the marks gives no draft rather than one
     missing them. **The patient's draft is in the patient's words**
     (`patientReading.ts`, 24 Dec 2026): a sign is what was seen (*your right
     knee drifts inwards when you step down*) or, when clear, what was looked
     at; a rating is its word; a side is *right knee bend 118°*; the pain score
     is its number, or *We noted your pain score* when it could not be read. It
     once read "knee drifts inwards stepping down 1 yes or no".
     `patientReading.test.ts` fails on a new sign with no words, and on a raw
     unit. The clinician's line keeps the clinic's labels.
  9. **Session notes keep their free-text "Home exercise prescribed".** The
     structured plan does not supersede the field: old text is never
     touched, and for a **new** note the dialog may prefill an **empty** field
     from the active plan (`homeExerciseNotePrefill`, via
     `homeExerciseInitialValue`: never over existing text) for the
     physiotherapist to edit or clear - what is saved is their own text. The
     plan is what the patient reads; the note stays the clinicians' working
     copy and keeps no patient policy.
  10. **The screens (7d-2) add no new authority.** The cockpit's teach tool
  (`src/components/therapist/assessment/teach/`, pure half
  `src/lib/teachTool.ts`) only calls the two routes: Show the demo, Your turn,
  then ONE row of three marks (*Did it well*, *Needs help* with one
  cue, *Couldn't do it* with one reason - the buttons' words since phase 3;
  the record keeps its outcome keys and the chart its wording), up to
  **three** exercises a plan (`PLAN_PICK_MAX`), each on the library's own
  dose with the steppers and the note folded behind *Change how often, or
  add a note*, and Save and next stays locked until
  every exercise is marked. **The picker opens on this patient's area**
  (`suggestedArea`: the knee assessment's knee, else the worst intake area,
  else what the kind works on first - balance, walking, breathing), suitable
  exercises for it first with a *Suggested* badge, ruled-out ones last and
  never suggested (`orderForPicking`); *Use this plan* is a secondary button
  so Save and next stays the step's one primary. The set-up is recorded on the run from what was
  ticked, never "all items" (the optional helper item counts only when
  ticked). The 93 pictures (`ExercisePicture`) carry no text and are
  drawn by the same person as the check's pictures (`figure.tsx` the body and
  furniture, `scenes.tsx` one pose, start and arrow for each, `PersonPicture`
  the tile), in the same colours on every background. A list shows them still;
  one opened on the patient's card or being taught moves, with Pause
  (`ExerciseMovie`), and only the last one opened moves; the companion
  draws the library's own steps. The patient's card and the chart section
  say "could not read" and "not set up" apart from "nothing yet".
  11. **A mistaken mark is corrected as a new record, never rewritten
  (phase 7d-3, the owner's decision).** The teach route's
  `{ runId, exerciseKey, correct: { outcome, cueKey?, reasonKey?, correctionReason } }`
  writes an `exercise_teaching_events` row of `kind = 'correction'` whose
  `corrects_event_id` is the **latest** row for that exercise in this run and
  plan, with one reason from `CORRECTION_REASONS` (*I tapped the wrong
  button*, *They tried again and did it right*, *Other: I will explain in the
  summary*) - keys only. The original stays. Several fixes are allowed, as
  **one chain**: a partial unique index on `corrects_event_id` lets each row
  have one successor, so the only row a fix can reference is the tail (two
  tabs crossing: the second is `changed_elsewhere`, never a fork); the
  one-mark index is now partial (`where kind = 'mark'`). The trigger lets a
  correction in only for a row of the **same run, plan, exercise, patient and
  therapist**, inside that therapist's run in progress; UPDATE and DELETE stay
  refused. Refusals: `correction_needs_mark` (no mark in this run yet),
  `bad_correction_reason`; a retry, or a fix to what the latest already says,
  is a success with nothing written. **Same gates as a mark**: a fix to
  *performed* or *needs practice* is a "doing" save (set-up, pre-exercise
  check, helper), so on a red-flag day only *not attempted* goes through; no
  contraindication is overridden and nothing else changes. Everything that
  reads marks uses the latest per exercise (`latestTeachingEvents`: the chain
  over the clock): the patient's plan, the chart's headline, the summary
  draft and Save and next; the chart lists every original with the fix and
  its reason, and only the clinician's draft says a mark was corrected. The
  teach tool's **Fix this mark** opens a small sheet: the reason, then the
  right mark (a cue or reason where needed), then *Save the fix*.
  `src/lib/exerciseLibrary.test.ts`, `exercisePlan.test.ts`,
  `assessmentRun.test.ts`, `assessmentSummaryDraft.test.ts`,
  `teachTool.test.ts`, `exerciseChart.test.ts`, `exercisePictureLabels.test.ts`,
  `homeExercisesCopy.test.ts`; `e2e/exercise-teaching.spec.ts` (ET-008 the
  correction),
  `e2e/exercise-screens.spec.ts` (written, not run);
  `scripts/append-only-sql-checks.sql`; QA `THR-HP-005s`, `PAT-HP-007`.
- **A test step shows what to say, the box to fill and Save; the rest is under
  *More* (owner asked for the easiest check for both sides, 24 Dec 2026).**
  Inside a guided step (`RecordTestDialog` with `embedded`):
  1. **What is known is one line with Change.** The side (the one that hurts
     most, from the intake, `cockpitBriefing.ts` `painfulSide`, then the pain
     step's or the last step's) and active or passive (active unless
     carried) show as *Right side · Active · Change*, not as two questions. A
     side nobody has given is still asked: it is never guessed.
  2. **One reading box at a time**, the next once it is filled. *Last time* is
     one line, and *Nothing recorded before today* only once the side is known.
  3. **One fold, *More*,** holds the other ways to measure, how to measure and
     how it was done. It is folded unless something in it must be answered
     first (ON or OFF).
  4. **The results beside it list only what is saved**; steps still to do are
     in the step bar. A dialog outside a guided check is unchanged.
- **Everyday questions before the call: the patient answers on their phone, the
  physiotherapist goes over them and saves (owner asked, 24 Dec 2026).** Reading
  twenty questions aloud took the first five minutes of a knee, hip or ankle
  check.
  1. **Asked on the get-ready card** (`EverydayQuestions.tsx`): one question at
     a time, five worded buttons, one tap each, *Not sure, skip* and *Finish
     later*. The words and marks are `src/lib/prepQuestions.ts`, over the score
     sheet's own items; only a questionnaire a patient answers about themselves
     (LEFS today), never one the physiotherapist marks from watching. Not asked
     again within two weeks of a saved score (`PREP_QUESTIONS_AGAIN_MS`).
  2. **It is a hand-off, not a result.** This does not relax "nothing relies on
     the patient measuring alone": the answers sit in `session_prep_answers`
     (one row per session and questionnaire, overwritten), are scored for
     nobody, and become a measurement only when the physiotherapist saves the
     step on the call, through the ordinary route and its gates. The patient is
     never shown a score.
  3. **The step opens filled in** (`answered-before`): the total, *Hardest for
     them* and when they answered, with the twenty items behind one tap, and the
     script asks whether anything has changed. With more than two blanks it
     opens on the items to ask the rest. The Start panel says how many are in,
     and the step counts as one minute. A read that failed leaves the step as it
     was: asked on the call. **Their screen thanks them instead of asking
     again** (`ANSWERED_TEXT`): the display route reads whether they answered,
     the cockpit never sends it, and the line is allowed on that step only.
     "Get ready. We will start together." is shown only on steps with a
     movement (`stepIsTalk`).
  4. **`POST /api/patient/session-ready/answers`** takes the whole list each
     time (so an answer can be changed), with the checks of *I'm ready*
     (`prepRefusal`): 404 for another's session, 409 `not_open`. It gates
     nothing.
  Tests: `prepQuestions.test.ts`; `e2e/session-prep.spec.ts` GR-006 to GR-008.
- **Hindi on the patient's screen: the English line stays under it (owner asked,
  24 Dec 2026).** Where the clinic's Hindi switch is on
  (`booking_hindi_enabled`, Settings), the patient's screen has one language
  button in the row above the live area, and the cockpit's bar has *Hindi* for
  the patient view. Each device keeps its own choice (`sessionLanguage.ts`).
  The server still sends and checks the English whitelist only; the screen looks
  each line up in `src/lib/sessionHindi.ts`, shows the Hindi large and the
  English small beneath, and a line without Hindi stays English.
  `sessionHindi.test.ts` fails when a line a patient can see has none, so a new
  or changed line needs its Hindi in the same change. **The wording is to be
  checked by a native Hindi speaker who knows physiotherapy**, like the rest of
  the clinical content. **The home exercises** (every name, step and safety
  note, the dose, the reminder) have their own file, `exerciseHindi.ts`,
  fetched only when somebody has chosen Hindi (`useExerciseHindi.ts`) because
  it is large; `exerciseHindi.test.ts` fails on a missing line, a lost number
  or a lost "stop". The same button is on the patient's Home exercises card,
  where a plan reads in Hindi with the exercise's English name kept under it;
  the physiotherapist's own note stays as typed. **The everyday questions stay
  English**: a questionnaire's score only holds in a translation that has been
  tested. Hindi versions of the LEFS have been studied, so the way there is to
  get that wording and leave to use it from its authors, never to write one.
- **Check, find, treat: the physiotherapist picks today's tests, the check
  finds, and the home plan treats what it found (owner approved Dec 2026).**
  Seven rules:
  1. **Today's tests are chosen before Start, and fixed at Start.** The
     start panel shows "Today's tests" as one line with the minutes (amber
     over 15) and a "Change tests" list grouped by menu
     (`TodaysTests.tsx`). The list is the **whole library for the patient's
     kind** (`offeredLibraryTests`: every test whose `kinds` holds the
     protocol's profile kind, less the switched-off ones): the protocol's own
     menus first, then the rest folded under "More from the library"
     (`CheckOption.wider`, never ticked for you), with "Search all tests"
     over each test's name, what it finds and its area (`searchOptions`).
     Another kind's test stays refused: its measure could not be recorded for
     this patient. Ticked for you: the protocol's own tests and the
     area's recommended library tests (`checkChoices`, `src/lib/checkPlan.ts`),
     less the 10-metre walk in an orthopaedic check: it needs a clear 14-metre
     path few homes have, so it is offered, one tap away, and the Get-ready
     list no longer asks an orthopaedic patient for that path
     - or, on a return visit, the tests chosen last time for that protocol.
     The ids go to `/api/therapist/assessment-runs/start` as `tests`, are
     checked there (`chosenTestsProblem`: known, offered for this protocol's kind,
     not switched off, at most 16; otherwise 400 `bad_tests`) and stored in
     `assessment_runs.chosen_tests`, which the run guard makes immutable.
     Null is a run started without a list: the protocol unchanged.
     **The chosen tests run in the order of position** (`byPosition`): talking
     and sitting, then lying, then standing and walking, whatever order they
     were ticked in, so a patient in pain lies down and gets up once. A test
     marked from watching them walk comes after the walking. **The shorter list
     and the order are to be verified by a senior physiotherapist.**
  2. **Every reader composes the run's steps the same way.** `runProtocol(run)`
     keeps the fixed spine - safety, the layer steps, vitals, the summary,
     home exercises - and puts the chosen tests where the protocol's first
     movable step stood (`composeProtocol`); the live display uses
     `displayProtocol`. Every composed protocol passes `protocolProblems`
     (tested for every offered test).
  3. **The test library is code, checked at load.** `src/lib/checkLibrary.ts`:
     about 70 tests in 17 menus, each a `ProtocolStep` with its measure
     (`src/lib/checkMeasures.ts`), what it finds, its minutes and its risks
     (standing, one leg, floor, arm lift). A test the intake makes unsafe is
     never ticked for you and says why (`cautionFor`).
  4. **The exercise library covers every area.** `exerciseLibrary.ts` plus
     `exerciseLibraryMore.ts`: about 130 exercises with a goal tag
     (mobility, stretch, strength, control, balance...), new areas (neck,
     upper back and chest, elbow wrist and hand) and 93 pictures.
  5. **Findings suggest; the physiotherapist picks.** `src/lib/findingRules.ts`
     turns results recorded since the check started into at most six
     exercises under "From today's check" in the plan builder, each with a
     plain reason ("Chin tuck held under 20 seconds"). Nothing is added for
     them; a ruled-out or switched-off exercise is never suggested.
  6. **The sternal rule is the clinic's.** `strict` (default) keeps every
     exercise with `sternal_precautions` ruled out until the surgeon's date;
     `tube` lets through only those marked `sternalTubeSafe` (both arms,
     close to the body, no weight). `contraindicationsHit` takes the rule;
     the publish route reads it again and never trusts the screen.
  7. **Switched off means not offered, never removed.** A test or exercise
     the clinic switches off (admin.md) disappears from the picker; the
     publish route refuses it (409 `exercise_switched_off`) unless it is
     already in the active plan.
  Tests: `checkPlan.test.ts`, `findingRules.test.ts`, `exercisePlan.test.ts`,
  `exerciseLibrary.test.ts`; `e2e/check-find-treat.spec.ts`.
- **Patient-uploaded reports live in Storage; the database holds only
  metadata.** `patient_medical_documents` has no bytea or base64 column,
  and it never should: a handful of MRI PDFs stored inline would dominate
  the database's size and ride along on every `select *` over a patient's
  chart. The `medical-reports` bucket is **private**, unlike `avatars` -
  a scan report is the most sensitive thing this app holds, and a public
  bucket makes the object URL itself the only secret. Reads go through
  `/api/medical-documents/view`, which selects the metadata row with the
  caller's own RLS-scoped client (the row coming back *is* the
  authorization, same posture as `/api/packages/purchase-detail`) and only
  then mints a 120-second signed URL with the service role. Storage's own
  policies cover the owning patient alone, so there is no path-parsing
  subquery to get subtly wrong. Growth is bounded by two caps that only
  work together - 10MB per file and 20 files per patient
  (`src/lib/medicalDocuments.ts`, enforced in the upload route, which is
  the only writer) - since either alone leaves the bucket unbounded one
  upload at a time. Writes are the patient's own; a therapist and an admin
  read. There is deliberately **no update policy**: correcting a report
  means deleting it and uploading again, so the row and the object can
  never describe different things.
- **An uploaded report is typed by its bytes, not its label, and only a
  patient uploads one.** The upload route ignores `File.type` (whatever
  the browser or a crafted request claims) and reads the type with
  `sniffDocumentMimeType`; the sniffed type is what Storage stores. A PDF
  carrying scripts, launch actions or embedded files is refused
  (`pdfHasActiveContent`) - a clinician opens these on a work machine.
  That is a structural check, **not a virus scan**: names inside a
  compressed object stream are invisible to it, and a real scanner needs
  an external service this deployment does not have. The route also
  requires the patient role (any other active account could otherwise
  file "reports" under its own id), and the view route checks suspension
  for every role, because RLS does not know about it. **Delete removes
  the file before the row** and never answers success while the file
  remains; the ownership check compares `patient_id` to the caller,
  because the select policies also let a treating therapist and an admin
  read the row.
- **Session notes are clinician-only, and they are the prep loop.** After a
  delivered session the therapist writes what was treated, how the patient
  responded, the home exercise and the plan for next time
  (`session_notes`, fields in `src/lib/sessionNotes.ts`, written through
  `SessionNoteDialog` from the session card itself). The free-text home
  exercise field stays beside the structured Home exercises plan (rule 9 of
  the Home exercises rule above): prefilled on a new note, never replaced. `session_notes` has
  **no patient select policy and must never get one** - these are working
  notes written in the register clinicians use with each other, and the
  patient's data export (`/api/patient/condition-profile/export`) and
  printable profile both exclude the table on purpose. Notes stay editable
  for 24 hours (`SESSION_NOTE_EDIT_WINDOW_HOURS`), enforced in the submit
  route, and every edit inside that window copies what it replaced into
  `session_note_revisions` - **and if that copy fails, the note is not
  changed** (its result used to be ignored). An edit carries the version
  the editor opened (`baseUpdatedAt`) and the update compare-and-sets on
  it, so two windows saving the same note cannot silently erase each
  other; the second is told to reopen. A note is written only for a
  `completed` session, or a `confirmed` one whose time has come - a
  `requested` session past its slot was never held. Writing one needs no
  `condition_access_grant`, unlike the intake and Pain Map: a note records
  work this therapist personally did rather than editing the patient's own
  history. Completion is never blocked on a note - the nudge is a
  `needsYou` feed item plus the "Notes to write" figure on the therapist's
  Overview. **A written note is never lost to a stray tap:** Escape, the
  backdrop, the cross and Cancel ask before discarding anything that differs
  from how the dialog opened, and a refusal is the `data-form-error` banner
  with the first missing field revealed (`revealField`).
- **A follow-up note starts from the last one, and can be spoken.**
  (Owner-approved UX change, Dec 2026.) A new note whose patient has an
  earlier note offers one button, **Start from last session's note**
  (`src/lib/noteCarryForward.ts`, tested): last time's plan becomes today's
  "treated" ("As planned: ..."), techniques and home exercise carry over.
  **Never copied:** the response (today's observation - a copied "Improved"
  would record something nobody saw), the plan for next time and the free
  text. Blank boxes only (`fillEmptyOnly`), so it never overwrites typing.
  Every text box has a **Speak** button (`DictateButton.tsx`) on the
  browser's own speech recognition - free, no audio kept by the app, not
  drawn where the browser has none; the words land in the box as text
  (`src/lib/dictation.ts`) to read and correct before saving.
  `e2e/finish-session.spec.ts` FS-007.
- **What the patient reads about a session is the summary, never the note.**
  The same dialog (Done, or the card's note button) carries a second band,
  teal with an eye and labelled **Shared with the patient**: *What we did
  today* and *What to do before next time*, both optional, plain words,
  600 characters each (`src/lib/sessionSummary.ts`). It is its own table,
  `session_summaries`, precisely so the note never needs a patient policy:
  the patient's RLS (`session_summaries_select_own_patient`) reads their own
  rows, clinicians read them under the note's treating-therapist rule, and
  **no browser session can write one** - only
  `/api/therapist/session-summary/submit`, which re-derives the session and
  its patient (never from the body), requires the caller to be that
  session's therapist, the session delivered (completed, or confirmed and
  started on the debug-aware clock) and not a no-show, and runs the text
  through the contact scanner (surface `session_summary`) because it is
  therapist-to-patient text. It follows the note's rules for a record:
  editable for 24 hours, every edit copies what it replaced into
  `session_summary_revisions` (append-only by trigger) and compare-and-sets
  on `baseUpdatedAt`; an identical re-send writes nothing; and a summary the
  patient may already have read **can be corrected but not blanked**. The
  dialog saves it after the note and before Done closes the session, so a
  refusal leaves the session open and a retry repeats nothing. When the
  therapist is also recommending a programme in the dialog, the band says
  the recommendation reaches the patient on its own; on the patient's card
  the summary links to a programme recommended after that session (one the
  patient may see) rather than repeating it. Where the summary is read -
  `patientSummaryState()` - decides it belongs to *this* patient and *this*
  session, that the session was delivered, and keeps "could not load" apart
  from "none written". `e2e/patient-session-summary.spec.ts`.
- **The patient's open page says a result once.** The first card quotes the
  pain ("down from 7 to 3 out of 10"), so its graph line carries no sentence
  of its own (`quotedAbove`, `ProgressGraph`), the worked-out *Where things
  stand* leaves pain out (`painSaidAbove`, `standSummary`), and an
  orthopaedic patient's *Your measures* shows the list without the four tiles
  that repeat its first rows. Another line, chosen from the tabs, does get its
  sentence. The big latest figure and the First / Now box under the graph are
  the clinician's. What the physiotherapist wrote is never trimmed.
  `orthoProfile.test.ts`, `e2e/health-profile-layout.spec.ts` HPL-008.

- **On a phone each measure is a card, latest reading first.** The
  five-column table put *Now*, *Goal* and *Change* behind a sideways scroll.
  `MeasuresTable` shows cards in a box under 32rem and the table above it (a
  container query, so a narrow column on a laptop gets cards too), and only
  one of the two is ever displayed. Clinicians get the same.

- **A patient reads a sign as what was seen, and its value as Yes or No.**
  *Your right knee drifts inwards when you step down · No*, on their tiles and
  measures table (`signName`, `src/lib/patientReading.ts`; `formatReading`),
  never the clinician's *What we saw on each side - Knee drifts ...* or a
  bare 1. With no phase set they have no bar; *Phase
  not set* is the clinician's wording. `progressView.test.ts`,
  `phaseSuggestion.test.ts`.

- **"Am I getting better?" is one point per exam, never per day.**
  `painTrendSeries()` (`src/lib/healthProfileSummary.ts`) closes an exam at a
  gap of more than an hour or when an area already scored in it is scored
  again, and plots the patient's overall pain after it: the average of the
  latest reading for every area so far, so an area not re-checked keeps its
  last score. It used to average each calendar day, which folded a second
  exam that day into the first and erased the earlier value from the line.
  `src/lib/painTrendSeries.test.ts`, `e2e/pain-trend.spec.ts`.

- **What a patient's Health Profile shows is the clinic's choice, per
  condition kind and per patient, and the safety sections are never
  hidden.** Every section of the profile is a widget in
  `src/lib/profileWidgets.ts` (the status and Where things stand, home
  exercises, key numbers, the graph and each of its lines, goal and steps,
  the measures table, each kind's condition-picture cards, the diary,
  freezing and active minutes, the answers, the who-writes-what guide,
  reports and past recommendations). `resolveProfileWidgets()` is the rule:
  the patient's own override beats the condition kind's setting, which beats
  the registry default; a **locked** widget is always shown (the status with
  its red flags and Needs attention, home exercises and their safety lines,
  the geriatric fall-risk level and standing blood pressure, the heart and
  lung safety box and the surgeon's precautions -- the tables' CHECK repeats
  that list); an unknown key or another kind's key is ignored; an unreadable
  layer is skipped, never read as "hide everything". **Hidden is a
  patient-page decision**: the server leaves the section out of the
  patient's page and their PDF (which prints one line naming what was left
  out, `exportPlan`), the therapist's chart draws the hidden sections behind a
  collapsed "N sections hidden for this patient - show" (hidden graph lines
  stay on the clinician's graph and are named), and the admin's record draws
  everything with the hidden ones named. One patient's own layout is set
  from either door with the same panel and route: their record (People) or
  **Settings -> How the clinic runs -> Health Profile layout -> Sections for one patient**, which
  finds a patient by name or patient ID (`GET
  /api/admin/profile-widgets/patient?q=`, the text through
  `cleanPatientSearch()` before it reaches a filter), lists only their own
  condition type's sections, saves an optional reason with the change, and
  lists the patients with their own layout. Both reads and the write are
  `requireAdminScope("people")`, and the Settings section renders only for a
  scope that manages People. A senior physiotherapist should
  confirm the locked list. Tests: `src/lib/profileWidgets.test.ts`;
  `e2e/health-profile-layout.spec.ts`.
- **A patient withdraws a diary entry by saying it was saved by mistake,
  and nothing is deleted (E1).** `POST /api/patient/diary/correct` writes a
  `patient_diary_entries` row of kind `correction` pointing at their own,
  unconfirmed entry (once; a confirmed one is for the physiotherapist to
  talk through, 409). The loader (`loadDiaryEntries`,
  `applyDiaryCorrections`) takes a corrected entry out of the live diary, so
  no count, graph, falls tile, fall-risk level or status reads it -- a
  withdrawn fall never flags -- and hands it to the screens to show struck
  through, "Withdrawn by the patient". A corrections read that fails makes
  the diary unreadable (a withdrawn fall counted as real would read as a new
  fall). Logging a fall where the person was hurt or needed help shows a red
  box -- call 108 or your doctor if you hit your head, can't put weight on a
  leg or feel unwell; this diary isn't watched live -- and a fall is read
  back with its clinic-zone time before it saves. The 108 wording wants a
  senior physiotherapist's sign-off.
- **The patient's own words on the profile (C1/D2/D3).** The status sentence
  names the main measure ("Pain score: about the same as last time",
  "improved by enough to count as real progress"); one review reads "First
  check done"; joint lines say the movement ("Lifting your arm forward");
  knee straightening reads "Now straightens fully (was 8° short)"; the fall
  dial says how the level is worked out without naming STEADI; the graph
  leads with one plain sentence and says which way is good once above it,
  without the scale's name. Needs attention, a High fall risk and a flagged
  heart and lung reading each carry a calm next step and a 44px Call button
  with the clinic's number (Brand & Contact); an unset or unreadable number
  is said as such (`CallClinicLine`). The clinician's words are unchanged.

## Agreements: the Terms, telehealth consent, and a guardian's consent

- **Every agreement is a row in `policy_acceptances`, append-only, with the
  database's clock.** `src/lib/policyAcceptance.ts` holds the rules. Three
  documents: `terms_privacy` (Terms of use + Privacy policy),
  `telehealth_consent` (the Step 2 box on a video booking) and
  `guardian_consent` (a booking for someone under 18). The version is the
  legal pages' effective date (`LEGAL_FACTS.effectiveDate`), so **moving that
  date asks everybody to agree again** -- move it only for a change of
  substance. A trigger refuses any edit; a row may only lose its
  `appointment_id` when a booking is removed, or go with its profile.
- **A signup records its agreement in the database, not from the browser's
  word about the time.** Every self-signup form (patient, therapist, the two
  booking wizards' inline signup, the hospital-referral invite) has a required
  `TermsCheckbox` and sends `signupTermsMetadata()`; the
  `on_auth_user_terms_accepted` trigger on `auth.users` writes the row when the
  account is made (named to sort after `on_auth_user_created`, so the profile
  exists). `/api/patient/register-via-referral` refuses without
  `acceptedTerms: true` and sets the version itself.
- **Anyone without the current version is stopped at the dashboards, never
  at a failed read.** `TermsGate` wraps the patient, therapist and hospital
  dashboard layouts and shows `AcceptTermsScreen` ("Before you continue" for
  a first agreement, "We've updated our Terms" after a change) until
  `/api/account/accept-terms` records it. That covers accounts made before the
  tick box and accounts staff created. A failed read lets the person in
  (`needsTermsAcceptance(undefined)` is false) -- nobody is locked out of
  their care over a database blink -- and a staff member viewing as the
  person is never stopped and can never agree for them (the route answers
  403). Admins are not gated.
- **A booking for a child needs the parent or guardian box, on the server.**
  `validateBookingFor` refuses a family booking under `GUARDIAN_AGE` (18)
  without `guardianConfirmed: true`; the wizard shows the box as soon as the
  age typed is under 18. `/api/appointments/create` records
  `telehealth_consent` (when the wizard sends `telehealthConsent: true`) and
  `guardian_consent` against the new booking, best effort: a failed record is
  logged, never a failed booking. A resumed booking for a child asks again.
- **The admin's patient page shows them.** `PolicyAcceptancesCard` lists
  each agreement with its date and says whether the person has agreed to the
  current Terms; its own read, so a failure says "could not be loaded" rather
  than reading as "never agreed".
- **Tests:** `e2e/terms-acceptance.spec.ts`. Every account a spec creates
  carries `TERMS_METADATA`, and `global-setup` records the fixed QA accounts
  as agreed (`ensureTermsAccepted`) -- otherwise every dashboard spec would
  stop at the gate. A spec that needs an un-agreed account creates one
  without the metadata, as TA-001 does.


- **A session note is bounded: 7,500 characters an answer (owner's decision,
  Dec 2026), 20,000 of free text.** It had no limit, so a 300,000-character answer was stored, and
  every save of a note is also kept for good in the append-only
  `session_note_revisions`, so an oversized note could never be taken back
  out. `SESSION_NOTE_FIELD_MAX_CHARS` / `SESSION_NOTE_FREE_TEXT_MAX_CHARS`
  (`src/lib/sessionNotes.ts`) are read by the route, which refuses with 400,
  and by `SessionNoteDialog`'s `maxLength`. `e2e/health-profile-edge-cases.spec.ts`
  HP-002.

- **Clinical routes check ids and text before they read.** Reports delete,
  assessment-run start, measurements and paediatric exams answered a
  malformed id with 503 "try again", and the admin's Pain Map question edit
  answered a non-text `questionText` with 500. They now check `isUuid` and
  `firstNonTextField` (as in `ops-security.md`) and answer 400. HP-001.
  Edge-case testing found the clinical-access rule holding everywhere it
  was reached: an unassigned therapist, or one only on a cancelled session,
  is refused exams, measurements, exercise plans, diary confirmation,
  assessment runs and notes.
