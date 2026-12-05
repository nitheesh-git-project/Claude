import { NextRequest, NextResponse } from "next/server";
import { BASE_DURATION_MINUTES } from "@/lib/pricing";
import { checkTherapistAssignable, unassignableBody } from "@/lib/therapistAssignability";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { DEFAULT_ADMIN_SETTINGS } from "@/lib/adminSettings";
import { announceConfirmedSession, VISIT_COLUMNS } from "@/lib/announceConfirmedSession";
import {
  claimTherapistSlot,
  describeClaimFailure,
} from "@/lib/claimTherapistSlot";
import { confirmsOnAssign } from "@/lib/sessionAssignQueue";
import { readPayLaterApproval } from "@/lib/payLaterSettingsServer";
import { updateMeetEventForAppointment } from "@/lib/googleCalendarSync";
import { queueTherapistChangedNotices } from "@/lib/sessionChangeNoticesServer";
import { serverNowMs } from "@/lib/debugClock";
import { formatAddressOneLine, visitAddressFromAppointment } from "@/lib/formatAddress";

export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("sessions");
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{
    appointmentId?: string;
    therapistId?: string;
  }>(request);
  if (parseError) return parseError;
  const { appointmentId, therapistId } = body;
  if (!appointmentId || !therapistId) {
    return NextResponse.json(
      { error: "Missing appointmentId or therapistId" },
      { status: 400 }
    );
  }

  const admin = createAdminClient();

  // Independent lookups -- run in parallel rather than sequentially, since
  // each Supabase round trip in a slower network environment adds real,
  // user-visible latency to this button (see appointment_reassignment_log's
  // usage below for why speed matters here: a slow admin action button is
  // more likely to be interrupted by a page reload mid-request).
  const [{ data: therapist }, { data: appointment }] = await Promise.all([
    admin
      .from("profiles")
      .select("id, active")
      .eq("id", therapistId)
      .eq("role", "therapist")
      .eq("approved", true)
      .single(),
    admin
      .from("appointments")
      .select(
        "patient_id, payment_status, slot_time, duration_minutes, timezone, therapist_id, status, package_purchase_id, google_event_id, session_code"
      )
      .eq("id", appointmentId)
      .single(),
  ]);

  // The home-visit columns in their own query: they are newer than this
  // route, and folding them into the select above would mean an unknown
  // column breaks assignment for every ordinary online session too. A null
  // here degrades to "treat it as an online session", which is exactly the
  // behaviour this route had before home visits existed.
  const { data: visit } = await admin
    .from("appointments")
    .select(VISIT_COLUMNS)
    .eq("id", appointmentId)
    .maybeSingle();

  const isHomeVisit = visit?.visit_mode === "home_visit";

  // Pay-later terms in their own query, and for the same reason as the block
  // above: `payment_terms` is newer than this route, so folding it into the
  // main select would let one unmigrated database break assignment for every
  // ordinary session. Absent, it reads as `prepaid`, which is what every
  // session was before this column existed.
  const { data: terms } = await admin
    .from("appointments")
    .select("payment_terms")
    .eq("id", appointmentId)
    .maybeSingle();

  // A therapist finishing at one address cannot be at another minutes
  // later, and time overlap is the only signal available -- the app holds
  // no distance data. Online assignments pass 0 and behave exactly as
  // before.
  let travelBufferMinutes = 0;
  if (isHomeVisit) {
    const { data: bufferRow } = await admin
      .from("site_settings")
      .select("home_visit_travel_buffer_minutes")
      .maybeSingle();
    travelBufferMinutes =
      bufferRow?.home_visit_travel_buffer_minutes ??
      DEFAULT_ADMIN_SETTINGS.homeVisitTravelBufferMinutes;
  }

  if (!therapist) {
    return NextResponse.json(
      { error: "That therapist is not an approved therapist" },
      { status: 400 }
    );
  }
  // Always a fresh assignment (no existing state to preserve), so a
  // suspended therapist is a hard block here - unlike update-appointment,
  // which has to tolerate re-saving a session that's already assigned to
  // one.
  if (!therapist.active) {
    return NextResponse.json(
      { error: "That therapist is suspended and can't be assigned new sessions." },
      { status: 400 }
    );
  }

  if (!appointment) {
    return NextResponse.json({ error: "Appointment not found" }, { status: 404 });
  }
  // A session that is over is not assigned. The claim below refuses it too
  // (inside the lock, so a cancel landing between this read and the write is
  // caught as well); this is the friendly answer for the ordinary case, and
  // it keeps the roster read from running for a session nobody can take.
  if (appointment.status === "cancelled" || appointment.status === "completed") {
    return NextResponse.json(
      {
        error:
          appointment.status === "completed"
            ? "This session is already completed and keeps the therapist who ran it."
            : "This session is cancelled and can't be assigned.",
        code: "session_closed",
      },
      { status: 409 }
    );
  }
  // A time that has already gone is not one a therapist can be put on: the
  // drawer never offers it (sessionAssignQueue), and a stale tab or a direct
  // call gets the same answer instead of a confirmed session in the past.
  // The debug bar's simulated clock steers this like every other time rule.
  if (appointment.slot_time && new Date(appointment.slot_time).getTime() <= serverNowMs(request)) {
    return NextResponse.json(
      { error: "This session's time has already passed, so it can't be assigned.", code: "slot_passed" },
      { status: 409 }
    );
  }

  // Only flip to "confirmed" once the patient has actually paid - otherwise
  // assigning a therapist would silently confirm an unpaid booking. If it's
  // still unpaid, the therapist is assigned but status stays "requested";
  // /api/razorpay/verify auto-confirms it the moment payment succeeds.
  // ...or the patient is one the clinic has agreed to be paid afterwards. A
  // pay-later booking is never going to be "paid" before it happens, so
  // without this it would sit at `requested` for ever -- and only a
  // `confirmed` session can be completed, which is the step that creates the
  // debt, the revenue and the therapist's share.
  // One rule with the booking editor's "Change time & assign"
  // (confirmsOnAssign), so neither door can leave the other's session behind.
  const shouldConfirm = confirmsOnAssign({
    payment_status: appointment.payment_status,
    payment_terms: terms?.payment_terms ?? null,
    pay_later_approval:
      terms?.payment_terms === "pay_later" ? await readPayLaterApproval(admin, appointmentId) : null,
  });

  // The whole reservation -- overlap test, compare-and-set and write -- in
  // one statement, under a row lock on the therapist.
  //
  // This replaces a check, a write, a re-check and a revert. That sequence
  // could not hold the property it existed for: two admins assigning the
  // same therapist to overlapping slots both passed the first check before
  // either write committed. And the revert carried a bug of its own -- it
  // rewrote `therapist_id` with no compare-and-set, so a *third* admin's
  // assignment landing in between was silently overwritten by a request
  // that had already lost its own race. There is nothing to revert now,
  // because there is no window to revert from.
  if (appointment.slot_time) {
    // Working that hour, not on leave, not already booked -- every reason at
    // once, for the "Unable to assign this therapist" dialog. A roster that
    // could not be read is "try again", never "free".
    const assignable = await checkTherapistAssignable(admin, therapistId, appointment.slot_time, appointment.duration_minutes ?? BASE_DURATION_MINUTES, { excludeAppointmentId: appointmentId, bufferMinutes: travelBufferMinutes });
    if (assignable.ok === null) {
      return NextResponse.json(
        { error: "We couldn't check this therapist's schedule just now. Please try again." },
        { status: 503 }
      );
    }
    if (!assignable.ok) {
      return NextResponse.json(unassignableBody(assignable.reasons), { status: 409 });
    }
  }

  const claim = await claimTherapistSlot(admin, {
    appointmentId,
    therapistId,
    // Two different assertions, kept apart on purpose: an unassigned
    // session is claimed only while still unassigned, and a deliberate
    // reassignment only while the therapist it was read with is still on it.
    expectUnassigned: appointment.therapist_id === null,
    expectedTherapistId: appointment.therapist_id,
    bufferMinutes: travelBufferMinutes,
    confirm: shouldConfirm,
    // The roster was checked for this time; if the patient moves the session
    // before the claim, it is refused rather than written onto the new time.
    expectedSlotTime: appointment.slot_time,
    // The audit row is written inside the claim's own transaction, so a
    // change is either made and recorded or neither.
    changedBy: adminUser.id,
    source: "admin",
  });

  if (!claim.ok) {
    const { status, error } = describeClaimFailure(claim);
    return NextResponse.json({ error }, { status });
  }

  // The same therapist again, nothing else moving (a double-clicked Assign):
  // nothing was written, so there is nothing to lock in, announce or log.
  if (!claim.changed) {
    return NextResponse.json({ success: true, changed: false });
  }

  // Package continuity: the first therapist ever assigned to a session on
  // a package purchase locks onto that purchase -- every later session on
  // the same purchase then lands in this queue with them pre-picked
  // (programmeTherapistFor, src/lib/sessionAssignQueue.ts), one tap to
  // assign, which is the whole point of selling "one therapist for your
  // programme". Only fires once per purchase
  // (locked_therapist_id starts null and this only ever sets it, never
  // overwrites it -- see /api/admin/reassign-package-therapist for
  // deliberately moving a locked purchase to someone else) and only when
  // both the package itself and the site-wide switch allow locking.
  if (appointment.package_purchase_id) {
    const { data: purchase } = await admin
      .from("patient_package_purchases")
      .select("id, package_id, locked_therapist_id")
      .eq("id", appointment.package_purchase_id)
      .single();
    if (purchase && !purchase.locked_therapist_id) {
      const [{ data: packageRow }, { data: settingsRow }] = await Promise.all([
        admin
          .from("treatment_category_packages")
          .select("therapist_locked")
          .eq("id", purchase.package_id)
          .maybeSingle(),
        admin.from("site_settings").select("package_therapist_lock_enabled").maybeSingle(),
      ]);
      const packageAllowsLock = packageRow?.therapist_locked !== false;
      const siteAllowsLock = settingsRow?.package_therapist_lock_enabled !== false;
      if (packageAllowsLock && siteAllowsLock) {
        // CAS on locked_therapist_id staying null -- two appointments on
        // the same purchase being assigned near-simultaneously (e.g. an
        // admin double-clicking, or assigning session 1 while a bulk
        // schedule is mid-flight) must not both "win" the lock.
        const { data: lockClaimed, error: lockError } = await admin
          .from("patient_package_purchases")
          .update({ locked_therapist_id: therapistId })
          .eq("id", purchase.id)
          .is("locked_therapist_id", null)
          .select("id")
          .maybeSingle();
        if (lockError) {
          console.error("Failed to lock package therapist for purchase", purchase.id, lockError);
        } else if (lockClaimed) {
          const { error: lockEventError } = await admin.from("package_purchase_events").insert({
            purchase_id: purchase.id,
            event_type: "therapist_locked",
            actor_id: adminUser.id,
            appointment_id: appointmentId,
            detail: { therapistId },
          });
          if (lockEventError) {
            console.error(
              "Failed to log therapist_locked event for purchase",
              purchase.id,
              lockEventError
            );
          }
        }
      }
    }
  }

  // The home-visit twin of the package lock above, against its own
  // purchases table. Same contract: set once, never overwritten, CAS'd on
  // staying null so two near-simultaneous assignments on one programme
  // can't both win it.
  if (visit?.home_visit_purchase_id) {
    const { data: purchase } = await admin
      .from("home_visit_package_purchases")
      .select("id, package_id, locked_therapist_id")
      .eq("id", visit.home_visit_purchase_id)
      .single();
    if (purchase && !purchase.locked_therapist_id) {
      const { data: packageRow } = await admin
        .from("home_visit_packages")
        .select("therapist_locked")
        .eq("id", purchase.package_id)
        .maybeSingle();
      // No site-wide switch here, unlike the online packages: continuity on
      // a home visit is about a stranger entering someone's home, which is
      // the package's own promise to make or not, not a platform default to
      // override.
      if (packageRow?.therapist_locked !== false) {
        const { data: lockClaimed, error: lockError } = await admin
          .from("home_visit_package_purchases")
          .update({ locked_therapist_id: therapistId })
          .eq("id", purchase.id)
          .is("locked_therapist_id", null)
          .select("id")
          .maybeSingle();
        if (lockError) {
          console.error("Failed to lock home visit therapist for purchase", purchase.id, lockError);
        } else if (lockClaimed) {
          const { error: lockEventError } = await admin
            .from("home_visit_purchase_events")
            .insert({
              purchase_id: purchase.id,
              event_type: "therapist_locked",
              actor_id: adminUser.id,
              appointment_id: appointmentId,
              detail: { therapistId },
            });
          if (lockEventError) {
            console.error(
              "Failed to log therapist_locked event for home visit purchase",
              purchase.id,
              lockEventError
            );
          }
        }
      }
    }
  }

  // Past the post-write conflict re-check above -- the assignment (and any
  // status: "confirmed") is confirmed to have actually stuck, so it's safe
  // to create the calendar event and tell the patient.
  if (shouldConfirm && appointment.status === "confirmed") {
    // Already confirmed, so it already has a calendar event; creating "one
    // more" is refused (one event per session), which left the OLD therapist
    // on the invite and the new one never invited. Patch it in place: the
    // same Meet link, the new person on it, the old one removed.
    await updateMeetEventForAppointment(admin, {
      appointmentId,
      googleEventId: appointment.google_event_id,
      patientId: appointment.patient_id,
      therapistId,
      slotTime: appointment.slot_time as string,
      durationMinutes: appointment.duration_minutes,
      timezone: appointment.timezone,
      ...(isHomeVisit && visit
        ? {
            location: formatAddressOneLine(visitAddressFromAppointment(visit)),
            description: visit.visit_access_notes ? `Access notes: ${visit.visit_access_notes}` : null,
          }
        : {}),
    });
  } else if (shouldConfirm) {
    await announceConfirmedSession(admin, {
      appointmentId,
      patientId: appointment.patient_id,
      therapistId,
      slotTime: appointment.slot_time,
      durationMinutes: appointment.duration_minutes,
      timezone: appointment.timezone,
      visit: visit ?? null,
    });
  }

  if (claim.therapistChanged) {
    queueTherapistChangedNotices({
      appointmentId,
      patientId: appointment.patient_id,
      previousTherapistId: appointment.therapist_id,
      newTherapistId: therapistId,
      slotTime: appointment.slot_time,
      sessionRef: appointment.session_code ?? null,
      mode: isHomeVisit ? "home_visit" : "online",
      // The patient is told who is coming when they had already been told of
      // somebody (a confirmed session changing hands). A first assignment is
      // announced by the "confirmed" email instead.
      notifyPatient: appointment.status === "confirmed" && appointment.therapist_id !== null,
    });
  }

  await recordAdminActivity(admin, adminUser.id, {
    action: "session.assign",
    targetId: appointmentId, details: { therapistId },
  });

  return NextResponse.json({ success: true });
}
