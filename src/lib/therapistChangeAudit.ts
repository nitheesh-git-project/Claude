/**
 * "Every therapist change has a log row", as a question a database read can be
 * judged against (QA Therapist Assign L2).
 *
 * claim_therapist_slot writes the appointment_reassignment_log row inside the
 * same transaction as the change, so a change made through it can never lack
 * one. A change that did NOT go through it (a hand edit, an old code path, a
 * script) still stamps `appointments.therapist_changed_at` by trigger, and
 * leaves no log row. This module finds those: the stamp with no log row
 * written close to it.
 *
 * Dependency-free, so the judgement is unit-tested without a database.
 */

export type ChangedAppointment = {
  id: string;
  therapist_changed_at: string;
};

export type LogStamp = {
  appointment_id: string;
  changed_at: string;
};

/** The log row is written in the same transaction, so within seconds of the stamp. */
export const LOG_MATCH_WINDOW_MS = 60_000;

/** Appointments whose therapist changed but that have no log row near that change. */
export function findUnloggedTherapistChanges(
  changed: ChangedAppointment[],
  log: LogStamp[],
  windowMs: number = LOG_MATCH_WINDOW_MS
): string[] {
  const byAppointment = new Map<string, number[]>();
  for (const row of log) {
    const t = Date.parse(row.changed_at);
    if (Number.isNaN(t)) continue;
    const list = byAppointment.get(row.appointment_id) ?? [];
    list.push(t);
    byAppointment.set(row.appointment_id, list);
  }
  const unlogged: string[] = [];
  for (const row of changed) {
    const at = Date.parse(row.therapist_changed_at);
    if (Number.isNaN(at)) continue;
    const near = (byAppointment.get(row.id) ?? []).some((t) => Math.abs(t - at) <= windowMs);
    if (!near) unlogged.push(row.id);
  }
  return unlogged;
}
