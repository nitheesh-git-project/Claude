import Link from "next/link";
import OnboardingGuideButton from "@/components/therapist/OnboardingGuideButton";
import { therapistWhen } from "@/lib/therapistNextUp";

export type OnboardingNeededPatient = {
  id: string;
  name: string;
  /** Their next session with this therapist, when one is booked. */
  nextSlot: string | null;
  /** They have already had a session with this therapist (so "none booked
   *  yet" would be untrue). */
  hadSession?: boolean;
};

/** Patients shown by name before the rest are counted. */
const SHOWN = 3;

/**
 * Patients whose Health Profile is still locked. What to do is said once at
 * the top, then a line a patient. Not a button: the owner wants this read as
 * "do it in the first session", not as a task to start now, so the way in is
 * on the session itself. The guide explains the whole thing for anyone doing
 * it the first time.
 */
export default function OnboardingNeededBanner({ patients, nowMs }: { patients: OnboardingNeededPatient[]; nowMs: number }) {
  if (patients.length === 0) return null;
  const shown = patients.slice(0, SHOWN);
  const more = patients.length - shown.length;
  return (
    <section aria-label="Patients who need onboarding" className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 sm:p-5">
      <h2 className="text-lg font-bold text-slate-900">
        {patients.length === 1 ? "1 patient needs onboarding" : `${patients.length} patients need onboarding`}
      </h2>
      <p className="mt-0.5 text-sm text-slate-700">Fill it in with them during the session. Their Health Profile stays locked until you do.</p>
      <ul className="mt-2 divide-y divide-amber-200/70">
        {shown.map((p) => (
          <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2.5 text-sm">
            <span className="text-base font-semibold text-slate-900 [overflow-wrap:anywhere]">{p.name}</span>
            <span className="text-slate-700">
              {p.nextSlot ? therapistWhen(p.nextSlot, nowMs) : p.hadSession ? "No upcoming session" : "No session booked yet"}
            </span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-x-5">
        <OnboardingGuideButton />
        {more > 0 && (
          <Link
            href="/therapist/dashboard/health-profile"
            className="inline-flex min-h-[44px] items-center text-sm font-semibold text-teal-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
          >
            {more} more in My Patients
          </Link>
        )}
      </div>
    </section>
  );
}
