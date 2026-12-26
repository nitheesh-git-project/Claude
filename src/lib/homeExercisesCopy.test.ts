import { describe, expect, it } from "vitest";
import { homeExercisesCopy } from "@/lib/homeExercisesCopy";
import { containsClinicWord } from "@/lib/sessionProtocols";

describe("homeExercisesCopy", () => {
  it("never says care plan, and has no clinic words", () => {
    for (const voice of ["patient", "parent"] as const) {
      const c = homeExercisesCopy(voice);
      for (const t of [c.heading, c.intro, c.unreadable, c.set("27 Oct 2026"), c.doneButton, c.doneTitle, c.doneCount(3), c.donePrivate, c.undo]) {
        expect(t.toLowerCase()).not.toContain("care plan");
        expect(containsClinicWord(t)).toBeNull();
      }
    }
  });
  it("speaks to the parent for a child", () => {
    expect(homeExercisesCopy("parent").heading).toMatch(/your child/);
    expect(homeExercisesCopy("parent").doneButton).toMatch(/^We've/);
  });
  it("says a failed read failed", () => {
    expect(homeExercisesCopy("patient").unreadable).toMatch(/couldn't load/);
  });
  it("never lets the patient's own note pass for a report", () => {
    for (const voice of ["patient", "parent"] as const) expect(homeExercisesCopy(voice).donePrivate).toMatch(/physiotherapist doesn't see it/);
  });
});
