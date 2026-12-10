import { niceCeiling, statsBucketLabel } from "@/lib/statsOverview";

// One series of columns, one per period, for the stats page. No chart
// library: a handful of divs, so the page stays a server render with no
// script. The bars are a picture; the numbers live in the "See the numbers"
// table under them, which is what a keyboard or a screen reader reads. A
// hover shows a bar's own figure as a convenience on top of that.

type Bucket = { startMs: number; endMs: number };

export default function StatsBars({
  title,
  values,
  buckets,
  format,
  size = "lg",
  tone = "teal",
  tableId,
}: {
  /** What is plotted, said once: "Money in, by day". */
  title: string;
  values: number[];
  buckets: Bucket[];
  format: (value: number) => string;
  size?: "sm" | "lg";
  tone?: "teal" | "slate";
  tableId: string;
}) {
  const max = niceCeiling(Math.max(0, ...values));
  const labels = buckets.map(statsBucketLabel);
  const heightClass = size === "lg" ? "h-44 sm:h-56" : "h-14";
  const fill = tone === "teal" ? "bg-teal-600 group-hover:bg-teal-500" : "bg-slate-400 group-hover:bg-slate-500";
  const middle = Math.floor((labels.length - 1) / 2);

  return (
    <figure className="w-full">
      <div className="flex gap-2">
        {size === "lg" && (
          <div aria-hidden="true" className="flex w-12 shrink-0 flex-col justify-between text-right text-[11px] tabular-nums text-slate-500">
            <span>{format(max)}</span>
            <span>{format(0)}</span>
          </div>
        )}
        <div aria-hidden="true" className={`relative flex-1 ${heightClass}`}>
          {size === "lg" && <div className="absolute inset-x-0 top-0 border-t border-slate-100" />}
          <div className="absolute inset-x-0 bottom-0 border-t border-slate-200" />
          <div className="absolute inset-0 flex items-end gap-[2px]">
            {values.map((value, i) => {
              const percent = max > 0 ? (value / max) * 100 : 0;
              return (
                <div key={buckets[i]?.startMs ?? i} className="group relative flex h-full min-w-0 flex-1 items-end justify-center">
                  {value > 0 && (
                    <div
                      className={`w-full max-w-[24px] rounded-t-[4px] transition-colors ${fill}`}
                      style={{ height: `max(${percent}%, 2px)` }}
                    />
                  )}
                  <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1.5 text-center shadow-lg group-hover:block">
                    <span className="block text-sm font-semibold text-white">{format(value)}</span>
                    <span className="block text-[11px] text-slate-300">{labels[i]}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {size === "lg" && labels.length > 0 && (
        <div aria-hidden="true" className="mt-2 flex justify-between pl-14 text-[11px] text-slate-500">
          <span>{labels[0]}</span>
          {labels.length > 2 && <span>{labels[middle]}</span>}
          <span>{labels[labels.length - 1]}</span>
        </div>
      )}
      <details className="group/table mt-2">
        <summary className="inline-flex min-h-6 cursor-pointer list-none items-center gap-1 rounded text-xs font-medium text-slate-600 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 [&::-webkit-details-marker]:hidden">
          <i aria-hidden="true" className="fa-solid fa-table-list text-[10px]"></i>
          See the numbers
          <span className="sr-only">{`: ${title}`}</span>
        </summary>
        <div className="mt-2 max-h-64 overflow-auto rounded-lg border border-slate-200">
          <table id={tableId} className="w-full text-left text-sm">
            <caption className="sr-only">{title}</caption>
            <thead className="sticky top-0 bg-slate-50 text-xs text-slate-600">
              <tr>
                <th scope="col" className="px-3 py-2 font-semibold">
                  Period
                </th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">
                  Figure
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {values.map((value, i) => (
                <tr key={buckets[i]?.startMs ?? i}>
                  <td className="px-3 py-1.5 text-slate-700">{labels[i]}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums text-slate-900">{format(value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
