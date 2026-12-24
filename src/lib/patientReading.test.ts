import { describe, expect, it } from "vitest";
import { OUTCOME_MEASURES, outcomeMeasure } from "@/lib/outcomeMeasures";
import { SIGN_WORDS, measureReading, patientMeasureReading, patientReadings } from "@/lib/patientReading";

const read = (measureKey: string, value: number, extra: { variant?: string; side?: "left" | "right"; title?: string; items?: unknown } = {}) =>
  patientReadings([
    { measureKey, value, variant: extra.variant ?? null, side: extra.side ?? null, title: extra.title ?? outcomeMeasure(measureKey)!.plainName, items: extra.items },
  ]);

describe("a check's readings in the patient's words", () => {
  it("has words for every sign, on either side", () => {
    const signs = OUTCOME_MEASURES.filter((m) => m.unit === "yes or no").flatMap((m) => (m.variants ?? []).map((v) => v.key));
    expect(signs.length).toBeGreaterThan(20);
    expect(signs.filter((k) => !(k in SIGN_WORDS))).toEqual([]);
    expect(Object.keys(SIGN_WORDS).filter((k) => !signs.includes(k))).toEqual([]);
    for (const [key, words] of Object.entries(SIGN_WORDS)) {
      for (const side of ["", "left", "right"]) expect(words.seen(side), key).not.toMatch(/ {2}|undefined|\.$/);
    }
  });

  it("says a sign as what was seen, never as a raw yes or no", () => {
    expect(read("side_sign", 1, { variant: "step_down_knee_in", side: "right" })).toEqual({
      results: [],
      seen: ["your right knee drifts inwards when you step down"],
      clear: [],
    });
    expect(read("side_sign", 0, { variant: "step_down_knee_in", side: "right" }).clear).toEqual(["stepping down"]);
  });

  it("does not call a sign clear when the other side showed it", () => {
    const said = patientReadings([
      { measureKey: "side_sign", variant: "step_down_knee_in", side: "right", value: 1, title: "Step down" },
      { measureKey: "side_sign", variant: "step_down_knee_in", side: "left", value: 0, title: "Step down" },
    ]);
    expect(said.clear).toEqual([]);
    expect(said.seen).toHaveLength(1);
  });

  it("says a movement, a count and a score plainly", () => {
    expect(read("joint_range", 118, { variant: "knee_flexion_active", side: "right" }).results).toEqual(["right knee bend 118°"]);
    expect(read("joint_range", -8, { variant: "knee_extension_active", side: "left" }).results).toEqual(["your left knee is 8° short of straight"]);
    expect(read("joint_range", 0, { variant: "knee_extension_active", side: "left" }).results).toEqual(["your left knee straightens fully"]);
    expect(read("joint_range", 60, { variant: "neck_rotation_active", side: "left" }).results).toEqual(["neck turn 60° to the left"]);
    expect(read("hold_time", 22, { variant: "bridge" }).results).toEqual(["bridge 22 seconds"]);
    expect(read("chair_stand_30s", 14).results).toEqual(["14 stands from a chair in 30 seconds"]);
    expect(read("lefs", 58, { title: "Everyday tasks" }).results).toEqual(["everyday tasks 58 out of 80"]);
  });

  it("never prints a raw unit or a clinic abbreviation", () => {
    for (const m of OUTCOME_MEASURES) {
      for (const v of m.variants ?? [null]) {
        for (const value of m.grades?.map((g) => g.value) ?? [Math.max(1, m.min)]) {
          const said = read(m.key, value, { variant: v?.key, side: m.sided ? "left" : undefined });
          for (const text of [...said.results, ...said.seen, ...said.clear]) {
            expect(text, `${m.key} ${v?.key ?? ""} ${value}`).not.toMatch(/yes or no|response|level 0-4|where it hurts|undefined|flexion|abduction/i);
          }
        }
      }
    }
  });
});

describe("a level said in its words", () => {
  it("never shows a bare level number that means nothing without the sheet", () => {
    expect(measureReading("hand_behind_back_level", 3, 0, "level 0-4")).toBe("Middle of the back");
    expect(measureReading("painful_arc", 1, 0, "where it hurts")).toBe("Painful in the middle of the lift");
    expect(measureReading("symptom_response", 1, 0, "response")).toBe("No change");
    expect(measureReading("transfer_help", 2, 0, "level 0-3")).toBe("With one person helping");
  });
  it("tells a patient how far from straight, never a minus number", () => {
    const knee = { measureKey: "joint_range", variant: "knee_extension_active" };
    expect(patientMeasureReading(knee, -8, 0, "degrees")).toBe("8° short of straight");
    expect(patientMeasureReading(knee, 0, 0, "degrees")).toBe("Fully straight");
    expect(patientMeasureReading({ ...knee, variant: "knee_flexion_active" }, 110, 0, "degrees")).toBe("110°");
  });
  it("keeps a number people know the scale by", () => {
    expect(measureReading("hoehn_yahr", 2.5, 1, "stage 1-5")).toBe("2.5");
    expect(measureReading("four_stage_balance", 3, 0, "stage 0-4")).toBe("3");
    expect(measureReading("joint_range", 110, 0, "degrees")).toBe("110°");
    expect(measureReading("side_sign", 1, 0, "yes or no")).toBe("Yes");
  });
});
