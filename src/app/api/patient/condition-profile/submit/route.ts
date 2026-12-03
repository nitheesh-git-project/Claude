import { NextRequest, NextResponse } from "next/server";
import { recordUserActivity } from "@/lib/userActivityLog";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { isProfileActiveAndApproved, profileCheckUnavailable } from "@/lib/supabase/requireActiveProfile";
import {
  findMissingRequiredKeys,
  INTAKE_UNCHANGED_MESSAGE,
  matchesAnswersOnFile,
  patientIntakeGate,
  questionKeysForSpecialty,
  validateIntakeAnswers,
} from "@/lib/conditionIntake";
import {
  conditionProfileUnavailable,
  loadConditionProfileCore,
  loadMergedIntakeQuestions,
} from "@/lib/conditionProfileServer";
import { serverError } from "@/lib/apiError";

// Patient edits their own Patient Care Intake. Every submission queues in
// condition_change_requests and only becomes the live profile once an
// admin approves it (see the schema.sql section comment for why). The
// patient's existing approved data stays visible on their dashboard the
// whole time this is pending.
//
// The patient no longer opens the record: a therapist fills it in at the
// first session and that fill is what unlocks this route
// (patientIntakeGate). Until then there is nothing here for the patient to
// edit -- and the check is real rather than cosmetic, because
// condition_change_requests_insert_gated carries the same condition, so a
// locked patient cannot POST to PostgREST around this route either.
//
// The specialty is NOT accepted from the body. Which question set a
// patient is answering is a clinical decision the therapist made at
// triage; the patient answers whichever set is on their profile.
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
  const { data: body, error: parseError } = await parseJsonBody<{ data?: unknown }>(request);
  if (parseError) return parseError;

  const answers = body.data;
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

  const profile = await loadConditionProfileCore(admin, user.id);
  // An unreadable record must not read as "your therapist has not filled this
  // in yet" -- that is a different answer, with different advice.
  if (profile.unreadable) return conditionProfileUnavailable();
  const gate = patientIntakeGate(profile);
  if (!gate.canEdit) {
    return NextResponse.json(
      {
        error:
          gate.reason === "awaiting_therapist"
            ? "Your therapist fills this in with you at your first session. You can add to it once they have."
            : "Your last change to your health profile is still being checked by the clinic.",
      },
      { status: gate.reason === "awaiting_therapist" ? 403 : 409 }
    );
  }

  // The allowlist is this patient's own specialty, not every key the app
  // knows: `data` is one flat blob shared by all three sets, so accepting
  // another specialty's keys would let a patient write into a record
  // nobody is going to read.
  const allowedKeys = new Set(questionKeysForSpecialty(profile.specialty));
  const invalidKeys = Object.keys(answers).filter((k) => !allowedKeys.has(k));
  if (invalidKeys.length > 0) {
    return NextResponse.json({ error: "Submission contains unknown fields." }, { status: 400 });
  }

  // Re-check required fields server-side against the current admin
  // question bank -- never trust the client-side check alone, same
  // posture as every other route.
  const questions = await loadMergedIntakeQuestions(admin, profile.specialty);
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

  // Nothing to review: the same answers as the record on file. Queued, it
  // would block the therapist, the admin's direct edit and the patient's own
  // next change until somebody spent a review on it.
  if (
    profile.status === "active" &&
    matchesAnswersOnFile(profile.data, answers as Record<string, string>, questionKeysForSpecialty(profile.specialty))
  ) {
    return NextResponse.json({ success: true, unchanged: true, message: INTAKE_UNCHANGED_MESSAGE });
  }

  // One pending submission per patient at a time - a second submitter
  // (from either role) waits until the first is reviewed, so admin never
  // reviews two conflicting proposals for the same patient.
  const { count: pendingCount, error: pendingError } = await admin
    .from("condition_change_requests")
    .select("id", { count: "exact", head: true })
    .eq("patient_id", user.id)
    .eq("status", "pending");
  if (pendingError) return serverError("patient/condition-profile/submit (pending)", pendingError);
  if (pendingCount && pendingCount > 0) {
    return NextResponse.json(
      { error: "Your last change to your health profile is still being checked by the clinic." },
      { status: 409 }
    );
  }

  const { data: inserted, error: insertError } = await admin
    .from("condition_change_requests")
    .insert({
      patient_id: user.id,
      submitted_by: user.id,
      submitted_by_role: "patient",
      proposed_data: answers,
      proposed_specialty: profile.specialty,
      status: "pending",
    })
    .select("id")
    .single();
  if (insertError) {
    // The count check above is a fast, friendly-error path -- the real
    // guard is condition_change_requests_one_pending (schema.sql), which
    // closes the race where two submissions for this patient land at
    // once. A unique violation here means we lost that race, not a real
    // server error.
    if (insertError.code === "23505") {
      return NextResponse.json(
        { error: "Your last change to your health profile is still being checked by the clinic." },
        { status: 409 }
      );
    }
    return serverError("patient/condition-profile/submit", insertError);
  }

  const { error: upsertError } = await admin
    .from("patient_condition_profiles")
    .upsert(
      { patient_id: user.id, status: "pending_review", draft_data: null },
      { onConflict: "patient_id" }
    );
  if (upsertError) {
    // The same dead end as the therapist's route one file over: the
    // submission is queued, the profile never moved, and the retry is
    // refused as already pending -- so it failed, and trying again says it
    // is already there. Release it rather than leaving the patient unable to
    // resend their own answers.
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
              "We could not save that and could not clear it either. Please contact the clinic before trying again.",
          },
          { status: 500 }
        );
      }
    }
    return serverError("patient/condition-profile/submit", upsertError);
  }

  await recordUserActivity(admin, {
    action: "health_profile.submitted",
    actor: { id: user.id, role: "patient" },
    patientId: user.id,
  });

  return NextResponse.json({ success: true });
}
