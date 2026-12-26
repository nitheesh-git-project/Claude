import ProgressLink from "@/components/system/ProgressLink";
import type { EmptyTabAction } from "@/lib/emptyTabAction";

/** A patient tab with nothing in it yet: what will be here, once, and one
 *  button that always leads somewhere (emptyTabAction). */
export default function EmptyTabCard({
  icon,
  title,
  body,
  action,
  testId,
}: {
  icon: string;
  title: string;
  body: string;
  action: EmptyTabAction;
  testId?: string;
}) {
  return (
    <section
      data-testid={testId}
      className="mr-rise flex flex-col items-start gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:p-6"
    >
      <span aria-hidden className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-teal-50 text-lg text-teal-700">
        <i className={`fa-solid ${icon}`} />
      </span>
      <div className="min-w-0">
        <h2 className="text-xl font-bold leading-snug text-slate-900">{title}</h2>
        <p className="mt-1 max-w-prose text-base text-slate-700">{body}</p>
        {action.line && <p className="mt-2 text-base font-semibold text-slate-900">{action.line}</p>}
        <ProgressLink
          href={action.href}
          className="mt-4 inline-flex min-h-12 items-center gap-2 rounded-xl bg-teal-700 px-5 text-base font-bold text-white transition hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2"
        >
          {action.icon === "fa-plus" && <i aria-hidden className="fa-solid fa-plus text-sm" />}
          {action.label}
          {action.icon !== "fa-plus" && <i aria-hidden className={`fa-solid ${action.icon} text-sm`} />}
        </ProgressLink>
      </div>
    </section>
  );
}
