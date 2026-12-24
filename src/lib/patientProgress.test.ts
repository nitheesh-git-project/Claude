import { describe, expect, it } from "vitest";
import { answersLine, hasLineToDraw, patientGraphLines, progressQuestion, statusBeforeExercises } from "./patientProgress";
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
