import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { checkTherapistAssignable } from "@/lib/therapistAssignability";
import { claimTherapistSlot, describeClaimFailure } from "@/lib/claimTherapistSlot";
import { updateMeetEventForAppointment } from "@/lib/googleCalendarSync";
import { queueTherapistChangedNotices } from "@/lib/sessionChangeNoticesServer";
import { BASE_DURATION_MINUTES } from "@/lib/pricing";
import { DEFAULT_ADMIN_SETTINGS } from "@/lib/adminSettings";
import { formatClinicDate } from "@/lib/formatDateTime";

/**
 * Moving a whole programme's remaining sessions to another therapist -- the
 * answer to "the locked therapist went on leave or left", for the online
 * programme and the home-visit programme alike (the two routes are thin
 * wrappers over this, which is what keeps them from drifting apart again).
 *
 * The rules, none optional:
 *  - Only sessions still ahead and not over move. A completed session keeps
 *    whoever ran it (history, and payout attribution).
 *  - Every session is judged by the same assign rule a person is held to
 *    (working that hour, not on leave, not booked), and a home-visit
 *    programme with the travel buffer either side. A session the new
 *    therapist cannot take is SKIPPED WITH ITS REASON, never forced and
 *    never reported as moved.
 *  - A roster that cannot be read skips that session as "couldn't check";
 *    it is not "free".
 *  - A refunded, expired, cancelled, unpaid or completed programme is
 *    refused outright: there is nothing left to reassign.
 *  - The lock moves with a compare-and-set on the therapist it was read
 *    with (null included), and only the request that wins it writes the
 *    `therapist_reassigned` timeline event: two simultaneous clicks leave one.
 *  - Each move is logged in the claim's own transaction
 *    (appointment_reassignment_log, source "programme").
 */
export type ProgrammeKind = "package" | "home_visit";

const TABLES = {
  package: {
    purchases: "patient_package_purchases",
    events: "package_purchase_events",
    appointmentColumn: "package_purchase_id",
    noun: "package",
    notFound: "Package purchase not found",
  },
  home_visit: {
    purchases: "home_visit_package_purchases",
    events: "home_visit_purchase_events",
    appointmentColumn: "home_visit_purchase_id",
    noun: "home visit package",
    notFound: "Home visit package purchase not found",
  },
} as const;

export type ReassignResult = { status: number; body: Record<string, unknown> };

export async function reassignProgrammeTherapist(
  admin: SupabaseClient,
  input: { kind: ProgrammeKind; purchaseId: string; therapistId: string; adminId: string; nowMs: number }
): Promise<ReassignResult> {
  const t = TABLES[input.kind];
  const isHome = input.kind === "home_visit";

  const [therapistRes, purchaseRes, settingsRes] = await Promise.all([
    admin
      .from("profiles")
      .select("id, active")
      .eq("id", input.therapistId)
      .eq("role", "therapist")
      .eq("approved", true)
      .maybeSingle(),
    admin
      .from(t.purchases)
      .select("id, patient_id, locked_therapist_id, status, payment_status, expires_at")
      .eq("id", input.purchaseId)
      .maybeSingle(),
    isHome
      ? admin.from("site_settings").select("home_visit_travel_buffer_minutes").maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  // A failed read is "try again", never a refusal about the therapist or a
  // programme that "does not exist".
  if (therapistRes.error || purchaseRes.error || settingsRes.error) {
    return { status: 503, body: { error: "We couldn't read that programme just now. Nothing was changed - please try again." } };
  }
  const therapist = therapistRes.data;
  const purchase = purchaseRes.data as {
    id: string;
    patient_id: string;
    locked_therapist_id: string | null;
    status: string | null;
    payment_status: string | null;
    expires_at: string | null;
  } | null;

  if (!therapist) return { status: 400, body: { error: "That therapist is not an approved therapist" } };
  if (!therapist.active) {
    return {
      status: 400,
      body: { error: `That therapist is suspended and can't be assigned new ${isHome ? "visits" : "sessions"}.` },
    };
  }
  if (!purchase) return { status: 404, body: { error: t.notFound } };

  const expired = purchase.expires_at ? new Date(purchase.expires_at).getTime() <= input.nowMs : false;
  if (purchase.payment_status !== "paid" || (purchase.status && purchase.status !== "active") || expired) {
    return {
      status: 409,
      body: {
        error: `This ${t.noun} is ${expired ? "expired" : purchase.payment_status !== "paid" ? "not paid" : purchase.status} - there is nothing left to reassign.`,
        code: "programme_closed",
      },
    };
  }

  const bufferMinutes = isHome
    ? ((settingsRes.data as { home_visit_travel_buffer_minutes?: number | null } | null)?.home_visit_travel_buffer_minutes ??
      DEFAULT_ADMIN_SETTINGS.homeVisitTravelBufferMinutes)
    : 0;

  const { data: future, error: futureError } = await admin
    .from("appointments")
    .select("id, therapist_id, slot_time, duration_minutes, timezone, patient_id, google_event_id, status, session_code, visit_mode")
    .eq(t.appointmentColumn, input.purchaseId)
    .in("status", ["requested", "confirmed"])
    .gt("slot_time", new Date(input.nowMs).toISOString())
    .order("slot_time", { ascending: true });
  if (futureError) {
    return { status: 503, body: { error: "We couldn't read that programme's sessions just now. Nothing was changed - please try again." } };
  }

  const reassigned: string[] = [];
  const alreadyOnThem: string[] = [];
  const skipped: { appointmentId: string; reason: string }[] = [];

  for (const appointment of future ?? []) {
    if (!appointment.slot_time) {
      skipped.push({ appointmentId: appointment.id, reason: "No slot time recorded." });
      continue;
    }
    if (appointment.therapist_id === input.therapistId) {
      alreadyOnThem.push(appointment.id);
      continue;
    }
    // The same rule an admin is held to on a single session: working that
    // hour, not on leave, not booked (padded for travel on a home visit).
    const assignable = await checkTherapistAssignable(
      admin,
      input.therapistId,
      appointment.slot_time,
      appointment.duration_minutes ?? BASE_DURATION_MINUTES,
      { excludeAppointmentId: appointment.id, bufferMinutes }
    );
    if (assignable.ok === null) {
      skipped.push({ appointmentId: appointment.id, reason: "We couldn't check that therapist's schedule just now." });
      continue;
    }
    if (!assignable.ok) {
      skipped.push({
        appointmentId: appointment.id,
        reason: `${formatClinicDate(appointment.slot_time)}: ${assignable.reasons.map((r) => r.message).join(" ")}`,
      });
      continue;
    }

    const claim = await claimTherapistSlot(admin, {
      appointmentId: appointment.id,
      therapistId: input.therapistId,
      expectedTherapistId: appointment.therapist_id,
      expectedSlotTime: appointment.slot_time,
      bufferMinutes,
      changedBy: input.adminId,
      source: "programme",
    });
    if (!claim.ok) {
      // Another click on this same programme got to this session first: it is
      // where we wanted it, not a failure.
      if (claim.reason === "reassigned" && claim.currentTherapistId === input.therapistId) {
        alreadyOnThem.push(appointment.id);
        continue;
      }
      skipped.push({ appointmentId: appointment.id, reason: describeClaimFailure(claim).error });
      continue;
    }
    if (!claim.changed) {
      alreadyOnThem.push(appointment.id);
      continue;
    }

    // Keeps the same Meet link, repoints the attendee and re-sends the update.
    await updateMeetEventForAppointment(admin, {
      appointmentId: appointment.id,
      googleEventId: appointment.google_event_id,
      patientId: appointment.patient_id,
      therapistId: input.therapistId,
      slotTime: appointment.slot_time,
      durationMinutes: appointment.duration_minutes,
      timezone: appointment.timezone,
    });
    queueTherapistChangedNotices({
      appointmentId: appointment.id,
      patientId: appointment.patient_id,
      previousTherapistId: appointment.therapist_id,
      newTherapistId: input.therapistId,
      slotTime: appointment.slot_time,
      sessionRef: appointment.session_code ?? null,
      mode: appointment.visit_mode === "home_visit" ? "home_visit" : "online",
      notifyPatient: appointment.status === "confirmed" && appointment.therapist_id !== null,
    });
    reassigned.push(appointment.id);
  }

  // Compare-and-set on the lock this request read, null included: `.eq(col,
  // null)` is `= null` and never matches, which left an unlocked programme
  // unable to be locked by a reassignment at all.
  let lockUpdate = admin.from(t.purchases).update({ locked_therapist_id: input.therapistId }).eq("id", input.purchaseId);
  lockUpdate =
    purchase.locked_therapist_id === null
      ? lockUpdate.is("locked_therapist_id", null)
      : lockUpdate.eq("locked_therapist_id", purchase.locked_therapist_id);
  const { data: claimedPurchase, error: purchaseUpdateError } = await lockUpdate.select("id").maybeSingle();
  if (purchaseUpdateError) {
    console.error(`reassign ${input.kind} programme: lock update failed`, purchaseUpdateError.message);
    return { status: 500, body: { error: "Something went wrong. Please try again." } };
  }

  if (claimedPurchase) {
    const { error: eventError } = await admin.from(t.events).insert({
      purchase_id: input.purchaseId,
      event_type: "therapist_reassigned",
      actor_id: input.adminId,
      detail: {
        oldTherapistId: purchase.locked_therapist_id,
        newTherapistId: input.therapistId,
        reassignedAppointmentIds: reassigned,
        skipped,
      },
    });
    if (eventError) {
      console.error(`Failed to log therapist_reassigned event for ${input.kind} purchase`, input.purchaseId, eventError);
    }
  }

  return {
    status: 200,
    body: { success: true, reassigned, alreadyOnThem, skipped, lockMoved: Boolean(claimedPurchase), oldTherapistId: purchase.locked_therapist_id },
  };
}
