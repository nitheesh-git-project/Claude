import { EXERCISE_PICTURES, type ExercisePicture } from "@/lib/exerciseLibrary";
import { EXERCISE_PICTURE_LABELS } from "@/lib/exercisePictureLabels";
import type { LiveDisplayText, LiveDisplayView, LivePhase } from "@/lib/assessmentRun";
import type { PatientPicture } from "@/lib/sessionProtocols";

// Which picture the patient sees on each step of a guided check. The step's
// `patientPicture` says only the position (sitting, lying), which is what the
// tests are ordered by; the picture shows that step's own movement, looked up
// here by the step's title. The server sends nothing new for it: the title is
// already one of its own whitelisted strings, and an unknown one falls back to
// the position. A step with two parts has two pictures, in the order it is done.

/** The pictures only a check uses, and what each shows, in words for a screen reader. The rest are the exercises' own. */
export const CHECK_PICTURE_LABELS = {
  standing: "Standing tall with the arms relaxed",
  talking: "Two people sitting and talking",
  resting: "Sitting back on a chair, hands on the lap, resting",
  breathe_rest: "Sitting back on a chair, one hand on the tummy, breathing calmly",
  walk_helper: "Walking with a helper close beside, a hand at the back",
  walk_to_mark: "Walking forward to a mark on the floor",
  walk_turn_back: "Walking to a mark, turning round and coming back to the chair",
  balance_helper: "Standing with the feet together, a helper beside",
  arm_lift: "Standing, lifting one straight arm forward and up",
  arm_side_lift: "Standing, lifting one straight arm out to the side and up",
  arm_front_hold: "Standing, one arm held straight out in front, thumb up",
  arms_up_back: "Standing with the back to us, lifting both arms up",
  hand_behind_head: "Standing, one hand behind the head",
  hand_behind_back: "Standing, one hand behind the back, reaching up",
  hand_lift_off: "Standing, lifting the back of the hand away from the lower back",
  wall_arms: "Standing with the back to a wall, lifting both arms up and back to it",
  wall_reach: "Standing beside a wall, reaching one arm forward with the feet still",
  forward_bend: "Standing, bending forward with the arms hanging down",
  back_bend: "Standing with the hands on the hips, bending backwards",
  side_bend: "Standing, bending to one side",
  heel_walk: "Walking on the heels with the toes up",
  toe_walk: "Walking on the toes with the heels up",
  one_leg_front: "Standing on one leg, the other foot lifted",
  chin_tuck_lift: "Lying on the back, chin tucked, lifting the head a little",
  slump_sit: "Sitting slumped with the chin down, straightening one knee",
  neck_nod: "Sitting tall, nodding the head down",
  arm_nerve_check: "Sitting, one arm out to the side with the wrist back, head tilted away",
  shrug: "Sitting tall, lifting both shoulders towards the ears",
  arm_raise_push: "Sitting, lifting one arm out to the side against a hand",
  push_hand: "Sitting, pushing forward against a hand",
  elbow_bend: "Sitting, bending one elbow",
  wrist_up_down: "Forearm on a table, bending the hand up and down at the wrist",
  palm_up_down: "Forearm on a table, turning the palm up and down",
  fist_and_thumb: "Making a fist, then touching the thumb to a fingertip",
  thumb_taps: "Touching the thumb to each fingertip in turn",
  finger_taps: "Tapping the first finger and thumb together",
  wrist_bend_hold: "The backs of both hands pressed together, fingers pointing down",
  towel_squeeze: "A hand squeezing a rolled towel",
  wrist_lift_push: "Forearm on a table, lifting the hand against a push",
  objects_bowl: "Sitting at a table, moving small things into a bowl",
  ankle_seated: "Sitting, pulling one foot up and pointing it down",
  ankles_camera: "Sitting with both feet forward, showing the ankles",
  toe_touch: "Sitting with eyes shut while a toe is touched lightly",
  seated_reach_side: "Sitting tall, reaching one arm out to the side",
  arm_drift: "Sitting with both arms straight out, palms up, eyes shut",
  finger_nose: "Sitting, touching the nose with one finger",
  heel_shin: "Sitting, sliding one heel down the other shin",
  step_tap: "Standing, tapping one foot on a step",
  step_down: "Stepping down from a stair, holding the rail",
  stairs: "Walking up the stairs, holding the rail",
  knee_to_wall: "Facing a wall, bending the front knee to touch it, heel down",
  heel_raise_one: "Standing on one leg at a counter, rising onto the toes",
  hop: "Standing on one leg at a counter, hopping gently",
  bed_to_chair: "Moving from the bed to a chair",
  monitor: "Sitting, holding a small monitor up to the camera",
  cough: "Sitting, coughing into a fist",
  feet_together: "Standing with the feet together, eyes open",
  feet_together_shut: "Standing with the feet together, eyes shut",
  turn_spot: "Standing, turning all the way round on the spot",
  march: "Marching on the spot, knees high",
  child_stand: "A child standing, an adult kneeling close by",
  child_steps: "A child walking towards an adult's open arms",
  child_walk: "A child walking",
  child_heel_walk: "A child walking on the heels",
  child_stairs: "A child walking up the stairs, holding the rail",
  hop_child: "A child hopping on one leg",
  catch_ball: "A child reaching out to catch a ball",
  baby_roll: "A baby on the back, rolling over towards a toy",
} as const satisfies Record<string, string>;

export type CheckPicture = keyof typeof CHECK_PICTURE_LABELS;
export type PersonPictureKey = ExercisePicture | CheckPicture;
type Pictures = readonly [PersonPictureKey] | readonly [PersonPictureKey, PersonPictureKey];

export const PERSON_PICTURES: readonly PersonPictureKey[] = [...EXERCISE_PICTURES, ...(Object.keys(CHECK_PICTURE_LABELS) as CheckPicture[])];

export function personPictureLabel(key: PersonPictureKey): string {
  return { ...EXERCISE_PICTURE_LABELS, ...CHECK_PICTURE_LABELS }[key];
}

/** By the step's title (sessionProtocols.ts, checkLibrary.ts). */
export const STEP_PICTURES: Readonly<Record<string, Pictures>> = {
  "Safety check": ["talking"],
  "Everyday tasks": ["talking"],
  "Summary and next steps": ["talking"],
  "Home exercises": ["talking"],
  "Getting about": ["talking"],
  "All done": ["talking"],
  // Knee, hip, ankle
  "Knee bend": ["heel_slide"],
  "Straightening the knee": ["thigh_tighten"],
  "Sit to stand for 30 seconds": ["sit_to_stand"],
  "Sit to stand for one minute": ["sit_to_stand"],
  "Five stands from a chair": ["sit_to_stand"],
  "Walking speed": ["walking"],
  "How far the hip moves": ["knee_to_chest"],
  "How far the ankle moves": ["ankle_seated"],
  "How far it moves": ["standing"],
  "Step up onto a stair": ["step_up"],
  "Figure-4 lying": ["figure_four"],
  "Step down from a stair": ["step_down"],
  "Mini squat": ["mini_squat"],
  "Leg lift, knee straight": ["leg_lift_lying"],
  "Knee to wall": ["knee_to_wall"],
  "Heel raises on one leg": ["heel_raise_one"],
  "First steps in the morning": ["walking"],
  "Hop on the spot": ["hop"],
  // Neck and back
  "Turning the neck": ["neck_turn"],
  "Nodding and ear to shoulder": ["neck_nod", "ear_to_shoulder"],
  "Chin tuck hold": ["chin_tuck_lift"],
  "Arm nerve check": ["arm_nerve_check"],
  "Shrug and arm raise": ["shrug", "arm_raise_push"],
  "Seated turn": ["seated_turn"],
  "Arms overhead at a wall": ["wall_arms"],
  "Deep breath in": ["breathe_rest"],
  "Arch back over a chair": ["back_arch_chair"],
  "Forward bend": ["forward_bend"],
  "Back and side bends": ["back_bend", "side_bend"],
  "Repeated bends": ["forward_bend", "back_bend"],
  "Straight leg raise": ["leg_lift_lying"],
  "Slump sit": ["slump_sit"],
  "Heel walk and toe walk": ["heel_walk", "toe_walk"],
  "Bridge hold": ["bridge"],
  "Bird dog hold": ["bird_dog"],
  "One leg stand": ["one_leg_front"],
  "Pelvis on one leg": ["one_leg_front"],
  // Arm and hand
  "How far the arm moves": ["arm_lift"],
  "Hand behind head and back": ["hand_behind_head", "hand_behind_back"],
  "Painful part of the lift": ["arm_side_lift"],
  "Wall slide height": ["wall_slide"],
  "Arm hold at shoulder height": ["arm_front_hold"],
  "Shoulder blades from behind": ["arms_up_back"],
  "Lift the hand off the back": ["hand_lift_off"],
  "Elbow bend and straighten": ["elbow_bend"],
  "Wrist up and down": ["wrist_up_down"],
  "Palm up, palm down": ["palm_up_down"],
  "Fist and thumb to fingertips": ["fist_and_thumb"],
  "Squeeze a rolled towel": ["towel_squeeze"],
  "Wrist bend held for a minute": ["wrist_bend_hold"],
  "Wrist lift against a hand": ["wrist_lift_push"],
  // Nerves, balance and walking
  "Walking and balance": ["walk_helper"],
  "Stand, walk and sit": ["sit_to_stand_hands", "walk_turn_back"],
  "Counting walk: stand, walk, sit": ["sit_to_stand_hands", "walk_turn_back"],
  "Balance positions": ["balance_helper"],
  "Move 10 small objects": ["objects_bowl"],
  "Sitting reach": ["seated_reach", "seated_reach_side"],
  "Arms out, eyes shut": ["arm_drift"],
  "Finger to nose, heel to shin": ["finger_nose", "heel_shin"],
  "Step taps for 15 seconds": ["step_tap"],
  "Bed to chair move": ["bed_to_chair"],
  "Lift off the seat": ["pressure_lift"],
  "Push the wheelchair 10 metres": ["wheelchair"],
  "Push and pull against a hand": ["push_hand"],
  "Deep breath and a strong cough": ["cough"],
  "Red marks on the skin": ["talking"],
  "25-foot walk, timed": ["walk_to_mark"],
  "Two-minute walk": ["walking"],
  "Thumb to each fingertip": ["thumb_taps"],
  "Feet together, eyes shut": ["feet_together", "feet_together_shut"],
  "Light touch on the toes": ["toe_touch"],
  "Turn on the spot": ["turn_spot"],
  "Finger taps for 10 seconds": ["finger_taps"],
  "Big steps along floor lines": ["big_steps"],
  "Reach forward along a wall": ["wall_reach"],
  "Floor and back up": ["floor_rise"],
  "Two-minute step": ["march"],
  "Talk while marching": ["march"],
  // Heart and lungs
  "Resting check": ["monitor"],
  "After the test": ["monitor"],
  "Swelling at the ankles": ["ankles_camera"],
  "Breastbone clicks or hurts": ["talking"],
  "Watch the breathing": ["breathe_rest"],
  "Cough and phlegm": ["talking"],
  // Children
  "Movement and play": ["crawl", "child_stand"],
  "Standing on their own": ["child_stand"],
  "Steps on their own": ["child_steps"],
  "Head turn and head lift": ["baby_head_turn", "tummy_time"],
  "Rolling both ways": ["baby_roll"],
  "Squat and stand up": ["squat_pick_up"],
  "Stairs up and down": ["stairs"],
  "Hop on one leg": ["hop_child"],
  "Heels down, then heel walk": ["child_walk", "child_heel_walk"],
  "Throw and catch a ball": ["catch_ball"],
};

const POSITION_FALLBACK: Partial<Record<PatientPicture, PersonPictureKey>> = {
  sitting: "breathe_rest",
  standing: "standing",
  lying: "back_flatten",
  chair_stand: "sit_to_stand",
  walking: "walking",
  balance: "balance_helper",
  talking: "talking",
};

export type ShownPicture = {
  /** The numbers to choose from, on a step that asks for one. */
  scale: "scale_0_10" | "scale_0_4" | null;
  pictures: readonly PersonPictureKey[];
  /** The picture shows the movement, so it plays; resting and waiting are still. */
  moves: boolean;
};

/** Pictures that need the whole width of a tile. Beside another, the rest are cropped square so the person is larger. */
export const WIDE_PICTURES: ReadonlySet<PersonPictureKey> = new Set(["sit_to_stand_hands", "walk_turn_back", "crawl", "child_stand", "baby_head_turn", "tummy_time"]);

/** Positions that are held: the picture is still, so there is nothing to pause. */
export const HELD_PICTURES: ReadonlySet<PersonPictureKey> = new Set([
  "standing",
  "resting",
  "arm_drift",
  "arm_front_hold",
  "balance_helper",
  "child_stand",
  "feet_together",
  "feet_together_shut",
  "heel_to_toe_stand",
  "wall_press",
  "wide_turn",
]);

/** What to draw for a step at this moment of it. */
export function shownPicture(text: Pick<LiveDisplayText, "title" | "picture">, phase?: LivePhase): ShownPicture {
  if (phase === "done" || phase === "rest") return { scale: null, pictures: [text.title === "All done" ? "talking" : "resting"], moves: false };
  if (phase === "paused") return { scale: null, pictures: ["talking"], moves: false };
  const scale = text.picture === "scale_0_10" || text.picture === "scale_0_4" ? text.picture : null;
  const own = STEP_PICTURES[text.title];
  // Everyday tasks is a scale on some checks and a talk on others: the numbers are the picture there.
  if (scale) return { scale, pictures: own && own[0] !== "talking" ? own : [], moves: true };
  const pictures = own ?? [POSITION_FALLBACK[text.picture] ?? "talking"];
  return { scale: null, pictures, moves: pictures[0] !== "talking" };
}

/** Whether the patient's screen has a moving picture now, so there is something to pause. */
export function pictureMoves(view: Pick<LiveDisplayView, "text" | "phase">): boolean {
  if (view.text.exercise) return view.phase !== "done" && !HELD_PICTURES.has(view.text.exercise.picture as PersonPictureKey);
  const { pictures, moves } = shownPicture(view.text, view.phase);
  return moves && pictures.some((key) => !HELD_PICTURES.has(key));
}
