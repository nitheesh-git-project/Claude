import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { patientIntakeGate, questionKeysForSpecialty } from "@/lib/conditionIntake";
import { loadConditionProfileCore, saveIntakeDraft } from "@/lib/conditionProfileServer";
import {
  describeProfileStanding,
  getProfileStanding,
} from "@/lib/supabase/requireActiveProfile";
import { serverError } from "@/lib/apiError";

// Silent autosave while a patient is filling the intake form - not a
// submission, doesn't touch condition_change_requests, doesn't need admin
// review. Only moves status from not_started to draft (a profile that
// already has approved data, or is mid-review, keeps its own status -
// draft_data is purely a resume buffer for whatever's currently open in
// the form).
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
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Autosave is still a write to the patient's own medical record, so it
  // takes the same lifecycle gate the submit route does. It had none at
  // all: being signed in was the whole check, so a suspended patient's
  // session cookie could keep rewriting their health profile indefinitely
  // -- the exact reach requireActiveProfile exists to close, on the one
  // route nobody thinks of as a mutation because the UI calls it silently.
  //
  // Checked before the body is read, so a refused caller never drives this
  // route's parsing.
  const standing = await getProfileStanding(user.id, "patient");
  if (!standing.ok) {
    const { status, error } = describeProfileStanding(standing.reason);
    return NextResponse.json({ error }, { status });
  }

  const { data: body, error: parseError } = await parseJsonBody<{ data?: unknown }>(request);
  if (parseError) return parseError;

  const answers = body.data;
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) {
    return NextResponse.json({ error: "Missing data" }, { status: 400 });
  }

  const admin = createAdminClient();
  const existing = await loadConditionProfileCore(admin, user.id);
  const gate = patientIntakeGate(existing);
  if (!gate.canEdit) {
    return NextResponse.json(
      {
        error:
          gate.reason === "awaiting_therapist"
            ? "Your therapist fills this in with you at your first session."
            : "Your last change to your health profile is still being checked by the clinic.",
      },
      { status: gate.reason === "awaiting_therapist" ? 403 : 409 }
    );
  }

  const allowedKeys = new Set(questionKeysForSpecialty(existing.specialty));
  const invalidKeys = Object.keys(answers).filter((k) => !allowedKeys.has(k));
  if (invalidKeys.length > 0) {
    return NextResponse.json({ error: "Submission contains unknown fields." }, { status: 400 });
  }

  const saved = await saveIntakeDraft(admin, user.id, existing, {
    draft_data: answers,
    draft_saved_by_role: "patient",
  });
  if (saved.status === "error") {
    return serverError("patient/condition-profile/save-draft", saved.error);
  }
  // The answers were saved for real while this autosave was on its way.
  if (saved.status === "superseded") {
    return NextResponse.json({ error: "These answers were saved a moment ago, so this draft was not kept." }, { status: 409 });
  }

  return NextResponse.json({ success: true });
}
