import type { ReactNode } from "react";

/**
 * One closed row, on two patient screens. My progress (B2): the measures, the
 * examination, the diary, the answers, reports and past recommendations sit
 * below the status, the exercises and the one graph. Edit Profile: each part
 * of the account, with what it holds under its name. A <details> the patient
 * opens when they want it. The rows share one card
 * (ProfileDetailsList), so the page ends in a list rather than a stack of
 * equal boxes, and what a row opens is drawn straight on that card
 * (`.details-flat` in globals.css): never a box inside a box. The summary is
 * a 56px tap target; it opens with the keyboard as a native control does.
 * Print opens every block first (HealthProfileActions), so a printed page is
 * whole.
 */
export default function ProfileDetails({
  title,
  summary,
  icon,
  id,
  testId,
  children,
}: {
  title: string;
  /** What the row holds, in one line under its name. */
  summary?: ReactNode;
  /** Font Awesome class, e.g. "fa-ruler". */
  icon: string;
  id?: string;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <details id={id} className="group scroll-mt-24" data-testid={testId}>
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-5 py-3 text-base font-semibold text-slate-900 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-600 [&::-webkit-details-marker]:hidden">
        <i aria-hidden className={`fa-solid ${icon} w-5 shrink-0 text-center text-base text-teal-700`} />
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <span className="block">{title}</span>
          {summary && <span className="mt-0.5 block text-sm font-normal text-slate-600">{summary}</span>}
        </span>
        <i aria-hidden className="fa-solid fa-chevron-down shrink-0 text-sm text-slate-600 transition group-open:rotate-180" />
      </summary>
      <div className="details-flat space-y-5 px-5 pb-6 pt-1">{children}</div>
    </details>
  );
}

/** The rows, under one quiet heading. Draws nothing when every row is absent. */
export function ProfileDetailsList({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="hidden pt-2 has-[details]:block">
      <h2 className="mb-2 px-1 text-base font-bold text-slate-700">{title}</h2>
      <div className="divide-y divide-slate-200 overflow-clip rounded-2xl border border-slate-200 bg-white">{children}</div>
    </section>
  );
}
