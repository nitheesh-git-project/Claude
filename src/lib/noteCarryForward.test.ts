import { describe, expect, it } from "vitest";
import { carryForwardFrom, previousNoteFor } from "./noteCarryForward";

describe("starting a note from the last one", () => {
  it("takes last time's plan as today's treatment, and keeps techniques and home exercise", () => {
    expect(
      carryForwardFrom({ treated: "Mobilisation", techniques: "Grade III PA x3", response: "Improved", home_exercise: "Cat-camel x10", next_plan: "Progress to loaded hinge" })
    ).toEqual({ treated: "As planned: Progress to loaded hinge", techniques: "Grade III PA x3", home_exercise: "Cat-camel x10" });
  });

  it("never copies the response or the next plan, and returns null when nothing carries", () => {
    const carried = carryForwardFrom({ treated: "Mobilisation", response: "Improved" });
    expect(carried).toEqual({ treated: "Mobilisation" });
    expect(carried).not.toHaveProperty("response");
    expect(carried).not.toHaveProperty("next_plan");
    expect(carryForwardFrom({ response: "Worse" })).toBeNull();
    expect(carryForwardFrom(null)).toBeNull();
  });

  it("finds the patient's latest other note, never this session's own or another patient's", () => {
    const notes = [
      { appointment_id: "a1", patient_id: "p", created_at: "2026-11-01T10:00:00Z", data: { treated: "old" } },
      { appointment_id: "a2", patient_id: "p", created_at: "2026-11-20T10:00:00Z", data: { treated: "latest" } },
      { appointment_id: "a3", patient_id: "q", created_at: "2026-11-30T10:00:00Z", data: { treated: "someone else" } },
      { appointment_id: "a4", patient_id: "p", created_at: "2026-12-01T10:00:00Z", data: { treated: "this session" } },
    ];
    expect(previousNoteFor(notes, "p", "a4")).toEqual({ treated: "latest" });
    expect(previousNoteFor(notes, "z", "a4")).toBeNull();
  });
});
