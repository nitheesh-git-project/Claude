"use client";

import { useId, useMemo, useState } from "react";
import OverlayPortal from "@/components/system/OverlayPortal";
import { useDialogChrome } from "@/lib/useDialogChrome";
import {
  findMissingRequiredKeys,
  parseMultiSelect,
  serializeMultiSelect,
  toggleMultiSelectOption,
  visibleQuestions,
  type IntakeQuestion,
} from "@/lib/conditionIntake";
import {
  CONDITION_SPECIALTIES,
  TRIAGE_QUESTIONS,
  suggestSpecialtyFromTriage,
  type ConditionSpecialty,
} from "@/lib/conditionSpecialty";

/**
 * Triage: the four questions a therapist asks at first contact, and the
 * choice of which condition type this patient's record is.
 *
 * All at once with headings, not one question at a time. That inverts the
 * pacing of ConditionIntakeWizard on purpose and for the reason
 * PainExamDialog documents: a patient fills their intake once and needs
 * gentleness; a clinician fills this after every assignment and needs
 * speed. Never a wall of fields for either - different treatment for
 * different audiences.
 *
 * The suggestion is shown WITH its reason. A suggestion whose reasoning a
 * clinician cannot see is one they learn to ignore, and this one is only
 * ever a suggestion: it arrives pre-selected but is never auto-accepted,
 * because deciding what kind of patient this is is the therapist's call.
 */
export default function ConditionTriageDialog({
  currentSpecialty,
  currentLocked = false,
  enabledSpecialties,
  initialTriage,
  onCancel,
  onConfirm,
}: {
  /** What the profile is now, or null on a first onboarding. */
  currentSpecialty: ConditionSpecialty | null;
  /**
   * Re-triage by a therapist without an approved access grant. Keeping the
   * current type would rewrite its answers, which is an edit, and
   * `/onboard` refuses that without the grant (docs/rules/clinical.md). So
   * the current type is shown, labelled, and not offered -- rather than
   * letting them fill the whole questionnaire for a 403 at the end.
   */
  currentLocked?: boolean;
  enabledSpecialties: ConditionSpecialty[];
  initialTriage?: Record<string, string>;
  onCancel: () => void;
  onConfirm: (specialty: ConditionSpecialty, triageData: Record<string, string>) => void;
}) {
  const [answers, setAnswers] = useState<Record<string, string>>(() =>
    Object.fromEntries(TRIAGE_QUESTIONS.map((q) => [q.key, initialTriage?.[q.key] ?? ""]))
  );
  const [picked, setPicked] = useState<ConditionSpecialty | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Only questions whose condition is met, decided by the same
  // visibleQuestions() the intake wizard, the counters and the PDF use.
  const shownQuestions = useMemo(() => visibleQuestions(TRIAGE_QUESTIONS, answers), [answers]);

  const missing = findMissingRequiredKeys(shownQuestions, answers);
  const ready = missing.length === 0;
  // A specialty switched off in Settings is not offered -- except the one
  // this profile already has, so turning pediatrics off cannot strand an
  // existing paediatric patient whose record needs re-triaging.
  const offered = CONDITION_SPECIALTIES.filter(
    (s) => enabledSpecialties.includes(s.key) || s.key === currentSpecialty
  );
  // The suggestion is chosen from what is offered, so it never pre-selects
  // a card this dialog is not showing (a switched-off type is named in the
  // reason instead).
  const suggestion = ready
    ? suggestSpecialtyFromTriage(answers, { offered: offered.map((s) => s.key) })
    : null;
  const suggestedPick =
    currentLocked && suggestion?.suggested === currentSpecialty ? null : suggestion?.suggested ?? null;
  const effectivePick = picked ?? suggestedPick;

  function handleContinue() {
    if (!ready) {
      setError("Answer the questions above first.");
      return;
    }
    if (!effectivePick) {
      setError("Pick a condition type.");
      return;
    }
    // Only the questions actually shown are stored: a hidden
    // development_concern would otherwise be saved as an empty string and
    // read later as "asked, answered blank".
    const triageData = Object.fromEntries(
      shownQuestions.map((q) => [q.key, answers[q.key] ?? ""]).filter(([, v]) => v)
    );
    onConfirm(effectivePick, triageData);
  }

  const titleId = useId();
  // Escape, the focus trap and focus restore come from the shared hook
  // rather than being hand-rolled per dialog -- see useDialogChrome.
  const { panelRef, dialogProps } = useDialogChrome({ onClose: onCancel, labelledBy: titleId });

  return (
    <OverlayPortal>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-2 backdrop-blur-sm sm:p-4">
        <div
          ref={panelRef}
          {...dialogProps}
          className="flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
        >
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-6 sm:py-4">
            <div className="min-w-0">
              <p className="text-[13px] font-bold uppercase tracking-wide text-teal-700">
                {currentSpecialty ? "Changing the condition type" : "Patient onboarding"}
              </p>
              <h2 id={titleId} className="font-display text-xl font-bold text-slate-900">
                Which condition type is this?
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Four questions, then pick one. It decides which set of questions the patient answers
                and what their health profile shows.
              </p>
            </div>
            <button
              type="button"
              onClick={onCancel}
              aria-label="Close"
              className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-100"
            >
              <i className="fa-solid fa-xmark" aria-hidden="true" />
            </button>
          </div>

          <div className="flex-1 space-y-6 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
            {shownQuestions.map((question) => (
              <TriageQuestion
                key={question.key}
                question={question}
                value={answers[question.key] ?? ""}
                onChange={(next) => {
                  setAnswers((a) => ({ ...a, [question.key]: next }));
                  setError(null);
                  // The suggestion moves with the answers until the
                  // clinician overrides it; once they have picked, their
                  // pick stands.
                }}
              />
            ))}

            <div className="border-t border-slate-100 pt-5">
              <p className="text-[13px] font-bold uppercase tracking-wide text-slate-500">
                Condition type
              </p>
              {suggestion ? (
                <p className="mt-1.5 flex items-start gap-2 rounded-xl bg-teal-50/70 px-3.5 py-3 text-sm leading-relaxed text-teal-900">
                  <i aria-hidden className="fa-solid fa-lightbulb mt-0.5 text-xs text-teal-600" />
                  <span>
                    <span className="font-semibold">
                      Suggested:{" "}
                      {CONDITION_SPECIALTIES.find((s) => s.key === suggestion.suggested)?.label}
                    </span>{" "}
                    - {suggestion.because} Change it if you disagree.
                  </span>
                </p>
              ) : (
                <p className="mt-1.5 text-sm text-slate-500">
                  Answer the questions above and a suggestion appears here.
                </p>
              )}

              <div className="mt-3 grid gap-2">
                {offered.map((s) => {
                  const selected = effectivePick === s.key;
                  const isCurrent = s.key === currentSpecialty;
                  const locked = isCurrent && currentLocked;
                  return (
                    <button
                      key={s.key}
                      type="button"
                      disabled={locked}
                      aria-pressed={selected}
                      onClick={() => {
                        setPicked(s.key);
                        setError(null);
                      }}
                      className={`rounded-xl border px-4 py-3 text-left transition ${
                        selected
                          ? "border-teal-700 bg-teal-50/60 ring-1 ring-teal-700"
                          : locked
                            ? "cursor-not-allowed border-slate-200 bg-slate-50"
                            : "border-slate-200 bg-white hover:border-slate-300"
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <i aria-hidden className={`fa-solid ${s.icon} text-sm text-slate-500`} />
                        <span className="text-base font-bold text-slate-900">{s.label}</span>
                        {isCurrent && (
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[12px] font-bold uppercase tracking-wide text-slate-600">
                            Current
                          </span>
                        )}
                        {suggestion?.suggested === s.key && !isCurrent && (
                          <span className="rounded-full bg-teal-100 px-2 py-0.5 text-[12px] font-bold uppercase tracking-wide text-teal-800">
                            Suggested
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 block text-sm text-slate-600">
                        {locked
                          ? "Keeping this type rewrites its answers, which needs an approved access grant for this health profile."
                          : s.blurb}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Stated on the first pass as well as on a change. The
                  reassurance used to render only once a condition type
                  existed -- silent at the one moment the decision is
                  actually being made. */}
              <p className="mt-3 text-sm text-slate-600">
                {currentSpecialty
                  ? `Their answers to the ${CONDITION_SPECIALTIES.find((s) => s.key === currentSpecialty)?.label.toLowerCase()} questions stay on file - they just stop being shown, and come back filled in if you switch back.`
                  : "You can change this later if the case turns out to be something else; nothing answered is ever lost."}
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-slate-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4">
            {error ? (
              <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>
            ) : (
              <span className="text-sm text-slate-600 max-sm:hidden">
                Your answers save as you go - you can close this and come back.
              </span>
            )}
            <div className="flex shrink-0 gap-2 max-sm:w-full">
              <button
                type="button"
                onClick={onCancel}
                className="min-h-12 rounded-xl px-4 text-base font-semibold text-slate-700 transition hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleContinue}
                disabled={!ready || !effectivePick}
                className="min-h-12 rounded-xl bg-teal-700 px-5 text-base font-bold text-white transition hover:bg-teal-800 disabled:opacity-50 max-sm:flex-1"
              >
                Continue to the questions
              </button>
            </div>
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
}

function TriageQuestion({
  question,
  value,
  onChange,
}: {
  question: IntakeQuestion;
  value: string;
  onChange: (next: string) => void;
}) {
  const options = question.options ?? [];

  return (
    <div>
      <p className="text-base font-bold text-slate-900">
        {question.label}
        {question.required && <span className="ml-1 text-red-500">*</span>}
      </p>
      {question.helpText && (
        <p className="mt-0.5 text-sm leading-relaxed text-slate-600">{question.helpText}</p>
      )}

      {question.inputType === "multi_select" ? (
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {options.map((option) => {
            const picked = parseMultiSelect(value);
            const selected = picked.includes(option);
            return (
              <button
                key={option}
                type="button"
                aria-pressed={selected}
                // "None of these" and a sign clear each other -- see
                // toggleMultiSelectOption. The route refuses the pair too.
                onClick={() =>
                  onChange(serializeMultiSelect(toggleMultiSelectOption(question, picked, option)))
                }
                className={`flex min-h-11 items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-base font-semibold transition ${
                  selected
                    ? "border-teal-700 bg-teal-50 text-teal-800"
                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                }`}
              >
                <span
                  aria-hidden
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[9px] ${
                    selected ? "border-teal-700 bg-teal-700 text-white" : "border-slate-300 bg-white"
                  }`}
                >
                  {selected && <i className="fa-solid fa-check" />}
                </span>
                {option}
              </button>
            );
          })}
        </div>
      ) : (
        <div className="mt-2 flex flex-wrap gap-2">
          {options.map((option) => {
            const selected = value === option;
            return (
              <button
                key={option}
                type="button"
                aria-pressed={selected}
                onClick={() => onChange(option)}
                className={`min-h-11 rounded-xl border px-4 py-2 text-left text-base font-semibold transition ${
                  selected
                    ? "border-teal-700 bg-teal-700 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                }`}
              >
                {option}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
