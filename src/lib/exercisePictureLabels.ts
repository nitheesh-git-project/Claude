import { EXERCISE_PICTURES, type ExercisePicture } from "@/lib/exerciseLibrary";

// What each home-exercise picture shows, in words, for a screen reader and
// for the pictures grid (phase 7d-2). Plain, patient-safe, one short phrase
// each. The drawings are src/components/exercises/ExercisePicture.tsx; this
// file is the pure half so a picture with no words, or a library picture with
// no drawing, is a failing test rather than a blank on somebody's screen.

export const EXERCISE_PICTURE_LABELS: Record<ExercisePicture, string> = {
  thigh_tighten: "Lying on the back with one leg straight, pressing the knee down",
  leg_lift_lying: "Lying on the back, lifting one straight leg",
  heel_slide: "Lying on the back, sliding one heel towards the bottom",
  sit_to_stand: "Standing up from a chair with arms crossed",
  sit_to_stand_hands: "Standing up from a chair, pushing up with the hands",
  bridge: "Lying on the back with knees bent, lifting the bottom",
  knee_to_chest: "Lying on the back, pulling one knee towards the chest",
  back_flatten: "Lying on the back with knees bent, pressing the lower back down",
  arm_pendulum: "Leaning forward on a table, letting one arm swing",
  shoulder_squeeze: "Standing tall, squeezing the shoulder blades together",
  wall_slide: "Standing facing a wall, sliding the arms up it",
  heel_raise: "Standing at a chair, rising onto the toes",
  toe_raise: "Standing at a chair, lifting the toes off the floor",
  knee_straighten_seated: "Sitting on a chair, straightening one knee",
  walking: "Walking forward at an easy pace",
  seated_reach: "Sitting on a chair, reaching one arm forward",
  weight_shift: "Standing, shifting weight from one side to the other",
  arm_raise: "Raising both arms up overhead",
  ankle_pumps: "Lying on the back, pointing the feet up and down",
  seated_march: "Sitting on a chair, lifting one knee at a time",
  side_steps: "Standing, stepping one foot out to the side",
  big_steps: "Walking with big, long steps and swinging arms",
  wide_turn: "Turning slowly in a wide circle",
  seated_turn: "Sitting tall, turning the upper body to one side",
  heel_to_toe_stand: "Standing with one foot directly in front of the other",
  heel_to_toe_walk: "Walking with each heel touching the toe of the other foot",
  one_leg_stand: "Standing on one leg, holding a support",
  breathing: "Sitting, breathing in and blowing out slowly through pursed lips",
  shoulder_rolls: "Standing, rolling the shoulders in circles",
  crawl: "A child crawling on hands and knees towards a tunnel",
  kick_ball: "A child kicking a ball",
  tummy_time: "A baby lying on the tummy, head up, reaching for a toy",
  cushion_stand: "A child standing on a cushion with arms out",
  frog_jump: "A child squatting and jumping forward like a frog",
  squat_pick_up: "A child squatting down to pick up a toy",
  step_over: "A child stepping over a toy on the floor",
  cat_camel: "On hands and knees, rounding the back up then letting it sag",
  press_up_tummy: "Lying on the tummy, pushing the chest up with the hips down",
  knees_side: "Lying on the back with knees bent, rolling them to one side",
  childs_pose: "Kneeling and sitting back towards the heels, arms reaching forward",
  hip_front_stretch: "Kneeling on one knee, shifting forward to stretch the front of the hip",
  bird_dog: "On hands and knees, reaching one arm forward and the other leg back",
  dead_bug: "Lying on the back, lowering one heel and the other arm",
  side_plank_knees: "Lying on one side on an elbow, lifting the hips off the floor",
  slump_glide: "Sitting on a chair edge, straightening one knee and looking up",
  chin_tuck: "Lying on the back with the head on a pillow, nodding the chin down",
  neck_turn: "Sitting tall, turning the head to look over one shoulder",
  ear_to_shoulder: "Sitting tall, tilting the head towards one shoulder",
  neck_press: "Sitting tall with a palm on the forehead, pressing gently into it",
  doorway_stretch: "Standing in a doorway, forearms on the frame, stepping forward",
  arm_nerve_glide: "Standing with one arm out to the side, tilting the head away",
  open_book: "Lying on one side, opening the top arm over to the other side",
  thread_needle: "On hands and knees, sliding one arm under the body",
  back_arch_chair: "Sitting in a chair, hands behind the head, arching back over it",
  wall_angel: "Standing with the back to a wall, sliding the arms up it",
  stick_raise: "Lying on the back, lifting a stick overhead with both hands",
  across_body: "Standing, holding one arm across the chest with the other hand",
  towel_back: "Standing, pulling a towel up behind the back",
  side_lying_rotation: "Lying on one side, turning the top hand up with the elbow bent",
  wall_press: "Standing side-on to a wall, pressing the back of the hand into it",
  wall_push_up: "Leaning on a wall with both hands, bending the elbows",
  band_row: "Standing, pulling a band back with the elbows close to the sides",
  wrist_stretch: "One arm straight out in front, the other hand bending the wrist",
  wrist_lift: "Sitting, forearm on a table, lifting the hand at the wrist",
  hand_work: "Sitting at a table, opening and closing the hand",
  clamshell: "Lying on one side with knees bent, lifting the top knee",
  side_lying_leg_lift: "Lying on one side, lifting the straight top leg",
  standing_leg_side: "Standing at a counter, lifting one leg out to the side",
  standing_leg_back: "Standing at a counter, taking one straight leg back",
  figure_four: "Lying on the back with one ankle crossed over the other knee",
  mini_squat: "Standing at a counter, bending the knees a little",
  step_up: "Stepping up onto a stair, holding the rail",
  wall_sit: "Leaning back on a wall with the knees bent",
  hamstring_curl: "Standing at a counter, bending one knee to lift the heel back",
  hamstring_stretch: "Sitting on a chair edge, one leg straight, leaning forward",
  thigh_stretch: "Standing at a counter, holding one ankle behind",
  split_squat: "Standing with one foot forward, bending both knees",
  towel_scrunch: "Sitting with a bare foot on a towel on the floor",
  calf_stretch_wall: "Leaning on a wall with one leg stretched back, heel down",
  heel_drop_step: "Standing on a step edge, lowering one heel below it",
  band_ankle: "Sitting with the leg out, turning the foot against a band",
  table_lean: "Sitting and leaning forward with the forearms on a table",
  mirror: "Sitting at a table with a mirror standing between the arms",
  pressure_lift: "Sitting in a chair, pushing on the armrests to lift the bottom",
  band_pull_down: "Sitting, pulling a band down from above the head",
  board_transfer: "Sitting on a board, sliding across from a chair to a bed",
  wheelchair: "Pushing a wheelchair forward",
  foot_check: "Sitting with one foot across the knee, looking at the sole",
  floor_rise: "Kneeling beside a chair with both hands on the seat, getting up",
  walk_back: "Walking backwards beside a counter, one hand on it",
  baby_head_turn: "A baby lying on the back, turning the head towards a toy",
  baby_side_lying: "A baby lying on one side, playing with a toy",
  bear_walk: "A child walking on hands and feet with the bottom up high",
};

/** The words for a picture, or the generic phrase for a key we do not know. */
export function exercisePictureLabel(picture: string): string {
  return (EXERCISE_PICTURE_LABELS as Record<string, string>)[picture] ?? "An exercise";
}

/** The accessible name: the exercise's own name, then what the drawing shows. */
export function exercisePictureAlt(picture: string, exerciseName?: string | null): string {
  const what = exercisePictureLabel(picture);
  return exerciseName ? `${exerciseName}: ${what.charAt(0).toLowerCase()}${what.slice(1)}` : what;
}

export const EXERCISE_PICTURE_KEYS: readonly ExercisePicture[] = EXERCISE_PICTURES;
