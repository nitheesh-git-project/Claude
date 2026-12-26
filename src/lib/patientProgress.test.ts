import { describe, expect, it } from "vitest";
import { answersLine, hasLineToDraw, patientGraphLines, progressQuestion, statusBeforeExercises, improvingMeasure, progressWin } from "./patientProgress";
import { PROFILE_KINDS } from "./outcomeMeasures";
import type { StatusResult } from "./profileStatus";

const line = (measureKey: string, unit: string, points: number) => ({ measureKey, unit, points: Array.from({ length: points }, () => ({})) as never });

describe("answersLine", () => {
  const base = { total: 7, writtenBy: "patient" as const, changedSince: false };
  it("never says the physiotherapist has answers nobody gave", () => {
    const l = answersLine({ ...base, answered: 0, changedSince: true });
    expect(l.done).toBe(false);
    expect(`${l.headline} ${l.note}`).not.toMatch(/has your answers|since you answered/);
  });
  it("says how many when some are missing, and ticks only a full set", () => {
    expect(answersLine({ ...base, answered: 3 })).toMatchObject({ headline: "Your physiotherapist has 3 of your 7 answers", done: false });
    expect(answersLine({ ...base, answered: 7 })).toEqual({ headline: "Your physiotherapist has your answers", note: null, done: true });
  });
  it("does not put a record the physiotherapist wrote to the patient as unfinished work", () => {
    const l = answersLine({ ...base, answered: 3, writtenBy: "therapist" });
    expect(l.headline).toBe("Your physiotherapist filled this in with you");
    expect(l.note).toBe("You can add 4 more answers if you like.");
    expect(answersLine({ ...base, answered: 6, writtenBy: "therapist" }).note).toBe("You can add 1 more answer if you like.");
    expect(answersLine({ ...base, answered: 7, writtenBy: "therapist" }).done).toBe(true);
  });
  it("says the questions changed only to someone who answered some", () => {
    expect(answersLine({ ...base, answered: 5, changedSince: true }).note).toMatch(/changed some/);
  });
});

describe("the patient's graph", () => {
  it("never draws a yes-or-no sign, a hidden line, or one the kind does not chart", () => {
    const all = [line("pain_nprs", "/ 10", 2), line("side_sign", "yes or no", 3), line("lefs", "/ 80", 2)];
    expect(patientGraphLines("ortho", all, ["lefs"]).map((s) => s.measureKey)).toEqual(["pain_nprs"]);
    expect(patientGraphLines("geriatric", [line("barthel", "/ 100", 2), line("tug", "seconds", 2)], []).map((s) => s.measureKey)).toEqual(["tug"]);
  });
  it("needs two readings on a line before there is a graph", () => {
    expect(hasLineToDraw([line("lefs", "/ 80", 1)])).toBe(false);
    expect(hasLineToDraw([line("lefs", "/ 80", 1), line("pain_nprs", "/ 10", 2)])).toBe(true);
  });
  it("asks its one question in the reader's own voice", () => {
    for (const kind of PROFILE_KINDS) expect(progressQuestion(kind)).toMatch(/^(Am I|Is my child) .*\?$/);
  });
});

describe("statusBeforeExercises", () => {
  const view = (status: StatusResult["status"]) => ({ computed: { status, reason: "stable" } as unknown as StatusResult, override: null });
  it("lets exercises lead unless something should be read first", () => {
    expect(statusBeforeExercises("ortho", view("improving"))).toBe(false);
    expect(statusBeforeExercises("ortho", null)).toBe(false);
    expect(statusBeforeExercises("ortho", view("needs_attention"))).toBe(true);
    expect(statusBeforeExercises("geriatric", view("improving"))).toBe(true);
    expect(statusBeforeExercises("cardiopulmonary", null)).toBe(true);
  });
  it("follows the physiotherapist's own call over the computed status", () => {
    const override = { status: "needs_attention", reason: "Swelling", setAt: "2026-12-01T00:00:00Z" } as never;
    expect(statusBeforeExercises("ortho", { ...view("improving"), override })).toBe(true);
  });
});

describe("progressWin", () => {
  const pain = { values: [7, 5, 3], verdict: "better" as const, needsAttention: false, pain: true, parent: false };
  it("gives the first and latest figures and the difference, never a cause", () => {
    expect(progressWin(pain)).toEqual({ from: 7, to: 3, line: "That is 4 points less than at your first check. Keep going, one session at a time." });
    expect(progressWin({ ...pain, values: [4.5, 3.5] })?.line).toMatch(/^That is 1 point less/);
    expect(progressWin({ ...pain, values: [3.3, 3.1] })?.line).toMatch(/0\.2 points/);
  });
  it("celebrates nothing that has not improved, and nothing over a call-the-clinic status", () => {
    for (const verdict of ["same", "worse", null] as const) expect(progressWin({ ...pain, verdict })).toBeNull();
    expect(progressWin({ ...pain, needsAttention: true })).toBeNull();
    expect(progressWin({ ...pain, values: [3] })).toBeNull();
  });
  it("speaks to a parent, and names points only for pain", () => {
    expect(progressWin({ ...pain, values: [2, 4], pain: false, parent: true })?.line).toBe("Keep going together, one session at a time.");
  });
});

describe("improvingMeasure", () => {
  const point = (value: number, day: string) => ({ value, at: `2026-${day}T05:00:00Z` });
  const tug = { measureKey: "tug", label: "Up-and-go", plainName: "Stand, walk 3 metres and sit", known: true, joinPoints: true, variant: null, unit: "s", decimals: 0, points: [point(18, "11-24"), point(13, "12-23")] };
  const view = (over: Record<string, unknown> = {}) =>
    ({ computed: { status: "improving", reason: "improved_since_first", measureKey: "tug" }, override: null, series: [tug], ...over }) as unknown as Parameters<typeof improvingMeasure>[0];
  it("names the measure the status was read from, first and now", () => {
    expect(improvingMeasure(view(), "geriatric")).toMatchObject({ measureKey: "tug", verdict: "better", values: [18, 13], readings: 2 });
    expect(improvingMeasure(view(), "geriatric")?.text).toMatch(/^18.* at first, 13.* now$/);
  });
  it("says nothing unless the status says improving and the measure agrees", () => {
    expect(improvingMeasure(null, "geriatric")).toBeNull();
    expect(improvingMeasure(view({ computed: { status: "stable", reason: "x", measureKey: "tug" } }), "geriatric")).toBeNull();
    expect(improvingMeasure(view({ override: { status: "needs_attention", reason: "r", setAt: "2026-12-24T00:00:00Z" } }), "geriatric")).toBeNull();
    expect(improvingMeasure(view({ series: [{ ...tug, points: [point(13, "11-24"), point(18, "12-23")] }] }), "geriatric")).toBeNull();
    expect(improvingMeasure(view({ series: [{ ...tug, points: [point(13, "11-24")] }] }), "geriatric")).toBeNull();
  });
  it("does not guess between the two sides of one measure", () => {
    expect(improvingMeasure(view({ series: [tug, { ...tug, side: "left" }] }), "geriatric")).toBeNull();
  });
  it("respects a line the clinic hides from patients", () => {
    expect(improvingMeasure(view(), "geriatric", ["tug"])).toBeNull();
  });
});
