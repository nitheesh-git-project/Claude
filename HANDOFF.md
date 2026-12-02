# Handoff

## Goal
Flow-map suggestions 5-8: fast-track care plans needing no decision; one "Your next step" card on patient Overview; "checking your payment" beside a pay-later total; reminders for unused hospital-referral links.

## Current state
All four built on `claude/eloquent-planck-bftx4w` (restarted from staging after PR #173 merged). Lint clean, unit tests green, build run. Browser specs written but NOT run locally (no Docker left in the session) — CI gate is their first run.
Schema changed: two appended blocks (`patient_referrals.invite_sent_at` + trigger; `care_plan_fast_track_enabled`, `care_plan_reviews.automatic` + CHECK, `fast_track_care_plan()`). Apply to staging's DB after merge.

## Files involved
- #5: `src/lib/carePlanFastTrack.ts` (+test), `carePlanFastTrackServer.ts`, `api/therapist/care-plan/submit`, `RecommendationSettingsForm.tsx`, `update-setting` route, `settingMessages.ts`, `SessionNoteDialog.tsx` toast.
- #6: `src/lib/patientNextStep.ts` (+test), `PatientNextStepCard.tsx`, `app/patient/dashboard/page.tsx`, anchors on PayLaterWidget/GetReadyCard.
- #7: `clinicPromises.ts` (`paymentCheckLabel`), `PayLaterWidget.tsx`, both pages pass `paymentCheckDays`.
- #8: `src/lib/referralReminder.ts` (+test), `hospitalDashboardData.ts`, hospital referrals page, admin dashboard page (chip `invite_unused`, view `link_unused`, Needs-you item).
- Specs: new `e2e/care-plan-fast-track.spec.ts` (session runner); REF-006/007; SCR-009; pay-later checking assertion.

## What failed and why (do not repeat)
- Docker daemon dies at the background time limit; do not restart it.
- Local multi-runner on one DB gives fixture collisions; CI uses fresh stacks.

## Next step
Push, open PR to staging, watch CI. Before merge: `git rm HANDOFF.md`.
