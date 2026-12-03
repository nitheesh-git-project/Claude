import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import {
  intakeVersionForSpecialty,
  mergeSpecialtyAnswers,
  questionKeysForSpecialty,
} from "@/lib/conditionIntake";
import { loadConditionProfileCore } from "@/lib/conditionProfileServer";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { serverError } from "@/lib/apiError";
import { findMissingRequiredKeys, validateIntakeAnswers } from "@/lib/conditionIntake";
import { conditionProfileUnavailable, loadMergedIntakeQuestions } from "@/lib/conditionProfileServer";

// Admin edits a patient's Patient Care Intake directly. No review queue:
// admin is the approver of everyone else's edits, so a self-review step
// here would be redundant.
//
// Answers are validated against, and merged into, the patient's OWN
// specialty set. There is deliberately no specialty selector on this
// form: which question set a patient belongs to is a clinical decision
// the therapist makes at triage, and a dropdown buried in an answers form
// is how it gets changed by accident.
export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("people");
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{
    patientId?: string;
    data?: unknown;
  }>(request);
  if (parseError) return parseError;
  const { patientId, data: answers } = body;
  if (!patientId) {
    return NextResponse.json({ error: "Missing patientId" }, { status: 400 });
  }
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) {
    return NextResponse.json({ error: "Missing data" }, { status: 400 });
  }
  const admin = createAdminClient();
  const profile = await loadConditionProfileCore(admin, patientId);
  if (profile.unreadable) return conditionProfileUnavailable();
  // A direct edit cannot be the first fill. The therapist triages the patient
  // and writes the first record (it is their own clinical account of a session
  // they ran, and it chooses the condition type); this route writes
  // `status: "active"`, which is what unlocks the patient's own Health
  // Profile. With no record on file it did exactly that, so an admin could
  // open a patient's profile on the default orthopaedic questions before any
  // therapist had seen them. The condition-type route refuses the same case.
  if (!profile.exists || !profile.specialtyChosen) {
    return NextResponse.json(
      {
        error:
          "This patient has not been onboarded yet. Their therapist fills in their health profile at the first session, and that is what opens it to them.",
      },
      { status: 400 }
    );
  }
  const specialtyKeys = questionKeysForSpecialty(profile.specialty);
  const allowedKeys = new Set(specialtyKeys);
  const invalidKeys = Object.keys(answers).filter((k) => !allowedKeys.has(k));
  if (invalidKeys.length > 0) {
    return NextResponse.json({ error: "Submission contains unknown fields." }, { status: 400 });
  }

  // The same required-field check the patient's own submit path runs.
  //
  // It was missing here, and the reason it matters is the line further down
  // that writes `status: "active"`. That status is what unlocks the patient's
  // view of their own record and what every summary figure, snapshot strip
  // and progress line reads as "this is filled in" -- so an admin saving a
  // half-finished edit made the record assert a completeness it did not have,
  // on the patient's own screen, with the patient's name on it.
  //
  // Re-checked against the live question bank rather than trusting anything
  // the browser sent, same posture as the patient and therapist paths. An
  // admin who genuinely only has part of the answer is not blocked from
  // helping -- the honest route for that is the patient or their therapist
  // filling it, which is what this record is.
  const questions = await loadMergedIntakeQuestions(admin, profile.specialty);
  const answerProblem = validateIntakeAnswers(questions, answers as Record<string, unknown>);
  if (answerProblem) {
    return NextResponse.json({ error: answerProblem }, { status: 400 });
  }
  const missingKeys = findMissingRequiredKeys(questions, answers as Record<string, string>);
  if (missingKeys.length > 0) {
    return NextResponse.json(
      {
        error:
          "Every required question has to be answered - this saves the record as complete, which is what the patient sees.",
        missingKeys,
      },
      { status: 400 }
    );
  }

  // A pending submission (patient's own or a therapist's on-behalf edit) is
  // sitting in the review queue for this patient -- overwriting `data` here
  // would be silently discarded the moment that submission is later
  // approved (decide/route.ts upserts `data` from the *original* proposal,
  // with no idea this direct edit ever happened). Resolve the pending item
  // first instead of racing it.
  const { count: pendingCount, error: pendingError } = await admin
    .from("condition_change_requests")
    .select("id", { count: "exact", head: true })
    .eq("patient_id", patientId)
    .eq("status", "pending");
  if (pendingError) return serverError("admin/condition-requests/direct-edit (pending)", pendingError);
  if (pendingCount && pendingCount > 0) {
    return NextResponse.json(
      { error: "This patient has a pending submission awaiting review -- approve or decline it before editing directly." },
      { status: 409 }
    );
  }

  const { error } = await admin.from("patient_condition_profiles").upsert(
    {
      patient_id: patientId,
      data: mergeSpecialtyAnswers(profile.data, answers as Record<string, string>, specialtyKeys),
      schema_version: intakeVersionForSpecialty(profile.specialty),
      status: "active",
      last_submitted_by: adminUser.id,
      last_submitted_role: "admin",
      updated_at: new Date().toISOString(),
    },
    { onConflict: "patient_id" }
  );
  if (error) {
    return serverError("admin/condition-requests/direct-edit", error);
  }

  // Direct edits skip the review queue, but not the audit trail -- insert
  // an already-"approved" condition_change_requests row so this edit
  // still shows up in the same Review history list as every reviewed
  // submission, instead of silently overwriting `data` with no record of
  // what it was before or who changed it.
  await admin.from("condition_change_requests").insert({
    patient_id: patientId,
    submitted_by: adminUser.id,
    submitted_by_role: "admin",
    proposed_data: answers,
    proposed_specialty: profile.specialty,
    status: "approved",
    admin_notes: "Direct edit by admin.",
    reviewed_by: adminUser.id,
    reviewed_at: new Date().toISOString(),
  });

  // Who changed this, and to what. Best-effort and after the write,
  // per the audit-log rule in AGENTS.md.
  await recordAdminActivity(admin, adminUser.id, {
    action: "condition_change.direct_edit",
    targetId: patientId,
  });

  return NextResponse.json({ success: true });
}
