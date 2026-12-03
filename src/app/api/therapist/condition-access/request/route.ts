import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { isProfileActiveAndApproved, profileCheckUnavailable } from "@/lib/supabase/requireActiveProfile";
import { isTherapistAssignedToPatient } from "@/lib/conditionAccess";
import { serverError } from "@/lib/apiError";
import { conditionAccessUnavailable } from "@/lib/conditionProfileServer";

// A therapist requests admin approval to edit (not just view) a patient's
// condition data - Pain Map and Patient Care Intake alike share this one
// grant. Read access needs no request at all; only write does. See the
// schema.sql section comment for the full reasoning.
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

  const { data: body, error: parseError } = await parseJsonBody<{ patientId?: string }>(request);
  if (parseError) return parseError;
  const { patientId } = body;
  if (!patientId) {
    return NextResponse.json({ error: "Missing patientId" }, { status: 400 });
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

  const assigned = await isTherapistAssignedToPatient(admin, user.id, patientId);
  // A check that could not run is "try again", not "you are not assigned".
  if (assigned === null) return conditionAccessUnavailable();
  if (!assigned) {
    return NextResponse.json(
      { error: "You're not assigned to this patient." },
      { status: 403 }
    );
  }

  const { count: existingCount } = await admin
    .from("condition_access_grants")
    .select("id", { count: "exact", head: true })
    .eq("patient_id", patientId)
    .eq("therapist_id", user.id)
    .in("status", ["requested", "approved"]);
  if (existingCount && existingCount > 0) {
    return NextResponse.json(
      { error: "You already have a pending or approved request for this patient." },
      { status: 409 }
    );
  }

  const { error: insertError } = await admin.from("condition_access_grants").insert({
    patient_id: patientId,
    therapist_id: user.id,
    status: "requested",
  });
  if (insertError) {
    // condition_access_grants_one_open (schema.sql) is the real guard
    // against two near-simultaneous requests for the same patient; the
    // count check above is just the fast, friendly-error path.
    if (insertError.code === "23505") {
      return NextResponse.json(
        { error: "You already have a pending or approved request for this patient." },
        { status: 409 }
      );
    }
    return serverError("therapist/condition-access/request", insertError);
  }

  return NextResponse.json({ success: true });
}
