"use client";

import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import OnboardingGuideButton from "@/components/therapist/OnboardingGuideButton";
import ConditionTriageDialog from "@/components/profile/ConditionTriageDialog";
import ConditionIntakeWizard from "@/components/profile/ConditionIntakeWizard";
import {
  intakePrefillAnswers,
  mergeIntakeQuestionOverrides,
  questionsForSpecialty,
  type IntakeQuestionOverrideRow,
} from "@/lib/conditionIntake";
import {
  CONDITION_SPECIALTIES,
  type ConditionSpecialty,
} from "@/lib/conditionSpecialty";

// Patient onboarding, and later re-triage, on the therapist's own view of
// a patient's chart.
//
// Deliberately not a new sidebar entry. The onboarding queue is the same
// rows My Patients already lists, filtered -- "a different way of looking
// at the same rows is a view switch, not a sidebar entry". It is found
// from the feed item and the directory chip, and done here, on the page a
// therapist already opens to prepare for a session.
//
// The two steps are one continuous pop-up: triage, then straight into that
// specialty's questions, never "close this, now click that". The second
// step reuses ConditionIntakeWizard unchanged -- its plain-language help
// text is exactly what a clinician wants to read aloud to the patient --
// and carries the specialty through `extraPayload` so the wizard itself
// stays ignorant of specialties.
export default function PatientOnboardingCard({
  patientId,
  patientName,
  currentSpecialty,
  enabledSpecialties,
  overrideRows,
  initialTriage,
  initialAnswers,
  draftSpecialty,
  onFileAnswers,
  canEditCurrent = true,
}: {
  patientId: string;
  patientName: string;
  /** Null until a therapist has onboarded this patient. */
  currentSpecialty: ConditionSpecialty | null;
  enabledSpecialties: ConditionSpecialty[];
  overrideRows: IntakeQuestionOverrideRow[];
  initialTriage?: Record<string, string>;
  /** An abandoned fill, so re-opening resumes rather than restarts. */
  initialAnswers?: Record<string, string>;
  draftSpecialty?: ConditionSpecialty | null;
  /** Every answer on file, across specialties -- re-triage keeps the old
   *  set in the same blob, and returning to a specialty prefills from it. */
  onFileAnswers?: Record<string, string>;
  /** Whether this therapist holds the approved access grant. Without it a
   *  re-triage may change the type but not keep it (a same-type rewrite is
   *  an edit; /onboard refuses it), so the dialog does not offer that. */
  canEditCurrent?: boolean;
}) {
  const isRetriage = !!currentSpecialty;

  // "Start onboarding" on Home and on the session card links here with
  // `?start=onboarding`, and means it: the triage opens on arrival instead
  // of leaving the therapist to find a second "Start onboarding" button.
  // Only for a first fill -- a re-triage is never started from a link.
  const startRequested = useSearchParams().get("start") === "onboarding" && !isRetriage;
  // Half done: the type is picked and some questions are answered, so it
  // carries on at the questions instead of asking for the type again.
  const resumeAt =
    !isRetriage && draftSpecialty && enabledSpecialties.includes(draftSpecialty) && Object.keys(initialAnswers ?? {}).length > 0
      ? draftSpecialty
      : null;
  const [step, setStep] = useState<"idle" | "triage" | "questions">(
    startRequested ? (resumeAt ? "questions" : "triage") : "idle"
  );
  // Consumed once: a reload after closing the dialog should not reopen it.
  useEffect(() => {
    if (!startRequested) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("start");
    window.history.replaceState(window.history.state, "", url.toString());
  }, [startRequested]);
  const [chosen, setChosen] = useState<ConditionSpecialty | null>(startRequested ? resumeAt : null);
  const [triageData, setTriageData] = useState<Record<string, string>>(initialTriage ?? {});

  const questions = useMemo(
    () =>
      chosen
        ? mergeIntakeQuestionOverrides(questionsForSpecialty(chosen), overrideRows, chosen)
        : [],
    [chosen, overrideRows]
  );

  // An unfinished fill for the specialty just picked, else that
  // specialty's answers already on file -- a patient taken back to a
  // condition type they had before gets their old answers to edit, not a
  // blank form. Only the picked specialty's own keys: see
  // intakePrefillAnswers.
  const prefill = chosen
    ? intakePrefillAnswers({
        specialty: chosen,
        draft: initialAnswers,
        draftSpecialty,
        onFile: onFileAnswers,
      })
    : {};

  function close() {
    setStep("idle");
    setChosen(null);
  }

  return (
    <div>
      {isRetriage ? (
        <RetriagePrompt
          specialty={currentSpecialty}
          onStart={() => setStep("triage")}
        />
      ) : (
        <FirstFillPrompt
          patientName={patientName}
          resuming={!!resumeAt}
          onStart={() => {
            setChosen(resumeAt);
            setStep(resumeAt ? "questions" : "triage");
          }}
        />
      )}

      {step === "triage" && (
        <ConditionTriageDialog
          currentSpecialty={currentSpecialty}
          currentLocked={!!currentSpecialty && !canEditCurrent}
          enabledSpecialties={enabledSpecialties}
          initialTriage={triageData}
          onCancel={close}
          onConfirm={(specialty, answers) => {
            setChosen(specialty);
            setTriageData(answers);
            setStep("questions");
          }}
        />
      )}

      {step === "questions" && chosen && (
        <ConditionIntakeWizard
          questions={questions}
          endpoint="/api/therapist/condition-profile/onboard"
          draftEndpoint="/api/therapist/condition-profile/save-draft"
          patientId={patientId}
          extraPayload={{ specialty: chosen, triageData }}
          voice="clinician"
          initialData={prefill}
          onClose={close}
        />
      )}
    </div>
  );
}

function FirstFillPrompt({
  patientName,
  resuming,
  onStart,
}: {
  patientName: string;
  /** Started and not finished: the answers so far are kept. */
  resuming: boolean;
  onStart: () => void;
}) {
  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5">
      <div className="flex items-start gap-3">
        <i aria-hidden className="fa-solid fa-clipboard-question mt-0.5 text-sm text-amber-600" />
        <div className="min-w-0">
          <p className="font-display text-base font-bold text-slate-800">
            {resuming ? `${patientName.split(" ")[0]}'s onboarding is half done` : `${patientName.split(" ")[0]} needs onboarding`}
          </p>
          <p className="mt-1 max-w-md text-sm text-slate-600">
            {resuming
              ? "Your answers so far are saved. Finishing it opens"
              : "Go through it with them in the session: four questions for the condition type, then seven about it. It opens"} their Health Profile to them, and you can change the type later.
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <button
          type="button"
          onClick={onStart}
          className="min-h-[44px] rounded-lg bg-teal-700 px-5 text-base font-semibold text-white transition hover:bg-teal-800"
        >
          {resuming ? "Continue onboarding" : "Start onboarding"}
        </button>
        <OnboardingGuideButton />
      </div>
    </div>
  );
}

function RetriagePrompt({
  specialty,
  onStart,
}: {
  specialty: ConditionSpecialty;
  onStart: () => void;
}) {
  const def = CONDITION_SPECIALTIES.find((s) => s.key === specialty);
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-3">
      <p className="text-xs text-slate-600">
        Recorded as{" "}
        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${def?.chipClass ?? ""}`}>
          {def?.label}
        </span>{" "}
        - change it if the case turned out to be something else.
      </p>
      <button
        type="button"
        onClick={onStart}
        className="min-h-11 shrink-0 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-white"
      >
        Change condition type
      </button>
    </div>
  );
}
