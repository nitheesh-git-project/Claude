"use client";

import { useEffect, useRef, useState } from "react";
import type { BentoBlock } from "@/lib/statsBentoBlocks";
import { axisPicks, chartFacts, seriesScale, seriesTickText, seriesValueText, type SeriesUnit } from "@/lib/statsSeries";

type LineBlock = Extract<BentoBlock, { k: "line" }>;
type BarsBlock = Extract<BentoBlock, { k: "bars" }>;

export type ChartData = {
  label: string;
  unit: SeriesUnit;
  unitLabel: string;
  axisLabel: string;
  each: string | null;
  values: (number | null)[];
  points: string[];
  names: string[];
  before?: { label: string; values: (number | null)[]; names: string[] };
  legend?: string;
  ongoing: number | null;
  average?: boolean;
  overall?: number | null;
  height?: number;
};

/** The two chart blocks a card can hold, as one chart. */
export function chartOf(b: LineBlock | BarsBlock): ChartData {
  if (b.k === "line") {
    const { now, before, label, unit, unitLabel, axisLabel, each = null, ongoing = null, average, overall, height } = b;
    return { label, unit, unitLabel, axisLabel, each, values: now.values, points: now.points, names: now.names, legend: now.label, before, ongoing, average, overall, height };
  }
  const points = b.values.map((_, i) => b.points?.[i] ?? String(i + 1));
  return { label: b.label, unit: b.paise ? "paise" : "count", unitLabel: b.unitLabel, axisLabel: b.axisLabel, each: b.each ?? null, values: b.values, points, names: b.names ?? points, ongoing: b.highlightLast ? b.values.length - 1 : null, height: b.height };
}

/** The plot's width, once the page is on screen; until then a phone's, so nothing overlaps before it is measured. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(260);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const seen = new ResizeObserver(([e]) => e.contentRect.width > 0 && setWidth(e.contentRect.width));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return [ref, width] as const;
}

/**
 * A figure over time, with everything needed to read it: what the height
 * counts, a scale, the dates, the value of the bar being read in words above
 * it, the total, the average and the best day, and every value as a list.
 * A bar is read under the pointer, by sliding a finger along, or with the
 * arrow keys. The stretch before is the short line at each bar.
 */
export default function Chart({ d }: { d: ChartData }) {
  const n = d.values.length;
  const last = d.values.reduce<number>((at, v, i) => (v === null ? at : i), n - 1);
  const [picked, setPicked] = useState<number | null>(null);
  const [touched, setTouched] = useState(false);
  const [plot, width] = useWidth();
  // The newest until one is picked; a chart whose range has changed may be shorter than what was picked.
  const at = Math.min(picked ?? last, n - 1);
  const { lo, hi, ticks } = seriesScale([...d.values, ...(d.before?.values ?? [])], d.unit);
  const y = (v: number) => 100 - ((v - lo) / (hi - lo || 1)) * 100;
  const step = 100 / Math.max(1, n);
  const shown = (v: number | null | undefined) => (v === null || v === undefined ? "No figure" : seriesValueText(v, d.unit));
  const room = width / Math.max(1, n);
  const peak = d.values.reduce<number>((best, v, i) => (v !== null && v > (d.values[best] ?? 0) ? i : best), 0);
  const named = new Set(axisPicks(n, width, Math.max(56, ...d.points.map((p) => p.length * 7.5 + 12))));
  // The last name ends where the plot ends, so it reaches further back than one centred under its bar.
  const beside = [...named].at(-2);
  if (beside !== undefined && (n - 1 - beside) * room < (d.points[n - 1].length + d.points[beside].length / 2) * 7.2) named.delete(beside);
  const facts = chartFacts(d);
  const soFar = (i: number) => (i === d.ongoing ? (d.each === "day" && d.names[i] !== "Today" ? " (today so far)" : " (so far)") : "");

  const indexAt = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (r.width > 0 && n > 0) setPicked(Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - r.left) / r.width) * n))));
  };
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: n - 1 }[e.key];
    if (to === undefined || n === 0) return;
    e.preventDefault();
    setTouched(false);
    setPicked(Math.max(0, Math.min(n - 1, to)));
  };
  if (n === 0) return null;

  return (
    <div className="bx-ch">
      <p className="bx-ch-say" aria-live="polite" data-testid="stats-line-tip">
        <strong>
          {d.names[at]}
          {soFar(at)}: {shown(d.values[at])}
        </strong>
        {d.before && (
          <span>
            {d.before.names[at]}: {shown(d.before.values[at])}
          </span>
        )}
      </p>
      <p className="bx-ch-unit" aria-hidden="true">
        {d.unitLabel}
      </p>
      <div className="bx-ch-body" style={{ height: d.height ?? 170 }}>
        <div className="bx-ch-scale" aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} style={{ top: `${y(t)}%` }}>
              {seriesTickText(t, d.unit)}
            </span>
          ))}
        </div>
        <div
          ref={plot}
          className={`bx-ch-plot${touched ? " touched" : ""}`}
          role="group"
          tabIndex={0}
          aria-label={`${d.label}, ${d.unitLabel}${d.legend ? `, ${d.legend}` : ""}${d.before ? ` against ${d.before.label}` : ""}. Use the left and right arrow keys to read each one.`}
          onPointerMove={indexAt}
          onPointerDown={(e) => {
            setTouched(true);
            indexAt(e);
          }}
          onKeyDown={onKey}
          data-testid="stats-line"
        >
          {ticks.map((t) => (
            <span key={t} className={`bx-ch-rule${t === 0 ? " zero" : ""}`} style={{ top: `${y(t)}%` }} aria-hidden="true" />
          ))}
          {d.values.map((v, i) => {
            const was = d.before?.values[i];
            const top = v === null ? 0 : Math.min(y(v), y(0));
            const text = v === null ? "" : shown(v).length * 7.6 < room ? shown(v) : seriesTickText(v, d.unit);
            return (
              <span key={i} className="bx-ch-slot" style={{ left: `${i * step}%`, width: `${step}%` }} aria-hidden="true">
                {v !== null && v !== 0 && <i className={`bx-ch-bar${i === d.ongoing ? " open" : ""}${i === at ? " on" : ""}`} style={{ top: `${top}%`, height: `max(2px, ${Math.abs(y(v) - y(0))}%)` }} />}
                {was !== null && was !== undefined && <i className="bx-ch-was" style={{ top: `${y(was)}%` }} />}
                {v !== null && v > 0 && (room > 46 || i === peak) && (
                  <b className={i === 0 && room < 46 ? "first" : i === n - 1 && room < 46 ? "last" : ""} style={{ top: `${Math.min(y(v), was === null || was === undefined ? 100 : y(was))}%` }}>
                    {text}
                  </b>
                )}
              </span>
            );
          })}
        </div>
      </div>
      <div className="bx-ch-axis" aria-hidden="true">
        {d.points.map((p, i) => named.has(i) && (
          <span key={i} className={i === n - 1 && room < 60 ? "last" : ""} style={i === n - 1 && room < 60 ? undefined : { left: `${(i + 0.5) * step}%` }}>
            {p}
          </span>
        ))}
      </div>
      <p className="bx-ch-axisname" aria-hidden="true">
        {d.axisLabel}
      </p>
      {d.before && (
        <div className="bx-legend">
          <span>
            <i className="bx-key" aria-hidden="true" />
            {d.legend}
          </span>
          <span>
            <i className="bx-key before" aria-hidden="true" />
            {d.before.label}
          </span>
        </div>
      )}
      {facts.length > 0 && (
        <p className="bx-ch-facts">
          {facts.map((f) => (
            <span key={f.label}>
              {f.label} <strong>{f.value}</strong>
              {f.tail ? (d.each === "day" ? ` on ${f.tail}` : ` (${f.tail})`) : ""}
            </span>
          ))}
        </p>
      )}
      <details className="bx-ch-list">
        <summary>See every {d.each ?? "value"} as a list</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">{d.axisLabel}</th>
              <th scope="col">{d.unitLabel}</th>
            </tr>
          </thead>
          <tbody>
            {d.values
              .map((v, i) => ({ v, i }))
              .filter((x) => x.v !== null)
              .reverse()
              .map(({ v, i }) => (
                <tr key={i}>
                  <td>
                    {d.names[i]}
                    {soFar(i)}
                  </td>
                  <td>{shown(v)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
