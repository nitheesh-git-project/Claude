import { splitBookingNotes } from "@/lib/bookingFor";

// Whose Health Profile it is.
//
// A patient can book for a parent or a child; the relative has no account, so
// their health answers used to land on the booker's one record with nothing
// saying so. The record now names its person (patient_condition_profiles
// subject_*), set once at the first fill from the family-booking line on a
// session the therapist chose, and every screen and the PDF say it.
//
// Dependency-free so the rules -- which options a therapist is offered, what
// the heading says, when a later session no longer matches the record -- are
// testable without a browser or a database.

export type ProfileSubject =
  | { kind: "self" }
  | { kind: "family"; name: string; relationship: string; age: number };

export const SELF_SUBJECT: ProfileSubject = { kind: "self" };

/** The age below which a record is a child's. Same line as the booking's
 *  guardian confirmation (bookingFor.ts GUARDIAN_AGE). */
export const MINOR_AGE = 18;

export function isMinorSubject(subject: ProfileSubject): boolean {
  return subject.kind === "family" && subject.age < MINOR_AGE;
}

/** What the booking wizard's notes line says about the person, or null when
 *  the session was booked for the account holder. */
export function subjectFromNotes(notes: string | null | undefined): ProfileSubject | null {
  const { bookingFor } = splitBookingNotes(notes);
  if (!bookingFor) return null;
  return { kind: "family", name: bookingFor.name, relationship: bookingFor.relationship, age: bookingFor.age };
}

export type SubjectOption = {
  appointmentId: string;
  subject: Extract<ProfileSubject, { kind: "family" }>;
  slotTime: string;
};

const sameKey = (s: Extract<ProfileSubject, { kind: "family" }>) =>
  `${s.name.trim().toLowerCase()}|${s.relationship.trim().toLowerCase()}`;

/** The family members this therapist has a live or delivered session for,
 *  newest session first, one entry per person (a name and relationship seen
 *  twice is one person). Rows with no family line are the account holder's
 *  own and produce no option. */
export function subjectOptions(
  rows: readonly { id: string; notes: string | null; slot_time: string }[]
): SubjectOption[] {
  const sorted = [...rows].sort((a, b) => Date.parse(b.slot_time) - Date.parse(a.slot_time));
  const seen = new Set<string>();
  const out: SubjectOption[] = [];
  for (const row of sorted) {
    const subject = subjectFromNotes(row.notes);
    if (!subject || subject.kind !== "family") continue;
    const key = sameKey(subject);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ appointmentId: row.id, subject, slotTime: row.slot_time });
  }
  return out;
}

export function sameSubject(a: ProfileSubject, b: ProfileSubject): boolean {
  if (a.kind === "self" || b.kind === "self") return a.kind === b.kind;
  return sameKey(a) === sameKey(b);
}

/** The columns a first fill writes. */
export function subjectColumns(subject: ProfileSubject): {
  subject_kind: "self" | "family";
  subject_name: string | null;
  subject_relationship: string | null;
  subject_age: number | null;
} {
  return subject.kind === "family"
    ? { subject_kind: "family", subject_name: subject.name, subject_relationship: subject.relationship, subject_age: subject.age }
    : { subject_kind: "self", subject_name: null, subject_relationship: null, subject_age: null };
}

/** The subject a stored row describes. Anything unreadable or incomplete is
 *  the account holder: the column's own default, and what every record
 *  written before this existed is. */
export function subjectFromRow(row: {
  subject_kind?: unknown;
  subject_name?: unknown;
  subject_relationship?: unknown;
  subject_age?: unknown;
} | null | undefined): ProfileSubject {
  if (
    row?.subject_kind === "family" &&
    typeof row.subject_name === "string" &&
    row.subject_name.trim() &&
    typeof row.subject_relationship === "string" &&
    row.subject_relationship.trim() &&
    typeof row.subject_age === "number" &&
    Number.isInteger(row.subject_age)
  ) {
    return { kind: "family", name: row.subject_name, relationship: row.subject_relationship, age: row.subject_age };
  }
  return SELF_SUBJECT;
}

/** The one-line heading every screen and the PDF carry for a family record. */
export function subjectHeading(subject: ProfileSubject, bookerName: string | null): string | null {
  if (subject.kind !== "family") return null;
  const booker = bookerName?.trim();
  const who = `${subject.name} (${subject.relationship.toLowerCase()}, ${subject.age})`;
  return booker ? `Health Profile for ${who} - booked by ${booker}` : `Health Profile for ${who}`;
}

/** What the patient reads about their own account's record: the same facts,
 *  in the second person. */
export function subjectHeadingForBooker(subject: ProfileSubject): string | null {
  if (subject.kind !== "family") return null;
  return `This Health Profile is for ${subject.name} (${subject.relationship.toLowerCase()}, ${subject.age}), whom you booked for. It is not about you.`;
}

/** A line for a child's record: a parent or guardian consented at booking. */
export function minorNote(subject: ProfileSubject): string | null {
  return isMinorSubject(subject)
    ? "Under 18. The booker confirmed they are the parent or legal guardian when they booked."
    : null;
}

/**
 * A session whose notes name somebody other than the record's person. Null
 * when it matches. The record is one person's: the therapist is told not to
 * write this session's answers onto it.
 */
export function subjectMismatchNote(
  recordSubject: ProfileSubject,
  sessionNotes: string | null | undefined
): string | null {
  const sessionSubject = subjectFromNotes(sessionNotes) ?? SELF_SUBJECT;
  if (sameSubject(recordSubject, sessionSubject)) return null;
  const record = recordSubject.kind === "family" ? recordSubject.name : "the account holder";
  const session = sessionSubject.kind === "family" ? sessionSubject.name : "the account holder";
  return `This session is booked for ${session}, but this Health Profile is for ${record}. Do not record ${session}'s answers or exams here - ask the clinic how to set up a separate record.`;
}
