import type { ReactNode } from "react";
import ProgressLink from "@/components/system/ProgressLink";

export type TherapistJob = {
  id: string;
  icon: string;
  title: string;
  detail: string;
  /** One place to go: the whole row is the link. */
  href?: string;
  /** Or one place per patient: a named button each. */
  people?: { name: string; href: string }[];
  more?: { label: string; href: string };
};

const ICON = "mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800";
const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600";

function Words({ job }: { job: TherapistJob }) {
  return (
    <>
      <span className="block text-base font-bold leading-snug text-slate-900">{job.title}</span>
      <span className="mt-0.5 block text-sm leading-snug text-slate-600">{job.detail}</span>
    </>
  );
}

/**
 * Home's "To do": the work only the therapist can finish, right under the
 * next session. It used to be spread over a figure, a pinned update and a
 * row per patient further down the page. Each job is said once, with the way
 * to do it, and with nothing waiting there is no card.
 */
export default function TherapistJobs({ jobs, children }: { jobs: TherapistJob[]; children?: ReactNode }) {
  if (jobs.length === 0) return null;
  return (
    <section aria-labelledby="therapist-jobs-title" data-testid="therapist-jobs" className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <h2 id="therapist-jobs-title" className="text-lg font-bold text-slate-900">
        To do
      </h2>
      <ul className="mt-1 divide-y divide-slate-100">
        {jobs.map((job) => (
          <li key={job.id} data-job={job.id}>
            {job.href ? (
              <ProgressLink href={job.href} className={`-mx-2 flex min-h-[64px] items-center gap-3 rounded-xl px-2 py-3 transition hover:bg-slate-50 ${FOCUS}`}>
                <span aria-hidden className={ICON}>
                  <i className={`fa-solid ${job.icon}`} />
                </span>
                <span className="min-w-0 flex-1">
                  <Words job={job} />
                </span>
                <i aria-hidden className="fa-solid fa-chevron-right text-sm text-slate-400" />
              </ProgressLink>
            ) : (
              <div className="flex items-start gap-3 py-3">
                <span aria-hidden className={ICON}>
                  <i className={`fa-solid ${job.icon}`} />
                </span>
                <div className="min-w-0 flex-1">
                  <Words job={job} />
                  <div className="mt-2 flex flex-wrap gap-2">
                    {(job.people ?? []).map((p) => (
                      <ProgressLink
                        key={p.href}
                        href={p.href}
                        className={`inline-flex min-h-[44px] items-center rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-800 transition hover:border-teal-500 ${FOCUS}`}
                      >
                        {p.name}
                      </ProgressLink>
                    ))}
                    {job.more && (
                      <ProgressLink href={job.more.href} className={`inline-flex min-h-[44px] items-center px-2 text-sm font-semibold text-teal-700 hover:underline ${FOCUS}`}>
                        {job.more.label}
                      </ProgressLink>
                    )}
                  </div>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {children}
    </section>
  );
}
