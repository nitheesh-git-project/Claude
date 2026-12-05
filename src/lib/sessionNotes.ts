// Session notes: what a therapist did in one session, written straight
// after it and read before the next one (see the session_notes table in
// supabase/schema.sql for the data model and the clinician-only access
// rule).
//
// Field set lives here rather than in the form so the same definition
// drives the write form, the read-back on the prep tab, and the
// server-side validation on submit -- the same split the intake questions
// use. Dependency-free per AGENTS.md's business-math rule.

export const SESSION_NOTE_EDIT_WINDOW_HOURS = 24;

/**
 * The longest one answer in a session note may be, and the free text below
 * them. A note had no limit at all: a 300,000-character answer was stored,
 * and every save of a note is also kept for good in session_note_revisions
 * (append-only), so an oversized note could never be taken back out. Both
 * are generous for a real clinical note; the form shows the same limits.
 * The owner set the answer limit to 7,500 (Dec 2026).
 */
export const SESSION_NOTE_FIELD_MAX_CHARS = 7_500;
export const SESSION_NOTE_FREE_TEXT_MAX_CHARS = 20_000;

export type SessionNoteFieldType = "textarea" | "text" | "select";

export type SessionNoteField = {
  key: string;
  label: string;
  /** Two or three words for the prep summary and the review list. */
  shortLabel: string;
  type: SessionNoteFieldType;
  options?: string[];
  required?: boolean;
  placeholder?: string;
  /** Why this field earns a therapist's time, in one line. Shown under the
   *  label -- a note nobody understands the purpose of gets filled with
   *  "done" and stops being useful to the next session. */
  help?: string;
};

export const SESSION_NOTE_FIELDS: SessionNoteField[] = [
  {
    key: "treated",
    label: "What did you treat today?",
    shortLabel: "Treated",
    type: "textarea",
    required: true,
    placeholder: "e.g. L4-L5 segmental mobilisation, glute med activation",
    help: "The clinical content of the session. This is the first thing you (or a covering therapist) read before the next visit.",
  },
  {
    key: "techniques",
    label: "Techniques and dosage",
    shortLabel: "Techniques",
    // A textarea: a dosage is often several lines (one per technique),
    // and a one-line input swallowed Enter.
    type: "textarea",
    placeholder: "e.g. Grade III PA mobilisation ×3 sets, 30s hold",
    help: "What you actually applied, at what dosage - so progression next time is a decision, not a guess.",
  },
  {
    key: "response",
    label: "How did the patient respond?",
    shortLabel: "Response",
    type: "select",
    options: ["Improved", "No change", "Worse", "Mixed"],
    required: true,
    help: "The single most useful field for the next session: it tells you whether to progress, hold, or change approach.",
  },
  {
    key: "home_exercise",
    label: "Home exercise prescribed",
    shortLabel: "Home exercise",
    type: "textarea",
    placeholder: "e.g. Cat-camel ×10, twice daily. Walking 15 min.",
    help: "What you asked them to do between sessions. Next time you can ask about adherence specifically rather than in general.",
  },
  {
    key: "next_plan",
    label: "Plan for the next session",
    shortLabel: "Next session plan",
    type: "textarea",
    required: true,
    placeholder: "e.g. Progress to loaded hinge if pain stays under 3/10; reassess SLR",
    help: "Written for whoever runs the next session - possibly you in three weeks, possibly a colleague covering.",
  },
  {
    key: "red_flags",
    label: "Anything to watch",
    shortLabel: "Watch for",
    type: "text",
    placeholder: "e.g. Reports night pain - reassess if it persists",
    help: "Red flags, cautions, or anything that would change the plan if it shows up again. Leave blank if nothing.",
  },
];

export type SessionNoteData = Record<string, string>;

export type SessionNoteRow = {
  id: string;
  appointment_id: string;
  patient_id: string;
  therapist_id: string;
  data: SessionNoteData;
  free_text: string | null;
  created_at: string;
  updated_at: string | null;
};

export const SESSION_NOTE_FIELD_KEYS = new Set(SESSION_NOTE_FIELDS.map((f) => f.key));

/** Every required field answered. Shared by the form and the submit route
 *  so client and server can never disagree about what "complete" means. */
export function missingRequiredNoteFields(data: SessionNoteData): string[] {
  return SESSION_NOTE_FIELDS.filter((f) => f.required)
    .filter((f) => !(data[f.key] ?? "").trim())
    .map((f) => f.key);
}

/** Notes stay editable for a day after writing, then freeze -- long enough
 *  to fix what you meant to type between patients, short enough that a
 *  record can't be quietly rewritten weeks later. */
export function isNoteEditable(note: { created_at: string }, nowMs: number): boolean {
  const written = new Date(note.created_at).getTime();
  if (!Number.isFinite(written)) return false;
  return nowMs - written < SESSION_NOTE_EDIT_WINDOW_HOURS * 3600_000;
}

export function noteEditHoursLeft(note: { created_at: string }, nowMs: number): number {
  const written = new Date(note.created_at).getTime();
  const msLeft = SESSION_NOTE_EDIT_WINDOW_HOURS * 3600_000 - (nowMs - written);
  return Math.max(0, Math.ceil(msLeft / 3600_000));
}

export type SessionForNote = {
  id: string;
  slot_time: string | null;
  status: string;
  patient_id: string;
};

/** Sessions that happened and have no note yet -- the therapist's own
 *  to-do list, and the count behind the prep tab's badge. A session is
 *  only "owed" once it is actually delivered: a cancelled or no-showed
 *  session has nothing to write about. */
export function sessionsAwaitingNote(
  sessions: SessionForNote[],
  noteByAppointmentId: Map<string, unknown>,
  nowMs: number
): SessionForNote[] {
  return sessions.filter(
    (s) =>
      (s.status === "completed" ||
        (s.status === "confirmed" && !!s.slot_time && new Date(s.slot_time).getTime() < nowMs)) &&
      !noteByAppointmentId.has(s.id)
  );
}

export type PatientPrepSummary = {
  patientId: string;
  lastNote: SessionNoteRow | null;
  /** The plan the last note left for this session, which is the single
   *  line a therapist wants on the way in. */
  plan: string | null;
  response: string | null;
  homeExercise: string | null;
  redFlags: string | null;
  notesCount: number;
};

/** Rolls a patient's notes into what the prep tab shows at a glance. */
export function prepSummary(patientId: string, notes: SessionNoteRow[]): PatientPrepSummary {
  const mine = notes
    .filter((n) => n.patient_id === patientId)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  const last = mine[0] ?? null;
  const value = (key: string) => {
    const raw = (last?.data?.[key] ?? "").trim();
    return raw ? raw : null;
  };
  return {
    patientId,
    lastNote: last,
    plan: value("next_plan"),
    response: value("response"),
    homeExercise: value("home_exercise"),
    redFlags: value("red_flags"),
    notesCount: mine.length,
  };
}

/**
 * Whether two saves of a note carry the same words. A retry of a save whose
 * answer was lost on a weak connection arrives with exactly what is already
 * stored: that is the same save landing twice, and the route answers it as
 * done rather than as a clash with "another window" or a second revision.
 * Compared after trimming, as the route stores it; blank and missing match.
 */
export function sameNoteContent(
  a: { data: SessionNoteData | null | undefined; freeText: string | null | undefined },
  b: { data: SessionNoteData | null | undefined; freeText: string | null | undefined }
): boolean {
  const norm = (d: SessionNoteData | null | undefined) => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(d ?? {})) {
      const t = typeof v === "string" ? v.trim() : "";
      if (t) out[k] = t;
    }
    return out;
  };
  const da = norm(a.data);
  const db = norm(b.data);
  const keys = new Set([...Object.keys(da), ...Object.keys(db)]);
  for (const k of keys) if (da[k] !== db[k]) return false;
  return (a.freeText ?? "").trim() === (b.freeText ?? "").trim();
}

/** The version a saved note answers with, for the editor's next save. */
export function noteVersion(row: { created_at: string; updated_at?: string | null }): string {
  return row.updated_at ?? row.created_at;
}

// --- The draft kept on this device as the note is typed ----------------------

/** A note is typed between patients, often on a phone on a weak signal. Every
 *  keystroke is kept on the device, so a save that fails, a reload, or a tab
 *  the phone threw away never costs the words. Cleared once the save lands. */
export const NOTE_DRAFT_KEY_PREFIX = "mr.sessionNoteDraft.";
/** A draft older than the edit window is of no use to anyone. */
export const NOTE_DRAFT_MAX_AGE_MS = SESSION_NOTE_EDIT_WINDOW_HOURS * 60 * 60 * 1000;

export type NoteDraft = {
  savedAt: number;
  values: SessionNoteData;
  freeText: string;
  summary: { whatWeDid: string | null; beforeNextTime: string | null };
};

export function noteDraftKey(appointmentId: string): string {
  return `${NOTE_DRAFT_KEY_PREFIX}${appointmentId}`;
}

/** Reads a stored draft, or null for anything missing, stale or malformed. */
export function parseNoteDraft(raw: string | null, nowMs: number): NoteDraft | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const d = parsed as Partial<NoteDraft>;
  if (typeof d.savedAt !== "number" || nowMs - d.savedAt > NOTE_DRAFT_MAX_AGE_MS) return null;
  if (!d.values || typeof d.values !== "object") return null;
  const values: SessionNoteData = {};
  for (const [k, v] of Object.entries(d.values)) {
    if (SESSION_NOTE_FIELD_KEYS.has(k) && typeof v === "string") values[k] = v.slice(0, SESSION_NOTE_FIELD_MAX_CHARS);
  }
  const str = (v: unknown) => (typeof v === "string" ? v : null);
  return {
    savedAt: d.savedAt,
    values,
    freeText: typeof d.freeText === "string" ? d.freeText.slice(0, SESSION_NOTE_FREE_TEXT_MAX_CHARS) : "",
    summary: { whatWeDid: str(d.summary?.whatWeDid), beforeNextTime: str(d.summary?.beforeNextTime) },
  };
}

/**
 * Whether a stored draft should be offered over what the dialog opened with:
 * only when it was typed after the saved note's last version (a draft older
 * than the saved note is what that save already sent) and only when it
 * actually differs from it.
 */
export function draftIsNewer(
  draft: NoteDraft,
  saved: {
    versionMs: number | null;
    data: SessionNoteData;
    freeText: string;
    summary: { whatWeDid: string | null; beforeNextTime: string | null };
  }
): boolean {
  if (saved.versionMs !== null && draft.savedAt <= saved.versionMs) return false;
  const sameSummary =
    (draft.summary.whatWeDid ?? "").trim() === (saved.summary.whatWeDid ?? "").trim() &&
    (draft.summary.beforeNextTime ?? "").trim() === (saved.summary.beforeNextTime ?? "").trim();
  return !sameNoteContent({ data: draft.values, freeText: draft.freeText }, { data: saved.data, freeText: saved.freeText }) || !sameSummary;
}
