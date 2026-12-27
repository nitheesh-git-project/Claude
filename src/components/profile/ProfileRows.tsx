import type { ReactNode } from "react";

/** Details as they stand, to read: a name, its value and anything to say
 *  about it. What a profile section shows until somebody taps Edit. */
export default function ProfileRows({ rows }: { rows: { label: string; value: ReactNode; note?: ReactNode }[] }) {
  return (
    <dl className="divide-y divide-slate-200">
      {rows.map((r) => (
        <div key={r.label} className="py-2.5 first:pt-0">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
            <dt className="text-sm text-slate-600">{r.label}</dt>
            <dd className="min-w-0 text-sm font-semibold text-slate-900 [overflow-wrap:anywhere]">
              {r.value || <span className="font-normal text-slate-500">Not set</span>}
            </dd>
          </div>
          {r.note && <dd className="mt-1 text-sm">{r.note}</dd>}
        </div>
      ))}
    </dl>
  );
}
