import type { ProgressApiFailure } from "@/lib/progressErrors";
import type { SternalRule } from "@/lib/checkSettings";
import { cockpitFailure, type CockpitFailure } from "@/lib/cockpit";
import {
  CONTRA_FLAG_TEXT,
  DOSE_LIMITS,
  bodyAreasFor,
  type BodyArea,
  type ContraFlag,
  type DoseKind,
  type Exercise,
  type ExerciseDose,
} from "@/lib/exerciseLibrary";
import {
  COACHING_CUES,
  CORRECTION_REASONS,
  DOSE_NOTE_MAX_CHARS,
  contraindicationsHit,
  DOSE_NOTE_MAX_SENTENCES,
  EXERCISE_REFUSAL_TEXT,
  NOT_ATTEMPTED_REASONS,
  latestTeachingEvents,
  type CoachingCue,
  type CorrectionReason,
  type ExerciseRefusalCode,
  type NotAttemptedReason,
  type TeachingEvent,
  type TeachingOutcome,
} from "@/lib/exercisePlan";
import { sentenceCount } from "@/lib/sessionProtocols";
import type { ProfileKind } from "@/lib/outcomeMeasures";

// The pure half of the physiotherapist's TEACH TOOL on the guided session's
// Home exercises step (phase 7d-2; src/components/therapist/assessment/teach/):
// what a draft plan is, how a stepper moves a dose, what is wrong with a
// draft before it is sent, the body of each request, and the one sentence
// and single fix for every refusal. The screens only draw what this decides.

/** The cockpit offers this many exercises in a plan; the server allows more
 *  (PLAN_ITEMS_MAX) but a plan the patient can keep up with is a short one.
 *  Three since the simplification's phase 3 (D3): taught in one sitting at
 *  the end of a call, more than three is not learnt. */
export const PLAN_PICK_MAX = 3;

// --- The dose, with big steppers ---------------------------------------------------------

export type DoseField = "sets" | "reps" | "holdSeconds" | "minutes" | "timesPerDay" | "daysPerWeek";

export const DOSE_FIELD_TEXT: Record<DoseField, { label: string; unit: string }> = {
  sets: { label: "Sets", unit: "sets" },
  reps: { label: "Repetitions", unit: "times" },
  holdSeconds: { label: "Hold", unit: "seconds" },
  minutes: { label: "Minutes", unit: "minutes" },
  timesPerDay: { label: "Times a day", unit: "a day" },
  daysPerWeek: { label: "Days a week", unit: "a week" },
};

/** The numbers an exercise of this kind is dosed with, in the order shown. */
export function doseFieldsFor(kind: DoseKind): DoseField[] {
  switch (kind) {
    case "reps":
      return ["sets", "reps", "timesPerDay", "daysPerWeek"];
    case "reps_hold":
      return ["sets", "reps", "holdSeconds", "timesPerDay", "daysPerWeek"];
    case "hold":
      return ["sets", "holdSeconds", "timesPerDay", "daysPerWeek"];
    case "minutes":
      return ["minutes", "timesPerDay", "daysPerWeek"];
  }
}

/** One tap of a stepper: the number moves by one and never leaves the
 *  bounds the server enforces (DOSE_LIMITS). */
export function stepDose(dose: ExerciseDose, field: DoseField, delta: 1 | -1): ExerciseDose {
  const limit = DOSE_LIMITS[field];
  const current = dose[field];
  if (current === null) return dose;
  const next = Math.min(limit.max, Math.max(limit.min, current + delta));
  return next === current ? dose : { ...dose, [field]: next };
}

export function canStep(dose: ExerciseDose, field: DoseField, delta: 1 | -1): boolean {
  const current = dose[field];
  if (current === null) return false;
  const limit = DOSE_LIMITS[field];
  return delta === 1 ? current < limit.max : current > limit.min;
}

/** What is wrong with a note before it is sent (the server says it again). */
export function noteProblem(note: string): string | null {
  const t = note.replace(/\s+/g, " ").trim();
  if (!t) return null;
  if (t.length > DOSE_NOTE_MAX_CHARS) return `Keep the note under ${DOSE_NOTE_MAX_CHARS} characters.`;
  if (sentenceCount(t) > DOSE_NOTE_MAX_SENTENCES) return `Keep the note to ${DOSE_NOTE_MAX_SENTENCES} short sentences.`;
  return null;
}

// --- The draft plan -------------------------------------------------------------------------------

export type DraftItem = { exerciseKey: string; dose: ExerciseDose };

export const newDraftItem = (exercise: Exercise): DraftItem => ({ exerciseKey: exercise.key, dose: { ...exercise.defaultDose } });

/** Tick or untick an exercise. Past PLAN_PICK_MAX the pick is refused, not dropped. */
export function toggleDraft(draft: readonly DraftItem[], exercise: Exercise, max: number = PLAN_PICK_MAX): { draft: DraftItem[]; tooMany: boolean } {
  if (draft.some((d) => d.exerciseKey === exercise.key)) return { draft: draft.filter((d) => d.exerciseKey !== exercise.key), tooMany: false };
  if (draft.length >= max) return { draft: [...draft], tooMany: true };
  return { draft: [...draft, newDraftItem(exercise)], tooMany: false };
}

export function updateDraft(draft: readonly DraftItem[], key: string, change: (d: ExerciseDose) => ExerciseDose): DraftItem[] {
  return draft.map((d) => (d.exerciseKey === key ? { ...d, dose: change(d.dose) } : d));
}

/** The note text as the server will store it: trimmed, empty is none. */
export function withNote(dose: ExerciseDose, text: string): ExerciseDose {
  return { ...dose, note: text.trim() ? text : null };
}

/** How an exercise is offered for this patient: open, or ruled out by what
 *  the intake says (the server decides again, from the record). */
export type Offer = { kind: "open" } | { kind: "ruled_out"; message: string; reason: string; easier: string | null };

export function offerFor(exercise: Exercise, contraFlags: ReadonlySet<ContraFlag>, sternalRule: SternalRule = "strict"): Offer {
  const hit = contraindicationsHit(exercise, contraFlags, sternalRule);
  if (hit.length === 0) return { kind: "open" };
  return {
    kind: "ruled_out",
    message: EXERCISE_REFUSAL_TEXT.contraindicated.message,
    reason: hit.map((f) => CONTRA_FLAG_TEXT[f]).join("; "),
    easier: exercise.easier ?? null,
  };
}

/** What stops "Use this plan", in one sentence, or null. */
export function draftProblem(
  draft: readonly DraftItem[],
  input: { helperTicked: boolean; needsHelper: (key: string) => boolean }
): string | null {
  if (draft.length === 0) return "Pick at least one exercise.";
  for (const d of draft) {
    const note = d.dose.note ? noteProblem(d.dose.note) : null;
    if (note) return note;
  }
  if (draft.some((d) => input.needsHelper(d.exerciseKey)) && !input.helperTicked) {
    return "One of these needs another adult beside the patient. Tick that above, or take it out.";
  }
  return null;
}

export function publishBody(runId: string, draft: readonly DraftItem[]): Record<string, unknown> {
  return { runId, items: draft.map((d) => ({ exerciseKey: d.exerciseKey, dose: d.dose })) };
}

// --- The teaching loop --------------------------------------------------------------------------------

export type MarkChoice =
  | { outcome: "performed_correctly" }
  | { outcome: "needs_practice"; cueKey: CoachingCue }
  | { outcome: "not_attempted"; reasonKey: NotAttemptedReason };

export const MARK_BUTTONS: { outcome: TeachingOutcome; label: string; follow: string | null }[] = [
  { outcome: "performed_correctly", label: "Did it well", follow: null },
  { outcome: "needs_practice", label: "Needs help", follow: "Pick one thing to remind them." },
  { outcome: "not_attempted", label: "Couldn't do it", follow: "Why not?" },
];

export const COACHING_CUE_OPTIONS = (Object.entries(COACHING_CUES) as [CoachingCue, string][]).map(([key, label]) => ({ key, label }));
export const NOT_ATTEMPTED_OPTIONS = (Object.entries(NOT_ATTEMPTED_REASONS) as [NotAttemptedReason, string][]).map(([key, label]) => ({ key, label }));

export function markBody(runId: string, exerciseKey: string, choice: MarkChoice): Record<string, unknown> {
  return { runId, exerciseKey, ...choice };
}

export function markText(e: Pick<TeachingEvent, "outcome" | "cueKey" | "reasonKey">): string {
  // The buttons' own words (phase 3); the chart keeps the record's wording.
  if (e.outcome === "performed_correctly") return "Did it well";
  if (e.outcome === "needs_practice") return `Needs help: ${COACHING_CUES[e.cueKey ?? "slow_down"]}`;
  return `Couldn't do it: ${e.reasonKey ? NOT_ATTEMPTED_REASONS[e.reasonKey] : "no reason given"}`;
}

// --- Fixing a mark (phase 7d-3) -------------------------------------------------------------------

/** The three reasons, in the order the sheet shows them. */
export const CORRECTION_REASON_OPTIONS = (Object.entries(CORRECTION_REASONS) as [CorrectionReason, string][]).map(([key, label]) => ({ key, label }));

/** A fix is a NEW record referencing the latest one: the route's `correct` body. */
export function correctionBody(runId: string, exerciseKey: string, choice: MarkChoice, reason: CorrectionReason): Record<string, unknown> {
  return { runId, exerciseKey, correct: { ...choice, correctionReason: reason } };
}

/** Whether a picked mark is just what the exercise already says (nothing to fix). */
export function fixChangesNothing(current: Pick<TeachingEvent, "outcome" | "cueKey" | "reasonKey">, choice: MarkChoice): boolean {
  const cue = "cueKey" in choice ? choice.cueKey : null;
  const reason = "reasonKey" in choice ? choice.reasonKey : null;
  return current.outcome === choice.outcome && current.cueKey === cue && current.reasonKey === reason;
}

/** The cockpit's list after a mark or a fix lands: a row already held (same
 *  id, or a retried plain mark of an exercise that has one) is not added
 *  twice; a correction is added after the row it corrects. */
export function addTeachMark(prev: readonly TeachingEvent[], e: TeachingEvent): TeachingEvent[] {
  if (prev.some((p) => p.id === e.id)) return [...prev];
  if (e.kind !== "correction" && prev.some((p) => p.kind === "mark" && p.runId === e.runId && p.planId === e.planId && p.exerciseKey === e.exerciseKey)) {
    return [...prev];
  }
  return [...prev, e];
}

/** The LATEST row per exercise (a mark or its newest fix), by exercise key. */
export function latestMarksByKey(marks: readonly TeachingEvent[]): Map<string, TeachingEvent> {
  return new Map(latestTeachingEvents(marks).map((m) => [m.exerciseKey, m]));
}

/** The first exercise in the plan with no mark, from `from` round the list. */
export function nextUnmarked(planKeys: readonly string[], marked: ReadonlySet<string>, from = 0): number | null {
  for (let i = 0; i < planKeys.length; i++) {
    const at = (from + i) % planKeys.length;
    if (!marked.has(planKeys[at])) return at;
  }
  return null;
}

/** "Exercise 2 of 4", the counter the patient's screen shows too. */
export const exerciseProgress = (index: number, total: number) => `Exercise ${index + 1} of ${total}`;

/** What Save and next on the step is waiting for, or null when every
 *  exercise has a mark. */
export function teachMissing(hasPlan: boolean, planKeys: readonly string[], marked: ReadonlySet<string>): string | null {
  if (!hasPlan) return "Pick the exercises and tap Use this plan.";
  const open = planKeys.filter((k) => !marked.has(k)).length;
  if (open === 0) return null;
  return `Mark ${open} more ${open === 1 ? "exercise" : "exercises"}, or skip this step.`;
}

// --- Words for every refusal ---------------------------------------------------------------------------------

const EXTRA: Record<string, { message: string; fix: string }> = {
  no_condition_profile: { message: "This patient's condition type has not been recorded yet.", fix: "Record it on their Health Profile first." },
  not_migrated: { message: "Home exercises are not set up on this database yet.", fix: "Ask the clinic to apply the latest schema." },
  run_patient_mismatch: { message: "That assessment is for a different patient.", fix: "Go back to the chart of the patient you are seeing." },
};

/**
 * One sentence and the single fix for a failed publish or teach request.
 * A coded exercise refusal has its own (EXERCISE_REFUSAL_TEXT), a blocked
 * note says so and what to take out, a run refusal is the cockpit's; a 503
 * is "we could not check", never "not allowed", and a 429 is "wait".
 */
export function teachFailure(failure: ProgressApiFailure): CockpitFailure {
  const code = typeof failure.code === "string" ? failure.code : null;
  if (failure.status === 503 && code !== "not_migrated") {
    return { message: "We could not check that just now, so nothing was saved.", fix: "Try again in a moment.", kind: "unchecked" };
  }
  if (failure.status === 429) return cockpitFailure(failure);
  if (code === "note_blocked") {
    return { message: "A note cannot be sent as written.", fix: "Take out any phone number, email address or link.", kind: "refused" };
  }
  if (code && Object.prototype.hasOwnProperty.call(EXERCISE_REFUSAL_TEXT, code)) {
    const t = EXERCISE_REFUSAL_TEXT[code as ExerciseRefusalCode];
    // A contraindicated, helper or dose refusal names the exercise in the route's own sentence.
    const own = typeof failure.error === "string" && failure.error.trim() && failure.status !== 503 ? failure.error.trim() : null;
    const named = own && (code === "contraindicated" || code === "bad_dose" || code === "helper_not_confirmed" || code === "note_not_plain" || code === "exercise_not_for_profile");
    return { message: named ? own : t.message, fix: t.fix, kind: "refused" };
  }
  if (code && Object.prototype.hasOwnProperty.call(EXTRA, code)) return { ...EXTRA[code], kind: failure.status === 503 ? "unchecked" : "refused" };
  return cockpitFailure(failure);
}

// --- Suggested first (E13) ------------------------------------------------------------------------

/** Which body area a Pain Map region trains (the orthopaedic patient's worst area). */
const REGION_AREA: Record<string, BodyArea> = {
  knee: "knee",
  quads: "legs",
  hamstrings: "legs",
  calves: "ankle",
  ankle_foot: "ankle",
  hip: "hip",
  glutes: "hip",
  lower_back: "back",
  upper_back: "upper_back",
  neck: "neck",
  abs_core: "back",
  shoulder: "shoulder",
  biceps: "arms",
  triceps: "arms",
  elbow: "elbow_hand",
  wrist_hand: "elbow_hand",
};

/** What each other kind of patient works on first. */
const KIND_AREA: Partial<Record<ProfileKind, BodyArea>> = {
  neuro: "walking",
  neuro_parkinsons: "walking",
  geriatric: "balance",
  cardiopulmonary: "breathing",
};

/**
 * The body area the exercise picker opens on: the orthopaedic patient's area
 * (the area the check was for, else the worst intake or last-exam area), else
 * what the kind works on first. Null - "All" - when nothing names one, or the
 * library has nothing for it for this kind. A suggestion only: every area
 * stays one tap away.
 */
/** The area each orthopaedic protocol is for (version 5): the check the
 *  therapist ran names the area before anything else does. */
const PROTOCOL_AREA: Record<string, BodyArea> = {
  ortho_knee: "knee",
  ortho_neck: "neck",
  ortho_back: "back",
  ortho_hip: "hip",
  ortho_ankle: "ankle",
  ortho_arm: "shoulder",
};

export function suggestedArea(kind: ProfileKind, input: { protocolKey?: string | null; painRegion?: string | null }): BodyArea | null {
  const available = new Set(bodyAreasFor(kind));
  const candidate =
    kind === "ortho"
      ? (input.protocolKey ? PROTOCOL_AREA[input.protocolKey] : undefined) ??
        (input.painRegion ? REGION_AREA[input.painRegion] ?? null : null)
      : KIND_AREA[kind] ?? null;
  return candidate && available.has(candidate) ? candidate : null;
}

/**
 * The list in the order it is offered: suitable exercises for the suggested
 * area first, then the other suitable ones, then those the intake rules out
 * (never suggested; still listed with the reason). The library order is kept
 * within each group.
 */
export function orderForPicking(
  list: readonly Exercise[],
  area: BodyArea | null,
  contraFlags: ReadonlySet<ContraFlag>,
  sternalRule: SternalRule = "strict"
): { exercise: Exercise; suggested: boolean }[] {
  const rank = (e: Exercise) => (contraindicationsHit(e, contraFlags, sternalRule).length > 0 ? 2 : area && e.bodyArea === area ? 0 : 1);
  return list
    .map((exercise, i) => ({ exercise, i, r: rank(exercise) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map(({ exercise, r }) => ({ exercise, suggested: r === 0 }));
}
