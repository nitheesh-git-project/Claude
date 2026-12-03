import { NextRequest, NextResponse } from "next/server";
import { recordUserActivity } from "@/lib/userActivityLog";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { firstNonTextField, UNREADABLE_REQUEST_ERROR } from "@/lib/requestFields";
import { isUuid } from "@/lib/uuid";
import { isProfileActiveAndApproved, profileCheckUnavailable } from "@/lib/supabase/requireActiveProfile";
import { bookPackageSession } from "@/lib/bookPackageSession";
import { parseAdminSettings, SITE_SETTINGS_SELECT } from "@/lib/adminSettings";
import { leadTimeMsFromHours } from "@/lib/bookingSlots";
import { isActionable } from "@/lib/sessionSuggestions";
import { serverError } from "@/lib/apiError";
import { checkPackageSpacing, readPackageTerms } from "@/lib/packageTerms";

// The patient answering a suggested session.
//
// Accepting is the moment a session is actually claimed: only here does an
// appointment come into existence and only here does sessions_used move. The
// booking itself goes through bookPackageSession -- the same function the
// patient's own scheduler and the admin use -- so the package's gap rules,
// expiry and the trip through the admin's assign queue all behave
// identically no matter who started it. This route is the authorization and idempotency layer around
// that, not a second booking implementation.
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
    suggestionId?: string;
    answer?: string;
  }>(request);
  if (parseError) return parseError;
  // Text where text is read, and ids shaped like ids: a number reached
  // `.trim()`, and a malformed id made the read fail, each answering 500.
  if (firstNonTextField(body, ["suggestionId", "answer"])) {
    return NextResponse.json({ error: UNREADABLE_REQUEST_ERROR }, { status: 400 });
  }
  if (typeof body.suggestionId === "string" && body.suggestionId.trim() && !isUuid(body.suggestionId.trim())) {
    return NextResponse.json({ error: "That suggestionId isn't a valid id." }, { status: 400 });
  }

  const suggestionId = body.suggestionId?.trim();
  const answer = body.answer === "accept" ? "accept" : body.answer === "decline" ? "decline" : null;
  if (!suggestionId) {
    return NextResponse.json({ error: "Missing suggestionId" }, { status: 400 });
  }
  if (!answer) {
    return NextResponse.json({ error: "Answer must be accept or decline." }, { status: 400 });
  }

  const standing = await isProfileActiveAndApproved(user.id);
  if (standing === null) return profileCheckUnavailable();
  if (!standing) {
    return NextResponse.json({ error: "Your account is not active." }, { status: 403 });
  }

  const admin = createAdminClient();
  const { data: suggestion } = await admin
    .from("session_suggestions")
    .select("id, purchase_id, patient_id, therapist_id, slot_time, timezone, status, appointment_id")
    .eq("id", suggestionId)
    .maybeSingle();
  if (!suggestion) {
    return NextResponse.json({ error: "That suggestion no longer exists." }, { status: 404 });
  }
  if (suggestion.patient_id !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Already answered. Returned as success, not an error: the second tap of a
  // double tap, and a retry after a request that actually succeeded but
  // whose response never arrived, are indistinguishable from here -- and in
  // both cases the patient's intent is already recorded. Handing back the
  // appointment id makes an accept safely repeatable.
  if (suggestion.status !== "pending") {
    return NextResponse.json({
      success: true,
      alreadyAnswered: true,
      status: suggestion.status,
      appointmentId: suggestion.appointment_id,
    });
  }

  if (answer === "decline") {
    // Guarded on status so two concurrent declines cannot both write.
    const { error } = await admin
      .from("session_suggestions")
      .update({ status: "declined", responded_at: new Date().toISOString() })
      .eq("id", suggestion.id)
      .eq("status", "pending");
    if (error) {
      return serverError("patient/respond-suggestion", error);
    }
    await recordUserActivity(admin, {
      action: "suggestion.declined",
      actor: { id: user.id, role: "patient" },
      packagePurchaseId: suggestion.purchase_id,
      patientId: user.id,
      therapistId: suggestion.therapist_id,
      dedupeKey: `suggestion_declined:${suggestion.id}`,
    });
    return NextResponse.json({ success: true, status: "declined" });
  }

  const { data: settingsRow } = await admin
    .from("site_settings")
    .select(SITE_SETTINGS_SELECT)
    .maybeSingle();
  const settings = parseAdminSettings(settingsRow);
  const leadMs = leadTimeMsFromHours(settings.onlineBookingLeadTimeHours);

  // A suggestion is never marked expired by a background job -- there is no
  // background job. It simply stops being acceptable once its slot is inside
  // the booking lead time, checked here the same way both dashboards check
  // it when deciding whether to offer the buttons at all.
  if (!isActionable(suggestion, Date.now(), leadMs)) {
    return NextResponse.json(
      {
        error:
          "This time is too close now to book. Ask your therapist to suggest another, or pick one yourself.",
      },
      { status: 409 }
    );
  }

  const { data: purchase } = await admin
    .from("patient_package_purchases")
    .select(
      "id, patient_id, package_id, category_id, session_count, sessions_used, amount_paid_paise, status, expires_at, payment_status, locked_therapist_id"
    )
    .eq("id", suggestion.purchase_id)
    .maybeSingle();
  if (!purchase || purchase.patient_id !== user.id) {
    return NextResponse.json({ error: "That programme no longer exists." }, { status: 404 });
  }

  // The session length this patient BOUGHT, not the one on sale today. This
  // route read the live catalog row, so an admin editing a programme changed
  // the length of a session a therapist had already proposed and a patient
  // was about to accept -- the same correction the two bulk booking routes
  // got, in the path that was missed.
  const packageTerms = await readPackageTerms(admin, purchase.id, purchase.package_id);

  // Claims the suggestion *before* booking. If two accepts race, only one
  // moves the row out of 'pending', so only one goes on to create a session
  // -- the loser falls into the already-answered branch on its next read
  // rather than booking a duplicate.
  // The programme's own spacing -- minimum gap and weekly cap -- applies to
  // an accepted suggestion exactly as it does to a session the patient
  // schedules themselves. It used to be skipped here: only the session
  // length reached the booking.
  const spacing = await checkPackageSpacing(admin, {
    purchaseId: purchase.id,
    slotMs: new Date(suggestion.slot_time).getTime(),
    terms: packageTerms,
  });
  if (!spacing.ok) {
    return NextResponse.json(
      {
        error:
          spacing.reason === "unavailable"
            ? spacing.error
            : `${spacing.error} Ask your therapist to suggest another time.`,
      },
      { status: spacing.reason === "unavailable" ? 503 : 409 }
    );
  }

  const { data: claimed } = await admin
    .from("session_suggestions")
    .update({ status: "accepted", responded_at: new Date().toISOString() })
    .eq("id", suggestion.id)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();
  if (!claimed) {
    const { data: fresh } = await admin
      .from("session_suggestions")
      .select("status, appointment_id")
      .eq("id", suggestion.id)
      .maybeSingle();
    return NextResponse.json({
      success: true,
      alreadyAnswered: true,
      status: fresh?.status ?? "accepted",
      appointmentId: fresh?.appointment_id ?? null,
    });
  }

  const result = await bookPackageSession(admin, {
    purchase,
    slotDateTime: suggestion.slot_time,
    timezone: suggestion.timezone,
    notes: null,
    // The patient is the one claiming the session, even though their
    // therapist proposed the time -- they are who accepted it.
    actorId: user.id,
    sessionDurationMinutesOverride: packageTerms.sessionDurationMinutes,
    // Nothing is reserved for the therapist who suggested the time. Like
    // every programme session, the accepted one lands `requested` and
    // unassigned in the admin's "Sessions with no therapist" queue with the
    // programme's (locked) therapist pre-picked -- which is who suggested it,
    // since only the locked therapist may suggest -- and one tap there
    // assigns and confirms it. The suggest route already refused a time
    // outside their working hours.
  });

  // Two taps on Accept: the second is refused by the one-per-purchase-per-slot
  // index, which means the session the patient accepted exists. Reverting the
  // suggestion to `pending` here would ask them to accept a time they already
  // have, so the accepted state stands and the answer is success.
  if (!result.success && result.duplicate) {
    return NextResponse.json({ success: true, alreadyBooked: true });
  }

  if (!result.success) {
    // The booking failed after the claim, so put the suggestion back where
    // it was. Without this the patient is left with a suggestion marked
    // accepted and no session behind it -- the one state this design exists
    // to avoid.
    await admin
      .from("session_suggestions")
      .update({ status: "pending", responded_at: null })
      .eq("id", suggestion.id)
      // Only while it is still the 'accepted' this request set. Without the
      // predicate this reverts whatever the row says now -- so a decline
      // that landed in the meantime, or a second accept, would be silently
      // undone by a request that had already failed. Same shape as every
      // other claim in this codebase, and the same omission the admin
      // assignment rollback had.
      .eq("status", "accepted");
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  await admin
    .from("session_suggestions")
    .update({ appointment_id: result.appointmentId })
    .eq("id", suggestion.id);

  await recordUserActivity(admin, {
    action: "suggestion.accepted",
    actor: { id: user.id, role: "patient" },
    appointmentId: result.appointmentId,
    packagePurchaseId: suggestion.purchase_id,
    patientId: user.id,
    therapistId: suggestion.therapist_id,
    dedupeKey: `suggestion_accepted:${suggestion.id}`,
  });

  return NextResponse.json({
    success: true,
    status: "accepted",
    appointmentId: result.appointmentId,
  });
}
