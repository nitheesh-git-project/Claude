import { describe, expect, it } from "vitest";
import { ANSWERED_TEXT, ENDED_TEXT, PHASE_TEXT, TEACH_GO_TEXT, CLOCK_LABELS } from "@/lib/assessmentRun";
import { CHECK_TESTS } from "@/lib/checkLibrary";
import { WAITING_TEXT } from "@/lib/companionScreen";
import { SESSION_HINDI, counterInHindi, inHindi, spoken } from "@/lib/sessionHindi";
import { SESSION_PROTOCOLS } from "@/lib/sessionProtocols";

const shown = [
  ...SESSION_PROTOCOLS.flatMap((p) => p.steps.map((s) => s.patientLine)),
  ...CHECK_TESTS.map((t) => t.step.patientLine),
  ...Object.values(PHASE_TEXT).flatMap((t) => [t.line, t.sub]).filter((t): t is string => t !== null),
  TEACH_GO_TEXT.line,
  TEACH_GO_TEXT.sub,
  ENDED_TEXT.line,
  ANSWERED_TEXT.line,
  ...CLOCK_LABELS,
  WAITING_TEXT.title,
  WAITING_TEXT.keepCallOpen,
];

describe("the patient's screen in Hindi", () => {
  it("has every line the screen can show", () => {
    expect([...new Set(shown)].filter((line) => !inHindi(line))).toEqual([]);
  });

  it("holds no line that is no longer said, so a reworded step is noticed", () => {
    const own = ["Finished", "Got it. You can relax.", "Move so your whole leg is in the picture.", "Pause the picture", "Play the picture"];
    expect(Object.keys(SESSION_HINDI).filter((line) => !shown.includes(line) && !own.includes(line))).toEqual([]);
  });

  it("is Hindi, and keeps every number in the line", () => {
    for (const [english, hindi] of Object.entries(SESSION_HINDI)) {
      expect(hindi, english).toMatch(/[\u0900-\u097f]/);
      for (const n of english.match(/\d+/g) ?? []) expect(hindi, english).toContain(n);
    }
  });

  it("shows the Hindi large with the English under it, and English alone where there is none", () => {
    expect(spoken("Have a rest.", "hi")).toEqual({ text: SESSION_HINDI["Have a rest."], lang: "hi", english: "Have a rest." });
    expect(spoken("Have a rest.", "en")).toEqual({ text: "Have a rest.", lang: "en", english: null });
    expect(spoken("Something new.", "hi")).toEqual({ text: "Something new.", lang: "en", english: null });
  });

  it("counts steps and exercises", () => {
    expect(counterInHindi("Step 4 of 8")).toBe("कदम 4 / 8");
    expect(counterInHindi("Exercise 2 of 4")).toBe("कसरत 2 / 4");
    expect(counterInHindi("Knee bend")).toBe("Knee bend");
  });
});
