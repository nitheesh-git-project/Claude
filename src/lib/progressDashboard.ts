// The home page's "watch yourself get better" dashboard: one card per kind of
// care the clinic offers, each a sample patient's dashboard at the first
// visit and the three reviews after it. Every figure is read from the sample
// records (healthProfileSamples.ts) through the product's own view
// functions, so the card shows what the health profile shows and nothing is
// typed in twice; only the words around the figures (the session summaries,
// the exercise plans, the hints) live here. The sample patients are invented
// and their figures made up: the card says so beside every dashboard
// (SAMPLE_NOTE), and the words say what the dashboard shows, never what
// treatment will achieve.

import { STEADI_GAIT_SPEED_MPS, STEADI_TUG_SECONDS } from "@/lib/clinicalCalculators";
import { latestSteadiTests } from "@/lib/geriatricRisk";
import {
  SAMPLE_PEDS_WEEKS_AT_BIRTH,
  sampleCardio,
  sampleGeriatric,
  sampleNeuroStroke,
  sampleOrtho,
  samplePeds,
} from "@/lib/healthProfileSamples";
import type { ShowcaseProfile, ShowcaseSpecialty } from "@/lib/healthProfileShowcase";
import type { MilestoneView } from "@/lib/careGoals";
import type { MeasureSeries } from "@/lib/outcomeSeries";

/** The first visit and the three reviews every sample has. */
export const DASHBOARD_REVIEWS = ["First visit", "Review 2", "Review 3", "Review 4"] as const;
const REVIEWS = DASHBOARD_REVIEWS.length;

export type DashboardMilestoneStatus = "reached" | "working" | "planned";

export type DashboardMeasure = {
  name: string;
  /** The reading at each review, as printed ("114", "0.36", "Yes"). */
  values: string[];
  /** Printed after a numeric value ("°", " s"); empty for words. */
  unit: string;
  /** The line under the value at each review ("First visit: 88°"). */
  firstText: string[];
  /** 0-1 along the little bar at each review. */
  fills: number[];
  note: string;
};

export type ProgressDashboard = {
  specialty: ShowcaseSpecialty;
  /** The patient's name for the care ("Orthopaedic care"). */
  careLabel: string;
  name: string;
  /** "Orthopaedic care · Right knee pain, lower back". */
  line: string;
  /** Whose words the goal is in: "your own" or "the family's". */
  goalWhose: string;
  goal: string;
  headline: {
    metric: string;
    /** "out of 10", "of 6", "metres". */
    of: string;
    max: number;
    values: number[];
    /** The headline as printed at each review. */
    printed: string[];
    /** "Where you start", then the change since the first visit. */
    changes: string[];
    lowerIsBetter: boolean;
    hint: string;
  };
  measures: DashboardMeasure[];
  /** Each milestone with its status at each review. */
  milestones: { title: string; statuses: DashboardMilestoneStatus[] }[];
  /** The physiotherapist's short summary after each review (sample words). */
  summaries: string[];
  /** The exercise plan's exercises (sample words). */
  plan: string[];
  accent: DashboardAccent;
};

export type DashboardAccent = "teal" | "violet" | "orange" | "sky" | "rose";

const ACCENT: Record<ShowcaseSpecialty, DashboardAccent> = {
  ortho: "teal",
  neuro: "violet",
  pediatrics: "orange",
  geriatric: "sky",
  cardiopulmonary: "rose",
};

/** A number as the profile prints it, to the measure's own decimals. */
function printed(value: number, decimals: number): string {
  return decimals > 0 && !Number.isInteger(value) ? value.toFixed(decimals).replace(/0+$/, "").replace(/\.$/, "") : String(Math.round(value * 10 ** decimals) / 10 ** decimals);
}

function seriesOf(series: readonly MeasureSeries[], key: string): MeasureSeries {
  const s = series.find((x) => x.key === key);
  if (!s) throw new Error(`Sample has no ${key} series`);
  if (s.points.length !== REVIEWS) throw new Error(`Sample ${key} has ${s.points.length} readings, not ${REVIEWS}`);
  return s;
}

/** The readings of a series in review order. */
function readings(s: MeasureSeries): number[] {
  return [...s.points].sort((a, b) => Date.parse(a.measuredAt) - Date.parse(b.measuredAt)).map((p) => p.value);
}

/** The clinic day of each review, from the headline series. */
function reviewDays(s: MeasureSeries): string[] {
  return [...s.points].map((p) => p.measuredAt.slice(0, 10)).sort();
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

function measure(
  name: string,
  values: number[],
  opts: { unit: string; decimals: number; fill: (v: number) => number; note: string }
): DashboardMeasure {
  const text = values.map((v) => printed(v, opts.decimals));
  return {
    name,
    values: text,
    unit: opts.unit,
    firstText: text.map((_, r) => (r === 0 ? "First visit" : `First visit: ${text[0]}${opts.unit.trim() === "" ? "" : opts.unit}`)),
    fills: values.map((v) => clamp01(opts.fill(v))),
    note: opts.note,
  };
}

/**
 * Each milestone's status at each review. A reached milestone reads as
 * worked on until the review it was reached at; one still being worked on
 * reads as planned until every milestone before it was reached, so the list
 * never shows two steps begun out of order.
 */
function milestoneStatuses(views: readonly MilestoneView[], days: readonly string[]) {
  const reachedDay = views.map((v) => (v.milestone.reachedAt ? v.milestone.reachedAt.slice(0, 10) : null));
  return views.map((v, i) => ({
    title: v.milestone.title,
    statuses: days.map((day): DashboardMilestoneStatus => {
      const reachedBy = (j: number) => reachedDay[j] !== null && reachedDay[j]! <= day;
      if (reachedBy(i)) return "reached";
      if (v.milestone.status === "planned") return "planned";
      return views.slice(0, i).every((_, j) => reachedBy(j)) ? "working" : "planned";
    }),
  }));
}

function changes(values: number[], decimals: number, say: (d: string) => string): string[] {
  return values.map((v, r) => {
    if (r === 0) return "Where you start";
    const d = Math.abs(v - values[0]);
    return d === 0 ? "Same as your first visit" : say(printed(d, decimals));
  });
}

type Built = Omit<ProgressDashboard, "careLabel" | "accent" | "specialty">;

function ortho(profile: ShowcaseProfile): Built {
  const { person, view } = sampleOrtho();
  const pain = seriesOf(view.series, "pain_nprs|||");
  const days = reviewDays(pain);
  const values = readings(pain);
  return {
    name: person.name,
    line: `${profile.label} · ${person.conditionLine}`,
    goalWhose: "your own",
    goal: view.goal?.goalText ?? "",
    headline: {
      metric: profile.headline.metric,
      of: "out of 10",
      max: profile.meter.max,
      values,
      printed: values.map((v) => printed(v, 1)),
      changes: changes(values, 1, (d) => `${d} points lower than your first visit`),
      lowerIsBetter: profile.meter.lowerIsBetter,
      hint: "From your Pain Map. Lower is better.",
    },
    measures: [
      measure("Knee bend", readings(seriesOf(view.series, "joint_range|knee_flexion_active|right|")), {
        unit: "°",
        decimals: 0,
        fill: (v) => v / 125,
        note: "Milestone: bends to 125°",
      }),
      measure("Straightening", readings(seriesOf(view.series, "joint_range|knee_extension_active|right|")), {
        unit: "°",
        decimals: 0,
        fill: (v) => (10 + v) / 10,
        note: "0° is fully straight",
      }),
      measure("Leg strength", readings(seriesOf(view.series, "strength_symmetry|quadriceps|right|")), {
        unit: "%",
        decimals: 0,
        fill: (v) => v / 100,
        note: "Of the other leg · milestone 90%",
      }),
    ],
    milestones: milestoneStatuses(view.views, days),
    summaries: [
      "First visit: the right knee is sore on the stairs and does not bend far. Plan: heel slides and thigh tightening, twice a day.",
      "Bending further than last time, and the pain is easing. Keep the heel slides; straight-leg raises join your plan.",
      "Nearly straight now. Wall squats are added this week.",
      "The knee straightens fully: your first milestone is reached. Next we work on the knee bend, with step-ups added.",
    ],
    plan: ["Heel slides", "Wall squats", "Step-ups"],
  };
}

function neuro(profile: ShowcaseProfile): Built {
  const { person, view } = sampleNeuroStroke();
  const fac = seriesOf(view.series, "fac|||");
  const days = reviewDays(fac);
  const values = readings(fac);
  const tug = readings(seriesOf(view.series, "tug|||"));
  return {
    name: person.name,
    line: `${profile.label} · ${person.conditionLine}`,
    goalWhose: "your own",
    goal: view.goal?.goalText ?? "",
    headline: {
      metric: profile.headline.metric,
      of: `out of ${profile.meter.max}`,
      max: profile.meter.max,
      values,
      printed: values.map((v) => printed(v, 0)),
      changes: changes(values, 0, (d) => `${d} steps up the scale since your first visit`),
      lowerIsBetter: profile.meter.lowerIsBetter,
      hint: "0 needs full help, 5 walks anywhere alone.",
    },
    measures: [
      measure("Balance test", readings(seriesOf(view.series, "berg_balance|||")), {
        unit: "/56",
        decimals: 0,
        fill: (v) => v / 56,
        note: "Higher is steadier",
      }),
      measure("Up and Go", tug, {
        unit: " s",
        decimals: 1,
        fill: (v) => v / tug[0],
        note: "Stand, walk 3 m and sit · lower is quicker",
      }),
      measure("Walking speed", readings(seriesOf(view.series, "ten_metre_walk|||")), {
        unit: " m/s",
        decimals: 2,
        fill: (v) => v / 1.2,
        note: "Over 10 metres · higher is quicker",
      }),
    ],
    milestones: milestoneStatuses(view.views, days),
    summaries: [
      "First visit: you walk 10 m with a stick and a helper close by. Plan: sit-to-stand and standing balance, every day.",
      "Steadier standing up today. Keep the sit-to-stand; side steps at the kitchen counter join your plan.",
      "You walked 10 m with your stick on your own: milestone reached. Next, the walk to the gate.",
      "Up and Go is quicker again. Practise the walk to the gate with your stick, with someone nearby.",
    ],
    plan: ["Sit to stand", "Side steps at the counter", "Walk to the gate with your stick"],
  };
}

const WALKING_WITH_HELP: Record<string, { text: string; fill: number }> = {
  achieved: { text: "Yes", fill: 1 },
  emerging: { text: "Starting", fill: 0.5 },
};

function peds(profile: ShowcaseProfile): Built {
  const { person, view, exams } = samplePeds();
  const reached = seriesOf(view.series, "peds_milestones_achieved|||");
  const days = reviewDays(reached);
  const values = readings(reached);
  const examsInOrder = [...exams].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const walking = examsInOrder.map((e) => WALKING_WITH_HELP[e.findings.milestones?.walking_with_help?.status ?? ""] ?? { text: "Not yet", fill: 0 });
  const weeksEarly = 40 - SAMPLE_PEDS_WEEKS_AT_BIRTH;
  return {
    name: person.name,
    line: `${profile.label} · ${person.conditionLine} · kept by her parent`,
    goalWhose: "the family’s",
    goal: view.goal?.goalText ?? "",
    headline: {
      metric: profile.headline.metric,
      of: `of ${profile.meter.max}`,
      max: profile.meter.max,
      values,
      printed: values.map((v) => printed(v, 0)),
      changes: changes(values, 0, (d) => `${d} more than at the first visit`),
      lowerIsBetter: profile.meter.lowerIsBetter,
      hint: "Set against the ages most children reach them, corrected for being born early.",
    },
    measures: [
      measure("Standing alone", readings(seriesOf(view.series, "peds_standing_seconds|||")), {
        unit: " s",
        decimals: 0,
        fill: (v) => v / 10,
        note: "Timed at each visit · milestone 10 s",
      }),
      {
        name: "Walking with help",
        values: walking.map((w) => w.text),
        unit: "",
        firstText: walking.map((_, r) => (r === 0 ? "First visit" : `First visit: ${walking[0].text}`)),
        fills: walking.map((w) => w.fill),
        note: "Holding a hand or the furniture",
      },
      {
        name: "Born early",
        values: days.map(() => String(weeksEarly)),
        unit: " weeks",
        firstText: days.map(() => `Born at ${SAMPLE_PEDS_WEEKS_AT_BIRTH} weeks`),
        fills: days.map(() => 1),
        note: "Her age is corrected for it at every review",
      },
    ],
    milestones: milestoneStatuses(view.views, days),
    summaries: [
      "First visit: she sits well and is starting to crawl. Play on hands and knees, little and often.",
      "Crawling now, and pulling up to stand at the sofa. Play standing games while she holds on.",
      "Standing with help and trying steps along the sofa. Stand her at the low table for play.",
      "She stood alone today: first milestone reached. Next, standing a little longer.",
    ],
    plan: ["Standing play at the table", "Steps along the sofa", "Squat to pick up a toy"],
  };
}

function geriatric(profile: ShowcaseProfile): Built {
  const { person, view } = sampleGeriatric();
  const tugSeries = seriesOf(view.series, "tug|||");
  const days = reviewDays(tugSeries);
  // Tests in the safer range at each review: the product's own STEADI
  // judgement of the readings taken up to that day.
  const values = days.map(
    (day) =>
      latestSteadiTests(
        view.points.filter((p) => p.measuredAt.slice(0, 10) <= day),
        view.person
      ).filter((t) => t.higherRisk === false).length
  );
  return {
    name: person.name,
    line: `${profile.label} · ${person.conditionLine}`,
    goalWhose: "your own",
    goal: view.goal?.goalText ?? "",
    headline: {
      metric: profile.headline.metric,
      of: `of ${profile.meter.max}`,
      max: profile.meter.max,
      values,
      printed: values.map((v) => printed(v, 0)),
      changes: changes(values, 0, (d) => `${d} more in the safer range than at the first visit`),
      lowerIsBetter: profile.meter.lowerIsBetter,
      hint: "Four short tests of balance, strength and walking, each against its safer line.",
    },
    measures: [
      measure("Up and Go", readings(tugSeries), {
        unit: " s",
        decimals: 1,
        fill: (v) => (20 - v) / 14,
        note: `Safer range: under ${STEADI_TUG_SECONDS} s`,
      }),
      measure("Chair stands", readings(seriesOf(view.series, "chair_stand_30s|||")), {
        unit: " in 30 s",
        decimals: 0,
        fill: (v) => v / 20,
        note: "Standing up from a chair, arms crossed",
      }),
      measure("Walking speed", readings(seriesOf(view.series, "gait_speed_4m|||")), {
        unit: " m/s",
        decimals: 2,
        fill: (v) => v / 1.4,
        note: `Safer range: ${STEADI_GAIT_SPEED_MPS} m/s or faster`,
      }),
    ],
    milestones: milestoneStatuses(view.views, days),
    summaries: [
      "First visit: three falls this year, and unsteady on the turn. Plan: sit-to-stand from a firm chair and balance at the kitchen counter, every day.",
      "Getting up from the chair more easily. Keep the sit-to-stand; heel raises at the counter join your plan.",
      "You held heel to toe for 10 seconds: milestone reached. Next, walking to the kitchen without the frame.",
      "Stand, walk and sit back is quicker: another milestone reached. Practise the walk to the kitchen, with someone nearby.",
    ],
    plan: ["Sit to stand", "Heel raises at the counter", "Heel-to-toe walking"],
  };
}

function cardio(profile: ShowcaseProfile): Built {
  const { person, view } = sampleCardio();
  const walk = seriesOf(view.series, "six_minute_walk|||");
  const days = reviewDays(walk);
  const values = readings(walk);
  return {
    name: person.name,
    line: `${profile.label} · recovering after heart bypass surgery`,
    goalWhose: "your own",
    goal: view.goal?.goalText ?? "",
    headline: {
      metric: profile.headline.metric,
      of: "metres",
      max: profile.meter.max,
      values,
      printed: values.map((v) => printed(v, 0)),
      changes: changes(values, 0, (d) => `${d} m further than your first visit`),
      lowerIsBetter: profile.meter.lowerIsBetter,
      hint: "How far you walk in six minutes, at your own pace.",
    },
    measures: [
      measure("Breathlessness", readings(seriesOf(view.series, "breathlessness_nrs|after_test||")), {
        unit: "/10",
        decimals: 0,
        fill: (v) => v / 10,
        note: "After the walk · lower is easier",
      }),
      measure("Resting heart rate", readings(seriesOf(view.series, "resting_heart_rate|||")), {
        unit: " bpm",
        decimals: 0,
        fill: (v) => v / 100,
        note: "Taken sitting, before the walk",
      }),
    ],
    milestones: milestoneStatuses(view.views, days),
    summaries: [
      "First visit: the six-minute walk, your oxygen and your heart rate, set as your starting line. Plan: two easy walks a day.",
      "Further than last time, and less breathless after the walk. Keep the two daily walks; add five minutes to one of them.",
      "You walked 10 minutes without stopping: milestone reached. Next, the six-minute walk milestone.",
      "Further again, and your heart rate at rest is lower. Stairs practice joins your plan, one flight at a time.",
    ],
    plan: ["Two easy walks a day", "Seated arm and leg exercises", "One flight of stairs, slowly"],
  };
}

const BUILD: Record<ShowcaseSpecialty, (p: ShowcaseProfile) => Built> = {
  ortho,
  neuro,
  pediatrics: peds,
  geriatric,
  cardiopulmonary: cardio,
};

/** One dashboard per kind of care offered, in the showcase's order. */
export function progressDashboards(profiles: readonly ShowcaseProfile[]): ProgressDashboard[] {
  return profiles.map((p) => ({ ...BUILD[p.specialty](p), specialty: p.specialty, careLabel: p.label, accent: ACCENT[p.specialty] }));
}
