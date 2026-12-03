import {
  PAIN_MAP_REGIONS,
  latestAssessmentByRegionSide,
  painBand,
  painTrend,
  type PainAssessmentRow,
  type PainBand,
  type PainTrend,
} from "@/lib/painMap";
import {
  countAnswered,
  countedQuestions,
  isAnswered,
  parseAreaPain,
  parseMultiSelect,
  type IntakeQuestion,
} from "@/lib/conditionIntake";
import { clinicDateKey } from "@/lib/clinicWeek";
import type { ConditionSpecialty } from "@/lib/conditionSpecialty";
import { katzFromIntake } from "@/lib/geriatricRisk";
import { mmrcGradeFromIntake } from "@/lib/cardioSafety";

// The reading layer of the Health Profile: everything the patient's page
// shows at a glance is derived here rather than inside a component, same
// rule as pricing/adminMetrics (see AGENTS.md, "Business math lives in
// dependency-free src/lib modules"). Nothing in this file touches
// Supabase or React -- it takes rows in and gives numbers out.

export type RegionStanding = {
  key: string; // "region:side", the same key latestAssessmentByRegionSide uses
  label: string; // "Knee (left)"
  percent: number;
  band: PainBand;
  trend: PainTrend;
  assessedAt: string;
};

/** Latest clinical standing per assessed region, worst first -- the order
 *  a patient (and a therapist opening their chart) actually wants: what
 *  hurts most, not which body part sorts first alphabetically. */
export function regionStandings(assessments: PainAssessmentRow[]): RegionStanding[] {
  const latestByKey = latestAssessmentByRegionSide(assessments);
  const standings: RegionStanding[] = [];

  for (const [key, latest] of latestByKey) {
    const [regionKey, side] = key.split(":");
    const def = PAIN_MAP_REGIONS.find((r) => r.key === regionKey);
    const history = assessments
      .filter((a) => a.region === regionKey && a.side === side)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    const previous = history[1] ?? null;
    standings.push({
      key,
      label: def ? `${def.label}${def.paired && side !== "na" ? ` (${side})` : ""}` : regionKey,
      percent: latest.pain_percent,
      band: painBand(latest.pain_percent),
      trend: painTrend(latest.pain_percent, previous?.pain_percent ?? null),
      assessedAt: latest.created_at,
    });
  }

  return standings.sort((a, b) => b.percent - a.percent);
}

export type PainTrendPoint = { date: string; percent: number; regions: number };

/** Readings further apart than this belong to different exams. */
const EXAM_GAP_MS = 60 * 60_000;

/**
 * One point per exam, oldest to newest: the patient's overall pain after
 * that exam -- the average of the latest reading for every area recorded so
 * far, so an area not re-checked this time keeps its last score rather than
 * dropping out and faking a change.
 *
 * It used to be one point per calendar day, averaging that day's readings.
 * A second exam on the same day then folded into the first: the old value
 * vanished from the line and the patient saw no change where there was one.
 * An exam ends when readings are more than an hour apart, or when an area
 * already scored in it is scored again -- a re-score is a new measurement,
 * however soon it follows the last.
 *
 * Averaging rather than plotting every region separately is deliberate: on
 * a patient's own dashboard the question is "am I getting better?", which is
 * one line, not seventeen. Per-region detail stays a tap away on the body map.
 */
export function painTrendSeries(assessments: PainAssessmentRow[]): PainTrendPoint[] {
  const sorted = [...assessments].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );
  const latest = new Map<string, number>();
  const points: PainTrendPoint[] = [];
  let examKeys = new Set<string>();
  let lastMs: number | null = null;

  const close = (at: string) => {
    const values = [...latest.values()];
    points.push({
      date: at,
      percent: Math.round(values.reduce((sum, v) => sum + v, 0) / values.length),
      regions: examKeys.size,
    });
  };

  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    const ms = new Date(a.created_at).getTime();
    const key = `${a.region}:${a.side}`;
    if (lastMs !== null && (ms - lastMs > EXAM_GAP_MS || examKeys.has(key))) {
      close(sorted[i - 1].created_at);
      examKeys = new Set();
    }
    latest.set(key, a.pain_percent);
    examKeys.add(key);
    lastMs = ms;
  }
  if (sorted.length > 0) close(sorted[sorted.length - 1].created_at);
  return points;
}

/** Completion, the one figure every specialty's snapshot strip needs and
 *  the only part of this module that is specialty-agnostic. */
export type IntakeCompletion = {
  answered: number;
  totalQuestions: number;
  /** 0-100, for the completeness ring. */
  completionPercent: number;
};

export function intakeCompletion({
  questions,
  data,
}: {
  questions: IntakeQuestion[];
  data: Record<string, string>;
}): IntakeCompletion {
  const total = countedQuestions(questions, data).length;
  const answered = countAnswered(questions, data);
  return {
    answered,
    totalQuestions: total,
    completionPercent: total === 0 ? 0 : Math.round((answered / total) * 100),
  };
}

// The ORTHOPAEDIC snapshot. It mixes the patient's own 0-10 self-report
// with the therapist's clinical Pain Map percentages, which is why it is
// the only one of the three that reads `assessments` at all -- the Pain
// Map is an ortho-only layer, and the neuro and paediatric snapshots
// below are built from the intake alone.
export type OrthoSnapshot = IntakeCompletion & {
  /** The patient's own 0-10 answer from the intake, or null if unanswered. */
  selfSeverity: number | null;
  /** How many areas the patient marked as painful themselves. */
  selfAreas: number;
  /** Average of the latest clinical percentage across every assessed
   *  region, or null before the first exam. */
  clinicalPercent: number | null;
  clinicalBand: PainBand | null;
  /** Direction of that average against the previous assessment day. */
  clinicalTrend: PainTrend | null;
  regionsAssessed: number;
  lastAssessedAt: string | null;
};

export function orthoSnapshot({
  questions,
  data,
  assessments,
}: {
  questions: IntakeQuestion[];
  data: Record<string, string>;
  assessments: PainAssessmentRow[];
}): OrthoSnapshot {
  const standings = regionStandings(assessments);
  const trend = painTrendSeries(assessments);
  // Newest assessment by date, which is not standings[0] -- those are
  // ordered worst-pain-first, and the worst region may be the one that
  // was examined weeks ago.
  const lastAssessedAt = assessments.reduce<string | null>(
    (newest, a) => (!newest || a.created_at > newest ? a.created_at : newest),
    null
  );
  const latestPoint = trend[trend.length - 1] ?? null;
  const previousPoint = trend[trend.length - 2] ?? null;
  const severityRaw = Number.parseInt(data.severity ?? "", 10);

  return {
    ...intakeCompletion({ questions, data }),
    selfSeverity: Number.isFinite(severityRaw) ? severityRaw : null,
    selfAreas: parseAreaPain(data.area_pain).length,
    clinicalPercent: latestPoint?.percent ?? null,
    clinicalBand: latestPoint ? painBand(latestPoint.percent) : null,
    clinicalTrend: latestPoint ? painTrend(latestPoint.percent, previousPoint?.percent ?? null) : null,
    regionsAssessed: standings.length,
    lastAssessedAt,
  };
}

// --- Neurological ---------------------------------------------------------

export type NeuroSnapshot = IntakeCompletion & {
  /** The patient's own 0-10 independence answer -- this specialty's
   *  trended figure, standing where the ortho pain score stands. */
  independence: number | null;
  /** How they get around indoors, verbatim from the answer. */
  mobility: string | null;
  /** How many of the symptom checklist are ticked. */
  symptomCount: number;
  /** The falls answer, verbatim, or null if unanswered. */
  falls: string | null;
  affectedSide: string | null;
};

export function neuroSnapshot({
  questions,
  data,
}: {
  questions: IntakeQuestion[];
  data: Record<string, string>;
}): NeuroSnapshot {
  const independenceRaw = Number.parseInt(data.neuro_independence ?? "", 10);
  const text = (key: string) => {
    const value = (data[key] ?? "").trim();
    return value || null;
  };
  return {
    ...intakeCompletion({ questions, data }),
    independence: Number.isFinite(independenceRaw) ? independenceRaw : null,
    mobility: text("neuro_mobility"),
    symptomCount: parseMultiSelect(data.neuro_symptoms).length,
    falls: text("neuro_falls"),
    affectedSide: text("neuro_affected_side"),
  };
}

// --- Paediatric -----------------------------------------------------------

export type PediatricsSnapshot = IntakeCompletion & {
  /** Milestones ticked and how many there are to tick -- this specialty's
   *  trended figure, standing where the ortho pain score stands. */
  milestonesReached: number;
  milestonesTotal: number;
  birthHistory: string | null;
  diagnosis: string | null;
  /** Who answered, for the "speaking for" line. Null when the caregiver
   *  pre-step has not been filled. */
  caregiver: { name: string; relationship: string } | null;
};

export function pediatricsSnapshot({
  questions,
  data,
}: {
  questions: IntakeQuestion[];
  data: Record<string, string>;
}): PediatricsSnapshot {
  const text = (key: string) => {
    const value = (data[key] ?? "").trim();
    return value || null;
  };
  const milestoneQuestion = questions.find((q) => q.key === "peds_milestones");
  const caregiverName = text("peds_caregiver_name");
  return {
    ...intakeCompletion({ questions, data }),
    milestonesReached: parseMultiSelect(data.peds_milestones).length,
    milestonesTotal: milestoneQuestion?.options?.length ?? 0,
    birthHistory: text("peds_birth_history"),
    diagnosis: text("peds_diagnosis"),
    caregiver: caregiverName
      ? { name: caregiverName, relationship: text("peds_caregiver_relationship") ?? "" }
      : null,
  };
}

// --- The progress line read from the intake ---------------------------------
//
// Ortho gets its trend from the Pain Map (painTrendSeries above). Neuro and
// paediatrics trend their headline intake answer instead -- independence,
// milestones -- which is what the patient themself reports. (Neuro now also
// has its own examination chart, src/lib/neuroExam.ts, which shows the
// clinician's change-since-last-exam on the exam card; this line stays the
// patient's own measure.)
//
// The series comes free from data already on file: every approved
// submission is a dated row in condition_change_requests, so the figure
// each specialty already treats as its headline can be read back out of
// them in order. No new table, no cron.
export type IntakeTrendRow = {
  proposed_data: Record<string, string> | null;
  reviewed_at: string | null;
  created_at: string;
  status: string;
};

export type IntakeTrendPoint = {
  date: string;
  /** 0-10 for neuro (independence), 0-N for paediatrics (milestones), 0-6
   *  for geriatric (Katz activities done without help), 0-4 for
   *  cardiopulmonary (the mMRC breathlessness grade, lower is better). */
  value: number;
};

/** The intake answer each non-orthopaedic type trends over its approved
 *  submissions. */
function intakeTrendValue(specialty: Exclude<ConditionSpecialty, "ortho">, data: Record<string, string>): number {
  switch (specialty) {
    case "neuro":
      return Number.parseInt(data.neuro_independence ?? "", 10);
    case "pediatrics":
      return data.peds_milestones ? parseMultiSelect(data.peds_milestones).length : NaN;
    case "geriatric":
      return katzFromIntake(data)?.score ?? NaN;
    case "cardiopulmonary":
      return mmrcGradeFromIntake(data) ?? NaN;
    default: {
      const exhaustive: never = specialty;
      return exhaustive;
    }
  }
}

export function intakeTrendSeries(
  rows: IntakeTrendRow[],
  specialty: Exclude<ConditionSpecialty, "ortho">
): IntakeTrendPoint[] {
  const points: IntakeTrendPoint[] = [];
  for (const row of rows) {
    if (row.status !== "approved" || !row.proposed_data) continue;
    const at = row.reviewed_at ?? row.created_at;
    if (!at || Number.isNaN(Date.parse(at))) continue;
    const value = intakeTrendValue(specialty, row.proposed_data);
    // A submission that did not answer the headline question tells us
    // nothing about the trend, so it is skipped rather than plotted as a
    // zero -- which would read as a collapse.
    if (!Number.isFinite(value)) continue;
    // The clinic's calendar day, not the UTC one: `at.slice(0, 10)` put a
    // submission made at 1 AM on the 5th (IST) on the 4th, and the chart then
    // printed the 4th. A point is a day a person would name in this clinic.
    points.push({ date: clinicDateKey(at), value });
  }
  // One point per day, last submission of that day wins.
  const byDate = new Map<string, number>();
  for (const p of points) byDate.set(p.date, p.value);
  return Array.from(byDate.entries())
    .map(([date, value]) => ({ date, value }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

// --- Who answered what ----------------------------------------------------
//
// The patient's record is now written by two people: their therapist fills
// it in at the first session, and the patient corrects and adds to it
// afterwards. A screen that shows "3 of 7 answered" over a primary button
// reading "Add the missing answers" -- with nothing saying a clinician
// wrote those three, and some of the rest optional -- reads as a to-do list
// the patient is behind on.
//
// No new column is needed to fix that. Every approved submission is already
// a dated condition_change_requests row carrying `proposed_data` and
// `submitted_by_role`, so walking them newest-first and taking the first
// row that set a given key gives that answer's author exactly. A
// profile-level `last_submitted_role` cannot: it describes the last write
// to the whole record, so one patient edit would re-attribute every answer
// the therapist made.
export type AnswerAuthor = "patient" | "therapist" | "admin";

export type AuthorshipRow = {
  proposed_data: Record<string, string> | null;
  submitted_by_role: string | null;
  status: string;
  reviewed_at: string | null;
  created_at: string;
};

export function answerAuthorship(rows: AuthorshipRow[]): Map<string, AnswerAuthor> {
  const byKey = new Map<string, AnswerAuthor>();
  const newestFirst = [...rows]
    .filter((r) => r.status === "approved" && r.proposed_data)
    .sort((a, b) =>
      (b.reviewed_at ?? b.created_at).localeCompare(a.reviewed_at ?? a.created_at)
    );

  for (const row of newestFirst) {
    const role = row.submitted_by_role;
    if (role !== "patient" && role !== "therapist" && role !== "admin") continue;
    for (const [key, value] of Object.entries(row.proposed_data ?? {})) {
      // Only a non-empty answer claims authorship -- a submission that left
      // a question blank did not answer it, and must not take credit for
      // whoever filled it in earlier.
      if (byKey.has(key) || typeof value !== "string" || !value.trim()) continue;
      byKey.set(key, role);
    }
  }
  return byKey;
}

/** How the answered questions split between the patient and their
 *  clinicians, for the "3 answered with your therapist" line. */
export function authorshipSplit(
  questions: IntakeQuestion[],
  data: Record<string, string>,
  authorship: Map<string, AnswerAuthor>
): { byPatient: number; byClinician: number; unanswered: number } {
  let byPatient = 0;
  let byClinician = 0;
  let unanswered = 0;
  for (const q of countedQuestions(questions, data)) {
    if (!isAnswered(q, data)) {
      unanswered++;
      continue;
    }
    if (authorship.get(q.key) === "patient") byPatient++;
    else byClinician++;
  }
  return { byPatient, byClinician, unanswered };
}
