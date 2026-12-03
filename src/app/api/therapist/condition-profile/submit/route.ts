import { NextRequest, NextResponse } from "next/server";
import { recordUserActivity } from "@/lib/userActivityLog";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { isProfileActiveAndApproved, profileCheckUnavailable } from "@/lib/supabase/requireActiveProfile";
import { hasApprovedConditionAccess, isTherapistAssignedToPatient } from "@/lib/conditionAccess";
import {
  findMissingRequiredKeys,
  matchesAnswersOnFile,
  questionKeysForSpecialty,
  validateIntakeAnswers,
} from "@/lib/conditionIntake";
import {
  conditionAccessUnavailable,
  conditionProfileUnavailable,
  loadConditionProfileCore,
  loadMergedIntakeQuestions,
} from "@/lib/conditionProfileServer";
import { serverError } from "@/lib/apiError";

// Therapist EDITS an existing Patient Care Intake on a patient's behalf,
// after the patient's admin has approved their access grant. Goes through
// the same admin-review queue as a patient's own submission - the grant
// only gates who may propose a change, not whether it needs review.
//
// Note what this route is not: creating the record in the first place is
// /api/therapist/condition-profile/onboard, which needs only assignment
// and writes live. The split is the create-vs-edit line -- the first fill
// is the therapist's own clinical record of a session they ran, the same
// kind of thing a Pain Map exam or a session note is, while this is
// editing the patient's own account of their history and keeps needing a
// human to approve it. The specialty cannot be changed through here
// either; re-triage is a clinical decision and goes through onboard.
export async function POST(request: NextRequest) {
  // Who is asking, before anything the caller sent is looked at. An
  // anonymous request is refused here rather than after body validation,
  // so an unauthenticated caller never drives this route's parsing and is
  // never told what shape the request should have been.
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    // No session is 401; "not allowed" is 403 (CLAUDE.md, Routes).
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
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
  const standing = await isProfileActiveAndApproved(user.id);
  if (standing === null) return profileCheckUnavailable();
  if (!standing) {
    return NextResponse.json(
      { error: "Your account is not active - it is either awaiting admin approval or has been suspended." },
      { status: 403 }
    );
  }

  const admin = createAdminClient();
  const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).single();
  if (profile?.role !== "therapist") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // The grant says an admin allowed this therapist to edit; it does not end
  // when the therapist stops being the patient's therapist (nothing revokes
  // it), while every read does end then. Editing needs both: a therapist
  // whose only session was cancelled or reassigned away must not keep queueing
  // changes to a record they can no longer even read.
  const assigned = await isTherapistAssignedToPatient(admin, user.id, patientId);
  if (assigned === null) return conditionAccessUnavailable();
  if (!assigned) {
    return NextResponse.json({ error: "You aren't assigned to this patient." }, { status: 403 });
  }
  const hasGrant = await hasApprovedConditionAccess(admin, user.id, patientId);
  if (hasGrant === null) return conditionAccessUnavailable();
  if (!hasGrant) {
    return NextResponse.json(
      { error: "You don't have an approved access grant for this patient's health profile." },
      { status: 403 }
    );
  }

  const patientProfile = await loadConditionProfileCore(admin, patientId);
  if (patientProfile.unreadable) return conditionProfileUnavailable();
  const allowedKeys = new Set(questionKeysForSpecialty(patientProfile.specialty));
  const invalidKeys = Object.keys(answers).filter((k) => !allowedKeys.has(k));
  if (invalidKeys.length > 0) {
    return NextResponse.json({ error: "Submission contains unknown fields." }, { status: 400 });
  }

  // Re-check required fields server-side against the current admin
  // question bank -- never trust the client-side check alone.
  const questions = await loadMergedIntakeQuestions(admin, patientProfile.specialty);
  const answerProblem = validateIntakeAnswers(questions, answers as Record<string, unknown>);
  if (answerProblem) {
    return NextResponse.json({ error: answerProblem }, { status: 400 });
  }
  const missingKeys = findMissingRequiredKeys(questions, answers as Record<string, string>);
  if (missingKeys.length > 0) {
    return NextResponse.json(
      { error: "Please fill in all required fields before submitting." },
      { status: 400 }
    );
  }

  // The same answers as the record on file: nothing for an admin to review.
  if (
    patientProfile.status === "active" &&
    matchesAnswersOnFile(patientProfile.data, answers as Record<string, string>, questionKeysForSpecialty(patientProfile.specialty))
  ) {
    return NextResponse.json({
      success: true,
      unchanged: true,
      message: "Nothing has changed from what is already on this patient's health profile, so there is nothing to send for review.",
    });
  }

  const { count: pendingCount, error: pendingError } = await admin
    .from("condition_change_requests")
    .select("id", { count: "exact", head: true })
    .eq("patient_id", patientId)
    .eq("status", "pending");
  if (pendingError) return serverError("therapist/condition-profile/submit (pending)", pendingError);
  if (pendingCount && pendingCount > 0) {
    return NextResponse.json(
      { error: "A submission for this patient's health profile is already awaiting admin review." },
      { status: 409 }
    );
  }

  const { data: inserted, error: insertError } = await admin
    .from("condition_change_requests")
    .insert({
      patient_id: patientId,
      submitted_by: user.id,
      submitted_by_role: "therapist",
      proposed_data: answers,
      proposed_specialty: patientProfile.specialty,
      status: "pending",
    })
    .select("id")
    .single();
  if (insertError) {
    // See the matching comment in patient/condition-profile/submit --
    // condition_change_requests_one_pending (schema.sql) is the real
    // guard against a patient/therapist submission race; the count check
    // above is just the fast path.
    if (insertError.code === "23505") {
      return NextResponse.json(
        { error: "A submission for this patient's health profile is already awaiting admin review." },
        { status: 409 }
      );
    }
    return serverError("therapist/condition-profile/submit", insertError);
  }

  const { error: upsertError } = await admin
    .from("patient_condition_profiles")
    .upsert(
      { patient_id: patientId, status: "pending_review", draft_data: null },
      { onConflict: "patient_id" }
    );
  if (upsertError) {
    // The submission is in the queue and the profile never moved to
    // `pending_review`, which is a dead end rather than an error: the
    // therapist is told it failed, resubmits, and
    // `condition_change_requests_one_pending` answers "already awaiting admin
    // review" -- it failed, and retrying says it is already there. The
    // patient's own gate reads that status too, so they stay locked out of a
    // record the clinic believes is under review.
    //
    // So the request is released, exactly as the approval routes revert their
    // claim (items 17/18/19): the same posture, one step earlier in the same
    // flow. A failed release is worth saying out loud, because then the queue
    // really does hold a submission nothing will clear.
    if (inserted?.id) {
      const { error: releaseError } = await admin
        .from("condition_change_requests")
        .delete()
        .eq("id", inserted.id)
        .eq("status", "pending");
      if (releaseError) {
        console.error(
          "Failed to release condition change request after a failed profile update",
          inserted.id,
          releaseError
        );
        return NextResponse.json(
          {
            error:
              "We could not record that submission and could not clear it either. Please contact an admin before trying again.",
          },
          { status: 500 }
        );
      }
    }
    return serverError("therapist/condition-profile/submit", upsertError);
  }

  await recordUserActivity(admin, {
    action: "health_profile.submitted",
    actor: { id: user.id, role: "therapist" },
    patientId,
    therapistId: user.id,
    note: "on the patient's behalf",
  });

  return NextResponse.json({ success: true });
}
