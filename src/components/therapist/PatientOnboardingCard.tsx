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
  subjectOptions = [],
  enabledSpecialties,
  overrideRows,
  initialTriage,
  initialAnswers,
  draftSpecialty,
  onFileAnswers,
}: {
  patientId: string;
  patientName: string;
  /** Null until a therapist has onboarded this patient. */
  currentSpecialty: ConditionSpecialty | null;
  /** Family members this therapist has a session for. Empty: every session
   *  is the account holder's own and nobody needs asking. First fill only. */
  subjectOptions?: { appointmentId: string; label: string }[];
  enabledSpecialties: ConditionSpecialty[];
  overrideRows: IntakeQuestionOverrideRow[];
  initialTriage?: Record<string, string>;
  /** An abandoned fill, so re-opening resumes rather than restarts. */
  initialAnswers?: Record<string, string>;
  draftSpecialty?: ConditionSpecialty | null;
  /** Every answer on file, across specialties -- re-triage keeps the old
   *  set in the same blob, and returning to a specialty prefills from it. */
  onFileAnswers?: Record<string, string>;
}) {
  const isRetriage = !!currentSpecialty;

  // Whose profile this is: "self" or the id of the session booked for a
  // family member. Asked only when such a session exists; the server works
  // the name out from that session, never from this browser.
  const askWho = !isRetriage && subjectOptions.length > 0;
  const [who, setWho] = useState<string | null>(null);
  // "Start onboarding" on Home and on the session card links here with
  // `?start=onboarding`, and means it: the triage opens on arrival instead
  // of leaving the therapist to find a second "Start onboarding" button.
  // Only for a first fill -- a re-triage is never started from a link.
  // (When a family-booked session exists the link waits for the choice above.)
  const startRequested = useSearchParams().get("start") === "onboarding" && !isRetriage;
  const [step, setStep] = useState<"idle" | "triage" | "questions">(
    startRequested && !askWho ? "triage" : "idle"
  );
  // Consumed once: a reload after closing the dialog should not reopen it.
  useEffect(() => {
    if (!startRequested) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("start");
    window.history.replaceState(window.history.state, "", url.toString());
  }, [startRequested]);
  const [chosen, setChosen] = useState<ConditionSpecialty | null>(null);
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
          options={askWho ? subjectOptions : []}
          who={who}
          onWho={setWho}
          onStart={() => setStep("triage")}
        />
      )}

      {step === "triage" && (
        <ConditionTriageDialog
          currentSpecialty={currentSpecialty}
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
          extraPayload={{
            specialty: chosen,
            triageData,
            ...(askWho && who ? { subjectAppointmentId: who } : {}),
          }}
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
  options,
  who,
  onWho,
  onStart,
}: {
  patientName: string;
  options: { appointmentId: string; label: string }[];
  who: string | null;
  onWho: (value: string) => void;
  onStart: () => void;
}) {
  const mustChoose = options.length > 0 && !who;
  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5">
      <div className="flex items-start gap-3">
        <i aria-hidden className="fa-solid fa-clipboard-question mt-0.5 text-sm text-amber-600" />
        <div className="min-w-0">
          <p className="font-display text-base font-bold text-slate-800">
            {patientName.split(" ")[0]} needs onboarding
          </p>
          <p className="mt-1 max-w-md text-sm text-slate-600">
            Four questions to decide the condition type - orthopaedic, neurological or paediatric
            - then that type&apos;s own short set of seven. Go through it with them in the first
            session: it goes on their record straight away, and it is what opens their Health
            Profile to them. You can change the condition type later if the case turns out to be
            something else.
          </p>
        </div>
      </div>
      {options.length > 0 && (
        <fieldset className="mt-4 rounded-xl border border-amber-200 bg-white px-4 py-3">
          <legend className="px-1 text-sm font-bold text-slate-800">Whose profile is this?</legend>
          <p className="mb-2 text-xs text-slate-600">
            A session with this account was booked for someone else. One profile is one person, so
            choose before you start.
          </p>
          <label className="flex items-center gap-2 py-1 text-sm text-slate-700">
            <input type="radio" name="profile-subject" checked={who === "self"} onChange={() => onWho("self")} />
            {patientName} (the person who booked)
          </label>
          {options.map((o) => (
            <label key={o.appointmentId} className="flex items-center gap-2 py-1 text-sm text-slate-700">
              <input
                type="radio"
                name="profile-subject"
                checked={who === o.appointmentId}
                onChange={() => onWho(o.appointmentId)}
              />
              {o.label}
            </label>
          ))}
        </fieldset>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <button
          type="button"
          onClick={onStart}
          disabled={mustChoose}
          className="rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:opacity-50"
        >
          Start onboarding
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
        className="shrink-0 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-white"
      >
        Change condition type
      </button>
    </div>
  );
}
