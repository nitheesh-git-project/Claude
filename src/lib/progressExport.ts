// The goal, steps and measures of a patient's record as plain strings for the
// PDF export (healthProfilePdf.ts). Shaped here so the PDF module draws text
// and never learns the registry, and so the wording is tested without
// building a document. Every date goes through formatDateTime.ts (the
// clinic's zone).

import { measureReading } from "@/lib/patientReading";
import { shapeMilestones, type CareGoal, type CareMilestone } from "@/lib/careGoals";
import { formatClinicDate } from "@/lib/formatDateTime";
import { MILESTONE_STATUS_LABEL } from "@/lib/milestones";
import { outcomeMeasure, type ProfileKind } from "@/lib/outcomeMeasures";
import { buildMeasureSeries, measureTableRows, readFromLabel, type MeasurementPoint, type SeriesPoint } from "@/lib/outcomeSeries";
import { IMAGE_ESTIMATE_LABEL } from "@/lib/angleMeasure";
import { linkSummary } from "@/lib/milestonePlanner";
import { changeWord, seriesName } from "@/lib/progressView";
import type { CareStatusState } from "@/lib/careStatus";
import { PROFILE_STATUS_LABEL } from "@/lib/profileStatus";

export type ProgressExport = {
  /** The phase the physiotherapist set and the status overrule in force, as text. */
  care: {
    phase: { name: string; setOn: string } | null;
    override: { statusLabel: string; reason: string; setOn: string } | null;
    /** "Where things stand" as the physiotherapist wrote it, or null when
     *  nobody has. The generated wording is never exported: a document
     *  handed to another clinician carries only what a person wrote. */
    summary: { text: string; setOn: string; byClinic: boolean } | null;
  };
  goal: { text: string; targetDate: string | null; status: string } | null;
  milestones: { title: string; criterion: string; status: string; when: string; measure: string | null }[];
  measures: { name: string; first: string; now: string; goal: string; change: string; reviews: number }[];
};

const GOAL_STATUS: Record<CareGoal["status"], string> = { active: "In progress", achieved: "Achieved", closed: "Closed" };

/**
 * What the export prints. The goal is the active one, else the most recently
 * written (a patient whose goal was achieved still hands over what it was).
 * Steps are that goal's, in the profile's own order. Measures are the
 * measures table: first, latest and goal for every line on the record, with
 * the registry's own judgement of the change (a move inside the measurement
 * error reads "No real change").
 */

/** The marks a reading carries in the PDF: a photo estimate, a vital sign
 *  read off the patient's own device on video. */
function provenance(point: SeriesPoint): string {
  const marks: string[] = [];
  if (point.estimatedFromImage) marks.push(IMAGE_ESTIMATE_LABEL.toLowerCase());
  const device = readFromLabel(point);
  if (device) marks.push(device.toLowerCase());
  return marks.length ? ` ${marks.join(", ")}` : "";
}
export function buildProgressExport(input: {
  profileKind: ProfileKind;
  points: readonly MeasurementPoint[];
  goals: readonly CareGoal[];
  milestones: readonly CareMilestone[];
  nowMs: number;
  /** What loadCareStatus read (shapeCareStatus); omitted only by a caller with none. */
  careStatus?: CareStatusState;
}): ProgressExport {
  const goal = input.goals.find((g) => g.status === "active") ?? [...input.goals].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0] ?? null;
  const steps = goal ? input.milestones.filter((m) => m.goalId === goal.id) : [];

  const milestones = shapeMilestones(steps, input.points, input.nowMs).map(({ milestone, derived, overdue }) => {
    const reached = derived.status === "reached";
    const when = reached
      ? milestone.reachedAt
        ? `Reached ${formatClinicDate(milestone.reachedAt)}`
        : "Reached"
      : milestone.targetDate
        ? `Target ${formatClinicDate(milestone.targetDate)}${overdue ? " (past its date)" : ""}`
        : "";
    return {
      title: milestone.title,
      criterion: milestone.criterion,
      status: MILESTONE_STATUS_LABEL[derived.status],
      when,
      measure: linkSummary(milestone),
    };
  });

  const series = buildMeasureSeries(input.points, { profileKind: input.profileKind });
  const rows = measureTableRows(series, input.milestones, { profileKind: input.profileKind });
  const measures = rows.map((row) => {
    const m = outcomeMeasure(row.measureKey);
    const reading = (v: number) => measureReading(row.measureKey, v, row.decimals, row.unit);
    const point = (p: SeriesPoint) => (p.bottom != null ? `${p.value}/${p.bottom} mmHg` : reading(p.value));
    const when = (iso: string) => formatClinicDate(iso);
    return {
      name: seriesName(
        { label: row.label, plainName: row.label, variantLabel: row.variantLabel, side: row.side, medicationState: row.medicationState },
        "clinician"
      ),
      first: `${point(row.first)} (${when(row.first.measuredAt)})${provenance(row.first)}`,
      now: row.reviews > 1 ? `${point(row.now)} (${when(row.now.measuredAt)})${provenance(row.now)}` : "First reading",
      goal: row.goal ? `${reading(row.goal.value)}${row.goal.reached ? " (reached)" : ""}` : "Not set",
      change: row.change === null ? (m ? "First reading" : "Not judged") : changeWord(row.change),
      reviews: row.reviews,
    };
  });

  const phase = input.careStatus?.phase ?? null;
  const override = input.careStatus?.override ?? null;
  const summary = input.careStatus?.summary ?? null;

  return {
    care: {
      phase: phase ? { name: phase.phase, setOn: formatClinicDate(phase.setAt) } : null,
      override: override
        ? { statusLabel: PROFILE_STATUS_LABEL[override.status], reason: override.reason, setOn: formatClinicDate(override.setAt) }
        : null,
      summary: summary ? { text: summary.text, setOn: formatClinicDate(summary.setAt), byClinic: summary.setByRole === "admin" } : null,
    },
    goal: goal ? { text: goal.goalText, targetDate: goal.targetDate ? formatClinicDate(goal.targetDate) : null, status: GOAL_STATUS[goal.status] } : null,
    milestones,
    measures,
  };
}
