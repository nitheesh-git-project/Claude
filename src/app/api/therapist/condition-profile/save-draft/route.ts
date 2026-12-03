import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { hasApprovedConditionAccess, isTherapistAssignedToPatient } from "@/lib/conditionAccess";
import {
  findContradictoryMultiSelects,
  questionKeysForSpecialty,
  questionsForSpecialty,
  validateIntakeAnswers,
} from "@/lib/conditionIntake";
import {
  conditionAccessUnavailable,
  conditionProfileUnavailable,
  loadConditionProfileCore,
} from "@/lib/conditionProfileServer";
import {
  isConditionSpecialty,
  sanitiseTriageAnswers,
  TRIAGE_CONTRADICTION_ERROR,
  TRIAGE_QUESTIONS,
} from "@/lib/conditionSpecialty";
import {
  describeProfileStanding,
  getProfileStanding,
} from "@/lib/supabase/requireActiveProfile";
import { serverError } from "@/lib/apiError";

// Same silent autosave as the patient's own version. The gate mirrors the
// two therapist write paths rather than picking one: a first fill (no
// record on file yet) needs only assignment, because that is what
// /onboard needs and a draft that could not be saved would lose a
// clinician's work mid-onboarding; editing a record that already exists
// needs the approved grant, same as /submit.
//
// The draft carries the specialty and triage answers alongside the
// answers, in their own columns rather than as magic keys inside
// draft_data -- see the schema.sql comment on draft_specialty.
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
    specialty?: unknown;
    triageData?: unknown;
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
  // Role alone was the whole check here, so an unapproved or suspended
  // therapist could keep writing into a patient's clinical draft. The
  // access-grant test below answers a different question -- whether this
  // therapist may touch *this* patient -- and a grant approved while the
  // account was in good standing outlives the account being suspended, so
  // it cannot stand in for a lifecycle check.
  const standing = await getProfileStanding(user.id, "therapist");
  if (!standing.ok) {
    const { status, error } = describeProfileStanding(standing.reason);
    return NextResponse.json({ error }, { status });
  }

  const existing = await loadConditionProfileCore(admin, patientId);
  if (existing.unreadable) return conditionProfileUnavailable();

  // Assignment first, for both: a first fill needs only that, and editing an
  // existing record needs it as well as the grant -- the grant outlives the
  // assignment (nothing revokes it), so on its own it let a therapist who had
  // lost the patient keep writing into their draft.
  const assigned = await isTherapistAssignedToPatient(admin, user.id, patientId);
  // Null is "the check could not be run" -- told to retry, never "not assigned".
  if (assigned === null) return conditionAccessUnavailable();
  if (!assigned) {
    return NextResponse.json({ error: "You aren't assigned to this patient." }, { status: 403 });
  }
  if (existing.specialtyChosen) {
    const hasGrant = await hasApprovedConditionAccess(admin, user.id, patientId);
    if (hasGrant === null) return conditionAccessUnavailable();
    if (!hasGrant) {
      return NextResponse.json(
        { error: "You don't have an approved access grant for this patient's health profile." },
        { status: 403 }
      );
    }
  }

  // A draft may be for a specialty the profile has not been switched to
  // yet -- that is the whole point of draft_specialty. Validate against
  // whichever set the draft is actually for.
  const draftSpecialty = isConditionSpecialty(body.specialty) ? body.specialty : existing.specialty;
  const allowedKeys = new Set(questionKeysForSpecialty(draftSpecialty));
  const invalidKeys = Object.keys(answers).filter((k) => !allowedKeys.has(k));
  if (invalidKeys.length > 0) {
    return NextResponse.json({ error: "Submission contains unknown fields." }, { status: 400 });
  }

  // Values too: text, within the length limit, no "None" beside another
  // option. A draft is restored into the wizard, so a stored non-string
  // would be read back as the therapist's starting answers.
  const answerProblem = validateIntakeAnswers(
    questionsForSpecialty(draftSpecialty),
    answers as Record<string, unknown>
  );
  if (answerProblem) {
    return NextResponse.json({ error: answerProblem }, { status: 400 });
  }

  // Known keys with string values only -- this used to store whatever
  // object the body carried, and the triage dialog reads it back as its
  // starting answers. A contradictory one ("None of these" beside a sign)
  // is refused for the same reason /onboard refuses it.
  const triageData =
    body.triageData && typeof body.triageData === "object" && !Array.isArray(body.triageData)
      ? sanitiseTriageAnswers(body.triageData)
      : null;
  if (triageData && findContradictoryMultiSelects(TRIAGE_QUESTIONS, triageData).length > 0) {
    return NextResponse.json({ error: TRIAGE_CONTRADICTION_ERROR }, { status: 400 });
  }

  const { error } = await admin.from("patient_condition_profiles").upsert(
    {
      patient_id: patientId,
      draft_data: answers,
      draft_saved_by_role: "therapist",
      draft_specialty: draftSpecialty,
      ...(triageData ? { draft_triage_data: triageData } : {}),
      status: !existing.exists || existing.status === "not_started" ? "draft" : existing.status,
    },
    { onConflict: "patient_id" }
  );
  if (error) {
    return serverError("therapist/condition-profile/save-draft", error);
  }

  return NextResponse.json({ success: true });
}
