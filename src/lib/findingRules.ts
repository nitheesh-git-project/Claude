// "Check, find, treat" (owner approved Dec 2026): what today's check found,
// turned into home exercises to look at first. A suggestion only -- the
// physiotherapist picks; nothing is added on their behalf. Dependency-free
// apart from the library, so it is tested without rendering.
//
// Each rule reads one recorded result (a measure, and its variant where the
// measure has them) and names up to three exercises with one plain reason.
// The thresholds are deliberately simple screening cut-offs, not diagnoses:
// they decide only what is shown first.

import { contraindicationsHit } from "@/lib/exercisePlan";
import { exerciseByKey, type ContraFlag } from "@/lib/exerciseLibrary";
import type { ProfileKind } from "@/lib/outcomeMeasures";
import type { SternalRule } from "@/lib/checkSettings";

export type FindingRule = {
  id: string;
  measureKey: string;
  /** The variant(s) the rule reads; absent for a measure without variants. */
  variants?: readonly string[];
  when: (value: number) => boolean;
  exercises: readonly string[];
  /** Why, as the therapist reads it under the card: short, no jargon. */
  reason: string;
};

const atLeast = (n: number) => (v: number) => v >= n;
const below = (n: number) => (v: number) => v < n;
const yes = (v: number) => v >= 1;

export const FINDING_RULES: readonly FindingRule[] = [
  // Back
  { id: "bend_back_eased", measureKey: "symptom_response", variants: ["repeated_bend_back"], when: (v) => v === 0, exercises: ["press_up_tummy"], reason: "Bending backwards eased it" },
  { id: "bend_forward_eased", measureKey: "symptom_response", variants: ["repeated_bend_forward"], when: (v) => v === 0, exercises: ["knee_to_chest", "childs_pose"], reason: "Bending forwards eased it" },
  { id: "slump_on", measureKey: "symptom_response", variants: ["slump"], when: atLeast(2), exercises: ["leg_nerve_glide"], reason: "The slump sit brought it on" },
  { id: "forward_bend_short", measureKey: "fingertip_to_floor", when: atLeast(25), exercises: ["hamstring_stretch", "cat_camel"], reason: "Forward bend stopped well short of the floor" },
  { id: "bridge_short", measureKey: "hold_time", variants: ["bridge"], when: below(30), exercises: ["bridge", "tummy_brace"], reason: "Bridge held under 30 seconds" },
  { id: "bird_dog_short", measureKey: "hold_time", variants: ["bird_dog"], when: below(20), exercises: ["bird_dog", "dead_bug"], reason: "Hands-and-knees hold under 20 seconds" },
  // Neck and upper back
  { id: "chin_tuck_short", measureKey: "hold_time", variants: ["chin_tuck"], when: below(20), exercises: ["chin_tuck", "neck_endurance_hold"], reason: "Chin tuck held under 20 seconds" },
  { id: "arm_nerve_on", measureKey: "symptom_response", variants: ["arm_nerve"], when: atLeast(2), exercises: ["arm_nerve_glide"], reason: "The arm nerve check brought it on" },
  { id: "overhead_short", measureKey: "overhead_wall_gap", when: atLeast(5), exercises: ["open_book", "wall_angel"], reason: "Arms did not reach the wall overhead" },
  // Shoulder
  { id: "painful_arc", measureKey: "painful_arc", when: yes, exercises: ["side_lying_turn_out", "wall_press_holds"], reason: "Lifting the arm hurt part of the way" },
  { id: "behind_back_short", measureKey: "hand_behind_back_level", when: (v) => v <= 2, exercises: ["towel_behind_back"], reason: "Hand reached only the waist behind the back" },
  { id: "behind_head_short", measureKey: "hand_behind_head_level", when: (v) => v <= 2, exercises: ["stick_arm_raise"], reason: "Hand did not reach behind the head" },
  { id: "blades_weak", measureKey: "side_sign", variants: ["shrug_raise_weak", "blade_lifts"], when: yes, exercises: ["band_row", "wall_push_up"], reason: "Shoulder blade looked weak" },
  // Elbow, wrist and hand
  { id: "grip_pain", measureKey: "pain_on_test", variants: ["grip_squeeze", "wrist_lift_resisted"], when: atLeast(3), exercises: ["wrist_lift_hold", "slow_wrist_lowering"], reason: "Gripping or lifting the wrist hurt" },
  { id: "wrist_hold_on", measureKey: "symptom_response", variants: ["wrist_bend_hold"], when: atLeast(2), exercises: ["wrist_nerve_glide"], reason: "Holding the wrist bent brought it on" },
  { id: "hand_tasks", measureKey: "side_sign", variants: ["hand_tasks_hard"], when: yes, exercises: ["towel_squeeze", "five_hand_shapes", "reach_grasp_place"], reason: "Hand tasks were hard" },
  // Hip and knee
  { id: "knee_in", measureKey: "side_sign", variants: ["step_down_knee_in", "step_up_poor_control"], when: yes, exercises: ["clamshell", "side_lying_leg_lift", "step_ups"], reason: "Knee drifted in on the step" },
  { id: "pelvis_drops", measureKey: "side_sign", variants: ["pelvis_drops"], when: yes, exercises: ["clamshell", "standing_leg_side"], reason: "Hip dropped standing on one leg" },
  { id: "knee_lag", measureKey: "side_sign", variants: ["knee_will_not_stay_straight"], when: yes, exercises: ["thigh_tighten", "straight_leg_lift"], reason: "Knee would not stay straight on the lift" },
  { id: "squat_pain", measureKey: "pain_on_test", variants: ["mini_squat"], when: atLeast(3), exercises: ["wall_sit", "thigh_tighten"], reason: "The small squat hurt" },
  { id: "figure_four_pain", measureKey: "pain_on_test", variants: ["figure_four"], when: atLeast(3), exercises: ["figure_four_stretch"], reason: "The figure-four position hurt" },
  // Ankle and foot
  { id: "ankle_bend_short", measureKey: "knee_to_wall", when: below(10), exercises: ["calf_stretch_wall", "bent_knee_calf_stretch"], reason: "Knee stayed under 10 cm from the wall" },
  { id: "heel_raises_low", measureKey: "single_leg_heel_raises", when: below(20), exercises: ["heel_raise", "slow_heel_lowering"], reason: "Fewer than 20 heel raises on one leg" },
  { id: "first_steps_pain", measureKey: "pain_on_test", variants: ["first_steps"], when: atLeast(3), exercises: ["roll_the_sole", "calf_stretch_wall"], reason: "The first steps hurt" },
  // Balance and walking
  { id: "one_leg_short", measureKey: "one_leg_stand", variants: ["eyes_open"], when: below(10), exercises: ["ankle_balance", "one_leg_stand", "step_every_direction"], reason: "Stood on one leg under 10 seconds" },
  { id: "sways_eyes_shut", measureKey: "sign_present", variants: ["sways_eyes_shut"], when: yes, exercises: ["heel_to_toe_stand", "slow_tai_chi"], reason: "Swayed with the eyes shut" },
  { id: "tug_slow", measureKey: "tug", when: atLeast(13.5), exercises: ["sit_to_stand", "step_every_direction", "heel_to_toe_walk"], reason: "Stand, walk and sit took 13.5 seconds or more" },
  { id: "chair_stands_low", measureKey: "chair_stand_30s", when: below(10), exercises: ["sit_to_stand", "knee_bends_counter"], reason: "Fewer than 10 chair stands in 30 seconds" },
  { id: "short_steps", measureKey: "sign_present", variants: ["steps_stay_short"], when: yes, exercises: ["big_steps", "walk_to_a_beat"], reason: "Steps stayed short" },
  { id: "counting_walk_slow", measureKey: "task_time", variants: ["tug_counting"], when: atLeast(15), exercises: ["walk_while_counting"], reason: "Walking while counting slowed them down" },
  { id: "floor_rise", measureKey: "sign_present", variants: ["floor_rise_failed"], when: yes, exercises: ["floor_rise_practice"], reason: "Could not get up from the floor" },
  // Stroke and spinal cord
  { id: "arm_drifts", measureKey: "side_sign", variants: ["arm_drifts"], when: yes, exercises: ["band_pull_downs", "lean_on_arm_table"], reason: "One arm drifted down" },
  { id: "transfer_help", measureKey: "transfer_help", when: yes, exercises: ["sit_to_stand_hands", "board_transfer"], reason: "Needed someone for bed to chair" },
  // Heart and lungs
  { id: "weak_cough", measureKey: "sign_present", variants: ["weak_cough"], when: yes, exercises: ["deep_breath_cough", "chest_clearing_huff"], reason: "The cough was weak" },
  { id: "phlegm", measureKey: "sign_present", variants: ["phlegm"], when: yes, exercises: ["chest_clearing_huff"], reason: "Phlegm on the chest" },
  { id: "breathing_strain", measureKey: "sign_present", variants: ["breathing_strain"], when: yes, exercises: ["breathless_positions", "pursed_lip_breathing"], reason: "Breathing looked hard work" },
  // Children
  { id: "head_turn", measureKey: "side_sign", variants: ["head_turn_limited"], when: yes, exercises: ["peds_turn_to_toy", "peds_neck_stretch_play"], reason: "Turned the head less to one side" },
  { id: "rolling", measureKey: "side_sign", variants: ["rolling_not_yet"], when: yes, exercises: ["peds_side_lying_play"], reason: "Not rolling to one side yet" },
  { id: "heels_up", measureKey: "sign_present", variants: ["heels_stay_up"], when: yes, exercises: ["peds_calf_stretch_game"], reason: "Heels stayed off the floor" },
  { id: "squat_not_yet", measureKey: "sign_present", variants: ["squat_not_yet"], when: yes, exercises: ["peds_squat_pick_up"], reason: "Not squatting to play yet" },
  { id: "stairs_not_yet", measureKey: "sign_present", variants: ["stairs_not_yet"], when: yes, exercises: ["peds_step_over"], reason: "Not managing stairs yet" },
];

/** At most this many cards under "From today's check". */
export const FROM_CHECK_MAX = 6;

export type CheckResult = { measureKey: string; variant: string | null; value: number };
export type CheckSuggestion = { exerciseKey: string; reason: string };

/**
 * Today's results, turned into exercises to look at first: in rule order,
 * each exercise once (its first reason), only those offered for this kind of
 * patient, not switched off by the clinic and not ruled out by the intake --
 * a ruled-out exercise is never suggested.
 */
export function suggestFromCheck(
  results: readonly CheckResult[],
  ctx: { kind: ProfileKind; exercisesOff?: ReadonlySet<string>; contraFlags?: ReadonlySet<ContraFlag>; sternalRule?: SternalRule }
): CheckSuggestion[] {
  const out: CheckSuggestion[] = [];
  const seen = new Set<string>();
  for (const rule of FINDING_RULES) {
    const fired = results.some(
      (r) =>
        r.measureKey === rule.measureKey &&
        (rule.variants ? r.variant !== null && rule.variants.includes(r.variant) : true) &&
        Number.isFinite(r.value) &&
        rule.when(r.value)
    );
    if (!fired) continue;
    for (const key of rule.exercises) {
      if (seen.has(key) || out.length >= FROM_CHECK_MAX) continue;
      const exercise = exerciseByKey(key);
      if (!exercise || !exercise.profileKinds.includes(ctx.kind)) continue;
      if (ctx.exercisesOff?.has(key)) continue;
      if (ctx.contraFlags && contraindicationsHit(exercise, ctx.contraFlags, ctx.sternalRule).length > 0) continue;
      seen.add(key);
      out.push({ exerciseKey: key, reason: rule.reason });
    }
  }
  return out;
}
