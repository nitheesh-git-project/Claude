import { describe, expect, it } from "vitest";
import {
  anotherReadingLabel,
  RUN_REFUSAL_CODES,
  cockpitFailure,
  failureText,
  exertionBlock,
  firstOpenStepId,
  preExerciseFromEvents,
  isLastStep,
  nextStepId,
  patientControls,
  redFlagsRaised,
  resultRows,
  saveReadiness,
  setupProgress,
  stepAvailability,
  stepNav,
  cockpitShortcut,
  restingPreview,
  bloodPressureFromItems,
  summaryRows,
  carriedMedicationLine,
  mergeCarried,
  NO_CARRIED_FACTS,
  timerStartBlock,
  toolMode,
  toolSlots,
  screenStatusLine,
  finishesRun,
  STOP_OPTIONS,
  COCKPIT_KEY_HINT,
} from "@/lib/cockpit";
import { runStateFromEvents, type RunEvent } from "@/lib/assessmentRun";
import type { MeasurementPoint } from "@/lib/outcomeSeries";
import { measurementProvesMilestone } from "@/lib/careGoals";
import { sessionProtocol, SESSION_PROTOCOLS, protocolStep } from "@/lib/sessionProtocols";
import { composeProtocol } from "@/lib/checkPlan";

const knee = sessionProtocol("ortho_knee")!;
const cardio = sessionProtocol("cardiopulmonary")!;

let n = 0;
function ev(stepId: string, kind: RunEvent["kind"], extra: Partial<RunEvent> = {}): RunEvent {
  n++;
  return {
    id: `e${n}`,
    runId: "r1",
    stepId,
    kind,
    measurementId: null,
    details: {},
    actor: "t1",
    createdAt: new Date(Date.UTC(2026, 9, 26, 12, 0, n)).toISOString(),
    ...extra,
  };
}
const clear = ev("safety", "safety_confirmed", { details: { gate: "red_flags", answers: { a: false }, flagged: [] } });
const flagged = ev("safety", "safety_confirmed", { details: { gate: "red_flags", answers: { a: true }, flagged: ["a"] } });
const point = (over: Partial<MeasurementPoint>): MeasurementPoint => ({
  id: "m1",
  patientId: "p",
  appointmentId: null,
  measureKey: "chair_stand_30s",
  variant: null,
  side: null,
  value: 11,
  items: null,
  conditions: {},
  recordedBy: "t1",
  recordedByRole: "therapist",
  measuredAt: "2026-10-26T12:00:00.000Z",
  createdAt: "2026-10-26T12:00:00.000Z",
  schemaVersion: 1,
  ...over,
});

describe("the step bar", () => {
  it("opens only the safety step until it is answered", () => {
    const state = runStateFromEvents([]);
    const nav = stepNav(knee, state, "safety");
    expect(nav[0]).toMatchObject({ available: true, current: true, mark: "todo" });
    expect(nav.slice(1).every((s) => !s.available && s.lockedReason)).toBe(true);
  });
  it("leaves only the summary open after a flag", () => {
    const state = runStateFromEvents([flagged]);
    expect(redFlagsRaised(state)).toBe(true);
    const open = stepNav(knee, state, "safety").filter((s) => s.available).map((s) => s.id);
    expect(open).toEqual(["safety", "summary"]);
    expect(firstOpenStepId(knee, state)).toBe("summary");
  });
  it("marks done, skipped and stopped, and resumes on the first unfinished step", () => {
    const state = runStateFromEvents([clear, ev("safety", "saved"), ev("pain", "skipped", { details: { reason: "too_painful" } }), ev("function", "stopped")]);
    const marks = Object.fromEntries(stepNav(knee, state, "function").map((s) => [s.id, s.mark]));
    expect(marks).toMatchObject({ safety: "done", pain: "skipped", function: "stopped", knee_bend: "todo" });
    expect(firstOpenStepId(knee, state)).toBe("function");
  });
  it("starts on the safety step with no answers, and finds the next open step", () => {
    expect(firstOpenStepId(knee, runStateFromEvents([]))).toBe("safety");
    const state = runStateFromEvents([clear]);
    expect(nextStepId(knee, state, "safety")).toBe("pain");
    expect(nextStepId(knee, runStateFromEvents([flagged]), "safety")).toBe("summary");
    expect(nextStepId(knee, state, "summary")).toBe("exercises");
    expect(nextStepId(knee, state, "exercises")).toBeNull();
    expect(isLastStep(knee, "exercises")).toBe(true);
    expect(isLastStep(knee, "summary")).toBe(false);
    // Saving the summary moves on to Home exercises, unless a yes shut them.
    expect(finishesRun(knee, state, "summary")).toBe(false);
    expect(finishesRun(knee, state, "exercises")).toBe(true);
    expect(finishesRun(knee, runStateFromEvents([flagged]), "summary")).toBe(true);
    expect(finishesRun(knee, state, "pain")).toBe(false);
    expect(isLastStep(knee, "pain")).toBe(false);
  });
  it("explains why a step is shut", () => {
    const step = protocolStep(knee, "pain")!;
    expect(stepAvailability(knee, runStateFromEvents([]), step).reason).toMatch(/safety/i);
  });
});

describe("what is missing before Save and next", () => {
  const chair = protocolStep(knee, "chair_stand")!;
  const all = new Set(chair.setup.map((s) => s.id));
  it("names the helper first, then the rest of the set-up", () => {
    const helperId = chair.setup.find((s) => s.helper)!.id;
    const noHelper = new Set([...all].filter((id) => id !== helperId));
    expect(saveReadiness({ step: chair, ticked: noHelper, resultReady: true }).missing).toMatch(/another adult/);
    expect(saveReadiness({ step: chair, ticked: new Set(), resultReady: true }).missing).toMatch(/Tick that another adult/);
    const onlyHelper = new Set([helperId]);
    const r = saveReadiness({ step: chair, ticked: onlyHelper, resultReady: true });
    expect(r.ready).toBe(false);
    expect(r.missing).toMatch(/set-up items? above/);
  });
  it("then the safety answers, then the result", () => {
    const safety = protocolStep(knee, "safety")!;
    const ticked = new Set(safety.setup.map((s) => s.id));
    expect(saveReadiness({ step: safety, ticked, redFlags: { answered: 3, total: 5 }, resultReady: false }).missing).toBe("Answer the 2 safety questions still open.");
    expect(saveReadiness({ step: safety, ticked, redFlags: { answered: 4, total: 5 }, resultReady: false }).missing).toBe("Answer the 1 safety question still open.");
    expect(saveReadiness({ step: chair, ticked: all, resultReady: false }).missing).toBe("Take the reading first.");
    expect(saveReadiness({ step: chair, ticked: all, resultReady: false, resultMissing: "Choose left or right." }).missing).toBe("Choose left or right.");
  });
  it("unlocks when everything is in place, and a block wins", () => {
    expect(saveReadiness({ step: chair, ticked: all, resultReady: true })).toEqual({ ready: true, missing: null });
    expect(saveReadiness({ step: chair, ticked: all, resultReady: true, blocked: "No tests today." })).toEqual({ ready: false, missing: "No tests today." });
  });
  it("counts the set-up", () => {
    // Only the safety ticks count (version 4): the chair against the wall and the helper, not "arms crossed".
    expect(setupProgress(chair, new Set())).toMatchObject({ total: 2, done: 0, helperMissing: true });
    expect(setupProgress(chair, new Set(["chair_against_wall", "helper_beside"]))).toMatchObject({ remaining: 0, helperMissing: false });
  });
});

describe("tools", () => {
  it("picks the tool mode from the step", () => {
    expect(knee.steps.map((s) => toolMode(s))).toEqual(["red_flags", "layer", "measure", "measure", "measure", "measure", "measure", "summary", "teach"]);
  });
  it("gives a vitals step one slot per reading and keeps the variant limits", () => {
    const rest = protocolStep(cardio, "resting_check")!;
    expect(toolSlots(rest).map((s) => s.measureKey)).toEqual(["resting_heart_rate", "blood_pressure", "resting_spo2"]);
    expect(toolSlots(rest).find((s) => s.measureKey === "blood_pressure")?.variants).toEqual(["rest"]);
    const bend = protocolStep(knee, "knee_bend")!;
    expect(toolSlots(bend)).toHaveLength(1);
    expect(toolSlots(bend)[0].variants).toContain("knee_flexion_active");
  });
});

describe("the patient's screen controls", () => {
  it("offers the clock only where the step has one", () => {
    const chair = protocolStep(knee, "chair_stand")!;
    const pain = protocolStep(knee, "pain")!;
    expect(patientControls(chair).map((c) => c.key)).toEqual(["ready", "countdown", "go", "done", "rest"]);
    expect(patientControls(chair).find((c) => c.key === "go")).toMatchObject({ phase: "go", startClock: true });
    expect(patientControls(pain).map((c) => c.key)).toEqual(["ready", "go", "done", "rest"]);
    expect(patientControls(pain).every((c) => !c.startClock)).toBe(true);
  });
});

describe("today's results", () => {
  it("says Not done until a step is saved and shows the readings after", () => {
    const state = runStateFromEvents([clear, ev("safety", "saved"), ev("chair_stand", "saved", { measurementId: "m1" })]);
    const rows = resultRows(knee, state, [point({})]);
    expect(rows.find((r) => r.id === "safety")).toMatchObject({ value: "All clear", tone: "done" });
    expect(rows.find((r) => r.id === "chair_stand")).toMatchObject({ value: "11 stands", tone: "done" });
    expect(rows.find((r) => r.id === "walk")).toMatchObject({ value: "Not done", tone: "todo" });
    expect(rows.some((r) => r.id === "summary")).toBe(false);
  });
  it("says skipped, stopped and flagged honestly", () => {
    const state = runStateFromEvents([flagged, ev("pain", "skipped", { details: { reason: "too_painful" } }), ev("walk", "stopped")]);
    const rows = resultRows(knee, state, []);
    expect(rows.find((r) => r.id === "safety")).toMatchObject({ value: "A concern was noted", tone: "flag" });
    expect(rows.find((r) => r.id === "pain")?.value).toMatch(/^Skipped: too painful/i);
    expect(rows.find((r) => r.id === "walk")).toMatchObject({ value: "Stopped, nothing kept", tone: "stopped" });
    expect(rows.find((r) => r.id === "knee_bend")?.value).toBe("Not done today");
  });
  it("lists the resting vitals one reading at a time", () => {
    const state = runStateFromEvents([
      clear,
      ev("resting_check", "saved", { measurementId: "a" }),
      ev("resting_check", "saved", { measurementId: "b" }),
    ]);
    const rows = resultRows(cardio, state, [
      point({ id: "a", measureKey: "resting_heart_rate", value: 72 }),
      point({ id: "b", measureKey: "blood_pressure", variant: "rest", value: 120, items: { systolic: 120, diastolic: 80 } }),
    ]);
    const vitals = rows.filter((r) => r.id.startsWith("resting_check"));
    expect(vitals.map((r) => r.value)).toEqual(["72 bpm", "120/80 mmHg"]);
  });
  it("joins a test taken in two forms on one row", () => {
    const state = runStateFromEvents([clear, ev("knee_bend", "saved", { measurementId: "a" }), ev("knee_bend", "saved", { measurementId: "b" })]);
    const rows = resultRows(knee, state, [
      point({ id: "a", measureKey: "joint_range", variant: "knee_flexion_active", side: "right", value: 122 }),
      point({ id: "b", measureKey: "joint_range", variant: "knee_flexion_passive", side: "right", value: 130 }),
    ]);
    const row = rows.find((r) => r.id === "knee_bend")!;
    expect(row.value).toContain("122°");
    expect(row.value).toContain("130°");
  });
  it("reads a sign on each side as Right: yes · Left: no", () => {
    const run = composeProtocol(knee, ["step_down_control"]);
    const step = run.steps.find((s) => s.measures.some((m) => m.measureKey === "side_sign"));
    expect(step, "the step-down test records a sign on each side").toBeTruthy();
    const variant = step!.measures.find((m) => m.measureKey === "side_sign")!.variants?.[0] ?? null;
    const state = runStateFromEvents([clear, ev(step!.id, "saved", { measurementId: "a" }), ev(step!.id, "saved", { measurementId: "b" })]);
    const rows = resultRows(run, state, [
      point({ id: "a", measureKey: "side_sign", variant, side: "right", value: 1 }),
      point({ id: "b", measureKey: "side_sign", variant, side: "left", value: 0 }),
    ]);
    const row = rows.find((r) => r.id === step!.id)!;
    expect(row.value).toBe("Right: yes · Left: no");
    expect(row.label).toBe(step!.title);
  });
  it("shows a layer step as recorded", () => {
    const state = runStateFromEvents([clear, ev("pain", "saved", { details: { layer: "pain_map", recordId: "x" } })]);
    expect(resultRows(knee, state, []).find((r) => r.id === "pain")).toMatchObject({ value: "Recorded", tone: "done" });
    // The score itself, once it is known (it lives on the Pain Map).
    expect(resultRows(knee, state, [], 6).find((r) => r.id === "pain")).toMatchObject({ value: "6 out of 10", tone: "done" });
  });
});

describe("refusal sentences", () => {
  it("has a sentence and a single fix for every run refusal code", () => {
    expect(RUN_REFUSAL_CODES.length).toBeGreaterThan(15);
    for (const code of RUN_REFUSAL_CODES) {
      const f = cockpitFailure({ status: 409, code });
      expect(f.kind).toBe("refused");
      expect(f.message.length).toBeGreaterThan(10);
      expect(f.fix).toBeTruthy();
      expect(f.message).not.toMatch(/not allowed/i);
    }
  });
  it("says could not check for a 503, never not allowed", () => {
    const f = cockpitFailure({ status: 503 });
    expect(f.kind).toBe("unchecked");
    expect(failureText(f)).toMatch(/could not check/i);
    expect(failureText(f)).not.toMatch(/not allowed/i);
  });
  it("treats a 429 as wait", () => {
    expect(cockpitFailure({ status: 429 }).kind).toBe("wait");
  });
  it("keeps the server's own clinical sentence for the cardio stop", () => {
    const f = cockpitFailure({ status: 409, code: "cardio_red_flag", error: "Resting oxygen is 88 percent. Do not exercise today." });
    expect(f.message).toContain("88 percent");
    expect(f.fix).toMatch(/doctor/);
  });
  it("falls back to the shared words for the measurement route's own codes", () => {
    expect(failureText(cockpitFailure({ status: 409, code: "session_not_started" }))).toMatch(/started/i);
  });
});

describe("every protocol", () => {
  it("can be walked by the cockpit's helpers", () => {
    for (const p of SESSION_PROTOCOLS) {
      const state = runStateFromEvents([]);
      expect(stepNav(p, state, p.steps[0].id)).toHaveLength(p.steps.length);
      for (const s of p.steps) {
        expect(["red_flags", "measure", "layer", "teach", "summary"]).toContain(toolMode(s));
        expect(patientControls(s).length).toBeGreaterThanOrEqual(4);
      }
    }
  });
});

describe("the resting check on the heart and lung protocol", () => {
  const check = (status: string) => ev("resting_check", "safety_confirmed", { details: { gate: "cardio_pre_exercise", status, flags: [], notChecked: [] } });
  it("reads the newest check the server wrote", () => {
    expect(preExerciseFromEvents([])).toBeNull();
    expect(preExerciseFromEvents([check("incomplete"), check("clear")])).toBe("clear");
    expect(preExerciseFromEvents([clear])).toBeNull();
  });
  it("holds an exertion step until the check is clear, and says why", () => {
    const sit = protocolStep(cardio, "sit_to_stand")!;
    expect(exertionBlock(cardio, sit, null)).toMatch(/resting check/i);
    expect(exertionBlock(cardio, sit, "incomplete")).toMatch(/resting check/i);
    expect(exertionBlock(cardio, sit, "stop")).toMatch(/not to exercise/i);
    expect(exertionBlock(cardio, sit, "clear")).toBeNull();
    expect(exertionBlock(cardio, protocolStep(cardio, "breathless_now")!, null)).toBeNull();
    expect(exertionBlock(knee, protocolStep(knee, "chair_stand")!, null)).toBeNull();
  });
});

describe("a guided step's timer start (A1)", () => {
  it("waits for the helper tick where the step needs one, and says so", () => {
    const stand = protocolStep(knee, "chair_stand")!;
    expect(timerStartBlock(knee, stand, null, new Set())).toBe("Tick the helper first");
    expect(timerStartBlock(knee, stand, null, new Set(["helper_beside"]))).toBeNull();
    // A step with no helper never waits for one.
    expect(timerStartBlock(knee, protocolStep(knee, "knee_bend")!, null, new Set())).toBeNull();
  });
  it("waits for a clear resting check on a heart and lung exertion step, before the helper", () => {
    const sit = protocolStep(cardio, "sit_to_stand")!;
    const helper = new Set(["helper_beside"]);
    expect(timerStartBlock(cardio, sit, "stop", helper)).toBe("Resting check: no exercise today");
    expect(timerStartBlock(cardio, sit, null, new Set())).toBe("Save the resting check first");
    expect(timerStartBlock(cardio, sit, "incomplete", helper)).toBe("Save the resting check first");
    expect(timerStartBlock(cardio, sit, "clear", new Set())).toBe("Tick the helper first");
    expect(timerStartBlock(cardio, sit, "clear", helper)).toBeNull();
  });
});

describe("the cockpit's keys (B7)", () => {
  const key = (k: string, over: Partial<{ repeat: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}) => ({
    key: k,
    repeat: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    ...over,
  });
  const button = { tag: "BUTTON", editable: false };
  it("N saves and Esc stops", () => {
    expect(cockpitShortcut(key("n"), button, false)).toBe("save");
    expect(cockpitShortcut(key("N"), null, false)).toBe("save");
    expect(cockpitShortcut(key("Escape"), button, false)).toBe("stop");
    expect(cockpitShortcut(key("x"), button, false)).toBeNull();
    // A ticked checkbox is not typing.
    expect(cockpitShortcut(key("n"), { tag: "INPUT", inputType: "checkbox", editable: false }, false)).toBe("save");
  });
  it("does nothing while typing, in a dialog, on a repeat or with a modifier", () => {
    expect(cockpitShortcut(key("n"), { tag: "INPUT", inputType: "text", editable: false }, false)).toBeNull();
    expect(cockpitShortcut(key("Escape"), { tag: "TEXTAREA", editable: false }, false)).toBeNull();
    expect(cockpitShortcut(key("n"), { tag: "SELECT", editable: false }, false)).toBeNull();
    expect(cockpitShortcut(key("n"), { tag: "DIV", editable: true }, false)).toBeNull();
    expect(cockpitShortcut(key("Escape"), button, true)).toBeNull();
    expect(cockpitShortcut(key("Escape", { repeat: true }), button, false)).toBeNull();
    expect(cockpitShortcut(key("n", { metaKey: true }), button, false)).toBeNull();
  });
});

describe("facts carried from step to step (B6)", () => {
  it("keeps what was answered and never wipes it with a blank", () => {
    const a = mergeCarried(NO_CARRIED_FACTS, { medicationState: "on", lastDoseTime: "08:30" });
    expect(a).toMatchObject({ medicationState: "on", lastDoseTime: "08:30", side: "" });
    expect(mergeCarried(a, { medicationState: "", side: "" })).toBe(a);
    expect(mergeCarried(a, { side: "left" })).toMatchObject({ medicationState: "on", side: "left" });
    expect(mergeCarried(a, { medicationState: "off" }).medicationState).toBe("off");
  });
  it("says the medication line only when both halves are known", () => {
    expect(carriedMedicationLine({ medicationState: "on", lastDoseTime: "08:30" })).toBe("ON, last dose 08:30");
    expect(carriedMedicationLine({ medicationState: "off", lastDoseTime: "" })).toBeNull();
    expect(carriedMedicationLine({ medicationState: "", lastDoseTime: "08:30" })).toBeNull();
  });
});

describe("the summary step's first, last and now (B8)", () => {
  const saved = ev("chair_stand", "saved", { measurementId: "m9" });
  const state = runStateFromEvents([clear, saved]);
  const now = point({ id: "m9", value: 12 });
  const before = [{ measureKey: "chair_stand_30s", variant: null, side: null, medicationState: null, decimals: 0, unit: "stands", points: [{ value: 7 }, { value: 10 }] }];
  const milestone = {
    id: "ms1",
    title: "Twelve stands in 30 seconds",
    reachedAt: null as string | null,
    status: "working",
    linkedMeasureKey: "chair_stand_30s",
    linkedVariant: null,
    linkedSide: null as "left" | "right" | null,
    targetValue: 12,
    baselineValue: 7,
  };
  const proves = (ms: typeof milestone, m: MeasurementPoint) => measurementProvesMilestone(ms, m).ok;
  it("compares with the first and the last review before today, and names a milestone the reading meets", () => {
    const rows = summaryRows(knee, state, [now], before, [milestone], proves);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ measurementId: "m9", first: "7 stands", last: "10 stands", meets: { id: "ms1" } });
    expect(rows[0].now).toMatch(/^12/);
  });
  it("names no milestone that is reached or not met, and no first or last with nothing on record", () => {
    expect(summaryRows(knee, state, [now], before, [{ ...milestone, reachedAt: "2026-10-01T00:00:00Z", status: "reached" }], proves)[0].meets).toBeNull();
    expect(summaryRows(knee, state, [now], before, [{ ...milestone, targetValue: 14 }], proves)[0].meets).toBeNull();
    const empty = summaryRows(knee, state, [now], [], [], proves)[0];
    expect(empty.first).toBeNull();
    expect(empty.last).toBeNull();
  });
});

describe("the resting check preview (E14)", () => {
  const limit = { percent: 90, source: "default", basis: "heart", label: "90%" } as unknown as Parameters<typeof restingPreview>[1];
  it("previews the server's check, and says what is still to read", () => {
    expect(restingPreview({ restingHeartRate: 72, systolic: 130, diastolic: 80, spo2Rest: 96 }, limit).status).toBe("clear");
    expect(restingPreview({ restingHeartRate: 72, systolic: null, diastolic: null, spo2Rest: 96 }, limit)).toMatchObject({ status: "incomplete" });
    expect(restingPreview({ restingHeartRate: 72, systolic: 130, diastolic: 80, spo2Rest: 85 }, limit)).toMatchObject({ status: "stop" });
    expect(restingPreview({ restingHeartRate: 72, systolic: 130, diastolic: 80, spo2Rest: 96 }, null).text).toMatch(/couldn't check/);
  });
  it("reads the two blood pressure numbers", () => {
    expect(bloodPressureFromItems(JSON.stringify({ systolic: 130, diastolic: 80 }))).toEqual({ systolic: 130, diastolic: 80 });
    expect(bloodPressureFromItems(null)).toEqual({ systolic: null, diastolic: null });
    expect(bloodPressureFromItems("{bad")).toEqual({ systolic: null, diastolic: null });
  });
});

describe("the patient screen's one status line (T4)", () => {
  it("is one dot and one sentence: a failed write first, then the heartbeat", () => {
    expect(screenStatusLine("failed", "open", "Priya")).toEqual({ tone: "bad", text: "Priya's screen did not update." });
    expect(screenStatusLine("live", "open", "Priya")).toEqual({ tone: "ok", text: "Priya is following on their screen" });
    expect(screenStatusLine("live", "not_yet", "Priya").tone).toBe("wait");
    expect(screenStatusLine("live", "not_yet", "Priya").text).toContain("talk them through");
  });
  it("never says 'not open' when it could not check", () => {
    expect(screenStatusLine("idle", "unknown", "Priya")).toEqual({ tone: "idle", text: "Couldn't check Priya's screen" });
    expect(screenStatusLine("idle", null, "Priya").text).toBe("Checking Priya's screen…");
  });
});

describe("Stop test's reasons (T5)", () => {
  it("does not offer 'Started again': a false start is the timer's Redo", () => {
    expect(STOP_OPTIONS.map((o) => o.key)).not.toContain("redo");
    expect(STOP_OPTIONS.map((o) => o.key)).toEqual(expect.arrayContaining(["symptoms", "near_fall", "patient_asked"]));
  });
  it("keeps the key hint to one short line", () => {
    expect(COCKPIT_KEY_HINT).toBe("N next · Esc stop · Space counts");
  });
});

describe("a second reading of the same step", () => {
  const label = (protocolKey: string, stepId: string) => anotherReadingLabel(sessionProtocol(protocolKey)!.steps.find((s) => s.id === stepId)!);
  it("is offered where a step has sides or several movements, and nowhere else", () => {
    const knee = sessionProtocol("ortho_knee")!;
    const bend = knee.steps.find((s) => s.measures.some((m) => m.variants?.includes("knee_flexion_active")))!;
    expect(label("ortho_knee", bend.id)).toBe("Save, then the other side");
    const hip = sessionProtocol("ortho_hip")!;
    const several = hip.steps.find((s) => s.measures.some((m) => m.measureKey === "joint_range" && (m.variants?.length ?? 0) > 2))!;
    expect(label("ortho_hip", several.id)).toBe("Save, then another movement or side");
    expect(label("ortho_knee", knee.steps[0].id)).toBeNull();
    const stands = knee.steps.find((s) => s.measures.some((m) => m.measureKey === "chair_stand_30s"));
    expect(anotherReadingLabel(stands!)).toBeNull();
  });
});
