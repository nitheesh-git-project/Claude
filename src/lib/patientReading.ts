import { outcomeMeasure, type OutcomeMeasure } from "@/lib/outcomeMeasures";
import { formatReading, SIGN_UNIT } from "@/lib/progressChart";

// A guided check's readings in the patient's own words, for the summary the
// physiotherapist starts from ("What we did today"). The clinic's label for a
// sign is a finding ("Knee drifts inwards stepping down"), and printed with
// its raw value it read "... 1 yes or no": nothing a patient can use. Here a
// sign is said as what was seen, a rating by its own word, and a side as
// "your right knee". Dependency-free apart from the measure registry; still
// only a draft, which the physiotherapist reads and edits before it is shared.

export type PatientReadingInput = {
  measureKey: string;
  variant: string | null;
  side: "left" | "right" | null;
  value: number;
  items?: unknown;
};

/** `seen` finishes "We saw that ..."; `checked` finishes "We also checked ...". */
type SignWords = { seen: (side: string) => string; checked: string };

const on = (side: string) => (side ? ` on the ${side}` : "");
const your = (side: string, part: string) => `your ${side ? `${side} ` : ""}${part}`;

/** Every sign variant of `side_sign` and `sign_present` (patientReading.test.ts
 *  fails on one that has no words here). */
export const SIGN_WORDS: Record<string, SignWords> = {
  heel_toe_walk_weak: { seen: (s) => `walking on your heels or toes was hard${on(s)}`, checked: "walking on your heels and toes" },
  shrug_raise_weak: { seen: (s) => `your shrug or arm lift was weaker${on(s)}`, checked: "your shrug and arm lift" },
  blade_lifts: { seen: (s) => `${your(s, "shoulder blade")} lifts away when the arm moves`, checked: "how your shoulder blades move" },
  lift_off_weak: { seen: (s) => `lifting ${your(s, "hand")} off your back was hard`, checked: "lifting your hand off your back" },
  hand_tasks_hard: { seen: (s) => `making a fist or touching your fingertips was hard${on(s)}`, checked: "your fist and fingertips" },
  step_up_poor_control: { seen: (s) => `stepping up was less steady${on(s)}`, checked: "stepping up" },
  step_down_knee_in: { seen: (s) => `${your(s, "knee")} drifts inwards when you step down`, checked: "stepping down" },
  knee_will_not_stay_straight: { seen: (s) => `${your(s, "knee")} bends a little when you lift the leg`, checked: "lifting your leg straight" },
  pelvis_drops: { seen: (s) => `your hips tilt when you stand on ${s ? `the ${s}` : "one"} leg`, checked: "your hips standing on one leg" },
  arm_drifts: { seen: (s) => `${your(s, "arm")} drifts down when your eyes are shut`, checked: "holding your arms up with your eyes shut" },
  coordination_poor: { seen: (s) => `aiming your finger or heel was harder${on(s)}`, checked: "your coordination" },
  push_pull_weak: { seen: (s) => `your push or pull was weaker${on(s)}`, checked: "your push and pull" },
  light_touch_missed: { seen: (s) => `a light touch on your toes was hard to feel${on(s)}`, checked: "feeling a light touch on your toes" },
  head_turn_limited: { seen: (s) => `turning or lifting the head on the tummy was harder${on(s)}`, checked: "turning and lifting the head" },
  rolling_not_yet: { seen: (s) => `rolling ${s ? `to the ${s}` : "over"} is still to come`, checked: "rolling over" },
  weak_cough: { seen: () => "your cough is weak", checked: "your cough" },
  breathing_strain: { seen: () => "breathing takes you extra effort", checked: "how you breathe" },
  phlegm: { seen: () => "you cough up phlegm", checked: "your cough for phlegm" },
  skin_marks: { seen: () => "there are red marks on the skin that do not fade", checked: "the skin" },
  breastbone_clicks: { seen: () => "your breastbone clicks or hurts", checked: "your breastbone" },
  ankle_swelling: { seen: () => "your ankles are swollen", checked: "your ankles for swelling" },
  floor_rise_failed: { seen: () => "getting up from the floor beside a chair is too hard for now", checked: "getting up from the floor" },
  steps_stay_short: { seen: () => "your steps stay short, even with lines on the floor", checked: "your steps with lines on the floor" },
  squat_not_yet: { seen: () => "squatting and standing up is still to come", checked: "squatting and standing up" },
  stairs_not_yet: { seen: () => "doing stairs alone is still to come", checked: "doing stairs alone" },
  heels_stay_up: { seen: () => "the heels stay up when walking", checked: "the heels when walking" },
  catch_not_yet: { seen: () => "throwing and catching is still to come", checked: "throwing and catching" },
  sways_eyes_shut: { seen: () => "standing with your feet together and eyes shut is unsteady", checked: "standing with your eyes shut" },
};

const isSign = (m: OutcomeMeasure) => m.unit === SIGN_UNIT;

/** A sign as a patient's list of measures names it: the finding itself, side
 *  included ("Your right knee drifts inwards when you step down"), so the Yes
 *  or No beside it can only be read one way. Null for anything but a sign. */
export function signName(variant: string | null | undefined, side: string | null | undefined): string | null {
  const words = variant ? SIGN_WORDS[variant] : undefined;
  if (!words) return null;
  const said = words.seen(side ?? "");
  return said.charAt(0).toUpperCase() + said.slice(1);
}

/** Joint movements whose clinic label is not everyday English. */
const MOVEMENT_WORDS: readonly [RegExp, string][] = [
  [/ \(active\)$/i, ""],
  [/ \(passive\)$/i, " (moved for you)"],
  [/ \((dorsi|plantar)flexion\)/i, ""],
  [/^shoulder flexion/i, "arm lift to the front"],
  [/^shoulder abduction/i, "arm lift to the side"],
  [/^hip abduction/i, "leg lift to the side"],
  [/^(elbow|hip) flexion/i, "$1 bend"],
  [/^wrist flexion/i, "wrist bend down"],
  [/^wrist extension/i, "wrist bend up"],
  [/^neck rotation/i, "neck turn"],
];

/** Measures whose variant is the thing done ("Chin tuck"), so it is the name;
 *  what comes before it says what the number is. */
const NAMED_BY_VARIANT: Readonly<Record<string, string>> = {
  hold_time: "",
  task_time: "",
  repetition_count: "",
  symptom_response: "after ",
  pain_on_test: "pain with ",
};

function lowerFirst(text: string): string {
  return text ? text.charAt(0).toLowerCase() + text.slice(1) : text;
}

/** The word a rating was given by ("No change", "Waist"), or null for a
 *  measure read as a number. A 0 to 10 score is a number however it is
 *  tapped, and a sign has words of its own. */
export function ratingWord(measure: OutcomeMeasure, value: number): string | null {
  if (!measure.grades || /^0-\d+$/.test(measure.unit)) return null;
  const word = measure.grades.find((g) => g.value === value)?.label ?? null;
  return word && /[a-z]/i.test(word) ? word : null;
}

/** A reading as anyone should meet it. A level picked by its words is said in
 *  them ("Middle of the back"): "3", "1 response" and "1 where it hurts" mean
 *  nothing without the sheet in hand. A stage or grade that clinicians know
 *  by its number keeps the number. */
export function measureReading(measureKey: string, value: number, decimals: number, unit: string): string {
  const measure = outcomeMeasure(measureKey);
  const word = measure ? ratingWord(measure, value) : null;
  return word && !/^(\d|stage|level|could)/i.test(word) ? word : formatReading(value, decimals, unit);
}

/** The patient's own table: a knee that does not straighten reads "40° short of
 *  straight", never "-40°". */
export function patientMeasureReading(m: { measureKey: string; variant: string | null }, value: number, decimals: number, unit: string): string {
  if (m.measureKey === "joint_range" && m.variant?.startsWith("knee_extension")) {
    return value >= 0 ? "Fully straight" : `${Math.abs(value)}° short of straight`;
  }
  return measureReading(m.measureKey, value, decimals, unit);
}

function resultWords(m: PatientReadingInput, measure: OutcomeMeasure, title: string): string {
  const variant = measure.variants?.find((v) => v.key === m.variant)?.label ?? null;
  const bySide = m.side ? ` on the ${m.side}` : "";
  const reading = formatReading(m.value, measure.decimals, measure.unit);
  if (measure.key === "joint_range" && variant) {
    const movement = MOVEMENT_WORDS.reduce((text, [from, to]) => text.replace(from, to), variant);
    if (/^knee straightening/i.test(movement)) {
      const knee = your(m.side ?? "", "knee");
      return m.value >= 0 ? `${knee} straightens fully` : `${knee} is ${Math.abs(m.value)}° short of straight`;
    }
    // The neck and back turn or bend to a side; a limb is on one.
    if (/^(neck|back|upper back)/i.test(movement)) return `${lowerFirst(movement.replace(/ to the side/i, ""))} ${reading}${m.side ? ` to the ${m.side}` : ""}`;
    return `${m.side ? `${m.side} ` : ""}${lowerFirst(movement)} ${reading}`;
  }
  if (measure.key === "chair_stand_30s") return `${m.value} ${m.value === 1 ? "stand" : "stands"} from a chair in 30 seconds`;
  const items = m.items && typeof m.items === "object" && !Array.isArray(m.items) ? (m.items as Record<string, unknown>) : null;
  if (measure.key === "blood_pressure" && typeof items?.systolic === "number" && typeof items.diastolic === "number") {
    return `blood pressure ${items.systolic}/${items.diastolic}`;
  }
  const lead = variant ? NAMED_BY_VARIANT[measure.key] : undefined;
  const name = variant && lead !== undefined ? `${lead}${lowerFirst(variant)}` : `${lowerFirst(title)}${variant ? ` (${lowerFirst(variant)})` : ""}`;
  const word = ratingWord(measure, m.value);
  if (word) return `${name}${bySide}: ${lowerFirst(word)}`;
  const outOf = /^0-(\d+)$/.exec(measure.unit)?.[1];
  if (measure.unit === "count") return `${name}: ${m.value}${bySide}`;
  return `${name} ${reading}${outOf ? ` out of ${outOf}` : ""}${bySide}`;
}

/**
 * The run's readings for the patient, in up to three groups: results with
 * their number, what was seen, and what was looked at and found clear.
 * `title` names a reading by its step when the step has one measure, else by
 * the measure's plain name.
 */
export function patientReadings(readings: readonly (PatientReadingInput & { title: string })[]): {
  results: string[];
  seen: string[];
  clear: string[];
} {
  const results: string[] = [];
  const seen: string[] = [];
  const clear: string[] = [];
  const foundSigns = new Set(readings.filter((r) => r.value >= 1 && r.variant && r.variant in SIGN_WORDS).map((r) => r.variant));
  const add = (list: string[], text: string) => {
    if (!list.includes(text)) list.push(text);
  };
  for (const r of readings) {
    const measure = outcomeMeasure(r.measureKey);
    if (!measure) {
      add(results, `${lowerFirst(r.title)} ${r.value}`);
      continue;
    }
    if (isSign(measure)) {
      const words = r.variant ? SIGN_WORDS[r.variant] : undefined;
      if (!words) add(r.value >= 1 ? seen : clear, r.value >= 1 ? `${lowerFirst(r.title)} needs some work` : lowerFirst(r.title));
      else if (r.value >= 1) add(seen, words.seen(r.side ?? ""));
      // Clear on one side only is not "clear": the other side already says it.
      else if (!foundSigns.has(r.variant)) add(clear, words.checked);
      continue;
    }
    add(results, resultWords(r, measure, r.title));
  }
  return { results, seen, clear };
}
