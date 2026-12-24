import { GRAPH_LINE_KEYS_BY_KIND } from "@/lib/profileWidgets";
import { SIGN_UNIT } from "@/lib/progressChart";
import { effectiveStatus, type StatusResult } from "@/lib/profileStatus";
import type { ActiveOverride } from "@/lib/careStatus";
import type { ProfileKind } from "@/lib/outcomeMeasures";
import type { MeasureSeries } from "@/lib/outcomeSeries";

// What My progress decides for the patient: the one question at its top, the
// lines worth drawing under it, what comes before the exercises, and where
// their own answers stand. Pure, so each is tested without a page.

/** The question the first card asks, in the patient's (or parent's) voice.
 *  Asked once: the graph sits inside the same card. */
export function progressQuestion(kind: ProfileKind): string {
  if (kind === "pediatrics") return "Is my child getting better?";
  if (kind === "geriatric") return "Am I getting steadier?";
  if (kind === "neuro_parkinsons") return "Am I holding steady, or getting better?";
  return "Am I getting better?";
}

type Line = Pick<MeasureSeries, "measureKey" | "unit" | "points">;

/** The lines a patient's graph may draw: those the clinic shows, and never a
 *  yes-or-no sign, which is a word in the measures table and not a line. */
export function patientGraphLines<T extends Line>(kind: ProfileKind, series: readonly T[], hiddenKeys: readonly string[]): T[] {
  const only = GRAPH_LINE_KEYS_BY_KIND[kind];
  return series.filter((s) => s.unit !== SIGN_UNIT && !hiddenKeys.includes(s.measureKey) && (!only || only.includes(s.measureKey)));
}

/** A line needs two readings; with none there is no graph to offer. */
export function hasLineToDraw(lines: readonly Line[]): boolean {
  return lines.some((s) => s.points.length >= 2);
}

/**
 * Home exercises come first on the page, unless something should be read
 * before exercising: a status that needs attention, or a kind whose status
 * card carries safety limits (falls, the heart and lung limits, a surgeon's
 * precautions).
 */
export function statusBeforeExercises(kind: ProfileKind, view: { computed: StatusResult; override: ActiveOverride | null } | null): boolean {
  if (kind === "geriatric" || kind === "cardiopulmonary") return true;
  if (!view) return false;
  const o = view.override;
  return effectiveStatus(view.computed, o ? { status: o.status, reason: o.reason, setAt: o.setAt } : null).status === "needs_attention";
}

export type AnswersLine = { headline: string; note: string | null; done: boolean };

/**
 * Where a live record's answers stand. "Your physiotherapist has your
 * answers", with a green tick, was shown whatever had been answered, under a
 * figure reading 0 of 7. Now the tick is for a complete record only, and the
 * count is in the same sentence. A record the physiotherapist wrote is never
 * put to the patient as unfinished work of theirs (AU-001).
 */
export function answersLine(input: { answered: number; total: number; writtenBy: "patient" | "therapist" | null; changedSince: boolean }): AnswersLine {
  const { answered, total, writtenBy, changedSince } = input;
  const left = Math.max(0, total - answered);
  const changed = changedSince && answered > 0 ? "We've changed some of these questions since you answered - worth a quick look." : null;
  if (left > 0 && answered === 0) {
    return { headline: "A few short questions about your condition", note: `${total} to answer, about two minutes. Your physiotherapist reads them before your session.`, done: false };
  }
  if (writtenBy === "therapist") {
    return {
      headline: "Your physiotherapist filled this in with you",
      note:
        changed ??
        (left > 0
          ? `You can add ${left} more ${left === 1 ? "answer" : "answers"} if you like.`
          : "Read it over - if anything is not quite right, or you remember something later, you can correct it yourself from here."),
      done: left === 0,
    };
  }
  if (left > 0) {
    return { headline: `Your physiotherapist has ${answered} of your ${total} answers`, note: changed ?? "Add the rest whenever you like.", done: false };
  }
  return { headline: "Your physiotherapist has your answers", note: changed, done: true };
}
