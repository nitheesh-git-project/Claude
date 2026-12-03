import { describe, expect, it } from "vitest";
import {
  intakeCompletion,
  intakeTrendSeries,
  neuroSnapshot,
  orthoSnapshot,
  type IntakeTrendRow,
} from "./healthProfileSummary";
import { countedQuestions, questionsForSpecialty, serializeAreaPain } from "./conditionIntake";
import { serializeMultiSelect } from "./conditionIntake";

// QA sheet I4/I5/I6: every reading figure is derived from the answers on file
// and nothing else, empty states are zeros the screen words (never a made-up
// figure), and a trend point is a clinic-calendar day.

const ortho = questionsForSpecialty("ortho");
const neuro = questionsForSpecialty("neuro");

describe("intakeCompletion", () => {
  it("is 0 of N and 0% for a patient with no answers (the screen words it, never '0%')", () => {
    const c = intakeCompletion({ questions: ortho, data: {} });
    expect(c.answered).toBe(0);
    expect(c.totalQuestions).toBe(countedQuestions(ortho, {}).length);
    expect(c.completionPercent).toBe(0);
  });

  it("counts exactly the answered questions, ignoring blanks and spaces", () => {
    const first = ortho[0].key;
    const second = ortho[1].key;
    const c = intakeCompletion({ questions: ortho, data: { [first]: "Knee pain", [second]: "   " } });
    expect(c.answered).toBe(1);
    expect(c.completionPercent).toBe(Math.round((1 / c.totalQuestions) * 100));
  });

  it("is 100% when every counted question is answered", () => {
    const data: Record<string, string> = {};
    for (const q of countedQuestions(ortho, {})) {
      data[q.key] =
        q.inputType === "area_pain_list"
          ? serializeAreaPain([{ region: "knee", side: "left", pain: 4 }])
          : q.inputType === "multi_select"
            ? serializeMultiSelect([q.options?.[0] ?? "x"])
            : q.inputType === "scale_0_10"
              ? "5"
              : (q.options?.[0] ?? "answer");
    }
    expect(intakeCompletion({ questions: ortho, data }).completionPercent).toBe(100);
  });
});

describe("orthoSnapshot", () => {
  it("reads the patient's own 0-10 and the marked areas from the answers, and nothing before an exam", () => {
    const s = orthoSnapshot({
      questions: ortho,
      data: {
        severity: "6",
        area_pain: serializeAreaPain([
          { region: "knee", side: "left", pain: 6 },
          { region: "hip", side: "right", pain: 3 },
        ]),
      },
      assessments: [],
    });
    expect(s.selfSeverity).toBe(6);
    expect(s.selfAreas).toBe(2);
    expect(s.clinicalPercent).toBeNull();
    expect(s.regionsAssessed).toBe(0);
    expect(s.lastAssessedAt).toBeNull();
  });

  it("is null, not 0, for an unanswered or unreadable severity", () => {
    expect(orthoSnapshot({ questions: ortho, data: {}, assessments: [] }).selfSeverity).toBeNull();
    expect(orthoSnapshot({ questions: ortho, data: { severity: "bad" }, assessments: [] }).selfSeverity).toBeNull();
  });
});

describe("neuroSnapshot", () => {
  it("reads independence, symptom count and the verbatim answers", () => {
    const s = neuroSnapshot({
      questions: neuro,
      data: {
        neuro_independence: "4",
        neuro_symptoms: serializeMultiSelect(["Weakness", "Tremor"]),
        neuro_mobility: "Walk with a stick or frame",
        neuro_falls: "One",
        neuro_affected_side: "Right side",
      },
    });
    expect(s.independence).toBe(4);
    expect(s.symptomCount).toBe(2);
    expect(s.mobility).toBe("Walk with a stick or frame");
    expect(s.falls).toBe("One");
    expect(s.affectedSide).toBe("Right side");
  });

  it("reads nothing as null / 0 rather than inventing a figure", () => {
    const s = neuroSnapshot({ questions: neuro, data: {} });
    expect(s.independence).toBeNull();
    expect(s.symptomCount).toBe(0);
    expect(s.falls).toBeNull();
  });
});

describe("intakeTrendSeries", () => {
  const row = (over: Partial<IntakeTrendRow>): IntakeTrendRow => ({
    proposed_data: { neuro_independence: "5" },
    reviewed_at: "2026-10-04T08:00:00.000Z",
    created_at: "2026-10-04T07:00:00.000Z",
    status: "approved",
    ...over,
  });

  it("plots only approved submissions that answered the headline question, oldest first", () => {
    const series = intakeTrendSeries(
      [
        row({ reviewed_at: "2026-10-10T08:00:00.000Z", proposed_data: { neuro_independence: "7" } }),
        row({ reviewed_at: "2026-10-04T08:00:00.000Z", proposed_data: { neuro_independence: "5" } }),
        row({ status: "pending", reviewed_at: "2026-10-06T08:00:00.000Z" }),
        row({ status: "declined", reviewed_at: "2026-10-07T08:00:00.000Z" }),
        // A condition-type change is an approved row with no answers: not a zero.
        row({ reviewed_at: "2026-10-08T08:00:00.000Z", proposed_data: {} }),
      ],
      "neuro"
    );
    expect(series).toEqual([
      { date: "2026-10-04", value: 5 },
      { date: "2026-10-10", value: 7 },
    ]);
  });

  it("puts an early-morning IST submission on the clinic's day, not the UTC one", () => {
    // 01:00 on 5 October in Mumbai is 19:30 on 4 October UTC.
    const series = intakeTrendSeries([row({ reviewed_at: "2026-10-04T19:30:00.000Z" })], "neuro");
    expect(series).toEqual([{ date: "2026-10-05", value: 5 }]);
  });

  it("keeps the last submission of a clinic day, across the UTC midnight boundary", () => {
    const series = intakeTrendSeries(
      [
        // Both are 5 October in Mumbai: 02:00 IST and 21:00 IST.
        row({ reviewed_at: "2026-10-04T20:30:00.000Z", proposed_data: { neuro_independence: "3" } }),
        row({ reviewed_at: "2026-10-05T15:30:00.000Z", proposed_data: { neuro_independence: "6" } }),
      ],
      "neuro"
    );
    expect(series).toEqual([{ date: "2026-10-05", value: 6 }]);
  });

  it("skips a row with an unreadable date instead of throwing", () => {
    expect(() => intakeTrendSeries([row({ reviewed_at: "not a date" })], "neuro")).not.toThrow();
    expect(intakeTrendSeries([row({ reviewed_at: "not a date" })], "neuro")).toEqual([]);
  });
});
