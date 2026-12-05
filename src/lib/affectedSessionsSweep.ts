import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { parseAdminSettings, SITE_SETTINGS_SELECT } from "@/lib/adminSettings";
import { refreshAffectedSessions } from "@/lib/affectedSessions";
import { noticeDue } from "@/lib/affectedSessionsRules";
import { sendAutoAssignDigest, sendNewTimeNotice } from "@/lib/sessionChangeNoticesServer";
import { clinicDateKey } from "@/lib/clinicWeek";
import { formatClinicDate, formatClinicDateTime } from "@/lib/formatDateTime";
import { sessionModeOf } from "@/lib/bookingEmails";

type AdminClient = ReturnType<typeof createAdminClient>;

const MAX_THERAPISTS = 50;
const MAX_DIGEST_ROWS = 200;

/**
 * Maintenance-sweep step (QA Therapist Assign L4): a session whose therapist
 * stopped being able to take it, and that nobody has dealt with within the
 * clinic's window (`affected_session_notice_hours`), asks the patient to pick
 * a new time -- once. The sweep re-judges every therapist who still holds a
 * flagged session first (so a session that became fine again is cleared, not
 * emailed), then claims `affected_notified_at` with a compare-and-set before
 * sending, so two sweeps at once send one email. A session the admin already
 * asked about (`new_time_requested_at`) is not asked twice.
 */
export async function sendDueAffectedNotices(admin: AdminClient, nowMs: number = Date.now()): Promise<number> {
  const { data: settingsRow, error: settingsError } = await admin
    .from("site_settings")
    .select(SITE_SETTINGS_SELECT)
    .maybeSingle();
  // A setting that could not be read is not a reason to email with a default.
  if (settingsError || !settingsRow) throw settingsError ?? new Error("site_settings unreadable");
  const hours = parseAdminSettings(settingsRow).affectedSessionNoticeHours;

  const { data: flagged, error } = await admin
    .from("appointments")
    .select("therapist_id")
    .not("affected_since", "is", null)
    .not("therapist_id", "is", null)
    .in("status", ["requested", "confirmed"])
    .gt("slot_time", new Date(nowMs).toISOString())
    .limit(500);
  if (error) throw error;
  const therapistIds = [...new Set((flagged ?? []).map((r) => String(r.therapist_id)))].slice(0, MAX_THERAPISTS);

  let sent = 0;
  for (const therapistId of therapistIds) {
    const { affected, ok } = await refreshAffectedSessions(admin, therapistId, nowMs);
    if (!ok) continue;
    for (const s of affected) {
      if (s.newTimeRequestedAt) continue;
      if (
        !noticeDue({
          affectedSinceMs: Date.parse(s.affectedSince),
          notifiedAtMs: s.notifiedAt ? Date.parse(s.notifiedAt) : null,
          slotMs: Date.parse(s.slotTime),
          nowMs,
          hours,
        })
      ) {
        continue;
      }
      const { data: claimed } = await admin
        .from("appointments")
        .update({ affected_notified_at: new Date(nowMs).toISOString() })
        .eq("id", s.appointmentId)
        .is("affected_notified_at", null)
        .eq("therapist_id", therapistId)
        .select("id, patient_id, slot_time, visit_mode")
        .maybeSingle();
      if (!claimed) continue;
      const ok2 = await sendNewTimeNotice({
        appointmentId: claimed.id as string,
        patientId: claimed.patient_id as string,
        slotTime: claimed.slot_time as string,
        mode: sessionModeOf(claimed as { visit_mode?: string | null }),
        askedByClinic: false,
      });
      if (ok2) sent += 1;
    }
  }
  return sent;
}

/**
 * Maintenance-sweep step (QA Therapist Assign L6): once per clinic day, email
 * the clinic what the machine assigned the day before (`source = 'auto'` rows
 * of the reassignment log), so an automatic assignment never happens unseen.
 * `auto_assign_digest_last_sent_on` is claimed first with a compare-and-set,
 * so the schedule and the dashboard's own run do not both send it. A day with
 * nothing automatic sends nothing (but is still marked, so it is not re-read
 * all day).
 */
export async function sendAutoAssignDigestIfDue(admin: AdminClient, nowMs: number = Date.now()): Promise<number> {
  const today = clinicDateKey(nowMs);
  const yesterdayKey = clinicDateKey(nowMs - 24 * 3_600_000);

  const { data: claimed, error: claimError } = await admin
    .from("site_settings")
    .update({ auto_assign_digest_last_sent_on: today })
    .eq("id", true)
    .or(`auto_assign_digest_last_sent_on.is.null,auto_assign_digest_last_sent_on.lt.${today}`)
    .select("id")
    .maybeSingle();
  if (claimError) throw claimError;
  if (!claimed) return 0;

  const from = new Date(nowMs - 48 * 3_600_000).toISOString();
  const { data: rows, error } = await admin
    .from("appointment_reassignment_log")
    .select("appointment_id, new_therapist_id, created_at")
    .eq("source", "auto")
    .not("new_therapist_id", "is", null)
    .gte("created_at", from)
    .order("created_at", { ascending: true })
    .limit(MAX_DIGEST_ROWS);
  if (error) {
    // Put the claim back: a failed read is "we could not check", not "nothing to say".
    await admin.from("site_settings").update({ auto_assign_digest_last_sent_on: null }).eq("id", true);
    throw error;
  }
  const yesterday = (rows ?? []).filter((r) => clinicDateKey(String(r.created_at)) === yesterdayKey);
  if (!yesterday.length) return 0;

  const apptIds = [...new Set(yesterday.map((r) => String(r.appointment_id)))];
  const therapistIds = [...new Set(yesterday.map((r) => String(r.new_therapist_id)))];
  const [apptRes, therapistRes] = await Promise.all([
    admin.from("appointments").select("id, session_code, slot_time").in("id", apptIds),
    admin.from("profiles").select("id, full_name").in("id", therapistIds),
  ]);
  const appts = new Map((apptRes.data ?? []).map((a) => [String(a.id), a]));
  const names = new Map((therapistRes.data ?? []).map((p) => [String(p.id), (p.full_name as string | null) ?? "a physiotherapist"]));
  const list = yesterday.map((r) => {
    const a = appts.get(String(r.appointment_id));
    return {
      sessionRef: (a?.session_code as string | null) ?? String(r.appointment_id).slice(0, 8),
      when: a?.slot_time ? formatClinicDateTime(a.slot_time as string) : "time unavailable",
      therapistName: names.get(String(r.new_therapist_id)) ?? "a physiotherapist",
    };
  });
  return sendAutoAssignDigest({ dayLabel: formatClinicDate(nowMs - 24 * 3_600_000), rows: list });
}
