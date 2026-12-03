import { NextRequest, NextResponse } from "next/server";
import { recordUserActivity } from "@/lib/userActivityLog";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { firstNonTextField, UNREADABLE_REQUEST_ERROR } from "@/lib/requestFields";
import { isUuid } from "@/lib/uuid";
import { isProfileActiveAndApproved, profileCheckUnavailable } from "@/lib/supabase/requireActiveProfile";

// A therapist taking back a suggestion the patient hasn't answered yet.
//
// Needed because at most one suggestion per programme can be pending at a
// time: without a way to withdraw, a therapist who suggested the wrong time
// would be stuck until the patient happened to decline it.
//
// Only a pending one can be withdrawn. Once the patient has accepted there
// is a real booked session behind it, and unbooking that is cancellation --
// a different act, with refund and notification consequences, handled by the
// cancel route.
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

  // `approved` / `active` are enforced in two places, and both have to
  // stay: src/proxy.ts for dashboard navigation, and here, because a valid
  // session cookie reaches this route without passing the proxy at all.
  // This route had only the first.
  const standing = await isProfileActiveAndApproved(user.id);
  if (standing === null) return profileCheckUnavailable();
  if (!standing) {
    return NextResponse.json({ error: "Your account is not active." }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{ suggestionId?: string }>(
    request
  );
  if (parseError) return parseError;
  // Text where text is read, and ids shaped like ids: a number reached
  // `.trim()`, and a malformed id made the read fail, each answering 500.
  if (firstNonTextField(body, ["suggestionId"])) {
    return NextResponse.json({ error: UNREADABLE_REQUEST_ERROR }, { status: 400 });
  }
  if (typeof body.suggestionId === "string" && body.suggestionId.trim() && !isUuid(body.suggestionId.trim())) {
    return NextResponse.json({ error: "That suggestionId isn't a valid id." }, { status: 400 });
  }

  const suggestionId = body.suggestionId?.trim();
  if (!suggestionId) {
    return NextResponse.json({ error: "Missing suggestionId" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: suggestion } = await admin
    .from("session_suggestions")
    .select("id, therapist_id, purchase_id, patient_id, status")
    .eq("id", suggestionId)
    .maybeSingle();
  if (!suggestion) {
    return NextResponse.json({ error: "That suggestion no longer exists." }, { status: 404 });
  }
  if (suggestion.therapist_id !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Already resolved -- the patient answered while this request was in
  // flight, or this is a second tap. Success-shaped for the same reason the
  // respond route's is: the caller wanted it gone, and it is gone.
  if (suggestion.status !== "pending") {
    return NextResponse.json({
      success: true,
      alreadyAnswered: true,
      status: suggestion.status,
    });
  }

  const { data: updated } = await admin
    .from("session_suggestions")
    .update({ status: "withdrawn", responded_at: new Date().toISOString() })
    .eq("id", suggestion.id)
    .eq("status", "pending")
    .select("status")
    .maybeSingle();

  // Lost the race to the patient's answer. Their answer stands: they acted
  // on what they were shown.
  if (!updated) {
    const { data: fresh } = await admin
      .from("session_suggestions")
      .select("status")
      .eq("id", suggestion.id)
      .maybeSingle();
    return NextResponse.json({
      success: true,
      alreadyAnswered: true,
      status: fresh?.status ?? "accepted",
    });
  }

  await recordUserActivity(admin, {
    action: "suggestion.withdrawn",
    actor: { id: user.id, role: "therapist" },
    packagePurchaseId: suggestion.purchase_id,
    patientId: suggestion.patient_id,
    therapistId: user.id,
    dedupeKey: `suggestion_withdrawn:${suggestion.id}`,
  });

  return NextResponse.json({ success: true, status: "withdrawn" });
}
