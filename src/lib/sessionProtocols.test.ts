import { describe, expect, it } from "vitest";
import { parseConditionSpecialty } from "./conditionSpecialty";
import { requiredSessionExam } from "./sessionCompletion";
import { outcomeMeasure, PROFILE_KINDS } from "./outcomeMeasures";
import {
  CLINICAL_REVIEW_MARK,
  SESSION_PROTOCOLS,
  SESSION_PROTOCOLS_VERSION,
  safetyScript,
  containsClinicWord,
  defaultProtocolFor,
  protocolChoicesFor,
  protocolFallbackRegion,
  protocolForPatient,
  needsPreExerciseCheck,
  protocolProblems,
  protocolStep,
  protocolsForProfileKind,
  sentenceCount,
  sessionProtocol,
  stepRecordsMeasure,
  requiredSetupItems,
  setupTips,
  tickableSetupItems,
  type SessionProtocol,
} from "./sessionProtocols";

const knee = sessionProtocol("ortho_knee")!;

describe("session protocols", () => {
  it("load with no problems, one or more per profile kind", () => {
    expect(protocolProblems(SESSION_PROTOCOLS)).toEqual([]);
    for (const kind of PROFILE_KINDS) expect(protocolsForProfileKind(kind).length).toBeGreaterThan(0);
  });

  it("the knee protocol is the knee's, and follows the approved cockpit", () => {
    expect(defaultProtocolFor("ortho", { intakeAreas: [{ region: "knee", pain: 6 }] })?.key).toBe("ortho_knee");
    expect(knee.steps.map((s) => s.short)).toEqual([
      "Safety",
      "Pain",
      "Everyday",
      "Knee bend",
      "Straightening",
      "Sit to stand",
      "Walking",
      "Summary",
      "Home exercises",
    ]);
    expect(protocolStep(knee, "pain")?.layer).toBe("pain_map");
    expect(protocolStep(knee, "chair_stand")?.needsHelper).toBe(true);
    expect(protocolStep(knee, "chair_stand")?.clock).toEqual({ kind: "countdown", seconds: 30 });
  });

  it("every step is marked for senior review and every protocol starts with red flags, then the summary, then Home exercises", () => {
    for (const p of SESSION_PROTOCOLS) {
      expect(p.review).toBe(CLINICAL_REVIEW_MARK);
      expect(p.steps[0].tool).toBe("red_flags");
      expect(p.steps[0].skippable).toBe(false);
      expect(p.steps[p.steps.length - 2].tool).toBe("summary");
      expect(p.steps[p.steps.length - 1].tool).toBe("teach_exercises");
      for (const s of p.steps) {
        expect(s.review).toBe(CLINICAL_REVIEW_MARK);
        expect(sentenceCount(s.script)).toBeLessThanOrEqual(2);
        expect(containsClinicWord(s.title)).toBeNull();
        expect(containsClinicWord(s.patientLine)).toBeNull();
      }
    }
  });

  it("never records an in-person-only or licensed measure, and flags every helper measure", () => {
    for (const p of SESSION_PROTOCOLS) {
      for (const s of p.steps) {
        for (const sm of s.measures) {
          const m = outcomeMeasure(sm.measureKey)!;
          expect(m.videoUse).not.toBe("no");
          expect(m.enabledByDefault).toBe(true);
          if (m.videoUse === "with_helper") expect(s.needsHelper).toBe(true);
        }
      }
    }
    // The six-minute walk is in person only: the heart and lung protocol uses
    // the one-minute sit-to-stand instead (the handbook's video stand-in).
    const cardio = defaultProtocolFor("cardiopulmonary")!;
    expect(cardio.steps.some((s) => s.measures.some((m) => m.measureKey === "six_minute_walk"))).toBe(false);
    expect(cardio.steps.some((s) => s.measures.some((m) => m.measureKey === "one_minute_sit_to_stand"))).toBe(true);
  });

  it("refuses a protocol that breaks the rules", () => {
    const bad: SessionProtocol = {
      ...knee,
      key: "bad",
      steps: [
        { ...knee.steps[1], id: "pain" },
        {
          ...knee.steps[5],
          needsHelper: false,
          exertion: false,
          setup: [{ id: "x", label: "x" }],
          measures: [{ measureKey: "six_minute_walk" }, { measureKey: "nope" }, { measureKey: "joint_range", variants: ["elbow_wiggle"] }],
          script: "One. Two. Three.",
          patientLine: "Your triage case is ready.",
        },
        knee.steps[7],
      ],
    };
    const problems = protocolProblems([bad]).join("\n");
    expect(problems).toMatch(/first step must be the red-flag check/);
    expect(problems).toMatch(/unknown measure "nope"/);
    expect(problems).toMatch(/six_minute_walk is done in person only/);
    expect(problems).toMatch(/no variant "elbow_wiggle"/);
    expect(problems).toMatch(/more than two sentences/);
    expect(problems).toMatch(/clinic word "triage"/);
    expect(problems).toMatch(/is exertion and the step must say so/);
  });

  it("refuses an exertion step before the heart and lung resting check", () => {
    const cardio = defaultProtocolFor("cardiopulmonary")!;
    const reordered: SessionProtocol = {
      ...cardio,
      key: "cardio_reordered",
      steps: [cardio.steps[0], protocolStep(cardio, "sit_to_stand")!, protocolStep(cardio, "resting_check")!, cardio.steps[cardio.steps.length - 1]],
    };
    expect(protocolProblems([reordered]).join("\n")).toMatch(/must come after the resting check/);
  });

  it("knows which measures and variants a step records", () => {
    const bend = protocolStep(knee, "knee_bend")!;
    expect(stepRecordsMeasure(bend, "joint_range", "knee_flexion_active")).toBe(true);
    expect(stepRecordsMeasure(bend, "joint_range", "knee_extension_active")).toBe(false);
    expect(stepRecordsMeasure(bend, "joint_range", null)).toBe(false);
    expect(stepRecordsMeasure(bend, "lefs", null)).toBe(false);
    expect(stepRecordsMeasure(protocolStep(knee, "function")!, "lefs", null)).toBe(true);
  });

  it("puts the pre-exercise check in front of heart and lung exertion only", () => {
    const cardio = defaultProtocolFor("cardiopulmonary")!;
    expect(needsPreExerciseCheck(cardio, protocolStep(cardio, "sit_to_stand")!)).toBe(true);
    expect(needsPreExerciseCheck(cardio, protocolStep(cardio, "breathless_now")!)).toBe(false);
    expect(needsPreExerciseCheck(knee, protocolStep(knee, "chair_stand")!)).toBe(false);
  });

  it("spots clinic words on word boundaries only", () => {
    expect(containsClinicWord("Showcase your knee")).toBeNull();
    expect(containsClinicWord("Your case notes")).toBe("case");
    expect(containsClinicWord("The patient stands")).toBe("patient");
  });
});

describe("version 3: one name per step and a safety script that counts (C3, E14)", () => {
  it("makes every tab label the start of its step's title", () => {
    for (const p of SESSION_PROTOCOLS) for (const st of p.steps) expect(st.title.toLowerCase().startsWith(st.short.toLowerCase())).toBe(true);
    expect(protocolProblems([{ ...knee, steps: knee.steps.map((st) => (st.id === "pain" ? { ...st, short: "Hurt" } : st)) }]).join()).toMatch(/not the start of the title/);
  });
  it("says how many safety questions it will ask, and keeps one test's set-up in that test's step", () => {
    for (const p of SESSION_PROTOCOLS) {
      const first = p.steps[0];
      expect(first.script).toBe(safetyScript(first.redFlags!.length, p.profileKind === "pediatrics" ? "your child" : "you"));
      expect(first.setup.map((i) => i.id)).not.toContain("sturdy_chair");
      expect(first.setup.map((i) => i.id)).not.toContain("camera_side_on");
      expect(p.version).toBe(SESSION_PROTOCOLS_VERSION);
    }
    expect(safetyScript(5)).toBe("I'll ask five quick safety questions. Just answer yes or no.");
    expect(protocolStep(sessionProtocol("cardiopulmonary")!, "resting_check")!.setup.map((i) => i.id)).toContain("devices_ready");
    expect(SESSION_PROTOCOLS_VERSION).toBe(5);
  });
});

describe("version 5: the orthopaedic check follows the area that hurts", () => {
  it("a neck is checked as a neck - never the knee's pain question or the leg questions", () => {
    const neck = defaultProtocolFor("ortho", { intakeAreas: [{ region: "neck", pain: 7 }] })!;
    expect(neck.key).toBe("ortho_neck");
    expect(protocolStep(neck, "pain")!.script).toContain("neck");
    const text = neck.steps.map((s) => `${s.title} ${s.script} ${s.patientLine}`).join(" ").toLowerCase();
    expect(text).not.toContain("knee");
    expect(neck.steps.flatMap((s) => s.measures.map((m) => m.measureKey))).not.toContain("lefs");
    expect(neck.steps.flatMap((s) => s.measures.map((m) => m.measureKey))).not.toContain("koos12");
  });

  it("picks by the latest exam, then the worst intake area, then the booking's words", () => {
    expect(protocolForPatient({ examRegion: "shoulder", intakeAreas: [{ region: "knee", pain: 9 }] })?.key).toBe("ortho_arm");
    expect(protocolForPatient({ intakeAreas: [{ region: "knee", pain: 2 }, { region: "lower_back", pain: 8 }] })?.key).toBe("ortho_back");
    expect(protocolForPatient({ concern: "Neck pain after a long drive" })?.key).toBe("ortho_neck");
    expect(protocolForPatient({ painLocation: "Right knee", concern: "Neck pain" })?.key).toBe("ortho_knee");
    expect(protocolForPatient({ concern: "Ankle sprain" })?.key).toBe("ortho_ankle");
    expect(protocolForPatient({ concern: "Feeling stiff" })).toBeNull();
    // The body-map question is optional: the main problem names the area too.
    expect(protocolForPatient({ mainProblem: "Right knee pain on stairs", concern: "Neck pain" })?.key).toBe("ortho_knee");
    expect(protocolForPatient({ mainProblem: "Cannot sleep", concern: "Neck pain" })?.key).toBe("ortho_neck");
    // The area named first, and "back" only where it is the body part.
    expect(protocolForPatient({ mainProblem: "Knee pain, sometimes the hip too" })?.key).toBe("ortho_knee");
    expect(protocolForPatient({ mainProblem: "Pain at the back of my knee" })?.key).toBe("ortho_knee");
    expect(protocolForPatient({ mainProblem: "The pain came back in my hip" })?.key).toBe("ortho_hip");
    expect(protocolForPatient({ mainProblem: "The trouble is back pain" })?.key).toBe("ortho_back");
    expect(protocolForPatient({ mainProblem: "Stiff lower back in the morning" })?.key).toBe("ortho_back");
    // Nothing to go on: the general joint check, never the knee's.
    expect(defaultProtocolFor("ortho")?.key).toBe("ortho_general");
  });

  it("offers the patient's own check first, the rest behind Change", () => {
    const choices = protocolChoicesFor("ortho", { concern: "hip pain" });
    expect(choices[0].key).toBe("ortho_hip");
    expect(new Set(choices.map((p) => p.key)).size).toBe(choices.length);
  });

  it("asks only what belongs to the area: the leg questions only for a leg, no step twice", () => {
    for (const p of SESSION_PROTOCOLS.filter((x) => x.profileKind === "ortho")) {
      const legs = p.regions?.some((r) => ["knee", "hip", "ankle_foot", "quads", "hamstrings", "calves"].includes(r)) ?? false;
      const asksLegs = p.steps.some((s) => s.measures.some((m) => m.measureKey === "lefs"));
      expect(asksLegs, p.key).toBe(legs);
      const ids = p.steps.map((s) => s.id);
      expect(new Set(ids).size, p.key).toBe(ids.length);
      const questions = p.steps[0].redFlags!.map((q) => q.question);
      expect(new Set(questions).size, p.key).toBe(questions.length);
    }
  });

  it("every Pain Map area a patient can mark has a protocol or falls to the general one", () => {
    for (const region of ["neck", "shoulder", "upper_back", "lower_back", "elbow", "wrist_hand", "hip", "knee", "ankle_foot", "chest"]) {
      const p = defaultProtocolFor("ortho", { examRegion: region })!;
      expect(p.profileKind).toBe("ortho");
      if (p.key !== "ortho_general") expect(protocolFallbackRegion(p)).not.toBeNull();
    }
  });
});

describe("version 4: only safety is ticked (D2), Home exercises after the summary (D3)", () => {
  it("keeps the room check, the helper and the chair as ticks, and makes the rest tips", () => {
    for (const p of SESSION_PROTOCOLS) {
      expect(requiredSetupItems(p.steps[0]).length, `${p.key} room check`).toBeGreaterThan(0);
      for (const s of p.steps) {
        for (const item of s.setup) if (item.helper) expect(item.tip, `${p.key}.${s.id}.${item.id}`).toBeUndefined();
        if (s.needsHelper) expect(requiredSetupItems(s).some((i) => i.helper)).toBe(true);
      }
    }
    const knee = sessionProtocol("ortho_knee")!;
    expect(requiredSetupItems(protocolStep(knee, "chair_stand")!).map((i) => i.id)).toEqual(expect.arrayContaining(["chair_against_wall"]));
    expect(requiredSetupItems(protocolStep(knee, "knee_bend")!)).toEqual([]);
    expect(setupTips(protocolStep(knee, "knee_bend")!).map((i) => i.id)).toEqual(["lying_on_back", "leg_in_view", "device_steady"]);
    expect(tickableSetupItems(protocolStep(knee, "knee_bend")!)).toEqual([]);
  });
  it("drops the two ceremony ticks", () => {
    for (const p of SESSION_PROTOCOLS) {
      for (const s of p.steps) {
        const ids = s.setup.map((i) => i.id);
        expect(ids).not.toContain("before_exercise");
        expect(ids).not.toContain("results_look_right");
      }
    }
  });
  it("puts Home exercises last, after the summary", () => {
    for (const p of SESSION_PROTOCOLS) expect(p.steps.at(-1)?.id).toBe("exercises");
  });
});

describe("the examination a session cannot be Done without", () => {
  // The owner's rule (requiredSessionExam). A check that leaves its step out
  // sends the physiotherapist back for it at the note, after the call.
  it("is a step of every protocol for that condition type", () => {
    for (const p of SESSION_PROTOCOLS) {
      const specialty = p.profileKind === "neuro_parkinsons" ? "neuro" : p.profileKind;
      const needed = requiredSessionExam(parseConditionSpecialty(specialty));
      if (needed) expect(p.steps.some((x) => x.layer === needed), p.key).toBe(true);
    }
  });
});
