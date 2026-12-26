import { describe, expect, it } from "vitest";
import { CHECK_TESTS, CHECK_MENU_LABELS } from "@/lib/checkLibrary";
import {
  CHOSEN_TESTS_MAX,
  byPosition,
  checkChoices,
  chosenMinutes,
  chosenTestsProblem,
  composeProtocol,
  isFixedStep,
  menusForProtocol,
  offeredLibraryTests,
  searchOptions,
  optionGroups,
  parseChosenTests,
  primaryMenu,
  protocolTests,
} from "@/lib/checkPlan";
import { SESSION_PROTOCOLS, protocolProblems, sessionProtocol } from "@/lib/sessionProtocols";
import { NEURO_SUBTYPE_OPTIONS } from "@/lib/intakeNeuro";
import { CARDIO_CONDITION_COPD, CARDIO_CONDITION_OTHER_LUNG } from "@/lib/intakeCardio";

const protocol = (key: string) => {
  const p = sessionProtocol(key);
  if (!p) throw new Error(key);
  return p;
};

describe("the test library", () => {
  it("has unique keys that never reuse a protocol's own step id", () => {
    const keys = CHECK_TESTS.map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
    const stepIds = new Set(SESSION_PROTOCOLS.flatMap((p) => p.steps.map((s) => s.id)));
    expect(keys.filter((k) => stepIds.has(k))).toEqual([]);
    for (const t of CHECK_TESTS) expect(t.step.id).toBe(t.key);
  });

  it("is offered by at least one protocol for every test, and every menu has a test", () => {
    for (const t of CHECK_TESTS) {
      expect(SESSION_PROTOCOLS.some((p) => offeredLibraryTests(p).some((x) => x.key === t.key)), t.key).toBe(true);
    }
    for (const menu of Object.keys(CHECK_MENU_LABELS)) {
      expect(CHECK_TESTS.some((t) => t.menus.includes(menu as never)), menu).toBe(true);
    }
  });

  it("composes into protocols the load-time checks accept, with every offered test chosen", () => {
    const composed = SESSION_PROTOCOLS.map((p) =>
      composeProtocol(p, [...protocolTests(p).map((s) => s.id), ...offeredLibraryTests(p).map((t) => t.key)])
    );
    expect(protocolProblems(composed)).toEqual([]);
    // And with nothing chosen: the spine alone.
    expect(protocolProblems(SESSION_PROTOCOLS.map((p) => composeProtocol(p, [])))).toEqual([]);
  });

  it("asks for a few minutes per test", () => {
    for (const t of CHECK_TESTS) {
      expect(t.minutes, t.key).toBeGreaterThanOrEqual(1);
      expect(t.minutes, t.key).toBeLessThanOrEqual(5);
      expect(t.finds.length, t.key).toBeGreaterThan(0);
    }
  });
});

describe("composeProtocol", () => {
  it("keeps the protocol as it is when nothing was chosen", () => {
    const p = protocol("ortho_knee");
    expect(composeProtocol(p, null)).toBe(p);
    expect(composeProtocol(p, undefined)).toBe(p);
  });

  it("puts the chosen tests where the first test stood, in the order chosen", () => {
    const p = composeProtocol(protocol("ortho_back"), ["repeated_bends", "forward_bend"]);
    expect(p.steps.map((s) => s.id)).toEqual(["safety", "pain", "repeated_bends", "forward_bend", "summary", "exercises"]);
  });

  it("keeps the heart check's resting vitals before and after-test vitals after the chosen tests", () => {
    const p = composeProtocol(protocol("cardiopulmonary"), ["sit_to_stand", "ankle_swelling"]);
    expect(p.steps.map((s) => s.id)).toEqual(["safety", "resting_check", "sit_to_stand", "ankle_swelling", "after_check", "summary", "exercises"]);
  });

  it("drops an id the protocol does not offer, and a repeat", () => {
    const p = composeProtocol(protocol("ortho_neck"), ["chin_tuck_hold", "grasp_objects", "chin_tuck_hold", "nope"]);
    expect(p.steps.map((s) => s.id)).toEqual(["safety", "pain", "chin_tuck_hold", "summary", "exercises"]);
  });

  it("keeps a test from another area of the same kind of patient (the whole library)", () => {
    const p = composeProtocol(protocol("ortho_neck"), ["chin_tuck_hold", "forward_bend"]);
    expect(p.steps.map((s) => s.id)).toEqual(["safety", "pain", "chin_tuck_hold", "forward_bend", "summary", "exercises"]);
  });

  it("never moves a spine step", () => {
    for (const p of SESSION_PROTOCOLS) {
      const composed = composeProtocol(p, []);
      expect(composed.steps.every(isFixedStep)).toBe(true);
      expect(composed.steps.map((s) => s.id)).toEqual(p.steps.filter(isFixedStep).map((s) => s.id));
    }
  });
});

describe("chosenTestsProblem", () => {
  const p = protocol("ortho_knee");
  it("accepts the protocol's own tests and its library tests", () => {
    expect(chosenTestsProblem(p, ["knee_bend", "step_down_control"])).toBeNull();
    expect(chosenTestsProblem(p, [])).toBeNull();
  });
  it("accepts a test from another area of the library for the same kind of patient", () => {
    expect(chosenTestsProblem(p, ["forward_bend", "chin_tuck_hold"])).toBeNull();
  });

  it("refuses a non-list, an unknown or another kind's test, a repeat, too many, and a test switched off", () => {
    expect(chosenTestsProblem(p, "knee_bend")).not.toBeNull();
    expect(chosenTestsProblem(p, ["grasp_objects"])).not.toBeNull();
    expect(chosenTestsProblem(p, [3])).not.toBeNull();
    expect(chosenTestsProblem(p, ["knee_bend", "knee_bend"])).not.toBeNull();
    expect(chosenTestsProblem(p, Array.from({ length: CHOSEN_TESTS_MAX + 1 }, () => "knee_bend"))).not.toBeNull();
    expect(chosenTestsProblem(p, ["step_down_control"], new Set(["step_down_control"]))).not.toBeNull();
  });
});

describe("checkChoices", () => {
  it("ticks the protocol's own tests and the area's recommended tests", () => {
    const c = checkChoices(protocol("ortho_back"));
    expect(c.recommended).toEqual(["chair_stand", "forward_bend", "back_and_side_bends", "repeated_bends"]);
    expect(c.initial).toEqual(c.recommended);
  });

  it("never ticks a test the intake makes unsafe, and says why", () => {
    const c = checkChoices(protocol("ortho_hip"), { flags: new Set(["high_fall_risk"]) });
    expect(c.recommended).not.toContain("one_leg_stand");
    expect(c.options.find((o) => o.id === "one_leg_stand")?.caution).toMatch(/fall risk/);
    const wheelchair = checkChoices(protocol("neuro"), { flags: new Set(["cannot_stand"]), intake: { neuro_subtype: "Spinal cord injury" } });
    expect(wheelchair.recommended).toEqual(["sitting_reach", "bed_to_chair", "seat_lift", "walking_ability"]);
  });

  it("ticks by the condition group the intake names", () => {
    expect(checkChoices(protocol("neuro"), { intake: { neuro_subtype: "Multiple sclerosis" } }).recommended).toEqual([
      "tiredness_now",
      "five_chair_stands",
      "walking_ability",
      "walk_25_foot",
    ]);
    expect(checkChoices(protocol("neuro")).recommended).toEqual(["walking_ability"]);
  });

  it("opens with last time's list, less anything no longer offered", () => {
    const c = checkChoices(protocol("ortho_knee"), { lastChosen: ["knee_bend", "gone", "mini_squat_pain"] });
    expect(c.initial).toEqual(["knee_bend", "mini_squat_pain"]);
  });

  it("runs sitting, then lying, then up, whatever order they were chosen in", () => {
    const { options, recommended } = checkChoices(protocol("ortho_knee"));
    expect(recommended.slice(0, 4)).toEqual(["function", "knee_bend", "knee_straightening", "chair_stand"]);
    expect(byPosition(options, ["walk", "chair_stand", "knee_bend", "function"])).toEqual(["function", "knee_bend", "chair_stand", "walk"]);
    for (const p of SESSION_PROTOCOLS) {
      const c = checkChoices(p);
      const positions = byPosition(c.options, c.options.map((o) => o.id)).map((id) => c.options.find((o) => o.id === id)!.position);
      expect(positions, p.key).toEqual([...positions].sort((a, b) => a - b));
    }
  });

  it("marks how much help walking needs only after they have been watched walking", () => {
    const { options } = checkChoices(protocol("neuro"));
    expect(byPosition(options, ["walking_ability", "sitting_reach"])).toEqual(["sitting_reach", "walking_ability"]);
  });

  it("offers the 14-metre walk in an orthopaedic check without ticking it, and keeps it once chosen", () => {
    const c = checkChoices(protocol("ortho_knee"));
    expect(c.options.map((o) => o.id)).toContain("walk");
    expect(c.recommended).not.toContain("walk");
    expect(checkChoices(protocol("ortho_knee"), { lastChosen: ["walk", "knee_bend"] }).initial).toEqual(["knee_bend", "walk"]);
    expect(checkChoices(protocol("neuro_parkinsons")).recommended).toContain("walk");
  });

  it("counts a minute for questions already answered before the call", () => {
    const asked = checkChoices(protocol("ortho_knee"));
    const answered = checkChoices(protocol("ortho_knee"), { answered: new Set(["function"]) });
    expect(chosenMinutes(asked.options, ["function"])).toBe(5);
    expect(chosenMinutes(answered.options, ["function"])).toBe(1);
  });

  it("hides a test switched off in Settings", () => {
    const c = checkChoices(protocol("ortho_knee"), { off: new Set(["mini_squat_pain"]) });
    expect(c.options.map((o) => o.id)).not.toContain("mini_squat_pain");
  });

  it("adds up minutes and groups by menu", () => {
    const p = protocol("ortho_arm");
    const c = checkChoices(p);
    expect(chosenMinutes(c.options, ["range", "elbow_bend"])).toBe(4);
    const groups = optionGroups(c.options);
    // The check's own areas first, then the rest of the library.
    expect(groups.slice(0, 3).map((g) => g.label)).toEqual(["Usual for this check", "Shoulder and upper arm", "Elbow, wrist and hand"]);
    expect(groups.slice(3).map((g) => g.label)).toEqual(
      expect.arrayContaining(["Lower back", "Neck", "Knee and thigh", "Ankle and foot"])
    );
    for (const g of groups.slice(3)) expect(g.options.every((o) => o.wider)).toBe(true);
    for (const g of groups.slice(0, 3)) expect(g.options.every((o) => !o.wider)).toBe(true);
    // Never ticked for you from beyond the check's own areas.
    expect(c.recommended.every((id) => !c.options.find((o) => o.id === id)?.wider)).toBe(true);
  });

  it("searches by name, what a test finds and its area, every word", () => {
    const c = checkChoices(protocol("ortho_knee"));
    expect(searchOptions(c.options, "")).toEqual([]);
    expect(searchOptions(c.options, "  ")).toEqual([]);
    expect(searchOptions(c.options, "CHIN").map((o) => o.id)).toContain("chin_tuck_hold");
    expect(searchOptions(c.options, "neck").every((o) => o.menu === "neck" || /neck/i.test(o.title + o.finds))).toBe(true);
    expect(searchOptions(c.options, "neck").length).toBeGreaterThan(0);
    expect(searchOptions(c.options, "zzzz")).toEqual([]);
  });
});

describe("primaryMenu", () => {
  it("reads the intake's own option wording", () => {
    for (const option of NEURO_SUBTYPE_OPTIONS) {
      const menu = primaryMenu("neuro", { neuro_subtype: option });
      if (option.startsWith("Other") || option === "Parkinson's disease") continue;
      expect(menu, option).not.toBeNull();
    }
    expect(primaryMenu("cardiopulmonary", { cardio_condition: CARDIO_CONDITION_COPD })).toBe("lungs");
    expect(primaryMenu("cardiopulmonary", { cardio_condition: CARDIO_CONDITION_OTHER_LUNG })).toBe("lungs");
    expect(primaryMenu("cardiopulmonary", {})).toBe("heart");
    expect(primaryMenu("ortho_general", {})).toBeNull();
    for (const p of SESSION_PROTOCOLS) expect(menusForProtocol(p.key).length, p.key).toBeGreaterThan(0);
  });

  it("parses a stored list", () => {
    expect(parseChosenTests(["a", 2, "b"])).toEqual(["a", "b"]);
    expect(parseChosenTests(null)).toBeNull();
  });
});
