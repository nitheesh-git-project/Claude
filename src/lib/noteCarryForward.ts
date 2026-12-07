// "Start from last session" in the session note (owner-approved UX change,
// Dec 2026). Most follow-up notes repeat the last one with small changes:
// what was planned last time is usually what was treated this time, the
// techniques carry on, the home exercises carry on. Pure, so what is copied,
// and what never is, is tested.
//
// Never copied: how the patient responded (that is today's observation, and
// a copied "Improved" would be a record of something nobody saw), the plan
// for next time (a decision to make after this session, not before it), and
// the free text. Written only into blank fields (fillEmptyOnly), so it can
// never overwrite a word the physiotherapist typed.
import type { SessionNoteData, SessionNoteRow } from "./sessionNotes";

export type CarryForward = Partial<Record<"treated" | "techniques" | "home_exercise", string>>;

function text(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

/** The patient's most recent note other than this session's own. */
export function previousNoteFor(
  notes: readonly Pick<SessionNoteRow, "appointment_id" | "patient_id" | "created_at" | "data">[],
  patientId: string,
  appointmentId: string
): SessionNoteData | null {
  let best: (typeof notes)[number] | null = null;
  for (const n of notes) {
    if (n.patient_id !== patientId || n.appointment_id === appointmentId) continue;
    if (!best || String(n.created_at) > String(best.created_at)) best = n;
  }
  return best ? ((best.data ?? {}) as SessionNoteData) : null;
}

/** What a new note starts from, or null when the last note had nothing to carry. */
export function carryForwardFrom(previous: SessionNoteData | null): CarryForward | null {
  if (!previous) return null;
  const out: CarryForward = {};
  const planned = text(previous.next_plan);
  const treated = text(previous.treated);
  if (planned) out.treated = `As planned: ${planned}`;
  else if (treated) out.treated = treated;
  if (text(previous.techniques)) out.techniques = text(previous.techniques);
  if (text(previous.home_exercise)) out.home_exercise = text(previous.home_exercise);
  return Object.keys(out).length > 0 ? out : null;
}
