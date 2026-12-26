"use client";

import { useId, useState } from "react";
import {
  describeShowWhen,
  mergeIntakeQuestionOverrides,
  questionsForSpecialty,
  type IntakeQuestionOverrideRow,
} from "@/lib/conditionIntake";
import type { ConditionSpecialty } from "@/lib/conditionSpecialty";

// Admin edits one specialty's Patient Care Intake question wording and
// toggles which questions are mandatory - same per-row save pattern as
// PainMapQuestionEditor, plus a required checkbox since that's editable
// here (Pain Map has no per-question required concept).
//
// One specialty at a time, chosen by the tabs in IntakeQuestionBank: all
// three sets stacked is twenty-odd rows of textareas, which is the
// wall-of-fields shape this codebase keeps correcting.
export default function IntakeQuestionEditor({
  specialty,
  overrideRows,
}: {
  specialty: ConditionSpecialty;
  overrideRows: IntakeQuestionOverrideRow[];
}) {
  const questions = mergeIntakeQuestionOverrides(
    questionsForSpecialty(specialty),
    overrideRows,
    specialty
  );

  return (
    <div className="space-y-3">
      {questions.map((q) => (
        <QuestionRow
          key={q.key}
          specialty={specialty}
          questionKey={q.key}
          // The fixed, short name of the question -- never the storage key,
          // which is what used to be printed here: seven rows of snake_case
          // over seven sentences, so the label told an admin nothing the
          // sentence under it did not. The wording below is editable, so it
          // cannot double as the name of the thing being reworded.
          shortLabel={q.shortLabel ?? q.key}
          text={q.label}
          required={q.required}
          condition={describeShowWhen(q, questions)}
        />
      ))}
    </div>
  );
}

function QuestionRow({
  specialty,
  questionKey,
  shortLabel,
  text,
  required,
  condition,
}: {
  specialty: ConditionSpecialty;
  questionKey: string;
  shortLabel: string;
  text: string;
  required: boolean;
  /** "Asked only when ..." for a follow-up (describeShowWhen), else null. */
  condition: string | null;
}) {
  const fieldId = useId();
  const [value, setValue] = useState(text);
  const [isRequired, setIsRequired] = useState(required);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dirty = value !== text || isRequired !== required;

  async function handleSave() {
    setSaving(true);
    setSaved(false);
    setError(null);
    const res = await fetch("/api/admin/intake-questions/update", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ specialty, questionKey, questionText: value, required: isRequired }),
    });
    setSaving(false);
    if (res.ok) {
      setSaved(true);
    } else {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not save.");
    }
  }

  return (
    <div className="flex items-start gap-2">
      <div className="flex-1">
        <label
          htmlFor={fieldId}
          className="block text-sm font-semibold text-slate-800 mb-1"
        >
          {shortLabel}
        </label>
        {condition && <p className="mb-1 text-sm text-slate-600">{condition} Required applies only then.</p>}
        <textarea data-draft={`admin-intake-q:${questionKey}`}
          id={fieldId}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setSaved(false);
          }}
          rows={1}
          className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm"
        />
        <label className="mt-1 flex items-center gap-1.5 text-sm text-slate-600">
          <input
            type="checkbox"
            checked={isRequired}
            onChange={(e) => {
              setIsRequired(e.target.checked);
              setSaved(false);
            }}
          />
          Required
        </label>
        {error && <p className="text-sm text-red-600 mt-1">{error}</p>}
      </div>
      {/* Drawn only when there is something to save, so a list of twenty
          questions is not a list of twenty buttons. */}
      {saved && !error ? (
        <span role="status" className="mt-9 w-16 shrink-0 text-sm font-semibold text-teal-700">Saved.</span>
      ) : dirty ? (
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="mt-7 min-h-11 shrink-0 rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:opacity-60"
        >
          {saving ? "Saving…" : "Save"}
        </button>
      ) : null}
    </div>
  );
}
