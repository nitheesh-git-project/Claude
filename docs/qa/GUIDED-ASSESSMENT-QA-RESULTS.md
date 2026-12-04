# Guided check - QA results

Source: "QA Test Scenarios: Guided Assessment" (online video session lifecycle,
sections A-L). Executed against the **test** Supabase project and the local
build, on branch `claude/pdf-checks-qa-validation-kgo18q`. Production was not
touched.

## How to read the Result column

| Result | Meaning |
| --- | --- |
| **Pass** | Behaved as the row expects. Evidence names the spec or unit test that proves it. |
| **Fixed** | A defect was found, fixed in this change and retested. |
| **Pass (code)** | Read against the code and the unit tests; no browser run. |
| **Manual** | Needs a person, a second device or a real call. Listed in "Needed from you". |
| **Proposed -> Built** | Section L gates that were only proposals; now built (see notes). |

Evidence keys: `AR-` = `e2e/assessment-run.spec.ts`, `AC-` =
`e2e/assessment-cockpit.spec.ts`, `AQ-` = `e2e/assessment-qa-sweep.spec.ts`
(new), `MS-` = `e2e/measurements.spec.ts`, `SP-` = `e2e/session-prep.spec.ts`,
unit = Vitest under `src/lib`.

## Defects found and fixed

| Id | Row | Defect | Fix |
| --- | --- | --- | --- |
| D-1 | A5 | A **home visit** counted as a started video session, so a guided *video* check could start on it. | `hasStartedSessionWithPatient(..., { videoOnly: true })` on the start route, `requireOpenRun`, the cockpit page and the chart entry. Test AQ-001. |
| D-2 | J1, K3 | The companion doors (`companion-seen`, `/api/patient/assessment-display`) answered an anonymous caller with 403. | 401 for no session. A failed `site_settings` read on a clinical gate is now 503, not 403. Test AQ-011. |
| D-3 | G9 / L4 | "Anything to watch" lines added during a run were lost on refresh. | `src/lib/watchLines.ts` (session-local store, 300 chars a line), wired into `SessionCockpit` and `FinishedPanel` (placeholder while the note loads). |
| D-4 | L5, L7, B5 | A red-flag yes showed no emergency guidance; the patient's screen said only that the test paused. | `emergencySteps.ts`, `EmergencyPanel`, `/api/therapist/assessment-runs/emergency` (audit action `assessment_run.emergency_shown`); the patient's screen holds on *stay where you are* and never says why. Tests AC-008, AQ-007, `emergencySteps.test.ts`. |
| D-5 | L6, D6 | A borderline reading (just inside a limit) passed silently. | `borderlineReadings` + a *measure again after a minute* line in `restingPreview`. The server check stays the only gate. `cockpit.test.ts`. |
| D-6 | L1, L2 | No record of who verified which protocol; nothing stopped an unverified protocol being offered. | `protocolSignOff.ts` registry + a 409 `not_signed_off` gate on start. **Gate is OFF by default** so no patient loses the feature; flip after sign-offs. `protocolSignOff.test.ts`. |
| D-7 | I7 | User-visible sentences said "assessment". | Sentences now say "guided check" (API refusals, cockpit, start panel, exercise plan). Table and file names keep the old word. |
| D-9 | K1 | (found by `npm run test:a11y`, present before this change) the country picker on `/book` showed no visible focus indicator (WCAG 2.4.7). | `CountryPicker.tsx` gets a `focus-visible` outline. A11Y-002 green. |
| D-8 | AQ-010 | (test defect) the delete-guard test could pass vacuously on a run with no events. | The test now picks a run that has events. |

No schema change. No new environment variable.

## Run summary

| Gate | Result |
| --- | --- |
| `npm run lint` | 0 errors (1 pre-existing warning in `scripts/ci/lib/runner.mjs`) |
| `tsc --noEmit` | clean |
| `npm test` (Vitest) | 333 files, 3923 tests pass |
| Regression: `assessment-cockpit` (AC-001..008), `assessment-run` (AR-001..008), `measurements` (MS-001..008) | 26 / 26 pass |
| New sweep `assessment-qa-sweep` (AQ-001..013) + `session-prep` (GR-001..004) | 17 / 17 pass |
| `npm run test:a11y` | 24 / 24 pass |

## Section A - Entry and start

| Row | Result | Evidence / note |
| --- | --- | --- |
| A1 | Pass | AC-002; join window judged on the debug clock (`guidedAssessmentEntry.test.ts`). |
| A2 | Pass | AC-002, AR-001. |
| A3 | Pass | AR-002, AC-007 (404 page for an unassigned therapist). |
| A4 | Pass | AQ-004. |
| A5 | **Fixed** | D-1; AQ-001. |
| A6 | Pass | AQ-001 (cancelled -> 403 `not_assigned`; a cancelled session gives no clinical access). |
| A7 | Pass | AR-001 (409 `run_in_progress` returning the open run). |
| A8 | Pass | AQ-004 (a colleague ends another's left-open run). |
| A9 | Pass | AQ-004 (two simultaneous starts -> one run; partial unique index). |
| A10 | Pass | AQ-003, AQ-013. |
| A11 | Pass | AQ-003, AQ-013. |
| A12 | Pass | AQ-002 (explained, no crash); a malformed id is 400. |
| A13 | Pass (code) | `StartPanel` "Before you start"; `cockpit.test.ts`. |
| A14 | Pass (code) | Parkinson's ON/OFF prompt; `cockpit.test.ts`, MS-001. |
| A15 | Pass | AQ-005. |

## Section B - Safety

| Row | Result | Evidence / note |
| --- | --- | --- |
| B1 | Pass | AR-003, AC-003. |
| B2 | Pass | AQ-006 (only the summary stays open). |
| B3 | Pass | AQ-006 (409 `red_flag_locked`). |
| B4 | Pass | AR-003, AQ-006. |
| B5 | **Fixed** | D-4 (End the guided check + Add to Anything to watch + emergency steps). AC-008. |
| B6 | Pass | D-3; line waits for the note, not stored until the note is saved. |
| B7 | Pass (code) | Script built from its own question count (`assessmentRun.test.ts`). |

## Section C - Gates on a save

| Row | Result | Evidence / note |
| --- | --- | --- |
| C1 | Pass | AR-003. |
| C2 | Pass | AR-004. |
| C3 | Pass | AQ-008. |
| C4 | Pass | AQ-008. |
| C5 | Pass (code) | `read_from` rule in `checkRunSave`; label in table/PDF covered by `measurements` unit tests. |
| C6 | Pass | AR-002, AQ-011. |
| C7 | Pass | AQ-008 (late link refused); `assessmentRun.test.ts` (`protocol_changed`; abandon still allowed). |
| C8 | Pass (code) | `cockpit.test.ts`. |
| C9 | Pass | AQ-008 (out-of-range and non-numeric -> 400, nothing stored). |
| C10 | Pass | `assessment-run.spec.ts` (admin route refuses a `runId`, `run_is_therapist_only`), MS-002. |
| C11 | Pass | MS-001, MS-003, MS-004 (reading outside a run unchanged). |
| C12 | Pass (code) | Every refusal carries a sentence; 503 reads "couldn't check" (`couldNotCheck`). Wording now "guided check" (D-7). |
| C13 | Pass | AR-003/AR-004; each call is idempotent (`duplicate: true`). |
| C14 | Pass | AQ-008. |

## Section D - Heart and lung safety

| Row | Result | Evidence / note |
| --- | --- | --- |
| D1 | Pass | AQ-009 (computed from this run's saved values only). |
| D2 | Pass | AR-007, AQ-009 (`cardio_check_not_recorded`). |
| D3 | Pass | AR-007 (`cardio_red_flag`). |
| D4 | Pass | AR-007 (told why, not "tick the set-up"). |
| D5 | Pass | AQ-009 (patient's own oxygen limit). |
| D6 | **Fixed** | D-5; labelled *Preview only*. |
| D7 | Pass (code) | `cockpit.test.ts` (countdown, Rest/Get ready). |
| D8 | Pass | AQ-013 (no 6-minute walk in a video protocol). |
| D9 | Pass (code) | `cardioSafety.test.ts` (range only with a recorded max). |

## Section E - Cockpit

| Row | Result | Evidence / note |
| --- | --- | --- |
| E1 | Pass (code) | `cockpit.test.ts`; AC-006 at 390 px. |
| E2 | Pass | AC-003. |
| E3 | Pass | AR-003 (`not_skippable`). |
| E4 | Pass | AC-004, AR-005. |
| E5 | Pass | AR-005. |
| E6 | Pass (code) | `cockpit.test.ts`. |
| E7 | Pass (code) | `cockpit.test.ts`. |
| E8 | Pass (code) | `cockpit.test.ts` (never while typing or in a dialog). |
| E9 | Pass (code) | `cockpit.test.ts`. |
| E10 | Pass (code) | `cockpit.test.ts` (a safety fact is never carried). |
| E11 | Pass (code) | Busy guard in `SessionCockpit`; server side idempotent (`duplicate`). **Manual** double-tap confirmation recommended. |
| E12 | Manual | Needs a real call to judge speed. |
| E13 | Manual | 640-800 px beside Meet; AC-006 proves 390 px only. |

## Section F - Patient screen (companion)

| Row | Result | Evidence / note |
| --- | --- | --- |
| F1 | Pass | AC-001. |
| F2 | Pass | AC-005, AR-006. |
| F3 | Pass (code) | `companionScreen.test.ts`. |
| F4 | Pass | AR-006, AQ-007. |
| F5 | Pass (code) | `validateLiveDisplay` unit tests. |
| F6 | Manual | Realtime-down polling and "Reconnecting" need a network-cut run. |
| F7 | Pass (code) | `UNREADABLE_TEXT` / `showsUnreadable()` unit tests. |
| F8 | Pass (code) | `clockShown` against `serverNow`. |
| F9 | Pass (code) | Clock is not a live region. |
| F10 | Pass (code) | Fifteen-minute rule, unit tested. |
| F11 | Pass | AQ-011. |
| F12 | Pass | AR-006b. |
| F13 | Pass (code) | "did not update" + Try again, `SessionCockpit`. |
| F14 | Pass (code) | Tour suppressed over a live screen. |
| F15 | Pass (code) | Picture scales, nothing marked. |

## Section G - Summary and wrap-up

| Row | Result | Evidence / note |
| --- | --- | --- |
| G1 | Pass (code) | `assessmentSummaryDraft.test.ts`, `cockpit.test.ts`. |
| G2 | Pass (code) | Milestone route re-checks; nothing auto-marked. |
| G3 | Pass | AR-008. |
| G4 | Pass (code) | Teach tool; `exercisePlan.test.ts`. |
| G5 | Pass (code) | After a safety yes only the summary is open (AQ-006). |
| G6 | Pass (code) | Order note -> summary -> closed. |
| G7 | Pass (code) | Prefill never overwrites the therapist's text. |
| G8 | Pass (code) | `?wrapup=runId`. |
| G9 | **Fixed** | D-3. |
| G10 | Pass (code) | Same refusals as a normal Done. |
| G11 | Pass | AQ-004 (abandon by owner or now-assigned). |
| G12 | Pass | AQ-010 (trigger). |
| G13 | Pass | AQ-010 (no delete, no rewrite, even by the service role). |

## Section H - Around the call

| Row | Result | Evidence / note |
| --- | --- | --- |
| H1 | Pass | AQ-012, SP-*. |
| H2 | Pass | AQ-012. |
| H3 | Pass | AQ-012. |
| H4 | Pass (code) | `sessionPrep.test.ts`. |
| H5 | Pass (code) | `bookingEmails.test.ts`. |
| H6 | Pass (code) | `sessionRecap.test.ts`. |
| H7 | Pass (code) | Patient's own client only. |

## Section I - Protocols and wording

| Row | Result | Evidence / note |
| --- | --- | --- |
| I1 | Pass | AQ-013, `sessionProtocols.test.ts`. |
| I2 | Pass | AQ-013 (every protocol starts for its own condition type). End-to-end clinical walk-through per protocol is **Manual** (physio). |
| I3 | Pass | AQ-013. |
| I4 | Pass | `sessionProtocols.test.ts` (licensed scales never in a protocol). |
| I5 | Pass | `sessionProtocols.test.ts`. |
| I6 | Pass | `assessmentRun.test.ts` (`protocol_changed`; can be ended). |
| I7 | **Fixed** | D-7. |

## Section J - Security

| Row | Result | Evidence / note |
| --- | --- | --- |
| J1 | **Fixed** | D-2; AQ-011. |
| J2 | Pass | AR-006, AQ-011 (patient reads the display only). |
| J3 | Pass | AQ-010. |
| J4 | Pass (code) | `enforceRateLimit` on every run route; 429 shown as a wait. |
| J5 | Pass | AQ-011 (`parseJsonBody` -> 400). |
| J6 | Pass | AR-008, AQ-011 (admin reads, no door to start or write). |
| J7 | Pass | AQ-004. |

## Section K - Cross-cutting

| Row | Result | Evidence / note |
| --- | --- | --- |
| K1 | **Fixed** (public) / Manual (cockpit) | D-9; `npm run test:a11y` 24/24 (axe WCAG 2.2 AA + keyboard walk, public pages and sign-in doors). The cockpit is signed-in only: **Manual** keyboard pass. |
| K2 | Manual | Phone, tablet and small desktop; AC-006 covers 390 px. |
| K3 | **Fixed / Manual** | D-2 for the 401 half; a real network drop is **Manual**. Saved steps are server-side events, so nothing saved is lost by design. |
| K4 | Pass (code) | `formatDateTime.test.ts` walks `src/` for any date without an explicit zone. |
| K5 | Pass | AC-002 / SP-* use the debug clock header. |
| K6 | Pass | AQ-004 (simultaneous starts), `append-only` guards; five-tab human test is **Manual**. |

## Section L - Proposed release gates

| Row | Result | Notes |
| --- | --- | --- |
| L1 | Proposed -> Built | `protocolSignOff.ts` records reviewer, date, version. **Entries are empty: a senior physiotherapist must supply them.** |
| L2 | Proposed -> Built (gate off) | 409 `not_signed_off` on start when `GUIDED_CHECK_REQUIRES_SIGN_OFF` is true. |
| L3 | Done | `assessment-run`, `assessment-cockpit` and new `assessment-qa-sweep` specs are routed to a CI runner (`runner-shards.json`, manifest, `docs/ci/COVERAGE.md`). |
| L4 | Built | D-3. |
| L5 | Built | D-4 (emergency steps + audit event). |
| L6 | Built | D-5. **Thresholds are placeholders for the senior's confirmation.** |
| L7 | Built | D-4 (companion holds on *stay where you are*). |

## Needed from your end

The physiotherapist's review pack, in plain words with examples and a sign-off sheet, is `docs/qa/PHYSIO-REVIEW-GUIDE.md` (also as `.docx`).


1. **Physiotherapist sign-off (L1/L2).** A senior physio reviews each of the 7 protocols (v4) and the wording, then enter the sign-offs in `src/lib/protocolSignOff.ts` and set `GUIDED_CHECK_REQUIRES_SIGN_OFF = true`. Until then the gate is off.
2. **Emergency wording, number and thresholds (L5/L6/L7).** Confirm or replace the steps in `src/lib/emergencySteps.ts` (including any local emergency number) and the borderline margins in `src/lib/cardioSafety.ts`. The app never calls anyone.
3. **Manual checks that need a person or a device:** E12 (speed on a live call), E13 (640-800 px beside Meet), F6 (realtime cut), K1 (keyboard walk in the cockpit), K2 (phone/tablet), K3 (drop the network mid-run), K6 (five tabs, rapid taps), I2 (clinical walk-through per protocol).
4. **QA passwords.** The QA fixture passwords were reset by `scripts/seed-qa-accounts.mjs` during this run; rotate or re-seed to your own value (`E2E_QA_PASSWORD` in `.env.local`).
5. **Merge.** Nothing is merged or opened as a PR. Say the word and it goes to `staging` as a PR (not `main`). Run `npm run test:a11y` first, as the repo rule says.
