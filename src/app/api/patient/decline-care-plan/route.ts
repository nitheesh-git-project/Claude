import { NextRequest, NextResponse } from "next/server";
import { recordUserActivity } from "@/lib/userActivityLog";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { firstNonTextField, UNREADABLE_REQUEST_ERROR } from "@/lib/requestFields";
import { isUuid } from "@/lib/uuid";
import { isProfileActiveAndApproved, profileCheckUnavailable } from "@/lib/supabase/requireActiveProfile";
import { serverError } from "@/lib/apiError";

const MAX_REASON_LENGTH = 500;

// A patient saying no to a recommendation.
//
// Declining is a real answer, not an absence of one, and it needs to exist
// for two reasons. The therapist gets to know rather than wondering whether
// the patient saw it. And the thread closes, so the therapist can recommend
// something else -- at most one plan is live at a time, so a declined plan
// left open would block every future recommendation for that patient.
//
// The reason is optional, deliberately. Making someone justify saying no to
// a purchase is a dark pattern, and an empty answer is still an answer.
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
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{
    carePlanId?: string;
    reason?: string;
  }>(request);
  if (parseError) return parseError;
  // Text where text is read, and ids shaped like ids: a number reached
  // `.trim()`, and a malformed id made the read fail, each answering 500.
  if (firstNonTextField(body, ["carePlanId", "reason"])) {
    return NextResponse.json({ error: UNREADABLE_REQUEST_ERROR }, { status: 400 });
  }
  if (typeof body.carePlanId === "string" && body.carePlanId.trim() && !isUuid(body.carePlanId.trim())) {
    return NextResponse.json({ error: "That carePlanId isn't a valid id." }, { status: 400 });
  }

  const carePlanId = body.carePlanId?.trim();
  const reason = body.reason?.trim() ?? "";
  if (!carePlanId) {
    return NextResponse.json({ error: "Missing carePlanId" }, { status: 400 });
  }
  if (reason.length > MAX_REASON_LENGTH) {
    return NextResponse.json(
      { error: `Please keep it to ${MAX_REASON_LENGTH} characters or fewer.` },
      { status: 400 }
    );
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

  // Claimed on `status = 'active'` and on ownership in one write, so a
  // double-tap declines once and a plan the patient has already paid for
  // cannot be declined out from under the purchase.
  const { data: declined, error } = await admin
    .from("care_plans")
    .update({
      status: "declined",
      declined_at: new Date().toISOString(),
      decline_reason: reason || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", carePlanId)
    .eq("patient_id", user.id)
    .eq("status", "active")
    .select("id")
    .maybeSingle();

  if (error) {
    return serverError("patient/decline-care-plan", error);
  }
  if (!declined) {
    // Success-shaped: the patient asked for this and it is already true,
    // or the plan moved on. Either way there is nothing for them to fix.
    return NextResponse.json({ success: true, alreadyAnswered: true });
  }

  await recordUserActivity(admin, {
    action: "care_plan.declined",
    actor: { id: user.id, role: "patient" },
    carePlanId,
    patientId: user.id,
    details: { reason: reason ? String(reason).slice(0, 200) : null },
    dedupeKey: `care_plan_declined:${carePlanId}`,
  });

  return NextResponse.json({ success: true });
}
