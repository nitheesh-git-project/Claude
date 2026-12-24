import type { ConditionSpecialty } from "@/lib/conditionSpecialty";

/**
 * Three steps, once, at the top of the Health Profile.
 *
 * The confusion this answers is structural, not cosmetic: this screen
 * holds two different datasets written by two different people, and
 * nothing on the page used to say so. Patients read the therapist's half
 * as something they had failed to fill in.
 *
 * The authorship order has since inverted -- the therapist now fills the
 * record in at the first session and that is what unlocks the patient --
 * so this copy is what carries the change. Step one is no longer "you
 * answer"; a patient arriving before their first session has nothing to
 * do here and should be told so plainly rather than left looking for a
 * button.
 *
 * Step three differs by specialty because the examination layer does. The
 * body map is the ORTHOPAEDIC instrument and the neurological examination
 * chart is the neurological one; the paediatric one is the milestones.
 * Strength and balance care and heart and lung rehabilitation have no exam
 * layer -- their progress is the timed tests and the vitals the therapist
 * records -- so step three says that.
 */

type Step = { icon: string; title: string; body: string };

const STEP_ONE: Step = {
  icon: "fa-comment-medical",
  title: "Your physiotherapist asks you",
  body: "At your first session they go through a short set of questions with you and write down your answers.",
};

const STEP_TWO: Step = {
  icon: "fa-lock-open",
  title: "It opens up to you",
  body: "Once it is on file you can read it, correct it and add to it. Your edits are checked by the clinic first.",
};

const STEP_THREE_BY_SPECIALTY: Record<ConditionSpecialty, Step> = {
  ortho: {
    icon: "fa-stethoscope",
    title: "Your physiotherapist examines you",
    body: "After a session they record what they found on the body map. That part fills in on its own.",
  },
  neuro: {
    icon: "fa-notes-medical",
    title: "Your physiotherapist examines you",
    body: "They record your strength, stiffness, balance and walking, and each new examination shows what has changed since the last.",
  },
  pediatrics: {
    icon: "fa-child-reaching",
    title: "Milestones get ticked off",
    body: "As your child manages more on their own, the milestone list grows. That is how progress is measured here.",
  },
  geriatric: {
    icon: "fa-person-cane",
    title: "Your physiotherapist checks your balance",
    body: "They time a few simple tests of balance, strength and walking, and each new check shows what has changed since the last.",
  },
  cardiopulmonary: {
    icon: "fa-heart-pulse",
    title: "Your physiotherapist checks your fitness",
    body: "They check your heart rate, blood pressure and oxygen before you exercise, and time a walking test to show how your stamina is coming back.",
  },
};

export default function HealthProfileSteps({
  specialty = "ortho",
  collapsed = false,
}: {
  specialty?: ConditionSpecialty;
  /** True once the patient has written to their own record. They have been
   *  through the flow; three cards explaining it, in the present tense,
   *  above their live answers is an explainer for something that already
   *  happened. It collapses to one line they can reopen. */
  collapsed?: boolean;
}) {
  const steps: Step[] = [STEP_ONE, STEP_TWO, STEP_THREE_BY_SPECIALTY[specialty]];

  if (collapsed) {
    return (
      <details className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm print:hidden">
        <summary className="cursor-pointer text-xs font-semibold text-slate-500">
          Who writes what on this page
        </summary>
        <ol className="mt-2 space-y-1.5">
          {steps.map((step, index) => (
            <li key={step.title} className="text-xs text-slate-500">
              <span className="font-semibold text-slate-700">
                {index + 1}. {step.title}
              </span>{" "}
              - {step.body}
            </li>
          ))}
        </ol>
      </details>
    );
  }

  return (
    <ol className="grid gap-3 sm:grid-cols-3 print:hidden">
      {steps.map((step, index) => (
        <li key={step.title} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-teal-50 text-[11px] font-bold text-teal-700">
              {index + 1}
            </span>
            <i aria-hidden className={`fa-solid ${step.icon} text-xs text-teal-600`} />
            <p className="text-sm font-bold text-slate-800">{step.title}</p>
          </div>
          <p className="mt-1.5 break-words text-xs leading-relaxed text-slate-500 hyphens-auto">{step.body}</p>
        </li>
      ))}
    </ol>
  );
}
