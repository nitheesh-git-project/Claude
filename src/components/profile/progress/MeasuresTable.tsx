import { measureReading, patientMeasureReading } from "@/lib/patientReading";
import { subjectWords, type ProfileSubject } from "@/lib/childVoice";
import { IMAGE_ESTIMATE_LABEL } from "@/lib/angleMeasure";
import { formatClinicDateShort } from "@/lib/formatDateTime";
import { outcomeMeasure } from "@/lib/outcomeMeasures";
import { readFromLabel, type MeasureTableRow } from "@/lib/outcomeSeries";
import { describeDelta } from "@/lib/progressChart";
import { shortSeriesLabel } from "@/lib/measureLabels";
import { changeWord, seriesName, type Voice } from "@/lib/progressView";

const CHANGE_CLASS: Record<NonNullable<MeasureTableRow["change"]>, string> = {
  better: "text-emerald-700",
  worse: "text-red-700",
  no_change: "text-slate-600",
  changed: "text-slate-600",
};

const ESTIMATE_NOTE = "One end is a photo estimate, good to about 5 to 10 degrees.";

/**
 * First, now, goal and change for every measure on the record
 * (`measureTableRows`). Where there is room it is a table, the measure's name
 * a row header so a screen reader reads each value with its measure. In a
 * box narrower than 32rem (a phone) each measure is an entry of its own (a
 * card for a clinician, a plain divided row for the patient), the
 * latest reading first and largest: the five-column table put it past the
 * right edge, behind a sideways scroll. The box decides, not the screen, so
 * a narrow column on a laptop gets the cards too. Only one is ever shown,
 * to eyes and to a screen reader. Change is always a word
 * as well as a colour, and a move inside the measurement error reads "No
 * real change" - never green.
 */
export default function MeasuresTable({ rows, voice, subject = "self" }: { rows: MeasureTableRow[]; voice: Voice; subject?: ProfileSubject }) {
  const clinician = voice === "clinician";
  const w = subjectWords(subject, voice);
  if (rows.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-4 py-5 text-sm text-slate-600">
        {voice === "clinician"
          ? "No measurements recorded yet."
          : w("Your measurements appear here after your first review.")}
      </p>
    );
  }

  const lines = rows.map((row) => ({
    measureKey: row.measureKey,
    variant: row.variant,
    side: row.side,
    medicationState: row.medicationState,
    label: row.label,
    plainName: outcomeMeasure(row.measureKey)?.plainName ?? row.label,
    variantLabel: row.variantLabel,
  }));
  const labels = new Map(
    rows.map((row, i) => [row.seriesKey, { short: shortSeriesLabel(lines[i], voice, lines), full: seriesName(lines[i], voice) }])
  );

  const say = (row: MeasureTableRow, v: number) =>
    clinician ? measureReading(row.measureKey, v, row.decimals, row.unit) : patientMeasureReading(row, v, row.decimals, row.unit);
  const sayPoint = (row: MeasureTableRow, p: MeasureTableRow["now"]) => (p.bottom != null ? `${p.value}/${p.bottom} mmHg` : say(row, p.value));
  const deltaOf = (row: MeasureTableRow) =>
    row.change === null
      ? null
      : describeDelta({ first: row.first.value, now: row.now.value, decimals: row.decimals, unit: row.unit, change: row.change });
  const noChangeText = (row: MeasureTableRow) => (row.reviews < 2 ? "First reading" : row.stateUnrecorded ? "No change shown" : "Not judged");

  return (
    <div className="@container">
    <ul className={`@lg:hidden ${clinician ? "space-y-2.5" : "divide-y divide-slate-200"}`} data-testid="measures-cards">
      {rows.map((row) => {
        const reading = (v: number) => say(row, v);
        const delta = deltaOf(row);
        const again = row.reviews >= 2;
        return (
          <li key={row.seriesKey} className={`text-sm ${clinician ? "rounded-xl border border-slate-200 bg-white p-3.5" : "py-4 first:pt-0 last:pb-0"}`}>
            <p className="font-semibold text-slate-900 [overflow-wrap:anywhere]">
              {labels.get(row.seriesKey)?.short}
              <span className="sr-only"> ({labels.get(row.seriesKey)?.full})</span>
            </p>
            {row.stateUnrecorded && <p className="text-xs text-slate-700">State not recorded</p>}
            <div className="mt-1.5 flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
              <div className="min-w-0">
                <p className="font-display text-2xl font-extrabold leading-tight text-slate-900 [overflow-wrap:anywhere]">
                  <span className="sr-only">Now </span>
                  {sayPoint(row, row.now)}
                </p>
                <p className="text-xs text-slate-600">{formatClinicDateShort(row.now.measuredAt)}</p>
              </div>
              <div className="min-w-0 text-right">
                {row.change === null ? (
                  <p className="text-slate-600">{noChangeText(row)}</p>
                ) : (
                  <>
                    <p className={`font-semibold ${CHANGE_CLASS[row.change]}`}>{changeWord(row.change)}</p>
                    {delta && <p className="text-xs text-slate-600">{delta.text}</p>}
                  </>
                )}
              </div>
            </div>
            {row.now.estimatedFromImage && <p className="text-xs font-semibold text-amber-900">{IMAGE_ESTIMATE_LABEL}</p>}
            {readFromLabel(row.now) && <p className="text-xs text-slate-600">{readFromLabel(row.now)}</p>}
            {(again || row.goal) && (
              <dl className="mt-2.5 flex flex-wrap gap-x-6 gap-y-1 border-t border-slate-100 pt-2.5">
                {again && (
                  <div className="flex flex-wrap items-baseline gap-x-1.5">
                    <dt className="text-xs text-slate-600">First</dt>
                    <dd className="text-slate-800">
                      <span className="font-semibold">{sayPoint(row, row.first)}</span>
                      <span className="text-xs text-slate-600"> on {formatClinicDateShort(row.first.measuredAt)}</span>
                      {row.first.estimatedFromImage && <span className="block text-xs font-semibold text-amber-900">{IMAGE_ESTIMATE_LABEL}</span>}
                      {readFromLabel(row.first) && <span className="block text-xs text-slate-600">{readFromLabel(row.first)}</span>}
                    </dd>
                  </div>
                )}
                {row.goal && (
                  <div className="flex flex-wrap items-baseline gap-x-1.5">
                    <dt className="text-xs text-slate-600">Goal</dt>
                    <dd className="text-slate-800">
                      <span className="font-semibold">{reading(row.goal.value)}</span>
                      {row.goal.reached && <span className="text-xs font-semibold text-emerald-700"> Reached</span>}
                    </dd>
                  </div>
                )}
              </dl>
            )}
            {row.change !== null && (row.first.estimatedFromImage || row.now.estimatedFromImage) && (
              <p className="mt-1.5 text-xs text-slate-600">{ESTIMATE_NOTE}</p>
            )}
          </li>
        );
      })}
    </ul>
    <div className={`hidden overflow-x-auto @lg:block ${clinician ? "rounded-xl border border-slate-200 bg-white" : ""}`}>
      <table className="w-full min-w-[30rem] border-collapse text-left text-sm">
        <caption className="sr-only">First, latest and goal reading for each measure</caption>
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
            <th scope="col" className="px-3 py-2.5">
              Measure
            </th>
            <th scope="col" className="px-3 py-2.5">
              First
            </th>
            <th scope="col" className="px-3 py-2.5">
              Now
            </th>
            <th scope="col" className="px-3 py-2.5">
              Goal
            </th>
            <th scope="col" className="px-3 py-2.5">
              Change
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const reading = (v: number) => say(row, v);
            const delta = deltaOf(row);
            return (
              <tr key={row.seriesKey} className="border-b border-slate-100 last:border-0 align-top">
                <th scope="row" className="px-3 py-3 font-semibold text-slate-900 [overflow-wrap:anywhere]">
                  {labels.get(row.seriesKey)?.short}
                  {row.stateUnrecorded && <span className="block text-xs font-normal text-slate-700">State not recorded</span>}
                  <span className="sr-only"> ({labels.get(row.seriesKey)?.full})</span>
                </th>
                <td className="px-3 py-3 text-slate-800">
                  {sayPoint(row, row.first)}
                  <span className="block text-xs text-slate-600">{formatClinicDateShort(row.first.measuredAt)}</span>
                  {row.first.estimatedFromImage && <span className="block text-xs font-semibold text-amber-900">{IMAGE_ESTIMATE_LABEL}</span>}
                  {readFromLabel(row.first) && <span className="block text-xs text-slate-600">{readFromLabel(row.first)}</span>}
                </td>
                <td className="px-3 py-3 font-semibold text-slate-900">
                  {sayPoint(row, row.now)}
                  <span className="block text-xs font-normal text-slate-600">{formatClinicDateShort(row.now.measuredAt)}</span>
                  {row.now.estimatedFromImage && <span className="block text-xs font-semibold text-amber-900">{IMAGE_ESTIMATE_LABEL}</span>}
                  {readFromLabel(row.now) && <span className="block text-xs text-slate-600">{readFromLabel(row.now)}</span>}
                </td>
                <td className="px-3 py-3 text-slate-800">
                  {row.goal ? (
                    <>
                      {reading(row.goal.value)}
                      {row.goal.reached && <span className="block text-xs font-semibold text-emerald-700">Reached</span>}
                    </>
                  ) : (
                    <span className="text-slate-600">Not set</span>
                  )}
                </td>
                <td className="px-3 py-3">
                  {row.change === null ? (
                    <span className="text-slate-600">{noChangeText(row)}</span>
                  ) : (
                    <>
                      <span className={`font-semibold ${CHANGE_CLASS[row.change]}`}>{changeWord(row.change)}</span>
                      {delta && <span className="block text-xs text-slate-600">{delta.text}</span>}
                      {(row.first.estimatedFromImage || row.now.estimatedFromImage) && (
                        <span className="block text-xs text-slate-600">{ESTIMATE_NOTE}</span>
                      )}
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
    </div>
  );
}
