import { describe, it, expect } from "vitest";
import {
  INTAKE_ANSWER_MAX_LENGTH,
  INTAKE_ANSWER_NOT_TEXT_ERROR,
  INTAKE_ANSWER_TOO_LONG_ERROR,
  INTAKE_AREA_PAIN_MAX_LENGTH,
  INTAKE_CONTRADICTION_ERROR,
  INTAKE_OPTION_ERROR,
  INTAKE_SCALE_ERROR,
  findMissingRequiredKeys,
  matchesAnswersOnFile,
  questionsForSpecialty,
  serializeAreaPain,
  validateIntakeAnswers,
} from "./conditionIntake";
import { GERI_DAILY_HELP_NONE } from "./intakeGeriatric";
import { PAIN_MAP_REGIONS } from "./painMap";

// QA scenarios D9, A10, C8, K5: what a record may hold is decided on the
// server, whatever the browser sent.

const ortho = questionsForSpecialty("ortho");
const geriatric = questionsForSpecialty("geriatric");
const textKey = ortho.find((q) => q.inputType === "textarea" || q.inputType === "text")!.key;
const areaPainKey = ortho.find((q) => q.inputType === "area_pain_list")!.key;

describe("validateIntakeAnswers", () => {
  it("accepts ordinary answers, blanks and Devanagari / emoji / script-tag / SQL-like text", () => {
    expect(
      validateIntakeAnswers(ortho, {
        [textKey]: "दर्द 😣 <script>alert(1)</script>'; DROP TABLE profiles;--",
      })
    ).toBeNull();
    expect(validateIntakeAnswers(ortho, { [textKey]: "" })).toBeNull();
    expect(validateIntakeAnswers(ortho, {})).toBeNull();
  });

  it("refuses an answer that is not text, so a number cannot reach the required check", () => {
    for (const bad of [5, true, null, { a: 1 }, ["x"]]) {
      expect(validateIntakeAnswers(ortho, { [textKey]: bad })).toBe(INTAKE_ANSWER_NOT_TEXT_ERROR);
    }
  });

  it("is what keeps findMissingRequiredKeys from throwing on a number", () => {
    const required = ortho.find((q) => q.required && q.inputType !== "area_pain_list" && q.inputType !== "multi_select")!;
    const answers = { [required.key]: 5 } as unknown as Record<string, string>;
    // Unvalidated, the required check itself throws -- the 500 this closes.
    expect(() => findMissingRequiredKeys(ortho, answers)).toThrow();
    expect(validateIntakeAnswers(ortho, answers)).toBe(INTAKE_ANSWER_NOT_TEXT_ERROR);
  });

  it("holds the length limit exactly: at the limit passes, one over is refused", () => {
    expect(validateIntakeAnswers(ortho, { [textKey]: "a".repeat(INTAKE_ANSWER_MAX_LENGTH) })).toBeNull();
    expect(validateIntakeAnswers(ortho, { [textKey]: "a".repeat(INTAKE_ANSWER_MAX_LENGTH + 1) })).toBe(
      INTAKE_ANSWER_TOO_LONG_ERROR
    );
  });

  it("gives the body-map answer its own, larger limit", () => {
    const entries = Array.from({ length: 6 }, (_, i) => ({
      region: "knee" as const,
      side: "left" as const,
      pain: 5,
      note: `note ${i} ` + "x".repeat(400),
    }));
    const value = serializeAreaPain(entries);
    expect(value.length).toBeGreaterThan(INTAKE_ANSWER_MAX_LENGTH);
    expect(value.length).toBeLessThan(INTAKE_AREA_PAIN_MAX_LENGTH);
    expect(validateIntakeAnswers(ortho, { [areaPainKey]: value })).toBeNull();
    expect(validateIntakeAnswers(ortho, { [areaPainKey]: "x".repeat(INTAKE_AREA_PAIN_MAX_LENGTH + 1) })).toBe(
      INTAKE_ANSWER_TOO_LONG_ERROR
    );
  });

  it("refuses a weeks-at-birth outside the 22-44 the list offers (C10), but not a blank or 'Not sure'", () => {
    const peds = questionsForSpecialty("pediatrics");
    for (const bad of ["21 weeks", "45 weeks", "99", "twenty"]) {
      expect(validateIntakeAnswers(peds, { peds_weeks_at_birth: bad }), bad).toBe(INTAKE_OPTION_ERROR);
    }
    expect(validateIntakeAnswers(peds, { peds_weeks_at_birth: "22 weeks" })).toBeNull();
    expect(validateIntakeAnswers(peds, { peds_weeks_at_birth: "" })).toBeNull();
    const notSure = peds.find((q) => q.key === "peds_weeks_at_birth")!.options!.find((o) => /not sure/i.test(o))!;
    expect(validateIntakeAnswers(peds, { peds_weeks_at_birth: notSure })).toBeNull();
  });

  it("holds a 0-10 rating to 0-10 (a stored 99 would print as 99/10)", () => {
    const scale = ortho.find((q) => q.inputType === "scale_0_10")!.key;
    for (const ok of ["0", "6", "10", "7.5", " 4 ", ""]) expect(validateIntakeAnswers(ortho, { [scale]: ok }), ok).toBeNull();
    for (const bad of ["11", "99", "-1", "abc", "5/10", "1e1", "0x5"]) {
      expect(validateIntakeAnswers(ortho, { [scale]: bad }), bad).toBe(INTAKE_SCALE_ERROR);
    }
  });

  it("leaves other selects alone, so a legacy stored answer still resubmits", () => {
    const select = ortho.find((q) => q.inputType === "select");
    if (select) expect(validateIntakeAnswers(ortho, { [select.key]: "An option reworded since" })).toBeNull();
  });

  it("refuses 'None' ticked beside another option in an intake set, not only in triage", () => {
    expect(
      validateIntakeAnswers(geriatric, { geri_daily_help: `${GERI_DAILY_HELP_NONE}\nBathing` })
    ).toBe(INTAKE_CONTRADICTION_ERROR);
    expect(validateIntakeAnswers(geriatric, { geri_daily_help: GERI_DAILY_HELP_NONE })).toBeNull();
    expect(validateIntakeAnswers(geriatric, { geri_daily_help: "Bathing" })).toBeNull();
  });
});

it("the body map's 140-character note cap keeps a fully marked body inside its limit", () => {
  // Every region, both sides where it is paired, a note at the cap each: the
  // worst answer the picker can build. A limit it could exceed would 400 a
  // patient who did nothing wrong.
  const entries = PAIN_MAP_REGIONS.flatMap((r) =>
    (r.paired ? (["left", "right"] as const) : (["na"] as const)).map((side) => ({
      region: r.key,
      side,
      pain: 10,
      note: "x".repeat(140),
    }))
  );
  expect(serializeAreaPain(entries).length).toBeLessThan(INTAKE_AREA_PAIN_MAX_LENGTH);
});

describe("matchesAnswersOnFile (D6: an unchanged resubmission is not queued)", () => {
  const keys = ["a", "b"];
  it("is true when every owned answer is the same, a blank equals a missing one, spaces do not count", () => {
    expect(matchesAnswersOnFile({ a: "x", b: "" }, { a: " x ", b: "" }, keys)).toBe(true);
    expect(matchesAnswersOnFile({ a: "x" }, { a: "x", b: "" }, keys)).toBe(true);
  });
  it("is false the moment one answer differs, including a cleared one", () => {
    expect(matchesAnswersOnFile({ a: "x", b: "y" }, { a: "x", b: "z" }, keys)).toBe(false);
    expect(matchesAnswersOnFile({ a: "x", b: "y" }, { a: "x", b: "" }, keys)).toBe(false);
  });
  it("ignores keys the specialty does not own (an earlier type's answers)", () => {
    expect(matchesAnswersOnFile({ a: "x", neuro_other: "keep" }, { a: "x" }, ["a"])).toBe(true);
  });
  it("treats a record that cannot be read as having nothing on file", () => {
    expect(matchesAnswersOnFile(null, { a: "x" }, keys)).toBe(false);
  });
});
