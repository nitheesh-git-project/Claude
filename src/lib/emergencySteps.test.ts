import { describe, expect, it } from "vitest";
import { EMERGENCY_NUMBER, EMERGENCY_STEP_IDS, emergencySteps, isEmergencyStopReason, runHasEmergency } from "./emergencySteps";
import { PHASE_TEXT } from "./assessmentRun";
import { HOLD_CONTROL } from "./cockpit";

describe("emergency steps (QA L5 / L7)", () => {
  it("is an emergency only for a safety yes, or a stop for symptoms or a near-fall, from the run's own events", () => {
    expect(runHasEmergency("red_flag", { redFlagsFlagged: 0, stoppedReasons: ["symptoms"] })).toBe(false);
    expect(runHasEmergency("red_flag", { redFlagsFlagged: 1, stoppedReasons: [] })).toBe(true);
    expect(runHasEmergency("stop", { redFlagsFlagged: 3, stoppedReasons: ["technical", null, "patient_asked"] })).toBe(false);
    expect(runHasEmergency("stop", { redFlagsFlagged: 0, stoppedReasons: ["technical", "near_fall"] })).toBe(true);
    expect(isEmergencyStopReason("symptoms")).toBe(true);
    expect(isEmergencyStopReason("redo")).toBe(false);
    expect(isEmergencyStopReason(undefined)).toBe(false);
  });

  it("puts the person first, then the call, then where they are, the contact, and the record", () => {
    const steps = emergencySteps({ firstName: "Priya", trigger: "red_flag", contact: { status: "held", name: "Asha", phone: "+91 98765 43210" } });
    expect(steps.map((s) => s.id)).toEqual([...EMERGENCY_STEP_IDS]);
    expect(steps[0].text).toMatch(/sit down and stay where they are/);
    expect(steps[1].text).toContain(EMERGENCY_NUMBER);
    expect(steps[2].text).toMatch(/full address/);
    expect(steps[3].text).toContain("Asha");
    expect(steps[3].text).toContain("+91 98765 43210");
  });

  it("says 'none held' and 'couldn't check' as two different things", () => {
    const none = emergencySteps({ firstName: "Priya", trigger: "stop", contact: { status: "none" } })[3].text;
    const unknown = emergencySteps({ firstName: "Priya", trigger: "stop", contact: { status: "unknown" } })[3].text;
    expect(none).toMatch(/No emergency contact is held/);
    expect(unknown).toMatch(/couldn't check/);
    expect(unknown).not.toMatch(/No emergency contact is held/);
  });

  it("tells a stopped patient to stop first", () => {
    expect(emergencySteps({ firstName: "Priya", trigger: "stop", contact: { status: "none" } })[0].text).toMatch(/stop, sit down/);
  });

  it("holds the patient's screen on what to do now, never 'we will carry on', and never says why", () => {
    expect(HOLD_CONTROL).toMatchObject({ phase: "paused", startClock: false });
    const text = `${PHASE_TEXT.paused.line} ${PHASE_TEXT.paused.sub}`;
    expect(text).toMatch(/stop and stay where you are/i);
    expect(text).toMatch(/sit down/i);
    expect(text).not.toMatch(/carry on|chest|fall|pain|symptom|flag|emergency|112/i);
  });
});
