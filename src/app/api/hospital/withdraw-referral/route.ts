import { NextRequest, NextResponse } from "next/server";
import { recordUserActivity } from "@/lib/userActivityLog";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isProfileActiveAndApproved, profileCheckUnavailable } from "@/lib/supabase/requireActiveProfile";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { firstNonTextField, UNREADABLE_REQUEST_ERROR } from "@/lib/requestFields";
import { isUuid } from "@/lib/uuid";
import { serverError } from "@/lib/apiError";

// Self-serve mirror of /api/admin/decline-referral, scoped to the caller's
// own hospital_id instead of admin-only. Same atomic guard: only while
// still pending_review/therapist_assigned, blocked once an invite has gone
// out, so a hospital can't withdraw a referral out from under a patient who
// already has a live registration link.
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // `approved` / `active` are enforced in two places, and both have to
  // stay: src/proxy.ts for dashboard navigation, and here, because a valid
  // session cookie reaches this route without passing the proxy at all.
  // This route had only the first.
  const standing = await isProfileActiveAndApproved(user.id);
  if (standing === null) return profileCheckUnavailable();
  if (!standing) {
    return NextResponse.json({ error: "Your account is not active." }, { status: 403 });
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single();
  if (profile?.role !== "hospital") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{
    referralId?: string;
  }>(request);
  if (parseError) return parseError;
  // Text where text is read, and ids shaped like ids: a number reached
  // `.trim()`, and a malformed id made the read fail, each answering 500.
  if (firstNonTextField(body, ["referralId"])) {
    return NextResponse.json({ error: UNREADABLE_REQUEST_ERROR }, { status: 400 });
  }
  if (typeof body.referralId === "string" && body.referralId.trim() && !isUuid(body.referralId.trim())) {
    return NextResponse.json({ error: "That referralId isn't a valid id." }, { status: 400 });
  }
  const { referralId } = body;
  if (!referralId) {
    return NextResponse.json({ error: "Missing referralId" }, { status: 400 });
  }

  const admin = createAdminClient();

  const { data: referral, error: readError } = await admin
    .from("patient_referrals")
    .select("status, hospital_id, patient_name")
    .eq("id", referralId)
    .maybeSingle();
  if (readError) return serverError("hospital/withdraw-referral", readError);

  if (!referral || referral.hospital_id !== user.id) {
    return NextResponse.json({ error: "Referral not found" }, { status: 404 });
  }
  if (referral.status === "invite_sent" || referral.status === "converted") {
    return NextResponse.json(
      { error: "An invite has already been sent for this referral, so it can't be withdrawn" },
      { status: 400 }
    );
  }

  // Its own status, with who and when -- not `declined`, which is the
  // clinic's decision and reads as a refusal of the patient.
  const withdrawnAt = new Date().toISOString();
  let { data: updated, error } = await admin
    .from("patient_referrals")
    .update({ status: "withdrawn", withdrawn_at: withdrawnAt, withdrawn_by: user.id })
    .eq("id", referralId)
    .eq("hospital_id", user.id)
    .in("status", ["pending_review", "therapist_assigned"])
    .select("id")
    .maybeSingle();

  // A database that has not taken the `withdrawn` status yet (check
  // violation, or the new columns missing) records it the old way -- but
  // says so in the reason, so it can still be told apart from a decline.
  if (error && (error.code === "23514" || error.code === "42703")) {
    ({ data: updated, error } = await admin
      .from("patient_referrals")
      .update({
        status: "declined",
        decline_reason: "Withdrawn by the referring partner.",
        declined_at: withdrawnAt,
        declined_by: user.id,
      })
      .eq("id", referralId)
      .eq("hospital_id", user.id)
      .in("status", ["pending_review", "therapist_assigned"])
      .select("id")
      .maybeSingle());
  }

  if (error) {
    return serverError("hospital/withdraw-referral", error);
  }
  if (!updated) {
    return NextResponse.json(
      { error: "An invite has already been sent for this referral, so it can't be withdrawn" },
      { status: 400 }
    );
  }

  await recordUserActivity(admin, {
    action: "referral.withdrawn",
    actor: { id: user.id, role: "hospital" },
    patientName: referral.patient_name,
    dedupeKey: `referral_withdrawn:${referralId}`,
  });

  return NextResponse.json({ success: true });
}
