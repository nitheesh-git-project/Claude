"use client";

import {
  defaultExamSide,
  examSideDiffers,
  examSideMismatchMessage,
  reportedSides,
  type ExamSide,
  type ReportedArea,
} from "@/lib/examSide";
import { useId, useMemo, useState, useTransition } from "react";
import OverlayPortal from "@/components/system/OverlayPortal";
import { useDialogChrome } from "@/lib/useDialogChrome";
import { useRouter } from "@/lib/useRouter";
import { debugNowHeaders } from "@/lib/debugNow";
import {
  PAIN_MAP_REGIONS,
  getDefaultQuestionsForRegion,
  groupExamQuestions,
  latestAssessmentByRegionSide,
  mergeQuestionOverrides,
  painBand,
  PAIN_BAND_LABEL,
  formatPainOutOfTen,
  regionRequiresSide,
  presetChosen,
  splitCoreQuestions,
  togglePresetAnswer,
  type PainAssessmentRow,
  type PainMapSide,
  type QuestionTemplate,
  type PainMapRegionKey,
  type QuestionOverrideRow,
} from "@/lib/painMap";
import { painChangeWords, painPercentFromScore } from "@/lib/painScale";
import PainScaleButtons from "@/components/profile/PainScaleButtons";
import BodyMapDiagram from "@/components/profile/BodyMapDiagram";

const BAND_STYLE: Record<string, string> = {
  low: "bg-emerald-100 text-emerald-700",
  mid: "bg-amber-100 text-amber-700",
  high: "bg-red-100 text-red-700",
};

/**
 * Recording one region's exam findings, on a surface of its own.
 *
 * This replaces a card that showed a body map, a 17-item region dropdown
 * that duplicated it, and all twenty questions at once - roughly 1,500px of
 * form with nothing telling you which region you were answering about. The
 * region is now chosen by tapping the body map (or the chips in step one
 * here), and it stays in the dialog's header the whole time you type.
 *
 * Grouped rather than paced one-question-at-a-time: the patient fills their
 * intake once and needs gentleness, while a therapist fills this after every
 * session and needs speed. Same principle - never a wall of fields - with
 * the treatment each audience actually benefits from.
 *
 * Six questions show up front (PAIN_EXAM_CORE_KEYS) and the rest fold under
 * "More questions", and every free-text question offers ready answers as
 * chips above its box (`presets`), so most of an exam is taps. The box stays
 * for anything the chips don't say.
 */
export default function PainExamDialog({
  endpoint,
  patientId,
  assessments,
  overridesByRegion,
  initialRegion,
  initialSide,
  reportedAreas = [],
  onClose,
}: {
  endpoint: string;
  patientId: string;
  assessments: PainAssessmentRow[];
  overridesByRegion: Record<string, QuestionOverrideRow[]>;
  initialRegion?: PainMapRegionKey | null;
  initialSide?: "left" | "right" | null;
  /** The areas the patient marked on their intake (`area_pain`), so the exam
   *  opens on their side and a different one is confirmed before saving. */
  reportedAreas?: ReportedArea[];
  onClose: () => void;
}) {
  const [region, setRegion] = useState<PainMapRegionKey | null>(initialRegion ?? null);
  // Never a guessed "left" (examSide.ts): the caller's side, else the one the
  // patient marked, else none until the therapist picks.
  const [side, setSide] = useState<ExamSide | null>(() =>
    defaultExamSide(initialRegion ?? null, reportedAreas, initialSide ?? null)
  );
  // An exam on a side the patient did not report is saved only once the
  // therapist confirms it -- flagged here, or by the route when this form
  // did not have the patient's answers.
  const [sideConfirmed, setSideConfirmed] = useState(false);
  const [serverMismatch, setServerMismatch] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  // The overall pain, picked on the eleven 0-10 buttons and stored times
  // ten. Nothing is picked until someone taps: the old slider sat at 0 and
  // saved "no pain" for an area nobody had scored.
  const [painScore, setPainScore] = useState<number | null>(null);
  const painPercent = painScore === null ? null : painPercentFromScore(painScore);
  const painLabelId = useId();
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  const needsSide = region ? regionRequiresSide(region) : false;
  const regionDef = region ? PAIN_MAP_REGIONS.find((r) => r.key === region) ?? null : null;

  const { core, moreGrouped, moreCount } = useMemo(() => {
    if (!region) return { core: [], moreGrouped: [], moreCount: 0 };
    const split = splitCoreQuestions(
      mergeQuestionOverrides(getDefaultQuestionsForRegion(region), overridesByRegion[region] ?? [])
    );
    return { core: split.core, moreGrouped: groupExamQuestions(split.more), moreCount: split.more.length };
  }, [region, overridesByRegion]);
  const moreAnswered = moreGrouped
    .flatMap((g) => g.questions)
    .filter((q) => (answers[q.key] ?? "").trim().length > 0).length;

  // What this region scored last time. Shown while recording, because the
  // whole reason these rows are append-only is to read a trend - and a
  // therapist comparing against last visit shouldn't have to close the form
  // to find the number.
  const previous = useMemo(() => {
    if (!region) return null;
    return (
      latestAssessmentByRegionSide(assessments).get(`${region}:${needsSide ? side ?? "" : "na"}`) ?? null
    );
  }, [assessments, region, side, needsSide]);

  function pickRegion(next: PainMapRegionKey) {
    setRegion(next);
    setAnswers({});
    setPainScore(null);
    setSide(defaultExamSide(next, reportedAreas));
    setSideConfirmed(false);
    setServerMismatch(null);
  }

  // Tapping a point on the figure picks the area and the side in one go.
  function pickPoint(next: PainMapRegionKey, tappedSide: PainMapSide) {
    pickRegion(next);
    if (tappedSide !== "na") setSide(tappedSide);
  }

  function chooseSide(next: ExamSide) {
    setSide(next);
    setSideConfirmed(false);
    setServerMismatch(null);
  }

  function setAnswer(key: string, value: string) {
    setAnswers((a) => ({ ...a, [key]: value }));
  }

  const reported = reportedSides(region, reportedAreas);
  const mismatchText =
    needsSide && side && examSideDiffers(region, side, reportedAreas)
      ? examSideMismatchMessage(side, reported)
      : serverMismatch;

  function submit() {
    if (!region) return;
    if (needsSide && !side) {
      setError("Choose the side you examined - left or right.");
      return;
    }
    if (mismatchText && !sideConfirmed) {
      setError("Confirm the side below before saving.");
      return;
    }
    if (painPercent === null) {
      setError("Choose the overall pain for this area, 0 to 10.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = await fetch(endpoint, {
        method: "POST",
        // The therapist route judges "has a session with them started" on
        // the debug bar's simulated clock, like the session card that
        // offered this exam -- see src/lib/debugClock.ts. Empty with no
        // simulation, and ignored by the admin route.
        headers: { "Content-Type": "application/json", ...debugNowHeaders() },
        body: JSON.stringify({
          patientId,
          region,
          side: needsSide ? side : undefined,
          sideConfirmed,
          answers: Object.entries(answers).map(([key, value]) => ({ key, value })),
          painPercent,
        }),
      });
      if (res.ok) {
        router.refresh();
        onClose();
      } else {
        const data = await res.json().catch(() => ({}));
        if (data.code === "exam_side_unconfirmed") {
          // The route knew the patient's side when this form did not: show
          // the confirmation and let the therapist answer it.
          setServerMismatch(data.error ?? "Confirm the side before it is saved.");
          setSideConfirmed(false);
          setError("Confirm the side below before saving.");
          return;
        }
        setError(data.error ?? "Could not save this exam. Please try again.");
      }
    });
  }

  const backRegions = PAIN_MAP_REGIONS.filter((r) => r.view === "back");
  const frontRegions = PAIN_MAP_REGIONS.filter((r) => r.view === "front");

  const titleId = useId();
  // Escape, the focus trap and focus restore come from the shared hook
  // rather than being hand-rolled per dialog -- see useDialogChrome.
  const { panelRef, dialogProps } = useDialogChrome({ onClose: onClose, labelledBy: titleId });

  return (
    <OverlayPortal>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm">
        <div
          ref={panelRef}
          {...dialogProps}
          className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
        >
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wide text-teal-700">
                Recording an exam
              </p>
              <h2 id={titleId} className="font-display text-lg font-bold text-slate-900">
                {regionDef
                  ? `${regionDef.label}${needsSide ? ` - ${side ?? "choose a side"}` : ""}`
                  : "Which area did you examine?"}
              </h2>
              {previous && (
                <p className="mt-1 text-xs text-slate-500">
                  Last time this area was{" "}
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      BAND_STYLE[painBand(previous.pain_percent)] ?? BAND_STYLE.mid
                    }`}
                  >
                    {formatPainOutOfTen(previous.pain_percent)} ·{" "}
                    {PAIN_BAND_LABEL[painBand(previous.pain_percent)]}
                  </span>
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="shrink-0 text-slate-500 transition hover:text-slate-700"
            >
              ✕
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-6 py-5">
            {/* Region chips instead of the old 17-item <select>: grouped by the
                same Back/Front split as the body map, so picking one here and
                tapping one there are recognisably the same act. */}
            {!region ? (
              <div className="space-y-5">
                <p className="text-xs text-slate-500">
                  Tap the spot you examined on the figure, or pick the area below.
                </p>
                <div data-testid="pain-exam-figure" className="mx-auto max-w-sm">
                  <BodyMapDiagram
                    latestByKey={latestAssessmentByRegionSide(assessments)}
                    interactive
                    onSelect={(r, sd) => pickPoint(r, sd)}
                  />
                </div>
                {[
                  ["Back of the body", backRegions],
                  ["Front of the body", frontRegions],
                ].map(([title, list]) => (
                  <div key={title as string}>
                    <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                      {title as string}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {(list as typeof PAIN_MAP_REGIONS).map((r) => (
                        <button
                          key={r.key}
                          type="button"
                          onClick={() => pickRegion(r.key)}
                          className="rounded-full border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-teal-400 hover:text-teal-700"
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setRegion(null)}
                    className="text-xs font-semibold text-teal-700 hover:underline"
                  >
                    ← Change area
                  </button>
                  {needsSide && (
                    <div className="inline-flex rounded-xl bg-slate-100 p-1">
                      {(["left", "right"] as const).map((s) => (
                        <button
                          key={s}
                          type="button"
                          aria-pressed={side === s}
                          onClick={() => chooseSide(s)}
                          className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold capitalize transition ${
                            side === s
                              ? "bg-white text-slate-800 shadow-sm"
                              : "text-slate-500 hover:text-slate-700"
                          }`}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {needsSide && reported.length > 0 && !mismatchText && side && (
                  <p className="text-xs text-slate-500">The patient reported the {reported.join(" and ")} side.</p>
                )}
                {mismatchText && (
                  <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-3 text-xs text-amber-900">
                    <p className="font-semibold">{mismatchText}</p>
                    <label className="mt-2 flex items-start gap-2">
                      <input
                        type="checkbox"
                        checked={sideConfirmed}
                        onChange={(e) => setSideConfirmed(e.target.checked)}
                        className="mt-0.5"
                      />
                      <span>I examined the {side ?? "chosen"} side, not the one the patient reported.</span>
                    </label>
                  </div>
                )}

                <p className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-500">
                  Nothing here is required - record what you checked and leave the rest. Saving adds a
                  new reading rather than editing the last one, so the patient sees a trend.
                </p>

                <section data-testid="pain-exam-core">
                  <h3 className="text-sm font-bold text-slate-800">The essentials</h3>
                  <p className="mb-3 text-[11px] text-slate-500">Tap a ready answer, type your own, or both.</p>
                  <div className="space-y-4">
                    {core.map((q) => (
                      <QuestionField key={q.key} q={q} value={answers[q.key] ?? ""} onChange={(v) => setAnswer(q.key, v)} />
                    ))}
                  </div>
                </section>

                {moreCount > 0 && (
                  <details data-testid="pain-exam-more" className="rounded-xl border border-slate-200 px-4">
                    <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-semibold text-slate-800">
                      More questions ({moreCount}){moreAnswered > 0 ? ` · ${moreAnswered} answered` : ""}
                    </summary>
                    <div className="space-y-6 pb-4 pt-2">
                      {moreGrouped.map(({ group, questions }) => (
                        <section key={group.title}>
                          <h3 className="text-sm font-bold text-slate-800">{group.title}</h3>
                          <p className="mb-3 text-[11px] text-slate-500">{group.blurb}</p>
                          <div className="space-y-4">
                            {questions.map((q) => (
                              <QuestionField key={q.key} q={q} value={answers[q.key] ?? ""} onChange={(v) => setAnswer(q.key, v)} />
                            ))}
                          </div>
                        </section>
                      ))}
                    </div>
                  </details>
                )}

                <section className="rounded-xl border border-slate-200 p-4">
                  <p id={painLabelId} className="mb-1 block text-sm font-bold text-slate-800">
                    Overall pain for this area, 0 to 10
                  </p>
                  {/* The same eleven buttons as the guided check's pain
                      step: out of ten, the way the patient rates their own
                      pain, and stored times ten as every reading is. */}
                  <p className="mb-3 text-[13px] text-slate-600">Tap the number the patient gives: 0 is no pain, 10 the worst they can imagine.</p>
                  <PainScaleButtons value={painScore} onChange={(n) => { setPainScore(n); setError(null); }} labelledBy={painLabelId} />
                  <p className="mt-2 text-[13px] font-semibold text-slate-600">
                    {painPercent === null ? "Not scored yet." : `${formatPainOutOfTen(painPercent)} · ${PAIN_BAND_LABEL[painBand(painPercent)]}`}
                    {previous && painPercent !== null && (
                      <span className="ml-2 font-normal text-slate-600">{painChangeWords(previous.pain_percent, painPercent)}</span>
                    )}
                  </p>
                </section>
              </div>
            )}
          </div>

          {region && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-6 py-4">
              {error ? (
                <span className="text-xs font-semibold text-red-600">{error}</span>
              ) : (
                <span className="text-xs text-slate-500">
                  Saves as a new reading - the patient sees it straight away.
                </span>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-500 transition hover:text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={submit}
                  disabled={isPending}
                  data-testid="pain-exam-save"
                  className="rounded-xl bg-teal-700 px-5 py-2 text-xs font-semibold text-white transition hover:bg-teal-800 disabled:opacity-60"
                >
                  {isPending ? "Saving…" : "Save exam"}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </OverlayPortal>
  );
}

/** One exam question: chips for a choice, eleven buttons for a 0-10 score,
 *  and for free text a row of ready answers above a box that stays editable. */
function QuestionField({
  q,
  value,
  onChange,
}: {
  q: QuestionTemplate;
  value: string;
  onChange: (value: string) => void;
}) {
  const labelId = useId();
  const chip = (active: boolean) =>
    `min-h-[36px] rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
      active ? "border-teal-600 bg-teal-50 text-teal-700" : "border-slate-200 text-slate-600 hover:border-teal-300"
    }`;
  return (
    <div role="group" aria-labelledby={labelId}>
      <p id={labelId} className="mb-1.5 block text-xs font-semibold text-slate-600">
        {q.text}
      </p>
      {q.inputType === "select" || q.inputType === "yes_no" ? (
        <div className="flex flex-wrap gap-2">
          {(q.inputType === "yes_no" ? ["Yes", "No"] : q.options ?? []).map((opt) => {
            const active = value === opt;
            return (
              <button key={opt} type="button" aria-pressed={active} onClick={() => onChange(active ? "" : opt)} className={chip(active)}>
                {opt}
              </button>
            );
          })}
        </div>
      ) : q.inputType === "scale_0_10" ? (
        <div className="flex flex-wrap gap-1.5">
          {Array.from({ length: 11 }, (_, i) => String(i)).map((n) => {
            const active = value === n;
            return (
              <button
                key={n}
                type="button"
                aria-pressed={active}
                onClick={() => onChange(active ? "" : n)}
                className={`h-11 w-11 rounded-lg border text-xs font-bold transition ${
                  active ? "border-teal-600 bg-teal-600 text-white" : "border-slate-200 text-slate-600 hover:border-teal-300"
                }`}
              >
                {n}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="space-y-2">
          {q.presets && q.presets.length > 0 && (
            <div className="flex flex-wrap gap-2" data-testid={`pain-exam-presets-${q.key}`}>
              {q.presets.map((preset) => {
                const active = presetChosen(value, preset);
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChange(togglePresetAnswer(value, preset))}
                    className={chip(active)}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
          )}
          <input
            type="text"
            value={value}
            aria-label={`${q.text} - your own words`}
            placeholder={q.presets?.length ? "Or type your own" : undefined}
            onChange={(e) => onChange(e.target.value)}
            className="w-full rounded-lg border border-slate-300 p-2 text-sm"
          />
        </div>
      )}
    </div>
  );
}
