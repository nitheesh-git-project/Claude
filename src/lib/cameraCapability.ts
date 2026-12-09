// What the camera can do for each test and each home exercise, on a video
// session: the owner's question "can the whole library be done on camera,
// end to end?" answered in code, so a new test or exercise cannot join the
// library without an answer (cameraCapability.test.ts), and the report in
// docs/audit/camera-library.md is printed from here rather than kept by hand.
//
// Five answers, from most to least the camera's own work:
//   - measured: the patient's camera tracks the body and works the number
//     out on their device; the physiotherapist sees it and saves it
//     (poseMeasure.ts). Joint angles, and the forward bend's distance.
//   - watched: the physiotherapist watches on the video and records what
//     they saw -- a count, a time, a sign, a level. The camera has to show
//     the right part of the body (`view`), nothing more.
//   - said: the patient answers a question (a 0-10 score, a questionnaire).
//   - device: a reading from the patient's own monitor, read out on the call.
//   - hands_on: needs a hand on the patient. On video only a helper beside
//     them can do it, so a step that is hands-on needs one.
//
// CLINICAL CONTENT: which test the camera can measure, and how each exercise
// is framed, is to be verified by a senior physiotherapist.

import { CHECK_TESTS } from "@/lib/checkLibrary";
import { EXERCISE_LIBRARY, EXERCISE_PICTURES, type ExercisePicture } from "@/lib/exerciseLibrary";
import { JOINT_MOVEMENTS } from "@/lib/outcomeMeasures";
import { cameraCanMeasure, cameraViewFor, splitVariant, type CameraView } from "@/lib/poseMeasure";
import { SESSION_PROTOCOLS, type ProtocolStep } from "@/lib/sessionProtocols";

export type CameraUse = "measured" | "watched" | "said" | "device" | "hands_on";

export const CAMERA_USE_LABEL: Record<CameraUse, string> = {
  measured: "Measured by the camera",
  watched: "Watched on the video",
  said: "The patient says",
  device: "Read off a home monitor",
  hands_on: "Needs a hand on the patient",
};

export type StepCamera = {
  use: CameraUse;
  /** For "measured": the movements (or "fingertip_to_floor") the camera works out. */
  measured: readonly string[];
  /** For an angle step: the movements it records that the camera cannot see. */
  notMeasured: readonly string[];
  /** Where the camera goes for the patient. */
  view: CameraView | "close" | null;
};

/** Steps whose test needs another person's hand: a light touch on the toes,
 *  a push against the helper's hand. Keyed by the library test (or protocol
 *  step) id. The wrist lift and the arm nerve check are done by the patient
 *  on their own (their other hand presses), so they are watched. */
const HANDS_ON_STEPS = new Set(["light_touch", "push_pull"]);

const WATCHED_TOOLS = new Set<ProtocolStep["tool"]>([
  "counter_30s",
  "counter_60s",
  "timed_trials",
  "balance_holds",
  "six_minute_walk",
  "distance",
  "response",
  "sign",
  "level",
  "hold_timer",
  "count",
  "task_timer",
  "milestone_check",
  "neuro_exam",
  "peds_exam",
  "teach_exercises",
]);

const SAID_TOOLS = new Set<ProtocolStep["tool"]>(["scale_0_10", "score_sheet", "red_flags", "summary"]);

/** The joint movements an angle step records (its variants, or every movement when it names none). */
function angleMovements(step: ProtocolStep): string[] {
  const out = new Set<string>();
  for (const m of step.measures) {
    if (m.measureKey !== "joint_range") continue;
    if (!m.variants) for (const j of JOINT_MOVEMENTS) out.add(j.key);
    else for (const v of m.variants) out.add(splitVariant(v).movement);
  }
  return [...out];
}

function viewFromSetup(step: ProtocolStep): StepCamera["view"] {
  const ids = step.setup.map((s) => s.id);
  if (ids.includes("in_view_side")) return "side";
  if (ids.includes("in_view_front")) return "front";
  if (ids.includes("hand_in_view")) return "close";
  if (ids.includes("head_in_view") || ids.includes("arm_in_view")) return "front";
  return null;
}

/** What the camera does for one step of a guided check. */
export function stepCamera(step: ProtocolStep, testKey: string = step.id): StepCamera {
  const none = { measured: [] as string[], notMeasured: [] as string[] };
  if (step.measures.some((m) => m.measureKey === "fingertip_to_floor")) {
    return { use: "measured", measured: ["fingertip_to_floor"], notMeasured: [], view: "side" };
  }
  if (step.tool === "angle") {
    const all = angleMovements(step);
    const measured = all.filter((m) => cameraCanMeasure(m));
    const notMeasured = all.filter((m) => !cameraCanMeasure(m));
    if (measured.length > 0) return { use: "measured", measured, notMeasured, view: cameraViewFor(measured[0]) };
    return { use: "watched", measured: [], notMeasured, view: viewFromSetup(step) };
  }
  if (HANDS_ON_STEPS.has(testKey)) return { use: "hands_on", ...none, view: viewFromSetup(step) };
  if (step.tool === "vitals") return { use: "device", ...none, view: null };
  if (SAID_TOOLS.has(step.tool)) return { use: "said", ...none, view: null };
  if (WATCHED_TOOLS.has(step.tool)) return { use: "watched", ...none, view: viewFromSetup(step) };
  return { use: "watched", ...none, view: viewFromSetup(step) };
}

/** Every test in the library and every step of the built-in checks, with its answer. */
export function cameraAudit(): { source: "library" | "protocol"; key: string; title: string; camera: StepCamera; needsHelper: boolean }[] {
  const rows: ReturnType<typeof cameraAudit> = [];
  for (const t of CHECK_TESTS) {
    rows.push({ source: "library", key: t.key, title: t.step.title, camera: stepCamera(t.step, t.key), needsHelper: t.step.needsHelper });
  }
  for (const p of SESSION_PROTOCOLS) {
    for (const s of p.steps) {
      rows.push({ source: "protocol", key: `${p.key}.${s.id}`, title: s.title, camera: stepCamera(s), needsHelper: s.needsHelper });
    }
  }
  return rows;
}

// --- Home exercises --------------------------------------------------------------------

/** How the camera must see the patient to watch an exercise. */
export type ExerciseFraming = {
  view: CameraView | "close";
  /** What must be in the picture. */
  frame: "whole_body" | "upper_body" | "legs" | "hands" | "feet";
  /** Lying or sitting on the floor: the camera goes low, near the floor. */
  low?: boolean;
};

const F = (view: ExerciseFraming["view"], frame: ExerciseFraming["frame"], low?: boolean): ExerciseFraming => (low ? { view, frame, low } : { view, frame });

/** Every exercise picture, as the camera framing that shows it. One entry per
 *  picture: the test fails on a picture with none. */
export const EXERCISE_FRAMING: Record<ExercisePicture, ExerciseFraming> = {
  thigh_tighten: F("side", "legs", true),
  leg_lift_lying: F("side", "whole_body", true),
  heel_slide: F("side", "whole_body", true),
  sit_to_stand: F("side", "whole_body"),
  sit_to_stand_hands: F("side", "whole_body"),
  bridge: F("side", "whole_body", true),
  knee_to_chest: F("side", "whole_body", true),
  back_flatten: F("side", "whole_body", true),
  arm_pendulum: F("side", "upper_body"),
  shoulder_squeeze: F("side", "upper_body"),
  wall_slide: F("side", "upper_body"),
  heel_raise: F("side", "whole_body"),
  toe_raise: F("side", "whole_body"),
  knee_straighten_seated: F("side", "legs"),
  walking: F("side", "whole_body"),
  seated_reach: F("side", "whole_body"),
  weight_shift: F("front", "whole_body"),
  arm_raise: F("front", "upper_body"),
  ankle_pumps: F("side", "feet"),
  seated_march: F("side", "whole_body"),
  side_steps: F("front", "whole_body"),
  big_steps: F("side", "whole_body"),
  wide_turn: F("front", "whole_body"),
  seated_turn: F("front", "upper_body"),
  heel_to_toe_stand: F("front", "whole_body"),
  heel_to_toe_walk: F("front", "whole_body"),
  one_leg_stand: F("front", "whole_body"),
  breathing: F("front", "upper_body"),
  shoulder_rolls: F("side", "upper_body"),
  crawl: F("side", "whole_body", true),
  kick_ball: F("side", "whole_body"),
  tummy_time: F("side", "whole_body", true),
  cushion_stand: F("front", "whole_body"),
  frog_jump: F("side", "whole_body"),
  squat_pick_up: F("side", "whole_body"),
  step_over: F("side", "whole_body"),
  cat_camel: F("side", "whole_body", true),
  press_up_tummy: F("side", "whole_body", true),
  knees_side: F("front", "whole_body", true),
  childs_pose: F("side", "whole_body", true),
  hip_front_stretch: F("side", "whole_body", true),
  bird_dog: F("side", "whole_body", true),
  dead_bug: F("side", "whole_body", true),
  side_plank_knees: F("front", "whole_body", true),
  slump_glide: F("side", "whole_body"),
  chin_tuck: F("side", "upper_body"),
  neck_turn: F("front", "upper_body"),
  ear_to_shoulder: F("front", "upper_body"),
  neck_press: F("side", "upper_body"),
  doorway_stretch: F("side", "upper_body"),
  arm_nerve_glide: F("front", "upper_body"),
  open_book: F("front", "whole_body", true),
  thread_needle: F("side", "whole_body", true),
  back_arch_chair: F("side", "upper_body"),
  wall_angel: F("front", "upper_body"),
  stick_raise: F("side", "whole_body", true),
  across_body: F("front", "upper_body"),
  towel_back: F("side", "upper_body"),
  side_lying_rotation: F("front", "whole_body", true),
  wall_press: F("side", "upper_body"),
  wall_push_up: F("side", "whole_body"),
  band_row: F("side", "upper_body"),
  wrist_stretch: F("close", "hands"),
  wrist_lift: F("close", "hands"),
  hand_work: F("close", "hands"),
  clamshell: F("front", "whole_body", true),
  side_lying_leg_lift: F("front", "whole_body", true),
  standing_leg_side: F("front", "whole_body"),
  standing_leg_back: F("side", "whole_body"),
  figure_four: F("side", "whole_body", true),
  mini_squat: F("side", "whole_body"),
  step_up: F("side", "whole_body"),
  wall_sit: F("side", "whole_body"),
  hamstring_curl: F("side", "whole_body"),
  hamstring_stretch: F("side", "whole_body"),
  thigh_stretch: F("side", "whole_body"),
  split_squat: F("side", "whole_body"),
  towel_scrunch: F("close", "feet"),
  calf_stretch_wall: F("side", "whole_body"),
  heel_drop_step: F("side", "legs"),
  band_ankle: F("close", "feet"),
  table_lean: F("side", "whole_body"),
  mirror: F("front", "upper_body"),
  pressure_lift: F("front", "whole_body"),
  band_pull_down: F("front", "upper_body"),
  board_transfer: F("front", "whole_body"),
  wheelchair: F("side", "whole_body"),
  foot_check: F("close", "feet"),
  floor_rise: F("side", "whole_body", true),
  walk_back: F("side", "whole_body"),
  baby_head_turn: F("front", "upper_body", true),
  baby_side_lying: F("side", "whole_body", true),
  bear_walk: F("side", "whole_body", true),
};

export const FRAMING_WORDS: Record<ExerciseFraming["frame"], string> = {
  whole_body: "whole body",
  upper_body: "head, shoulders and arms",
  legs: "both legs",
  hands: "hand and forearm",
  feet: "feet",
};

/** The patient-facing line for setting up the camera for an exercise. */
export function exerciseCameraLine(picture: ExercisePicture): string {
  const f = EXERCISE_FRAMING[picture];
  const where = f.view === "close" ? "Hold the camera close" : f.view === "side" ? "Put the camera at your side" : "Put the camera in front of you";
  return `${where}${f.low ? ", low down near the floor," : ""} with your ${FRAMING_WORDS[f.frame]} in view.`;
}

/** Every exercise, with how the camera watches it. */
export function exerciseCameraAudit(): { key: string; name: string; framing: ExerciseFraming; needsHelper: boolean }[] {
  return EXERCISE_LIBRARY.map((e) => ({ key: e.key, name: e.name, framing: EXERCISE_FRAMING[e.picture], needsHelper: e.needsHelper }));
}

/** The pictures the framing table knows, to keep it in step with the library's list. */
export const FRAMED_PICTURES = Object.keys(EXERCISE_FRAMING) as ExercisePicture[];
export const ALL_PICTURES = EXERCISE_PICTURES;
