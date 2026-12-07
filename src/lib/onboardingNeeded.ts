// Who still needs onboarding, for a therapist. One definition for every
// screen that says it -- Home's banner, the session card's strip and My
// Patients' count and chips -- because the two copies had drifted: Home
// said 22 while My Patients said 24 for the same therapist, the difference
// being patients whose only sessions with them were cancelled.
//
// A patient needs onboarding when there is no answer on file in their
// condition record and they have at least one session with this therapist
// that was not cancelled (a cancelled-only patient is not waiting on anyone).
// "On file" means any non-blank answer: an autosaved draft creates the row
// before anything is decided, so the row's existence proves nothing.
//
// A failed read of the records (`conditionRows === null`) gives an empty
// set: "we couldn't check" is not "everyone needs onboarding".

export type ConditionRecordRow = { patient_id: string; data: Record<string, unknown> | null };
export type SessionRow = { patient_id: string; status: string };

export function onboardedPatients(conditionRows: ConditionRecordRow[]): Set<string> {
  return new Set(
    conditionRows
      .filter((r) => Object.values(r.data ?? {}).some((v) => typeof v === "string" && v.trim() !== ""))
      .map((r) => r.patient_id)
  );
}

export function patientsNeedingOnboarding(
  patientIds: Iterable<string>,
  conditionRows: ConditionRecordRow[] | null,
  sessions: SessionRow[]
): Set<string> {
  if (conditionRows === null) return new Set();
  const onboarded = onboardedPatients(conditionRows);
  const withLiveSession = new Set(sessions.filter((s) => s.status !== "cancelled").map((s) => s.patient_id));
  return new Set([...patientIds].filter((id) => !onboarded.has(id) && withLiveSession.has(id)));
}
