# Camera audit: the whole test and exercise library on a video session

December 2026. The owner asked whether everything in the library can be done
end to end on camera during a video session, with the physiotherapist
possibly on a phone. This is the answer, test by test and exercise by
exercise. The tables are printed from `src/lib/cameraCapability.ts`, and
`cameraCapability.test.ts` fails when a test or exercise joins the library
without an answer, so this page and the code cannot drift apart for long.
Reprint the tables after a change there.

## What changed with this audit

- **The patient's own camera measures.** For a joint-angle test or the
  forward bend, the physiotherapist taps "Ask the patient's camera" and the
  patient's guided-check screen tracks the body on their device and works
  the number out live (`src/lib/poseMeasure.ts`, the same angle conventions
  as "Measure from an image"). Only the number leaves the device: no video,
  photo or body point is sent or saved. The physiotherapist sees the number
  and saves it, corrects it, or ignores it.
- **The physiotherapist's laptop measures too** (added 24 December, a trial
  of the knee bend): "Measure on the call" reads the Meet tab they are
  watching, so the patient does nothing. `docs/rules/clinical.md`,
  "Measuring on the call".
- **One phone or two.** Phones give the camera to one app at a time. With a
  second device the patient opens the check there (the `/screen` link or its
  QR code) and keeps Meet on the phone. With one phone the screen says "Turn
  off your Meet camera for a moment"; Meet's sound keeps running, and the
  screen says when to turn it back on.
- **A notice once a session**, before the camera first turns on: the camera
  is used only on this device, and nothing is saved or sent.
- **"Measure from an image" places the points itself.** On a screenshot or a
  photo, "Find the points for me" runs the same tracker on the picture and
  drops the landmarks where it sees them; the physiotherapist moves any that
  are off. On a phone that is two taps instead of six careful ones.

## What the camera cannot do, and why

- **Turning movements** (the neck turning, the upper back turning, the
  forearm turning palm up or down) and **nodding forward and back** have no
  line a flat picture can draw well. They stay watched, read by eye or with
  the image tool's own lines.
- **Counts, times, signs and levels** are watched: the physiotherapist sees
  them on the video and records them. The camera only has to show the right
  part of the body; each test's set-up list says which.
- **Two tests need another person's hand**: the light touch on the toes and
  the push and pull against a hand. On video only a helper beside the
  patient can do them, and both already ask for one.
- **Vitals** come off the patient's own monitor, read out on the call.

## Next the camera could take on

Counting sit-to-stands, heel raises and step taps, and stopping a balance
hold's clock when the foot comes down, from the same tracker. Each is a
count or a time the physiotherapist records today by watching, so the gain
is fewer taps rather than a new measurement. Not built yet.

## Tests and steps

| Answer | Steps and tests |
| --- | --- |
| Measured by the camera | 12 |
| Watched on the video | 95 |
| The patient says | 44 |
| Read off a home monitor | 2 |
| Needs a hand on the patient | 2 |

### Measured by the camera

| Test or step | What the camera works out | Not by camera | Camera |
| --- | --- | --- | --- |
| Forward bend (`forward_bend`) | fingertip to floor (cm) | - | side |
| Back and side bends (`back_and_side_bends`) | back bending backwards, back bending to the side | - | side |
| Straight leg raise (`straight_leg_raise`) | straight leg raise | - | side |
| Nodding and ear to shoulder (`neck_nod_and_tilt`) | neck bending to the side | neck bending forward, neck bending back | front |
| Elbow bend and straighten (`elbow_bend`) | elbow flexion | - | side |
| Wrist up and down (`wrist_up_down`) | wrist flexion, wrist extension | - | side |
| Knee bend (`ortho_knee.knee_bend`) | knee bend | - | side |
| Straightening the knee (`ortho_knee.knee_straightening`) | knee straightening | - | side |
| How far the arm moves (`ortho_arm.range`) | shoulder flexion, shoulder abduction, shoulder rotation out, shoulder rotation in, elbow flexion, wrist flexion, wrist extension | - | side |
| How far the hip moves (`ortho_hip.range`) | hip flexion, hip abduction, hip rotation in, hip rotation out | - | side |
| How far the ankle moves (`ortho_ankle.range`) | ankle up (dorsiflexion), ankle down (plantarflexion) | - | side |
| How far it moves (`ortho_general.range`) | shoulder flexion, shoulder abduction, shoulder rotation out, shoulder rotation in, elbow flexion, wrist flexion, wrist extension, hip flexion, hip abduction, hip rotation in, hip rotation out, knee bend, knee straightening, ankle up (dorsiflexion), ankle down (plantarflexion), neck bending to the side, back bending backwards, back bending to the side, straight leg raise | neck rotation, neck bending forward, neck bending back, upper back turning, forearm turning palm up, forearm turning palm down | side |

### Watched on the video

| Test or step | Camera | Helper |
| --- | --- | --- |
| Repeated bends (`repeated_bends`) | side |  |
| Slump sit (`slump_sit`) | side |  |
| Heel walk and toe walk (`heel_toe_walk`) | side |  |
| Bridge hold (`bridge_hold`) | side |  |
| Bird dog hold (`bird_dog_hold`) | side |  |
| One leg stand (`one_leg_stand`) | front | yes |
| Pelvis on one leg (`pelvis_drop`) | front | yes |
| Chin tuck hold (`chin_tuck_hold`) | - |  |
| Arm nerve check (`arm_nerve_check`) | front |  |
| Shrug and arm raise (`shrug_and_raise`) | front | yes |
| Seated turn (`seated_turn_test`) | not by camera: upper back turning; - |  |
| Arms overhead at a wall (`arms_overhead_wall`) | side |  |
| Arch back over a chair (`back_arch_chair`) | side |  |
| Hand behind head and back (`hand_behind_head_back`) | - |  |
| Painful part of the lift (`painful_arc`) | front |  |
| Wall slide height (`wall_slide_height`) | side |  |
| Arm hold at shoulder height (`arm_hold_shoulder`) | side |  |
| Shoulder blades from behind (`shoulder_blades`) | - |  |
| Lift the hand off the back (`hand_lift_off`) | - |  |
| Palm up, palm down (`palm_up_down`) | not by camera: forearm turning palm up, forearm turning palm down; close |  |
| Fist and thumb to fingertips (`fist_and_thumb`) | close |  |
| Wrist bend held for a minute (`wrist_bend_hold`) | close |  |
| Step up onto a stair (`step_up_control`) | front | yes |
| Step down from a stair (`step_down_control`) | front | yes |
| Leg lift, knee straight (`leg_lift_lag`) | - |  |
| Stairs up and down (`stairs_timed`) | - | yes |
| Knee to wall (`knee_to_wall`) | side |  |
| Heel raises on one leg (`heel_raises_one_leg`) | side |  |
| Hop on the spot (`hop_on_the_spot`) | side |  |
| Five stands from a chair (`five_chair_stands`) | - | yes |
| Move 10 small objects (`grasp_objects`) | close |  |
| Sitting reach (`sitting_reach`) | side | yes |
| Balance positions (`balance_positions`) | front | yes |
| Arms out, eyes shut (`arm_drift`) | front |  |
| Finger to nose, heel to shin (`coordination`) | front |  |
| Step taps for 15 seconds (`step_taps`) | side | yes |
| Bed to chair move (`bed_to_chair`) | front | yes |
| Lift off the seat (`seat_lift`) | side | yes |
| Push the wheelchair 10 metres (`wheelchair_push`) | - | yes |
| Deep breath and a strong cough (`cough_check`) | front |  |
| Red marks on the skin (`skin_check`) | - |  |
| 25-foot walk, timed (`walk_25_foot`) | - | yes |
| Two-minute walk (`two_minute_walk`) | - | yes |
| Thumb to each fingertip (`thumb_taps`) | close |  |
| Feet together, eyes shut (`feet_together_eyes`) | front | yes |
| Turn on the spot (`turn_on_the_spot`) | front | yes |
| Counting walk: stand, walk, sit (`up_and_go_counting`) | - | yes |
| Finger taps for 10 seconds (`finger_taps`) | close |  |
| Big steps along floor lines (`floor_lines`) | - | yes |
| Reach forward along a wall (`reach_along_wall`) | side | yes |
| Floor and back up (`floor_rise`) | side | yes |
| Two-minute step (`two_minute_step`) | side |  |
| Talk while marching (`talk_while_marching`) | side |  |
| Swelling at the ankles (`ankle_swelling`) | - |  |
| Breastbone clicks or hurts (`breastbone_check`) | - |  |
| Watch the breathing (`watch_breathing`) | front |  |
| Cough and phlegm (`cough_phlegm`) | - |  |
| Head turn and head lift (`head_turn_baby`) | - | yes |
| Rolling both ways (`rolling`) | - | yes |
| Squat and stand up (`squat_and_stand`) | side | yes |
| Stairs up and down (`child_stairs`) | - | yes |
| Hop on one leg (`hop_one_leg`) | front | yes |
| Heels down, then heel walk (`heel_walking_child`) | side | yes |
| Throw and catch a ball (`throw_and_catch`) | front | yes |
| Sit to stand for 30 seconds (`ortho_knee.chair_stand`) | - | yes |
| Walking speed (`ortho_knee.walk`) | - | yes |
| Home exercises (`ortho_knee.exercises`) | - |  |
| Turning the neck (`ortho_neck.range`) | not by camera: neck rotation; - |  |
| Home exercises (`ortho_neck.exercises`) | - |  |
| Sit to stand for 30 seconds (`ortho_back.chair_stand`) | - | yes |
| Home exercises (`ortho_back.exercises`) | - |  |
| Home exercises (`ortho_arm.exercises`) | - |  |
| Sit to stand for 30 seconds (`ortho_hip.chair_stand`) | - | yes |
| Walking speed (`ortho_hip.walk`) | - | yes |
| Home exercises (`ortho_hip.exercises`) | - |  |
| Walking speed (`ortho_ankle.walk`) | - | yes |
| Home exercises (`ortho_ankle.exercises`) | - |  |
| Home exercises (`ortho_general.exercises`) | - |  |
| Walking and balance (`neuro.walking_check`) | - | yes |
| Home exercises (`neuro.exercises`) | - |  |
| Walking and balance (`neuro_parkinsons.walking_check`) | - | yes |
| Stand, walk and sit (`neuro_parkinsons.up_and_go`) | - | yes |
| Walking speed (`neuro_parkinsons.walk`) | - | yes |
| Five stands from a chair (`neuro_parkinsons.five_stands`) | - | yes |
| Home exercises (`neuro_parkinsons.exercises`) | - |  |
| Movement and play (`pediatrics.milestones`) | - | yes |
| Standing on their own (`pediatrics.standing_time`) | - | yes |
| Steps on their own (`pediatrics.steps_alone`) | - | yes |
| Home exercises (`pediatrics.exercises`) | - | yes |
| Stand, walk and sit (`geriatric.up_and_go`) | - | yes |
| Sit to stand for 30 seconds (`geriatric.chair_stand`) | - | yes |
| Balance positions (`geriatric.balance`) | - | yes |
| Walking speed (`geriatric.walking_speed`) | - | yes |
| Home exercises (`geriatric.exercises`) | - |  |
| Sit to stand for one minute (`cardiopulmonary.sit_to_stand`) | - | yes |
| Home exercises (`cardiopulmonary.exercises`) | - |  |

### The patient says

| Test or step | Camera | Helper |
| --- | --- | --- |
| Deep breath in (`deep_breath_pain`) | - |  |
| Squeeze a rolled towel (`towel_squeeze_pain`) | - |  |
| Wrist lift against a hand (`wrist_lift_against_hand`) | - |  |
| Figure-4 lying (`figure_four`) | - |  |
| Mini squat (`mini_squat_pain`) | - |  |
| First steps in the morning (`first_steps_pain`) | - |  |
| Tiredness now (`tiredness_now`) | - |  |
| Safety check (`ortho_knee.safety`) | - |  |
| Pain score (`ortho_knee.pain`) | - |  |
| Everyday tasks (`ortho_knee.function`) | - |  |
| Summary and next steps (`ortho_knee.summary`) | - |  |
| Safety check (`ortho_neck.safety`) | - |  |
| Pain score (`ortho_neck.pain`) | - |  |
| Summary and next steps (`ortho_neck.summary`) | - |  |
| Safety check (`ortho_back.safety`) | - |  |
| Pain score (`ortho_back.pain`) | - |  |
| Summary and next steps (`ortho_back.summary`) | - |  |
| Safety check (`ortho_arm.safety`) | - |  |
| Pain score (`ortho_arm.pain`) | - |  |
| Summary and next steps (`ortho_arm.summary`) | - |  |
| Safety check (`ortho_hip.safety`) | - |  |
| Pain score (`ortho_hip.pain`) | - |  |
| Everyday tasks (`ortho_hip.function`) | - |  |
| Summary and next steps (`ortho_hip.summary`) | - |  |
| Safety check (`ortho_ankle.safety`) | - |  |
| Pain score (`ortho_ankle.pain`) | - |  |
| Everyday tasks (`ortho_ankle.function`) | - |  |
| Summary and next steps (`ortho_ankle.summary`) | - |  |
| Safety check (`ortho_general.safety`) | - |  |
| Pain score (`ortho_general.pain`) | - |  |
| Summary and next steps (`ortho_general.summary`) | - |  |
| Safety check (`neuro.safety`) | - |  |
| Getting about (`neuro.walking_ability`) | - |  |
| Summary and next steps (`neuro.summary`) | - |  |
| Safety check (`neuro_parkinsons.safety`) | - |  |
| Summary and next steps (`neuro_parkinsons.summary`) | - |  |
| Safety check (`pediatrics.safety`) | - |  |
| Summary and next steps (`pediatrics.summary`) | - |  |
| Safety check (`geriatric.safety`) | - |  |
| Everyday tasks (`geriatric.daily_living`) | - |  |
| Summary and next steps (`geriatric.summary`) | - |  |
| Safety check (`cardiopulmonary.safety`) | - |  |
| Breathlessness now (`cardiopulmonary.breathless_now`) | - |  |
| Summary and next steps (`cardiopulmonary.summary`) | - |  |

### Read off a home monitor

| Test or step | Camera | Helper |
| --- | --- | --- |
| Resting check (`cardiopulmonary.resting_check`) | - |  |
| After the test (`cardiopulmonary.after_check`) | - |  |

### Needs a hand on the patient

| Test or step | Camera | Helper |
| --- | --- | --- |
| Push and pull against a hand (`push_pull`) | front | yes |
| Light touch on the toes (`light_touch`) | - | yes |

## Home exercises

140 exercises. Every one can be watched on the video; the camera set-up each needs:

| Exercise | Camera | In view | Low | Helper |
| --- | --- | --- | --- | --- |
| Thigh tighten (`thigh_tighten`) | side | both legs | yes |  |
| Straight leg lift (`straight_leg_lift`) | side | whole body | yes |  |
| Heel slide (`heel_slide`) | side | whole body | yes |  |
| Seated knee straighten (`knee_straighten_seated`) | side | both legs |  |  |
| Bottom lift (`bridge`) | side | whole body | yes |  |
| Back flatten (`back_flatten`) | side | whole body | yes |  |
| Knee to chest (`knee_to_chest`) | side | whole body | yes |  |
| Arm swing (`arm_pendulum`) | side | head, shoulders and arms |  |  |
| Wall arm slide (`wall_slide`) | side | head, shoulders and arms |  |  |
| Shoulder blade squeeze (`shoulder_squeeze`) | side | head, shoulders and arms |  |  |
| Sit to stand (`sit_to_stand`) | side | whole body |  |  |
| Sit to stand with hands (`sit_to_stand_hands`) | side | whole body |  |  |
| Heel raise (`heel_raise`) | side | whole body |  |  |
| Toe raise (`toe_raise`) | side | whole body |  |  |
| Ankle pumps (`ankle_pumps`) | side | feet |  |  |
| Seated marching (`seated_march`) | side | whole body |  |  |
| Daily walk (`walking`) | side | whole body |  |  |
| Seated reach (`seated_reach`) | side | whole body |  |  |
| Side to side sway (`weight_shift`) | front | whole body |  | yes |
| Two-hand arm lift (`arm_raise_two_hands`) | front | head, shoulders and arms |  |  |
| Side steps (`side_steps`) | front | whole body |  | yes |
| Big steps (`big_steps`) | side | whole body |  |  |
| Big arm reach (`big_reach`) | front | head, shoulders and arms |  |  |
| Wide turn (`wide_turn`) | front | whole body |  | yes |
| Seated turn (`seated_turn`) | front | head, shoulders and arms |  |  |
| Heel-to-toe stand (`heel_to_toe_stand`) | front | whole body |  | yes |
| Heel-to-toe walk (`heel_to_toe_walk`) | front | whole body |  | yes |
| Stand on one leg (`one_leg_stand`) | front | whole body |  | yes |
| Pursed-lip breathing (`pursed_lip_breathing`) | front | head, shoulders and arms |  |  |
| Tummy breathing (`belly_breathing`) | front | head, shoulders and arms |  |  |
| Shoulder rolls (`shoulder_rolls`) | side | head, shoulders and arms |  |  |
| Seated arm raise (`arm_raise_seated`) | front | head, shoulders and arms |  |  |
| Crawl through a tunnel (`peds_crawl`) | side | whole body | yes | yes |
| Tummy time play (`peds_tummy_time`) | side | whole body | yes | yes |
| Kick the ball (`peds_kick_ball`) | side | whole body |  | yes |
| Cushion balance (`peds_cushion_stand`) | front | whole body |  | yes |
| Frog jumps (`peds_frog_jump`) | side | whole body |  | yes |
| Squat and pick up (`peds_squat_pick_up`) | side | whole body |  | yes |
| Step over the toys (`peds_step_over`) | side | whole body |  | yes |
| Bridge for a car (`peds_bridge_play`) | side | whole body | yes | yes |
| Cat and camel (`cat_camel`) | side | whole body | yes |  |
| Press-up on the tummy (`press_up_tummy`) | side | whole body | yes |  |
| Knees side to side (`knees_side_to_side`) | front | whole body | yes |  |
| Child's pose (`childs_pose`) | side | whole body | yes |  |
| Kneeling hip front stretch (`hip_front_stretch`) | side | whole body | yes |  |
| Tummy brace (`tummy_brace`) | side | whole body | yes |  |
| Bird dog (`bird_dog`) | side | whole body | yes |  |
| Dead bug (`dead_bug`) | side | whole body | yes |  |
| Side plank on the knees (`side_plank_knees`) | front | whole body | yes |  |
| Seated leg nerve glide (`leg_nerve_glide`) | side | whole body |  |  |
| Chin tuck (`chin_tuck`) | side | head, shoulders and arms |  |  |
| Neck and shoulder hold (`neck_endurance_hold`) | side | head, shoulders and arms |  |  |
| Neck turns (`neck_turns`) | front | head, shoulders and arms |  |  |
| Towel-helped head turn (`towel_head_turn`) | front | head, shoulders and arms |  |  |
| Ear to shoulder stretch (`ear_to_shoulder`) | front | head, shoulders and arms |  |  |
| Top of shoulder stretch (`top_shoulder_stretch`) | front | head, shoulders and arms |  |  |
| Neck press holds, four ways (`neck_press_holds`) | side | head, shoulders and arms |  |  |
| Doorway chest stretch (`doorway_chest_stretch`) | side | head, shoulders and arms |  |  |
| Arm nerve glide (`arm_nerve_glide`) | front | head, shoulders and arms |  |  |
| Open book (`open_book`) | front | whole body | yes |  |
| Thread the needle (`thread_the_needle`) | side | whole body | yes |  |
| Back arch over a chair (`back_arch_chair`) | side | head, shoulders and arms |  |  |
| Wall angel (`wall_angel`) | front | head, shoulders and arms |  |  |
| Stick-helped arm raise (`stick_arm_raise`) | side | whole body | yes |  |
| Across-the-body stretch (`across_body_stretch`) | front | head, shoulders and arms |  |  |
| Towel behind the back (`towel_behind_back`) | side | head, shoulders and arms |  |  |
| Side-lying turn out (`side_lying_turn_out`) | front | whole body | yes |  |
| Wall press holds, out and in (`wall_press_holds`) | side | head, shoulders and arms |  |  |
| Wall push-up (`wall_push_up`) | side | whole body |  |  |
| Band row (`band_row`) | side | head, shoulders and arms |  |  |
| Arm raise with a light weight (`arm_raise_light_weight`) | front | head, shoulders and arms |  |  |
| Wrist stretch up and down (`wrist_stretch`) | close | hand and forearm |  |  |
| Wrist lift hold against a table (`wrist_lift_hold`) | close | hand and forearm |  |  |
| Wrist lifts with a water bottle (`wrist_lift_bottle`) | close | hand and forearm |  |  |
| Slow wrist lowering (`slow_wrist_lowering`) | close | hand and forearm |  |  |
| Forearm turns with a bottle (`forearm_turns`) | close | hand and forearm |  |  |
| Five hand shapes (`five_hand_shapes`) | close | hand and forearm |  |  |
| Towel squeeze (`towel_squeeze`) | close | hand and forearm |  |  |
| Finger spread with a band (`finger_spread_band`) | close | hand and forearm |  |  |
| Thumb to fingertips (`thumb_to_fingertips`) | close | hand and forearm |  |  |
| Wrist nerve glide (`wrist_nerve_glide`) | front | head, shoulders and arms |  |  |
| Clamshell (`clamshell`) | front | whole body | yes |  |
| Side-lying leg lift (`side_lying_leg_lift`) | front | whole body | yes |  |
| Standing leg out to the side (`standing_leg_side`) | front | whole body |  |  |
| Standing leg back (`standing_leg_back`) | side | whole body |  |  |
| Figure-4 stretch (`figure_four_stretch`) | side | whole body | yes |  |
| Mini squat (`mini_squat`) | side | whole body |  |  |
| Step-ups (`step_ups`) | side | whole body |  |  |
| Wall sit (`wall_sit`) | side | whole body |  |  |
| Standing hamstring curl (`standing_hamstring_curl`) | side | whole body |  |  |
| Hamstring stretch (`hamstring_stretch`) | side | whole body |  |  |
| Standing thigh stretch (`standing_thigh_stretch`) | side | whole body |  |  |
| Split squat (`split_squat`) | side | whole body |  |  |
| Balance on one leg (`ankle_balance`) | front | whole body |  |  |
| Ankle alphabet (`ankle_alphabet`) | side | feet |  |  |
| Towel scrunch (`towel_scrunch`) | close | feet |  |  |
| Calf stretch on a wall (`calf_stretch_wall`) | side | whole body |  |  |
| Bent-knee calf stretch (`bent_knee_calf_stretch`) | side | whole body |  |  |
| Slow heel lowering from a step (`slow_heel_lowering`) | side | both legs |  |  |
| Roll the sole of the foot (`roll_the_sole`) | close | feet |  |  |
| Band ankle turns (`band_ankle_turns`) | close | feet |  |  |
| Heel raise with a backpack (`heel_raise_backpack`) | side | whole body |  |  |
| Heel raise, toes on a towel (`heel_raise_towel`) | side | whole body |  |  |
| Lean on the arm at a table (`lean_on_arm_table`) | side | whole body |  |  |
| Reach, grasp and place (`reach_grasp_place`) | side | whole body |  |  |
| Hand open and close (`hand_open_close`) | close | hand and forearm |  |  |
| Step taps (`step_taps`) | side | whole body |  |  |
| Mirror practice (`mirror_practice`) | front | head, shoulders and arms |  |  |
| Walk with your aid (`walk_with_aid`) | side | whole body |  |  |
| Brisk walk or exercise bike (`brisk_walk_or_bike`) | side | whole body |  |  |
| Pressure relief lifts (`pressure_relief_lift`) | front | whole body |  |  |
| Sitting balance reaches (`sitting_balance_reaches`) | side | whole body |  | yes |
| Band pull-downs (`band_pull_downs`) | front | head, shoulders and arms |  |  |
| Transfer practice with a board (`board_transfer`) | front | whole body |  | yes |
| Deep breaths and a cough (`deep_breath_cough`) | front | head, shoulders and arms |  |  |
| Wheelchair push intervals (`wheelchair_push_intervals`) | side | whole body |  |  |
| Band strength set (`band_strength_set`) | side | head, shoulders and arms |  |  |
| Daily foot check (`daily_foot_check`) | close | feet |  |  |
| Sit to stand on a count (`sit_to_stand_count`) | side | whole body |  |  |
| Walk to a beat (`walk_to_a_beat`) | side | whole body |  |  |
| Walk while counting (`walk_while_counting`) | side | whole body |  |  |
| Stand tall against a wall (`stand_tall_wall`) | front | head, shoulders and arms |  |  |
| Getting up from the floor (`floor_rise_practice`) | side | whole body | yes | yes |
| Knee bends at the counter (`knee_bends_counter`) | side | whole body |  |  |
| Walk backwards at the counter (`walk_backwards_counter`) | side | whole body |  |  |
| Stepping in every direction (`step_every_direction`) | front | whole body |  |  |
| Slow Tai Chi moves (`slow_tai_chi`) | front | whole body |  |  |
| Warm-up and cool-down (`warm_up_cool_down`) | side | whole body |  |  |
| Breathe in step while walking (`breathe_in_step`) | side | whole body |  |  |
| Chest clearing with a huff (`chest_clearing_huff`) | front | head, shoulders and arms |  |  |
| Squeeze before you cough (`pelvic_floor_before_cough`) | front | head, shoulders and arms |  |  |
| Easy-breathing positions (`breathless_positions`) | side | whole body |  |  |
| Breathing muscle trainer (`breathing_trainer`) | front | head, shoulders and arms |  |  |
| Gentle neck stretch in play (`peds_neck_stretch_play`) | front | head, shoulders and arms | yes | yes |
| Turn to a toy (`peds_turn_to_toy`) | front | head, shoulders and arms | yes | yes |
| Side-lying play (`peds_side_lying_play`) | side | whole body | yes | yes |
| Cruise along the sofa (`peds_cruise_sofa`) | front | whole body |  | yes |
| Bear walk and crab walk (`peds_bear_crab_walk`) | side | whole body | yes | yes |
| Hopscotch on a tape line (`peds_hopscotch`) | front | whole body |  | yes |
| Calf stretch game (`peds_calf_stretch_game`) | side | whole body |  | yes |
