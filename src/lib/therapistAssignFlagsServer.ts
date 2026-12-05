import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { findUnloggedTherapistChanges } from "@/lib/therapistChangeAudit";
import type { TherapistChangeHealth } from "@/lib/systemHealth";

/**
 * What the admin dashboard needs about "who is on this session and why", in
 * one isolated read (the columns are newer than the big appointments select,
 * so a database that has not had them applied loses these chips and the
 * health check, and nothing else):
 *
 *   - `last_assignment_source`        the "Assigned automatically" chip (L5)
 *   - `therapist_change_requested_at` the patient asked for someone else (L7)
 *   - `affected_since`, `new_time_requested_at`  the therapist can no longer
 *     take it / the patient has been asked for a new time (L3)
 *   - `therapist_changed_at`          feeds "Therapist changes recorded" (L2)
 *
 * Only rows with something to say are read, so this stays small however large
 * the table grows.
 */
export type AssignFlags = {
  assignedAutomatically: boolean;
  differentTherapistRequestedAt: string | null;
  affectedSince: string | null;
  newTimeRequestedAt: string | null;
};

const FOURTEEN_DAYS_MS = 14 * 24 * 3_600_000;
const CAP = 1000;

export async function readTherapistAssignFlags(
  admin: SupabaseClient,
  nowMs: number
): Promise<{ flags: Map<string, AssignFlags>; health: TherapistChangeHealth | null }> {
  const flags = new Map<string, AssignFlags>();
  try {
    const since = new Date(nowMs - FOURTEEN_DAYS_MS).toISOString();
    const { data, error } = await admin
      .from("appointments")
      .select(
        "id, session_code, last_assignment_source, therapist_change_requested_at, affected_since, new_time_requested_at, therapist_changed_at"
      )
      .or(
        [
          "last_assignment_source.eq.auto",
          "therapist_change_requested_at.not.is.null",
          "affected_since.not.is.null",
          "new_time_requested_at.not.is.null",
          `therapist_changed_at.gte.${since}`,
        ].join(",")
      )
      .limit(CAP);
    if (error) return { flags, health: null };

    const recent: { id: string; therapist_changed_at: string }[] = [];
    const codes = new Map<string, string | null>();
    for (const r of data ?? []) {
      const id = String(r.id);
      codes.set(id, (r.session_code as string | null) ?? null);
      flags.set(id, {
        assignedAutomatically: r.last_assignment_source === "auto",
        differentTherapistRequestedAt: (r.therapist_change_requested_at as string | null) ?? null,
        affectedSince: (r.affected_since as string | null) ?? null,
        newTimeRequestedAt: (r.new_time_requested_at as string | null) ?? null,
      });
      if (r.therapist_changed_at && Date.parse(String(r.therapist_changed_at)) >= nowMs - FOURTEEN_DAYS_MS) {
        recent.push({ id, therapist_changed_at: String(r.therapist_changed_at) });
      }
    }

    let health: TherapistChangeHealth | null = { unloggedCount: 0, examples: [] };
    if (recent.length) {
      const { data: log, error: logError } = await admin
        .from("appointment_reassignment_log")
        .select("appointment_id, changed_at")
        .in(
          "appointment_id",
          recent.map((r) => r.id)
        )
        .limit(5000);
      if (logError) {
        health = null;
      } else {
        const unlogged = findUnloggedTherapistChanges(
          recent,
          (log ?? []).map((l) => ({ appointment_id: String(l.appointment_id), changed_at: String(l.changed_at) }))
        );
        health = {
          unloggedCount: unlogged.length,
          examples: unlogged.slice(0, 5).map((id) => codes.get(id) ?? id.slice(0, 8)),
        };
      }
    }
    return { flags, health };
  } catch {
    return { flags, health: null };
  }
}
