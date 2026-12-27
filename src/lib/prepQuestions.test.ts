import { describe, expect, it } from "vitest";
import { answeredCount, hardestTasks, parsePrepAnswers, prepAnswersComplete, prepQuestionStep, prepQuestions } from "@/lib/prepQuestions";
import { SESSION_PROTOCOLS, containsClinicWord, sessionProtocol } from "@/lib/sessionProtocols";
import { outcomeMeasure } from "@/lib/outcomeMeasures";

const lefs = prepQuestions("lefs")!;

describe("the questions a patient answers before the call", () => {
  it("are the score sheet's own items and marks, with no clinic word", () => {
    const sheet = outcomeMeasure("lefs")!.scoreSheet!;
    expect(lefs.items).toHaveLength(sheet.itemCount);
    expect(lefs.options.map((o) => o.value).sort()).toEqual([0, 1, 2, 3, 4]);
    for (const text of [lefs.ask, ...lefs.items, ...lefs.options.map((o) => o.label)]) expect(containsClinicWord(text), text).toBeNull();
  });

  it("belong to the knee, hip and ankle checks, and to no check the physiotherapist marks", () => {
    expect(prepQuestionStep(sessionProtocol("ortho_knee")!)).toMatchObject({ stepId: "function", questions: { measureKey: "lefs" } });
    expect(SESSION_PROTOCOLS.filter((p) => prepQuestionStep(p)).map((p) => p.key).sort()).toEqual(["ortho_ankle", "ortho_hip", "ortho_knee"]);
    expect(prepQuestions("katz_adl")).toBeNull();
    expect(prepQuestions("constructor")).toBeNull();
  });

  it("take one mark or a blank for every item, and nothing else", () => {
    const blank = Array(20).fill(null);
    expect(parsePrepAnswers("lefs", blank)).toEqual(blank);
    expect(parsePrepAnswers("lefs", [4, ...Array(19).fill(0)])).not.toBeNull();
    for (const bad of [[], Array(19).fill(1), Array(21).fill(1), Array(20).fill(5), Array(20).fill("1"), Array(20).fill(1.5), "1", null, {}]) {
      expect(parsePrepAnswers("lefs", bad)).toBeNull();
    }
    expect(parsePrepAnswers("nope", blank)).toBeNull();
  });

  it("know when the score can stand, and which tasks to ask about", () => {
    const answers = Array(20).fill(3);
    answers[0] = null;
    answers[1] = null;
    expect(prepAnswersComplete(lefs, answers)).toBe(true);
    answers[2] = null;
    expect(prepAnswersComplete(lefs, answers)).toBe(false);
    expect(answeredCount(answers)).toBe(17);
    answers[5] = 0;
    answers[6] = 1;
    expect(hardestTasks(lefs, answers)).toEqual([lefs.items[5], lefs.items[6]]);
  });
});
