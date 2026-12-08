import { describe, expect, it } from "vitest";
import { FINDING_RULES, FROM_CHECK_MAX, suggestFromCheck } from "@/lib/findingRules";
import { exerciseByKey } from "@/lib/exerciseLibrary";
import { OUTCOME_MEASURES as MEASURES } from "@/lib/outcomeMeasures";

describe("finding rules", () => {
  it("name only real exercises, measures and variants, with unique ids and a short reason", () => {
    const ids = new Set<string>();
    for (const rule of FINDING_RULES) {
      expect(ids.has(rule.id), rule.id).toBe(false);
      ids.add(rule.id);
      for (const key of rule.exercises) expect(exerciseByKey(key), `${rule.id}: ${key}`).toBeTruthy();
      const measure = MEASURES.find((m) => m.key === rule.measureKey);
      expect(measure, `${rule.id}: ${rule.measureKey}`).toBeTruthy();
      const variants = new Set((measure?.variants ?? []).map((v) => v.key));
      for (const v of rule.variants ?? []) expect(variants.has(v), `${rule.id}: ${v}`).toBe(true);
      if (!rule.variants) expect(variants.size, `${rule.id} must name a variant`).toBe(0);
      expect(rule.reason.length).toBeLessThanOrEqual(60);
      expect(rule.exercises.length).toBeGreaterThan(0);
      expect(rule.exercises.length).toBeLessThanOrEqual(3);
    }
  });
});

describe("suggestFromCheck", () => {
  it("turns a short chin-tuck hold into neck exercises with the reason", () => {
    expect(suggestFromCheck([{ measureKey: "hold_time", variant: "chin_tuck", value: 12 }], { kind: "ortho" })).toEqual([
      { exerciseKey: "chin_tuck", reason: "Chin tuck held under 20 seconds" },
      { exerciseKey: "neck_endurance_hold", reason: "Chin tuck held under 20 seconds" },
    ]);
    expect(suggestFromCheck([{ measureKey: "hold_time", variant: "chin_tuck", value: 35 }], { kind: "ortho" })).toEqual([]);
  });
  it("reads only the rule's variant", () => {
    expect(suggestFromCheck([{ measureKey: "hold_time", variant: "bridge", value: 12 }], { kind: "ortho" }).map((s) => s.exerciseKey)).toEqual([
      "bridge",
      "tummy_brace",
    ]);
    expect(suggestFromCheck([{ measureKey: "symptom_response", variant: "repeated_bend_back", value: 2 }], { kind: "ortho" })).toEqual([]);
    expect(suggestFromCheck([{ measureKey: "symptom_response", variant: "repeated_bend_back", value: 0 }], { kind: "ortho" })[0]?.exerciseKey).toBe(
      "press_up_tummy"
    );
  });
  it("keeps each exercise once, only for this kind, and caps the list", () => {
    const results = [
      { measureKey: "side_sign", variant: "pelvis_drops", value: 1 },
      { measureKey: "side_sign", variant: "step_down_knee_in", value: 1 },
      { measureKey: "knee_to_wall", variant: null, value: 4 },
      { measureKey: "single_leg_heel_raises", variant: null, value: 8 },
      { measureKey: "pain_on_test", variant: "first_steps", value: 6 },
    ];
    const out = suggestFromCheck(results, { kind: "ortho" });
    expect(new Set(out.map((s) => s.exerciseKey)).size).toBe(out.length);
    expect(out.length).toBe(FROM_CHECK_MAX);
    expect(out.find((s) => s.exerciseKey === "clamshell")?.reason).toBe("Knee drifted in on the step");
    for (const s of out) expect(exerciseByKey(s.exerciseKey)!.profileKinds).toContain("ortho");
    expect(suggestFromCheck([{ measureKey: "sign_present", variant: "weak_cough", value: 1 }], { kind: "pediatrics" })).toEqual([]);
  });
  it("never suggests what the clinic switched off or the intake rules out", () => {
    const tug = [{ measureKey: "tug", variant: null, value: 18 }];
    expect(suggestFromCheck(tug, { kind: "geriatric" }).map((s) => s.exerciseKey)).toContain("sit_to_stand");
    expect(suggestFromCheck(tug, { kind: "geriatric", exercisesOff: new Set(["sit_to_stand"]) }).map((s) => s.exerciseKey)).not.toContain("sit_to_stand");
    const oneLeg = [{ measureKey: "one_leg_stand", variant: "eyes_open", value: 3 }];
    expect(suggestFromCheck(oneLeg, { kind: "geriatric", contraFlags: new Set(["high_fall_risk"]) }).map((s) => s.exerciseKey)).not.toContain("one_leg_stand");
  });
});
