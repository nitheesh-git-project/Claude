import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { checkTherapistAssignable } from "@/lib/therapistAssignability";
import { BASE_DURATION_MINUTES } from "@/lib/pricing";
import { DEFAULT_ADMIN_SETTINGS } from "@/lib/adminSettings";
import {
  describeAffected,
  profileBlocks,
  rosterBlocks,
  type AffectedReasonCode,
} from "@/lib/affectedSessionsRules";
import { formatClinicDateTime } from "@/lib/formatDateTime";

/**
 * Sessions affected by a therapist becoming unavailable (QA Therapist Assign
 * L3). A therapist on leave, suspended, or without the hours a booked session
 * sits in keeps that session as booked -- nothing is silently reassigned --
 * but the session is now AFFECTED, and somebody has to act on it.
 *
 * `refreshAffectedSessions` judges every future session the therapist holds
 * by the same rule an admin assigning is held to (checkTherapistAssignable,
 * with the home-visit travel buffer), stamps `affected_since` the first time
 * a session is seen affected, and clears the stamps of the ones that are
 * fine again. It is what every roster/leave/suspend write calls, what the
 * "Sessions affected" list reads, and what the sweep re-runs.
 *
 * Fails safe: a roster that cannot be read leaves a session's stamp where it
 * was (neither flagged nor cleared) and is reported as `unreadable`, never as
 * "all fine".
 */
export type AffectedSession = {
  appointmentId: string;
  sessionCode: string | null;
  slotTime: string;
  slotLabel: string;
  status: string;
  visitMode: string | null;
  reasons: AffectedReasonCode[];
  explanation: string;
  affectedSince: string;
  newTimeRequestedAt: string | null;
  notifiedAt: string | null;
};

export type AffectedResult = {
  affected: AffectedSession[];
  /** Sessions whose roster could not be read just now. */
  unreadable: number;
  /** False when the therapist or their sessions could not be read at all. */
  ok: boolean;
};

const SESSION_CAP = 300;

export async function refreshAffectedSessions(
  admin: SupabaseClient,
  therapistId: string,
  nowMs: number
): Promise<AffectedResult> {
  try {
    const [profileRes, settingsRes, sessionsRes] = await Promise.all([
      admin.from("profiles").select("id, role, active, approved").eq("id", therapistId).maybeSingle(),
      admin.from("site_settings").select("home_visit_travel_buffer_minutes").maybeSingle(),
      admin
        .from("appointments")
        .select(
          "id, session_code, slot_time, duration_minutes, status, visit_mode, affected_since, affected_notified_at, new_time_requested_at"
        )
        .eq("therapist_id", therapistId)
        .in("status", ["requested", "confirmed"])
        .gt("slot_time", new Date(nowMs).toISOString())
        .order("slot_time", { ascending: true })
        .limit(SESSION_CAP),
    ]);
    if (profileRes.error || sessionsRes.error || settingsRes.error || !profileRes.data) {
      return { affected: [], unreadable: 0, ok: false };
    }
    const profile = profileRes.data as { role: string | null; active: boolean | null; approved: boolean | null };
    if (profile.role !== "therapist") return { affected: [], unreadable: 0, ok: true };

    const bufferMinutes =
      (settingsRes.data as { home_visit_travel_buffer_minutes?: number | null } | null)?.home_visit_travel_buffer_minutes ??
      DEFAULT_ADMIN_SETTINGS.homeVisitTravelBufferMinutes;
    const standing = profileBlocks(profile);

    const affected: AffectedSession[] = [];
    const nowIso = new Date(nowMs).toISOString();
    const toStamp: string[] = [];
    const toClear: string[] = [];
    let unreadable = 0;

    for (const s of sessionsRes.data ?? []) {
      if (!s.slot_time) continue;
      let reasons: AffectedReasonCode[] = [...standing];
      if (!standing.length) {
        const check = await checkTherapistAssignable(
          admin,
          therapistId,
          s.slot_time,
          s.duration_minutes ?? BASE_DURATION_MINUTES,
          { excludeAppointmentId: s.id, bufferMinutes: s.visit_mode === "home_visit" ? bufferMinutes : 0 }
        );
        if (check.ok === null) {
          unreadable += 1;
          // Judged by what is already stamped: neither flag nor clear.
          if (s.affected_since) reasons = ["on_leave"];
          else continue;
        } else if (!check.ok) {
          reasons = rosterBlocks(check.reasons);
        }
      }
      if (reasons.length) {
        if (!s.affected_since) toStamp.push(s.id);
        affected.push({
          appointmentId: s.id,
          sessionCode: s.session_code ?? null,
          slotTime: s.slot_time,
          slotLabel: formatClinicDateTime(s.slot_time),
          status: s.status,
          visitMode: s.visit_mode ?? null,
          reasons,
          explanation: describeAffected(reasons),
          affectedSince: s.affected_since ?? nowIso,
          newTimeRequestedAt: s.new_time_requested_at ?? null,
          notifiedAt: s.affected_notified_at ?? null,
        });
      } else if (s.affected_since) {
        toClear.push(s.id);
      }
    }

    // Compare-and-set on the stamp, so two refreshes at once agree on the
    // first-seen time instead of the later one winning.
    if (toStamp.length) {
      await admin.from("appointments").update({ affected_since: nowIso }).in("id", toStamp).is("affected_since", null);
    }
    if (toClear.length) {
      await admin
        .from("appointments")
        .update({ affected_since: null, affected_notified_at: null, new_time_requested_at: null })
        .in("id", toClear);
    }
    return { affected, unreadable, ok: true };
  } catch (err) {
    console.error("refreshAffectedSessions failed", therapistId, err);
    return { affected: [], unreadable: 0, ok: false };
  }
}

/**
 * The routes that change who can work call this after their write. It never
 * throws and never holds up the response beyond its own reads.
 */
export async function noteAvailabilityChanged(
  admin: SupabaseClient,
  therapistId: string,
  nowMs: number
): Promise<AffectedResult> {
  return refreshAffectedSessions(admin, therapistId, nowMs);
}

/**
 * Did the clinic ask this patient to pick a new time because their
 * physiotherapist can no longer take the session (L3)? Then the clinic missed
 * its side: the patient may move it past the cut-off and cancel it for a full
 * refund (or the session back on the programme), exactly as when nobody was
 * confirmed in time. An unreadable answer is "not asked": the ordinary rules
 * then apply, which only ever errs towards the clinic's stated policy.
 */
export async function clinicAskedForNewTime(admin: SupabaseClient, appointmentId: string): Promise<boolean> {
  try {
    const { data, error } = await admin
      .from("appointments")
      .select("new_time_requested_at, therapist_id")
      .eq("id", appointmentId)
      .maybeSingle();
    if (error || !data) return false;
    return Boolean(data.new_time_requested_at && data.therapist_id);
  } catch {
    return false;
  }
}
