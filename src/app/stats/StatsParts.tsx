import type { StatsChange } from "@/lib/statsOverview";

// The pieces every stats tab is built from: a card, its heading line, the
// "vs the period before" chip, a meter, and the few number words they share.

export function plural(n: number, one: string, many: string) {
  return `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;
}

export function percentText(value: number | null) {
  if (value === null) return "-";
  return `${Math.round(value)}%`;
}

export function Card({ children, className = "", label }: { children: React.ReactNode; className?: string; label: string }) {
  return (
    <section aria-label={label} className={`rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6 ${className}`}>
      {children}
    </section>
  );
}

export function Eyebrow({ icon, children }: { icon: string; children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-2 text-sm font-medium text-slate-600">
      <i aria-hidden="true" className={`fa-solid ${icon} w-4 text-center text-teal-700`}></i>
      {children}
    </p>
  );
}

/** "▲ 12% vs the 30 days before": the arrow and the words carry it, not the colour. */
export function Change({ change, noun, upIsGood = true }: { change: StatsChange; noun: string; upIsGood?: boolean }) {
  const before = `vs the ${noun} before`;
  if (change.percent === null) {
    return (
      <p className="text-xs text-slate-500">
        {change.direction === "up" ? `Nothing in the ${noun} before` : `Nothing in either period`}
      </p>
    );
  }
  if (change.direction === "flat") {
    return <p className="text-xs text-slate-500">{`About the same ${before}`}</p>;
  }
  const good = (change.direction === "up") === upIsGood;
  return (
    <p className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
      <span
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${
          good ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800"
        }`}
      >
        <i aria-hidden="true" className={`fa-solid ${change.direction === "up" ? "fa-arrow-up" : "fa-arrow-down"} text-[10px]`}></i>
        <span className="sr-only">{change.direction === "up" ? "Up" : "Down"}</span>
        {`${Math.round(Math.abs(change.percent))}%`}
      </span>
      {before}
    </p>
  );
}

export function countText(n: number) {
  return n.toLocaleString("en-IN");
}

export function Stars({ average }: { average: number }) {
  return (
    <div aria-hidden="true" className="relative mt-2 inline-block text-lg leading-none">
      <div className="flex gap-0.5 text-slate-200">
        {[0, 1, 2, 3, 4].map((i) => (
          <i key={i} className="fa-solid fa-star"></i>
        ))}
      </div>
      <div className="absolute inset-0 flex gap-0.5 overflow-hidden text-amber-500" style={{ width: `${(average / 5) * 100}%` }}>
        {[0, 1, 2, 3, 4].map((i) => (
          <i key={i} className="fa-solid fa-star shrink-0"></i>
        ))}
      </div>
    </div>
  );
}

export function Meter({
  label,
  value,
  fill,
  track,
  note,
}: {
  label: string;
  value: number | null;
  fill: string;
  track: string;
  note: string;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-medium text-slate-800">{label}</p>
        <p className="text-2xl font-semibold text-slate-900">{percentText(value)}</p>
      </div>
      {/* A meter with nothing to measure is no meter: the words below say so. */}
      <div
        {...(value === null
          ? { "aria-hidden": true }
          : {
              role: "meter",
              "aria-label": label,
              "aria-valuemin": 0,
              "aria-valuemax": 100,
              "aria-valuenow": Math.round(value),
              "aria-valuetext": `${Math.round(value)}%`,
            })}
        className={`mt-2 h-2.5 w-full overflow-hidden rounded-full ${track}`}
      >
        {value !== null && value > 0 && <div className={`h-full rounded-full ${fill}`} style={{ width: `${Math.min(100, value)}%` }} />}
      </div>
      <p className="mt-1.5 text-xs text-slate-500">{value === null ? "No sessions to measure yet" : note}</p>
    </div>
  );
}

/** `lightText` for a dark swatch (indigo-600): white on it passes 4.5:1. Every other swatch takes near-black. */
export type SplitPart = { key: string; label: string; value: number; swatch: string; lightText?: boolean };

/**
 * One whole split into parts: a 28px bar of blocks, each part's share printed
 * inside when it fits, and a legend that names every part with its count.
 * The colours were checked for colour-blind separation; the legend names each
 * part, so nothing rests on colour alone.
 */
export function SplitBar({
  parts,
  format,
  summaryLabel,
  legendColumns = 2,
}: {
  parts: SplitPart[];
  format: (value: number) => string;
  /** Start of the bar's accessible name: "Bookings by outcome". */
  summaryLabel: string;
  legendColumns?: 2 | 4;
}) {
  const whole = parts.reduce((sum, p) => sum + Math.max(0, p.value), 0);
  const share = (value: number) => (whole > 0 ? (Math.max(0, value) / whole) * 100 : 0);
  const summary = parts
    .filter((p) => p.value > 0)
    .map((p) => `${p.label} ${format(p.value)} (${Math.round(share(p.value))}%)`)
    .join(", ");
  return (
    <div>
      {whole > 0 ? (
        <div role="img" aria-label={`${summaryLabel}: ${summary}`} className="flex h-7 w-full gap-[2px]">
          {parts
            .filter((p) => p.value > 0)
            .map((p) => {
              const pct = share(p.value);
              return (
                <div
                  key={p.key}
                  title={`${p.label}: ${format(p.value)}`}
                  className={`flex h-full items-center rounded-[4px] px-2 ${p.swatch}`}
                  style={{ width: `${pct}%` }}
                >
                  {pct >= 9 && (
                    <span aria-hidden="true" className={`text-xs font-semibold ${p.lightText ? "text-white" : "text-slate-900"}`}>
                      {`${Math.round(pct)}%`}
                    </span>
                  )}
                </div>
              );
            })}
        </div>
      ) : (
        <div aria-hidden="true" className="h-7 w-full rounded-[4px] bg-slate-100" />
      )}
      <ul className={`mt-4 grid gap-3 ${legendColumns === 4 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-2"}`}>
        {parts.map((p) => (
          <li key={p.key} className="flex items-start gap-2.5">
            <span aria-hidden="true" className={`mt-1.5 h-3 w-3 shrink-0 rounded-[3px] ${p.swatch}`} />
            <div>
              <p className="text-lg font-semibold text-slate-900">{format(p.value)}</p>
              <p className="text-sm text-slate-600">{p.label}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Labelled horizontal bars, one per row, the value printed at the end of
 * each: a list that happens to be drawn, so it reads the same to a screen
 * reader as it looks.
 */
export function RowBars({
  rows,
  format,
  label,
  fill = "bg-teal-600",
}: {
  rows: { label: string; value: number }[];
  format: (value: number) => string;
  label: string;
  fill?: string;
}) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  return (
    <ul aria-label={label} className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)_auto] items-center gap-3 text-sm">
          <span className="truncate text-slate-700" title={r.label}>
            {r.label}
          </span>
          <span aria-hidden="true" className="h-3 w-full rounded-full bg-slate-100">
            {r.value > 0 && (
              <span className={`block h-full rounded-full ${fill}`} style={{ width: `${max > 0 ? (r.value / max) * 100 : 0}%` }} />
            )}
          </span>
          <span className="min-w-8 text-right font-semibold tabular-nums text-slate-900">{format(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}

/** A big number with its label under it, for a row of plain counts. */
export function BigCount({ value, label, testId }: { value: string; label: string; testId?: string }) {
  return (
    <div>
      <p className="text-4xl font-semibold text-slate-900" data-testid={testId}>
        {value}
      </p>
      <p className="mt-0.5 text-sm text-slate-600">{label}</p>
    </div>
  );
}
