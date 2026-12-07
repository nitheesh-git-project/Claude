import { describe, expect, it } from "vitest";
import { patientsNeedingOnboarding } from "./onboardingNeeded";

describe("who needs onboarding", () => {
  const sessions = [
    { patient_id: "new", status: "confirmed" },
    { patient_id: "done", status: "completed" },
    { patient_id: "cancelled-only", status: "cancelled" },
    { patient_id: "draft", status: "requested" },
  ];

  it("is a patient with a live session and no answer on file", () => {
    const rows = [
      { patient_id: "done", data: { region: "neck" } },
      { patient_id: "draft", data: { region: "  " } },
    ];
    const ids = ["new", "done", "cancelled-only", "draft", "no-sessions"];
    expect([...patientsNeedingOnboarding(ids, rows, sessions)].sort()).toEqual(["draft", "new"]);
  });

  it("is nobody when the records could not be read", () => {
    expect(patientsNeedingOnboarding(["new"], null, sessions).size).toBe(0);
  });
});
