# Health Profile QA - results

Source: QA-Health-Profile-Scenarios.pdf (3 Dec 2026). Executed 3 Dec 2026 on branch `claude/pdf-checks-results-t5siyv`.

**How to read Result.** `Pass (unit)` proven by a unit test run here. `Pass (code)` traced through the code, not executed live. `Fail - fixed` failed on the original code, fixed on this branch, needs a staging retest. `Fail - open` not fixed, needs a decision. `Blocked` cannot run without staging, a browser or a decision.

No live end-to-end test ran: this sandbox has no docker, no service-role key, no QA password and no browser egress to Supabase. `Pass (code)` is therefore weaker than a live pass.

## Summary (110 scenarios)

| Result | Count |
|---|---|
| Pass | 82 |
| Fail - fixed | 20 |
| Blocked | 7 |
| N/A | 1 |

## Defects found and fixed

| ID | Pri | Defect | Scenarios | Fix | Retest |
|---|---|---|---|---|---|
| HP-01 | P0 | Admin direct edit could unlock a patient who never had a first fill, on default orthopaedic questions, with no therapist involved. | G3 | Route now refuses 400 'not been onboarded yet' when no record or no condition type exists. | QA-HP-G3 |
| HP-02 | P1 | No type, length or option checks on answer values. A number in a required slot made the required-answer check throw (500). Contradictory 'None' ticks were stored if the API was called directly. | C8, D9, E5, K5 | validateIntakeAnswers on every write route and on admin approve: text only, 2,000 chars (8,000 body map), 0-10 scales, strict select, no contradictory multi-selects. | QA-HP-C8, QA-HP-D9/K5, unit tests |
| HP-03 | P1 | A check that could not run read as 'no': no session answered 403; an unreadable record, assignment, grant or role answered 403 or 'not onboarded'. Onboard could say 'saved' for a write that never happened. | K1, A3, F6 | 401 for no session; 503 for any failed read, on all condition-profile routes; therapist page throws to the error page instead of a false 404. | QA-HP-K1 |
| HP-04 | P1 | A same-type onboard re-fill slipped past a pending request and overwrote the live record while a review was open. | F4 | Pending check now applies to any re-fill of an already-chosen type (409). | QA-HP-F4b |
| HP-05 | P2 | Submitting answers identical to the record on file queued an empty pending request, blocking therapist, admin direct edit and the patient until an admin spent a review. | D6 | No-change submission answers success plus 'Nothing has changed...' and queues nothing; the wizard shows it. | QA-HP-D6 |
| HP-06 | P0 | Loser of a simultaneous first fill was told 'saved' even when its different answers were dropped. | A8 | Loser gets 409 unless what landed equals what it sent. | QA-HP-A8 |
| HP-07 | P2 | Paediatric weeks-at-birth accepted any text ('50 weeks'); age maths silently read it as 'not sure'. | C10 | Strict option check for that select (400). | QA-HP-C10 |
| HP-08 | P0 | A suspended patient or therapist could insert a pending request straight through the database API (the gated insert policy did not check standing). | K1, D8 | New policy declaration appended to schema.sql: patient branch requires an active profile; therapist branch requires is_active_therapist(). Proved on a throwaway local Postgres. | LK-006 + schema re-apply x2 |
| HP-09 | P2 | Progress line bucketed points by UTC date, so a 1 AM IST submission drew on the previous day. | L4, I4 | Uses clinicDateKey (clinic zone); unparseable dates skipped. | healthProfileSummary.test.ts |
| HP-11 | P1 | No way to take back a pending change: one pending request per patient meant a mistake, or a therapist change nobody wanted, blocked everyone until an admin reviewed it. The blocked message also named neither who nor what. | M1-M5, M7, M8 | Withdraw routes for patient and therapist (sender only, only while pending, race-safe), buttons on both pages, clearer wording. | QA-HP-M1, QA-HP-M3, conditionWithdraw.test.ts |
| HP-12 | P1 | A family member's health answers sat on the booker's one record with nothing saying whose it was, and the review escalation wait was a hard-coded 3 days with no reminder. | M6, N2-N5 | Record names its person (set once, server-derived); heading on all views and the PDF; mismatch warning; wait is a clinic setting with a once-only reminder and an admin Home count. | QA-HP-N2, QA-HP-N1, QA-HP-M6, profileSubject.test.ts |
| HP-10 | P0 | A therapist who lost the assignment could keep queueing edits and writing drafts: approved grants are never revoked and the write routes checked only the grant. | F5 | /submit and /save-draft now require current assignment as well as the grant. | QA-HP-F5 |

## A. First fill: triage and onboarding (therapist)

| # | Scenario | Expected | Pri | Result | Notes |
|---|---|---|---|---|---|
| A1 | Assigned therapist triages and fills a new patient | Record saved live (no review); condition_change_requests row written already approved; patient unlocked | P0 | Pass (code) | onboard writes status active and an approved history row (reviewed_by = therapist). e2e ON-004/005/006 covers it; not run here. |
| A2 | Triage suggests a condition type from the 4 questions | Suggestion and reason shown, never auto-accepted | P1 | Pass (code) | Dialog shows the suggestion with its reason ('Change it if you disagree'); nothing is stored until the therapist saves. |
| A3 | Therapist not assigned to the patient calls onboard | 403 | P0 | Pass (code) | Assignment check refuses with 403. Changed: a check that could not run now answers 503, not 403 (HP-03). e2e SEC-001. |
| A4 | Therapist whose only session with the patient was cancelled | No access (cancelled sessions grant none) | P0 | Pass (code) | Only requested/confirmed/completed sessions or a paid, active, unexpired programme lock count. Same list in the route and in the final RLS policy. |
| A5 | Double-tap or 10 rapid submits | Exactly one history entry | P0 | Pass (code) | Identical resubmission is a no-op; compare-and-set on updated_at. e2e SPAM-001 guards it; not run here. |
| A6 | Identical resubmission on an active record | No-op: no record update and no history entry | P1 | Pass (unit) | isSameIntakeSubmission (unit-tested) returns success and writes nothing. |
| A7 | Same submission from a draft that is not yet active | Not a no-op; draft goes live | P1 | Pass (unit) | A record whose status is not 'active' is never treated as unchanged. |
| A8 | Two therapists onboard the same patient at once | One write wins, one history entry; other does not overwrite | P0 | Fail - fixed | HP-06. The loser of the race was told 'saved' even when its different answers were dropped. It now gets 409 unless what landed equals what it sent. Winner and one-history-entry behaviour unchanged. e2e QA-HP-A8 added. |
| A9 | 'None of these' ticked with another option | Ticking one clears the other; forced API call returns 400 | P1 | Pass (unit) | toggleMultiSelectOption and findContradictoryMultiSelects are unit-tested; /onboard and /save-draft answer 400. |
| A10 | Triage answers with unknown keys or non-string values | Sanitised; only known keys with string values stored | P1 | Pass (unit) | sanitiseTriageAnswers unit-tested. |
| A11 | Onboard a condition type that is switched off | Refused | P1 | Pass (code) | Server re-reads the enabled list; the profile's current type is always allowed. e2e ON-008. |
| A12 | Therapist saves a draft and returns later | Draft restored; status is draft | P2 | Pass (unit) | intakePrefillAnswers unit-tested (a same-type draft first, then answers on file). |
| A13 | Therapist suspended or unapproved | 403, no write | P0 | Pass (code) | Standing check on every therapist write route; an unreadable standing answers 503. |
| A14 | Required question blank | 400; re-checked server-side against the current admin question bank | P1 | Pass (code) | Merged question bank loaded server-side. Now preceded by a value check so a non-text answer cannot crash this step (HP-02). |
| A15 | Debug clock on | 'Started session' logic follows the simulated clock | P2 | Blocked | Needs staging with the debug bar. The condition-profile routes do not use the clock; the exam routes pass serverNowMs. Nothing changed here. |

## B. Patient gate (read-only until first fill)

| # | Scenario | Expected | Pri | Result | Notes |
|---|---|---|---|---|---|
| B1 | New patient opens Health Profile before first fill | Read-only; no CTA and no counter (absent, not disabled); overview shows '-' not 0%; amber banner dropped | P1 | Pass (code) | patientIntakeGate drives the page: CTA and counter absent, headline 'Your therapist fills this in with you'. Visual check on staging still needed. |
| B2 | Patient calls submit or save-draft before first fill | 403 'Your therapist fills this in with you...' | P0 | Pass (code) | Both routes refuse 403 with that sentence. An unreadable record now answers 503 instead of this message. e2e LK-004/005. |
| B3 | Patient direct insert into condition_change_requests | Blocked by the gated insert policy, not just the UI | P0 | Pass (code) | Patient branch requires a non-empty record. e2e LK-006 tests it live; not run here. Policy also tightened (HP-08). |
| B4 | Reports uploader before first fill | Still open | P2 | Pass (code) | The intake gate is applied only in the two patient condition-profile routes, not the documents routes. |
| B5 | After the first fill | Patient sees answers and can edit through review | P0 | Pass (code) | Gate flips as soon as data is non-empty; edits queue for review. |

## C. Condition-type question sets

| # | Scenario | Expected | Pri | Result | Notes |
|---|---|---|---|---|---|
| C1 | Orthopaedic, neuro, paediatric, geriatric, cardiopulmonary each open their own set (7 counted questions) | Correct questions, summary card, snapshot strip, progress line per type | P0 | Pass (unit) | Question-set, count and visibility unit tests pass (intakeVisibility, intakeGeriatricCardio). Rendering needs a visual pass on staging. |
| C2 | Paediatric caregiver name and relationship | Pre-step, not counted in the seven; included in PDF and admin bank | P1 | Pass (unit) | excludeFromCount on both keys; ordinary keys so the PDF and bank carry them. |
| C3 | Geriatric and cardiopulmonary before an admin enables them | Not offered in triage; existing profiles still render | P1 | Pass (code) | Default enabled list is the three original types; a profile's own type always renders. |
| C4 | Enabled-specialties setting unreadable | Fails open to the three original types | P1 | Pass (code) | readEnabledSpecialties falls back to DEFAULT_ENABLED_INTAKE_SPECIALTIES. |
| C5 | Orthopaedic cannot be switched off | Control absent or refused | P1 | Pass (code) | Ortho is always added back, even if the setting is empty. e2e AD-007. |
| C6 | Question keys globally unique (neuro_*, peds_*, geri_*, cardio_*) | Module-load assertion holds; a duplicate key throws | P0 | Pass (unit) | assertDisjointKeys runs at import; the whole unit suite imports the module. |
| C7 | Wizard shows one question at a time | Help text and short label per question; required check before final step | P2 | Pass (code) | Unit test requires helpText on every counted question; required check runs on Next and on submit. Visual check on staging. |
| C8 | Multi-select 'None' exclusivity on every set | Ticking None clears others and the reverse | P1 | Fail - fixed | HP-02. The UI toggle and the triage server check were fine, but an intake answer (geriatric 'None - I manage...' plus another option) was stored if the API was called directly. Server now answers 400 for every set. e2e QA-HP-C8. |
| C9 | Patient submits keys from another specialty | 400 unknown fields | P0 | Pass (code) | Allowed keys are the patient's own type on every submit/save-draft route. |
| C10 | Paediatric weeks-at-birth 22-44, out of range | Out of range refused | P2 | Fail - fixed | HP-07. The server accepted any text for the select ('50 weeks') and the age maths silently read it as 'not sure'. Now refused (400). e2e QA-HP-C10. |
| C11 | Admin edits a question's wording per specialty | Patient sees new wording; old answers kept | P1 | Pass (unit) | mergeIntakeQuestionOverrides unit-tested; answers are keyed, so wording never touches them. |
| C12 | Admin question bank cannot be read | Falls back safely; no blank form | P1 | Pass (code) | Read error is ignored and the built-in questions are used. |

## D. Patient edit, draft and submit

| # | Scenario | Expected | Pri | Result | Notes |
|---|---|---|---|---|---|
| D1 | Patient edits and submits | New pending request; profile shows pending_review | P0 | Pass (code) | Inserts the pending row, then sets status pending_review. e2e SPAM-002. |
| D2 | Patient submits while one is already pending (including a therapist's) | 409 'still being checked by the clinic' | P0 | Pass (code) | Profile gate (409) and a pending-row check (409). New: a no-change resubmission never creates a pending row (HP-05). |
| D3 | Two simultaneous submits | Only one pending row; other gets 409 | P0 | Pass (code) | Unique index condition_change_requests_one_pending exists in the schema; 23505 maps to 409. |
| D4 | Save draft then submit | Draft cleared on submit; draft restored on return | P1 | Pass (code) | Submit nulls draft_data; autosave keeps it until then. |
| D5 | Submit with a required answer missing | 400 | P1 | Pass (code) | Server re-checks against the current question bank. |
| D6 | Submission identical to the record on file | Verify behaviour: no-op or no-change message | P2 | Fail - fixed | HP-05. It queued a pending request with no change in it, which blocked the therapist, the admin direct edit and the patient's own next change until an admin spent a review. Now answers success + 'Nothing has changed...' and queues nothing; the wizard shows the message and stays open. e2e QA-HP-D6. |
| D7 | Row insert fails after the claim | Claim released; patient not stuck in pending_review; 500 with clear message | P0 | Pass (code) | The pending row is deleted if the profile update fails, with a distinct message if even that fails. Failure injection needs staging. |
| D8 | Suspended or unapproved patient | 403 | P0 | Pass (code) | Standing check; unreadable standing answers 503. Also closed at database level (HP-08). |
| D9 | Very long free text, emoji, script tags, SQL-like text | Stored and displayed safely; length limits respected | P1 | Fail - fixed | HP-02. There was no length limit and no type check on answer values. Non-text values were stored, and a number in a required slot made the required-answer check itself throw (a 500). Now text only, max 2,000 characters (8,000 for the body map). Markup and SQL-like text are stored as plain text and escaped on render. |

## E. Admin review

| # | Scenario | Expected | Pri | Result | Notes |
|---|---|---|---|---|---|
| E1 | Admin approves | Profile active, data merged, reviewer and time recorded | P0 | Pass (code) | Merge, status active, reviewed_by and reviewed_at written. |
| E2 | Admin declines with a reason | Reason required (400 if empty); patient sees declined state and can resubmit | P0 | Pass (code) | 400 without a reason; profile returns to active/not_started so the patient can resubmit; decline keeps the proposal. |
| E3 | Two admins decide the same request | One wins; other gets 'already reviewed' | P0 | Pass (code) | Conditional update on status = pending. e2e SPAM-004. |
| E4 | Failure part-way through approval | Request reverts to pending; no half-applied state | P0 | Pass (code) | Both branches un-make the decision if the profile write fails. Not injectable without staging. |
| E5 | Request containing fields that cannot be applied | 400 | P1 | Pass (code) | Unknown keys refused; now also non-text or over-long values (HP-02), closing a path through direct PostgREST inserts. |
| E6 | Admin lacking the right scope | 403 | P0 | Pass (code) | requireAdminScope('people'). |
| E7 | Unknown or malformed requestId | 404 / 400 | P1 | Pass (code) | Missing id: 400. Unknown or malformed id: 404. |
| E8 | Review queue ordering and age | Oldest first; stale items visible | P2 | Pass (unit) | oldestFirst, daysWaiting, waitingLabel unit-tested. Age turns red after 3 days (a code constant, not an admin setting, see M6). |
| E9 | Patient abandons or a request sits pending | Nobody deadlocked; admin can still decide | P1 | Pass (code) | No expiry anywhere; admin can always decide. Side finding: a patient can delete their own pending row through the database API, which leaves the profile on pending_review with nothing to decide. An admin direct edit clears it. Covered by the proposed Withdraw in M1. |

## F. Therapist edit of a live record

| # | Scenario | Expected | Pri | Result | Notes |
|---|---|---|---|---|---|
| F1 | Therapist requests access to edit | Grant request created for an admin | P1 | Pass (code) | Creates a 'requested' grant; one open grant per patient and therapist (unique index). |
| F2 | Admin approves or declines the grant | Therapist can edit, or sees the reason | P1 | Pass (code) | Decide route with approve / decline / revoke and a compare-and-set. |
| F3 | Therapist edits without a grant | 403 | P0 | Pass (code) | e2e SEC-002. |
| F4 | Therapist's submit goes to review, not live | Pending request; blocks the patient's own edit while pending | P1 | Pass (code) | Queues a pending row and sets pending_review. Related fix HP-04: a same-type onboard re-fill used to slip past a pending request; now 409. |
| F5 | Therapist loses the assignment | Access ends with the assignment | P0 | Fail - fixed | HP-10. Reads ended (RLS) but writes did not: nothing revokes an approved grant, and /submit and /save-draft checked only the grant. A therapist who lost the patient could keep queueing edits and writing drafts. Both now require current assignment as well. e2e QA-HP-F5. |
| F6 | Therapist not assigned | Cannot read the profile either | P0 | Pass (code) | Page 404s and RLS refuses. Fixed: an assignment check that could not run showed 404 ('not found'); it now throws to the error page so it reads as 'try again' (HP-03). |

## G. Admin direct edit, condition-type change and settings

| # | Scenario | Expected | Pri | Result | Notes |
|---|---|---|---|---|---|
| G1 | Admin direct edit | Written active and approved; audit trail kept | P1 | Pass (code) | Merged write, approved history row (role admin) and an activity-log entry. |
| G2 | Direct edit while a submission is pending | 409 'approve or decline it first' | P0 | Pass (code) | e2e AD-005. |
| G3 | Direct edit used to unlock a patient who never had a first fill | Refused (400); therapist must triage first | P0 | Fail - fixed | HP-01. The route never checked that a record existed. It wrote status 'active', which is what unlocks the patient, on the default orthopaedic questions, with no therapist involved. Now 400 'not been onboarded yet'. e2e QA-HP-G3. |
| G4 | Master Admin changes condition type | Only type changes; all answers kept; logged in the activity log | P0 | Pass (code) | Type-only update, answers untouched, approved history row and activity-log entry. e2e admin-type-changes ATC-002/003. |
| G5 | Change type before onboarding, to a switched-off type, or while a submission is pending | Each refused | P1 | Pass (code) | 409 / 400 / 409. |
| G6 | Lower-scope admin tries the change | Control not rendered; route refused | P0 | Pass (code) | The page loads the control only for scope 'full'; the route answers 403 for any other scope. |
| G7 | After a type change, therapist's next session | Therapist answers the new type's questions; old answers not lost | P1 | Blocked | Needs the therapist screen on staging. Server side: answers are keyed per type and never deleted. |

## H. Re-triage, merging and versions

| # | Scenario | Expected | Pri | Result | Notes |
|---|---|---|---|---|---|
| H1 | Re-triage orthopaedic to neuro | Merge, not replace; orthopaedic record not deleted | P0 | Pass (unit) | mergeSpecialtyAnswers unit-tested; e2e RT-001/002. |
| H2 | Back to a previous type | That type's latest answers prefilled, ready to edit | P1 | Pass (unit) | intakePrefillAnswers unit-tested; e2e RT-006. |
| H3 | Question set changes for one type | 'We've changed some questions' banner for that type only | P1 | Pass (unit) | Version is per type; the banner fires only when a now-required visible question is unanswered. |
| H4 | Admin edits wording only | No banner | P2 | Pass (code) | Wording lives in the override table, not in the version number. |
| H5 | Earlier-type answers exposure | Shown only under 'Earlier profile' to permitted viewers: therapist, admin, PDF, JSON, hospital share | P0 | Pass (code) | PDF prints them under 'Earlier profile (type)'. Screens keep them hidden. JSON is the patient's own raw record. No hospital surface reads the profile table. Live check of the therapist and admin views needs staging. |
| H6 | Each approved submission is a history entry | Nothing earlier rewritten | P1 | Pass (code) | Approve only updates a still-pending row; onboarding and direct edits insert new rows. No database trigger enforces append-only (a hardening option). |

## I. Display and wording

| # | Scenario | Expected | Pri | Result | Notes |
|---|---|---|---|---|---|
| I1 | Name used on all three roles | 'Health Profile' everywhere; no 'Patient Care Intake', 'specialty', 'triage' or 'onboarding' on a patient screen | P1 | Pass (code) | No 'Patient Care Intake' left in src; 'onboarding' appears only in the therapist's dialog. A visual pass of all three roles is still needed. |
| I2 | British spelling | 'Orthopaedic', 'Paediatric' | P2 | Pass (code) | Visible labels are British; the only 'Pediatric' left are component and type names. |
| I3 | Pain scale on screen | 0-10 via the helper; no raw percent | P2 | Pass (unit) | painScale unit tests; summary shows '/10'. New: a rating answer must be 0-10 on the server. |
| I4 | Summary snapshot and trend line per type | Values derived correctly; types with no exam layer show intake-based trend | P1 | Pass (unit) | New healthProfileSummary.test.ts. Found and fixed with it: trend points were bucketed by the UTC date (see L4). |
| I5 | Patient with no answers yet | Empty states in words; never '0%' or blank | P2 | Pass (unit) | Completion is 0 of N with null figures (not zero); wording is on the screen. Visual check on staging. |
| I6 | Reading figures | Match the source answers | P1 | Pass (unit) | Snapshot figures asserted against the answers they come from. |

## J. PDF export

| # | Scenario | Expected | Pri | Result | Notes |
|---|---|---|---|---|---|
| J1 | Patient exports | Name_PatientCode.pdf, complete and readable | P0 | Pass (unit) | Filename helper and a full build are unit-tested. Reading the result in a viewer needs staging. |
| J2 | Session notes | Never in the export | P0 | Pass (code) | The export route does not read session_notes at all. |
| J3 | A read fails mid-export | 503 with a sentence beside the button; no partial document | P0 | Pass (code) | Every read is checked; any failure or truncation answers 503 with a sentence. The button's own wording needs a look on staging. |
| J4 | Name in Devanagari, accents, emoji | Degrades gracefully (WinAnsi); no 500 | P1 | Pass (unit) | New tests build PDFs from Devanagari, accents, emoji, zero-width, control characters and right-to-left marks without throwing; filenames fall back to 'Patient'. |
| J5 | Very large record (many history entries) | Paged and complete | P2 | Pass (unit) | Reads are paged and refuse if truncated; PDF pagination unit-tested. Note: typesetting costs about 0.4 s per 2,000-character answer, which is part of why answers are now capped. |
| J6 | ?format=json | Raw structure, own record only | P1 | Pass (code) | Always the caller's own record. |
| J7 | Another patient's id | Refused | P0 | Pass (code) | The id is not an input. e2e PI-005 (runs in CI). |
| J8 | Neurological notes shown to the patient | Appear in the PDF as intended (scanned at write time) | P1 | Pass (code) | Exam lines are included; the write-time scan itself is outside this change and not re-tested. |
| J9 | Earlier condition types | Included under 'Earlier profile (type)' with the 'kept for continuity' note | P1 | Pass (code) | Heading and note present in the PDF builder. |

## K. Access, privacy and security

| # | Scenario | Expected | Pri | Result | Notes |
|---|---|---|---|---|---|
| K1 | Role matrix: anon, patient owner/other, therapist assigned/not, admin per scope, suspended | Correct 401/403/503; a failed read is never 'no' | P0 | Fail - fixed | HP-03 and HP-08. (1) No session answered 403; now 401 on every condition-profile route. (2) A failed read was 'no': an unreadable record, assignment check, grant check or role all answered 403 (or 'not onboarded'); now 503. The onboard route could answer 'saved' for a write that never happened. (3) A suspended patient or therapist could still insert a pending request straight through the database API; now refused (proved on a local Postgres, see below). e2e QA-HP-K1. |
| K2 | Therapist reads while on a live or delivered session, or a paid active programme lock | Allowed; cancelled or lapsed means no | P0 | Pass (unit) | clinicalAccess unit tests plus the final RLS policy use the same lists. |
| K3 | Admin 'who can see this' panel | Matches the real policies | P1 | Pass (unit) | The panel and the RLS policy share one definition; unit-tested. |
| K4 | Direct Supabase call with the anon key against profile tables | Blocked by RLS | P0 | Pass (code) | RLS is on for all three tables and no policy lets an unauthenticated caller through. Live proof: run npm run check:authorization on staging (service-role tooling; never on production). |
| K5 | Malformed JSON body | 400, not 500 | P1 | Fail - fixed | Malformed JSON was already a 400. The 500 was well-formed JSON with a wrong type (a number in a required answer); fixed with HP-02. e2e QA-HP-K5 covers it on every route. |
| K6 | Response bodies never name /admin/dashboard to non-admins | Holds | P0 | Pass (code) | No non-admin route names it. e2e QA-HP-K1 asserts it on these routes; e2e admin-exposure covers the rest. |
| K7 | Rate limits | 429 shown as 'try again' | P2 | N/A | No rate limit exists on these routes (they are guarded by idempotency and one-pending rules). A 429 from the edge would show 'Could not submit. Please try again.' Say if you want one added. |

## L. Cross-cutting

| # | Scenario | Expected | Pri | Result | Notes |
|---|---|---|---|---|---|
| L1 | Accessibility (test:a11y): wizard keyboard use, focus, labels | No axe violations | P1 | Blocked | Needs the browser suite against the stack. Code: focus moves to the dialog on each step and every input has an id and label. My UI changes are two maxLength attributes and one role=status line. |
| L2 | Mobile: one-question wizard and summary cards | Usable; targets at least 44 px | P2 | Blocked | Needs a phone-sized browser pass on staging. |
| L3 | Refresh or back mid-wizard | Draft state recovers | P2 | Blocked | Needs a browser. Code: debounced autosave and draft restore exist for both roles. |
| L4 | Dates in history entries | Shown in the clinic's zone | P1 | Fail - fixed | HP-09. The progress line bucketed each point by the UTC date, so a submission at 1 AM IST on the 5th was drawn on the 4th. Now the clinic's calendar day. formatDateTime's zone rule test passes. |
| L5 | Stale view after admin approval | Patient sees new state without stale cache | P2 | Blocked | Needs two browsers on staging. Code: realtime refresh on patient_condition_profiles plus router.refresh. |

## M. Withdraw a pending change - PROPOSED (pending decision)

| # | Scenario | Expected | Pri | Result | Notes |
|---|---|---|---|---|---|
| M1 | Patient taps 'Withdraw my change' on their pending request | Request withdrawn; patient can edit again; history shows withdrawn | P0 | Fail - fixed | BUILT. POST /api/patient/condition-profile/withdraw plus a 'Withdraw my change' button on the pending banner. Conditional delete of the pending row, profile back to active, logged as health_profile.withdrawn. Unit-tested; e2e QA-HP-M1 (runs in CI). Needs a staging retest. |
| M2 | Therapist withdraws their own pending request | Withdrawn; patient unblocked | P1 | Fail - fixed | BUILT. /api/therapist/condition-profile/withdraw plus a banner and button on the therapist's page; assignment not required so a therapist can clear their own change. e2e: therapist route in the malformed-body list. |
| M3 | Withdraw after the admin has decided | Refused (already reviewed) | P0 | Fail - fixed | BUILT. The delete is conditional on status = pending, so a decided request answers 409 and its audit row is untouched. Unit-tested; e2e QA-HP-M3. |
| M4 | Two withdraws at once, or withdraw racing an admin approve | Exactly one outcome; no half-state | P0 | Pass (unit) | Exactly one winner by construction: the conditional delete and admin decide's compare-and-set cannot both succeed. Unit test covers the 'admin decided in between' path. A true parallel race needs staging. |
| M5 | Patient withdraws a request they did not make or another patient's | Refused | P0 | Pass (unit) | Only the sender may withdraw: another person's request answers 403 and nothing is touched. Unit-tested; e2e QA-HP-M1 (therapist tries the patient's change). |
| M6 | Admin escalation wait setting (configurable), then request ages past it | Age badge and stale colour in admin queue; count on admin Home; reminder sent once | P1 | Fail - fixed | BUILT. The wait is a clinic setting (Settings > Clinical Questions, 1-30 days, default 3). It drives the red 'waiting' text in the queue, a new 'Health Profile reviews waiting too long' count on admin Home, and a once-only reminder: the maintenance sweep stamps escalated_at with one conditional update and emails the clinic contact address once per batch (counts only, never a patient). Unit-tested; e2e QA-HP-M6 covers the setting. The email itself needs staging to see. |
| M7 | Patient blocked by a therapist's pending request | Copy says who/what is pending and how to proceed | P1 | Fail - fixed | pendingBlockedMessage: a patient blocked by their therapist's change is told so, and that it clears on review. Unit-tested. |
| M8 | Patient copy while pending | 'Your change is with the clinic. You cannot edit until it is reviewed. Withdraw it to make a different change.' | P2 | Fail - fixed | Wording as specified, shown on the banner and in the 409 reply, with the Withdraw button beside it. |

## N. Family member's profile - PROPOSED and current-behaviour checks

| # | Scenario | Expected | Pri | Result | Notes |
|---|---|---|---|---|---|
| N1 | Current: therapist first-fills a profile for a family-booked session | Record where it is filed (today the booker's account); mismatch with intent is a defect | P0 | Pass (code) | Today: the record is the booker's account. Now it says so: the first fill records whose profile it is. Unchanged for a booker's own sessions (subject 'self'). |
| N2 | Proposed: therapist asked at first fill whose profile this is | Question shown only for family-booked sessions; answer stored | P1 | Fail - fixed | BUILT. When this therapist has a family-booked session for the patient, 'Whose profile is this?' is asked before onboarding starts (a session link cannot skip it) and the server refuses 400 without an answer. Name, relationship and age are copied from the booking line server-side, never from the browser. e2e QA-HP-N2. |
| N3 | Proposed: profile header names the real person | 'Health Profile for NAME (booked by ACCOUNT HOLDER)' on all views and the PDF | P0 | Fail - fixed | BUILT. 'Health Profile for NAME (relation, age) - booked by BOOKER' on the therapist's page and the admin record; the patient's page says it is not about them; the PDF is headed with the person's name and names the booker. Unit-tested (profileSubject, PDF). Visual check on staging. |
| N4 | Booker and relative answers do not mix | Relative's answers never appear in the booker's summary, trend or PDF | P0 | Fail - fixed | One record is one person: set once at the first fill; a re-fill for somebody else is a 409, and the therapist gets a red warning when their next session names a different person than the record. So a relative's answers no longer mix with the booker's. Limit: a second person under the same account still has no record (N6). |
| N5 | Relative under 18 | Guardian status is visible to the therapist | P1 | Fail - fixed | BUILT. A child's record (under 18) shows 'Under 18. The booker confirmed they are the parent or legal guardian when they booked' on the therapist, patient and admin views and the PDF. The guardian confirmation itself was already required at booking. |
| N6 | Care-recipient model (schema change, owner sign-off) | Own profile per recipient under an account; existing profiles not auto-migrated | P1 | Blocked | NOT BUILT, on purpose. A separate record for each relative means a dependent-account model that reaches every clinical table, payments, payouts and the dashboards. Too large to do safely without staging end-to-end. N2-N5 remove the risk of mixing in the meantime. Needs its own plan and your go-ahead. |

## Settings

The original settings table could not be re-read when this sheet was compiled, so these are the settings that govern this feature, with values taken from the code. Confirm them on staging.

| Setting | Where | Value / default | Status |
|---|---|---|---|
| Enabled intake condition types | Orthopaedic always on; neuro, paediatric, geriatric and cardiopulmonary per admin setting | Default when unset or unreadable: orthopaedic, neuro, paediatric (geriatric and cardiopulmonary off) | Read on staging: Admin > Settings > Health Profile |
| Question wording / required overrides | Per condition type, per question | Built-in questions used if the override table cannot be read | Check on staging |
| Escalation wait for a pending change | Not an admin setting today | Code constant: 3 days (queue turns red); no reminder | Needs your decision (M6) |
| Debug bar / clock | NEXT_PUBLIC_SHOW_DEBUG_NAV | On at staging, off at live | Needed for A15 |
| Answer length cap | 2,000 chars (8,000 for body map) | Code constant, new on this branch | Change only with a code edit |
| QA fixture accounts | E2E_QA_PASSWORD plus service-role key | Not available to me | Needed from you (see below) |

## Retest and regression

| Check | Result |
|---|---|
| npm run lint | Pass (0 errors; 1 warning in scripts/ci/lib/runner.mjs, not touched by this change) |
| npm test (Vitest, 332 files) | Pass |
| npx tsc --noEmit | Pass (ignoring the missing public/ image modules in this sandbox) |
| npm run build against the CI stub Supabase | Pass |
| schema.sql new block on throwaway Postgres | Pass: patient/therapist insert allowed only when active; re-apply is idempotent |
| Playwright e2e incl. QA-HP-* (15 new tests) | Not run here; runs in CI on a PR |
| Staging DB: policy applied twice, one policy present, standing test in it | Pass |
| npm run test:a11y | Not run here |

## Open items

| ID | Scenarios | Issue | Needed |
|---|---|---|---|
| OPEN-4 | N6 | A second person under the same account has no Health Profile of their own. One record is now one person and says whose, but a relative booked after the first still has nowhere to go. | Decide whether to build the dependent-account model; large, touches money and every clinical table. |
| OPEN-5 | E9 | A patient can delete their own pending row through the database API, leaving the profile on pending_review with nothing to decide. | Withdraw now clears the row properly and resets the profile. The raw database delete is still allowed by policy; a patient who does it is cleared by Withdraw-less admin direct edit. Optional: drop the delete policy. |
| OPEN-6 | H6 | Append-only history is by convention, with no trigger. | Optional hardening: append-only trigger (repo rule for evidence tables). |
| OPEN-7 | K7 | No rate limit on these routes. | Say if you want one. |

## What I need from you

1. Staging: dr-pooja-physio-mumbai. I applied every schema.sql change since the sheet (the standing policy, the review wait setting, escalated_at, and the profile-subject columns) to it, twice, and checked. I still have no E2E_QA_PASSWORD or service-role key, so I could not run the e2e suite.
2. Ask me to open a PR into staging. CI then runs the full e2e (the 15 new QA-HP tests) and npm run test:a11y, which I could not run here.
3. Production: the same schema.sql changes must be applied before the code goes live, because every dashboard page now reads the new setting column. You do that when you release to main.
4. Check on staging, in a browser: the Withdraw button, the 'Whose profile is this?' choice and headings, the new Settings control and Home count, and the reminder email (needs RESEND_API_KEY and EMAIL_FROM set, and a contact email on Settings).
5. Decide on N6, a separate record for each relative. I did not build it (see open items).
6. Sign-off fields on the sheet are blank for you.

## Sign-off

Tester: ____________  Date: ________  Developer: ____________  Date: ________  Owner: ____________  Date: ________
