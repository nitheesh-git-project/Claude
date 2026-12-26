import { measureReading } from "@/lib/patientReading";
import { GRAPH_LINE_KEYS_BY_KIND } from "@/lib/profileWidgets";
import { SIGN_UNIT } from "@/lib/progressChart";
import { seriesDelta } from "@/lib/progressView";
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
  return needsAttention(view);
}

export type MeasureTrend = { measureKey: string; label: string; text: string; verdict: "better"; values: number[]; readings: number };

/**
 * The answer to "Am I getting better?" when the record has no pain or intake
 * line to read it from: the measure the status was judged on, and only while
 * that status is Improving and the measure itself moved the right way. So the
 * card never says yes on its own, and a stiff walk timed at 18 then 13
 * seconds is good news as much as pain going from 7 to 3.
 */
export function improvingMeasure(
  view: { computed: StatusResult; override: ActiveOverride | null; series: readonly MeasureSeries[] } | null,
  kind: ProfileKind,
  hiddenKeys: readonly string[] = []
): MeasureTrend | null {
  if (!view || view.computed.status !== "improving" || !view.computed.measureKey) return null;
  const o = view.override;
  if (effectiveStatus(view.computed, o ? { status: o.status, reason: o.reason, setAt: o.setAt } : null).status !== "improving") return null;
  // A joint measured on both sides is two lines under one key: which of them
  // the status meant is not known here, so neither is claimed.
  const matches = view.series.filter((x) => x.measureKey === view.computed.measureKey);
  const s = matches.length === 1 ? matches[0] : null;
  if (!s || s.unit === SIGN_UNIT || hiddenKeys.includes(s.measureKey) || s.points.length < 2) return null;
  if (seriesDelta(s, kind)?.tone !== "good") return null;
  const values = s.points.map((p) => p.value);
  const say = (v: number) => measureReading(s.measureKey, v, s.decimals, s.unit);
  return {
    measureKey: s.measureKey,
    label: s.plainName,
    text: `${say(values[0])} at first, ${say(values[values.length - 1])} now`,
    verdict: "better",
    values,
    readings: values.length,
  };
}

export type ProgressWin = { from: number; to: number; line: string };

/**
 * The warm version of "you're improving": the first and latest figures drawn
 * large, and one kind sentence. Null unless the headline line really moved
 * the right way, and null while the status needs attention - a card that
 * celebrates above one that asks the patient to call the clinic is worse
 * than no celebration. It states the difference and never a cause, and never
 * that the change is large enough to count (the status card judges that).
 */
export function progressWin(input: {
  values: readonly number[];
  verdict: "better" | "worse" | "same" | null;
  needsAttention: boolean;
  /** The line is the pain score, so the difference is points of pain. */
  pain: boolean;
  parent: boolean;
}): ProgressWin | null {
  const v = input.values.filter((x) => Number.isFinite(x));
  if (input.verdict !== "better" || input.needsAttention || v.length < 2) return null;
  const from = v[0];
  const to = v[v.length - 1];
  const keepGoing = input.parent ? "Keep going together, one session at a time." : "Keep going, one session at a time.";
  const points = Math.round(Math.abs(from - to) * 10) / 10;
  return { from, to, line: input.pain ? `That is ${points} ${points === 1 ? "point" : "points"} less than at your first check. ${keepGoing}` : keepGoing };
}

export function needsAttention(view: { computed: StatusResult; override: ActiveOverride | null } | null): boolean {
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
