import { describe, expect, it } from "vitest";
import { CUE_HINDI, EXERCISE_HINDI, doseInHindi, helperInHindi, practisedInHindi } from "@/lib/exerciseHindi";
import { EXERCISE_LIBRARY, type ExerciseDose } from "@/lib/exerciseLibrary";
import { COACHING_CUES, HELPER_LINE } from "@/lib/exercisePlan";

const shown = [...new Set(EXERCISE_LIBRARY.flatMap((e) => [e.name, ...e.steps, e.safety]))];
const dose = (d: Partial<ExerciseDose>): ExerciseDose => ({ sets: 1, reps: null, holdSeconds: null, minutes: null, timesPerDay: 1, daysPerWeek: 7, note: null, ...d });

describe("the home exercises in Hindi", () => {
  it("has every name, step and safety note, and none that is no longer said", () => {
    expect(shown.filter((line) => !EXERCISE_HINDI[line])).toEqual([]);
    expect(Object.keys(EXERCISE_HINDI).filter((line) => !shown.includes(line))).toEqual([]);
    expect(Object.keys(CUE_HINDI).sort()).toEqual(Object.values(COACHING_CUES).sort());
    for (const line of Object.values(HELPER_LINE)) expect(helperInHindi(line)).toMatch(/[\u0900-\u097f]/);
  });

  it("keeps every number, every warning to stop and every do-not", () => {
    for (const [english, hindi] of Object.entries(EXERCISE_HINDI)) {
      expect(hindi, english).toMatch(/[\u0900-\u097f]/);
      if (english !== "Figure-4 stretch") for (const n of english.match(/\d+/g) ?? []) expect(hindi, english).toContain(n);
      if (/\bstop\b/i.test(english)) expect(hindi, english).toMatch(/रुक|रोक/);
      if (/\b(never|not)\b/i.test(english)) expect(hindi, english).toMatch(/मत|नहीं|कभी|न /);
    }
  });

  it("says the dose with the same numbers", () => {
    expect(doseInHindi(dose({ sets: 2, reps: 10, holdSeconds: 5, timesPerDay: 2, daysPerWeek: 5 }))).toBe("10-10 के 2 सेट, हर बार 5 सेकंड रुकिए। दिन में 2 बार, हफ़्ते में 5 दिन।");
    expect(doseInHindi(dose({ reps: 8 }))).toBe("8 बार। दिन में 1 बार, हर दिन।");
    expect(doseInHindi(dose({ sets: 3, holdSeconds: 30 }))).toBe("30 सेकंड रुकिए, 3 बार। दिन में 1 बार, हर दिन।");
    expect(doseInHindi(dose({ minutes: 15, daysPerWeek: 1 }))).toBe("15 मिनट। दिन में 1 बार, हफ़्ते में 1 दिन।");
  });

  it("says when it was practised, with the reminder", () => {
    const at = "2026-12-24T05:00:00Z";
    expect(practisedInHindi({ at, outcome: "needs_practice", cue: COACHING_CUES.back_flat }, "24 Dec 2026", false)).toContain("पीठ सीधी रखिए।");
    expect(practisedInHindi({ at, outcome: "performed_correctly", cue: null }, "24 Dec 2026", true)).toContain("24 Dec 2026");
    expect(practisedInHindi(null, "", false)).toMatch(/[\u0900-\u097f]/);
  });
});
