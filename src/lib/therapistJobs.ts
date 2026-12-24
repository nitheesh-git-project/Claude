// What is waiting on the therapist, decided once for Home's "To do" card and
// the Sessions list's "to write up" view, so the two can never count
// differently. Dependency-free; `nowMs` is required so the debug clock
// reaches it.

import { DEFAULT_MINUTES, NEXT_UP_GRACE_MINUTES } from "./therapistNextUp";

export type JobSession = {
  id: string;
  patient_id: string;
  status: string;
  slot_time: string | null;
  no_show?: boolean | null;
  duration_minutes?: number | null;
};

export type WriteUp = {
  id: string;
  patientId: string;
  slotTime: string | null;
  /** Its time has passed and nobody has pressed Done, which opens the note. */
  needsDone: boolean;
};

/**
 * Sessions that happened and are not written up, newest first: delivered with
 * no note, or over and still to be marked Done (Done opens the same note).
 * A session still running, or inside the half hour Next up keeps it for its
 * note, is not here: it is on the Next up card with its own Done button.
 */
export function sessionsToWriteUp(sessions: readonly JobSession[], hasNote: (id: string) => boolean, nowMs: number): WriteUp[] {
  const start = (s: JobSession) => (s.slot_time ? Date.parse(s.slot_time) : NaN);
  return sessions
    .filter((s) => {
      if (s.no_show) return false;
      if (s.status === "completed") return !hasNote(s.id);
      if (s.status !== "confirmed" || !Number.isFinite(start(s))) return false;
      return start(s) + ((s.duration_minutes ?? DEFAULT_MINUTES) + NEXT_UP_GRACE_MINUTES) * 60_000 <= nowMs;
    })
    .sort((a, b) => (start(b) || 0) - (start(a) || 0))
    .map((s) => ({ id: s.id, patientId: s.patient_id, slotTime: s.slot_time, needsDone: s.status === "confirmed" }));
}

/** "Ravi Kumar", "Ravi Kumar and Meena Iyer", "Ravi Kumar, Meena Iyer and 3 more". Each name once. */
export function nameList(names: readonly string[], shown = 2): string {
  const unique = [...new Set(names)];
  if (unique.length <= 1) return unique[0] ?? "";
  if (unique.length <= shown) return `${unique.slice(0, -1).join(", ")} and ${unique[unique.length - 1]}`;
  return `${unique.slice(0, shown).join(", ")} and ${unique.length - shown} more`;
}

/**
 * The one session card that carries a patient's "Onboarding needed": the
 * session running now or their next one, because that is where it is done.
 * With nothing ahead, their latest session, so the way in is never lost. Every
 * card of the same patient used to repeat it.
 */
export function onboardingSessionIds(sessions: readonly JobSession[], needsOnboarding: ReadonlySet<string>, nowMs: number): Set<string> {
  const byPatient = new Map<string, JobSession[]>();
  for (const s of sessions) {
    if (!needsOnboarding.has(s.patient_id) || s.status === "cancelled" || !s.slot_time) continue;
    byPatient.set(s.patient_id, [...(byPatient.get(s.patient_id) ?? []), s]);
  }
  const ids = new Set<string>();
  for (const list of byPatient.values()) {
    const sorted = [...list].sort((a, b) => Date.parse(a.slot_time!) - Date.parse(b.slot_time!));
    const ahead = sorted.find(
      (s) =>
        (s.status === "confirmed" || s.status === "requested") &&
        !s.no_show &&
        Date.parse(s.slot_time!) + ((s.duration_minutes ?? DEFAULT_MINUTES) + NEXT_UP_GRACE_MINUTES) * 60_000 > nowMs
    );
    ids.add((ahead ?? sorted[sorted.length - 1]).id);
  }
  return ids;
}
