import Link from "next/link";
import type { NextStep } from "@/lib/patientNextStep";

/**
 * "Your next step" at the top of the patient's Overview (patientNextStep.ts):
 * the one thing that matters most right now, in a sentence, with one button
 * that goes to where it is done. Rendered only when something is waiting.
 */
export default function PatientNextStepCard({ step }: { step: NextStep }) {
  const isAnchor = step.href.startsWith("#");
  const buttonClass =
    "inline-flex min-h-11 shrink-0 items-center rounded-lg bg-teal-700 px-4 text-sm font-semibold text-white transition hover:bg-teal-800";
  return (
    <section
      aria-labelledby="next-step-title"
      data-testid="patient-next-step"
      data-step={step.kind}
      className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-teal-200 bg-white p-4 sm:p-5"
    >
      <div className="min-w-0">
        <p className="text-[13px] font-semibold text-teal-800">Your next step</p>
        <h2 id="next-step-title" className="mt-0.5 text-lg font-bold text-slate-900">
          {step.title}
        </h2>
        <p className="mt-0.5 text-sm text-slate-700">{step.detail}</p>
      </div>
      {/* An anchor on this screen is a plain link: a client navigation to a
          hash on the same page does not scroll in every browser. */}
      {isAnchor ? (
        <a href={step.href} className={buttonClass}>
          {step.cta}
        </a>
      ) : (
        <Link href={step.href} className={buttonClass}>
          {step.cta}
        </Link>
      )}
    </section>
  );
}
