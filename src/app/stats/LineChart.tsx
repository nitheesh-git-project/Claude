"use client";

import { useState } from "react";
import type { BentoBlock } from "@/lib/statsBentoBlocks";
import { axisPicks, seriesScale, seriesTickText, seriesValueText } from "@/lib/statsSeries";

type LineBlock = Extract<BentoBlock, { k: "line" }>;

/** The unbroken runs of a series; a null is a gap in the line, never a dip to zero. */
function runsOf(values: (number | null)[]): number[][] {
  const runs: number[][] = [];
  let run: number[] = [];
  values.forEach((v, i) => {
    if (v !== null) run.push(i);
    else if (run.length) {
      runs.push(run);
      run = [];
    }
  });
  if (run.length) runs.push(run);
  return runs;
}

/**
 * A figure over time: this stretch solid, the one before it dashed behind.
 * Every point can be read exactly, both stretches at once -- under the
 * pointer, by dragging a finger along it, or with the arrow keys. The label
 * says what it shows, and the CSV and the report carry every value.
 */
export default function LineChart({ b }: { b: LineBlock }) {
  const [active, setActive] = useState<number | null>(null);
  const n = b.now.values.length;
  const { lo, hi, ticks } = seriesScale([...b.now.values, ...(b.before?.values ?? [])], b.unit);
  const x = (i: number) => (n > 1 ? (i / (n - 1)) * 100 : 50);
  const y = (v: number) => 100 - ((v - lo) / (hi - lo || 1)) * 100;
  const shown = (v: number | null | undefined) => (v === null || v === undefined ? "No figure" : seriesValueText(v, b.unit));
  const path = (values: (number | null)[], run: number[]) => run.map((i) => `${x(i).toFixed(2)},${y(values[i] as number).toFixed(2)}`).join(" ");
  const nowRuns = runsOf(b.now.values);
  const lastRun = nowRuns[nowRuns.length - 1];
  const lastAt = lastRun ? lastRun[lastRun.length - 1] : null;
  const known = b.now.values.filter((v): v is number => v !== null);
  const peak = known.reduce((m, v) => Math.max(m, v), 0);

  const drawing = (
    <svg className="bx-line-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      {b.before && runsOf(b.before.values).map((run, i) => run.length > 1 && <polyline key={`p${i}`} className="bx-line-before" points={path(b.before!.values, run)} />)}
      {nowRuns.map(
        (run, i) =>
          run.length > 1 && (
            <g key={i}>
              <polygon className="bx-line-area" points={`${x(run[0]).toFixed(2)},${y(0).toFixed(2)} ${path(b.now.values, run)} ${x(run[run.length - 1]).toFixed(2)},${y(0).toFixed(2)}`} />
              <polyline className="bx-line-now" points={path(b.now.values, run)} />
            </g>
          )
      )}
    </svg>
  );
  // A point with a gap on both sides has no line to sit on: a dot shows it.
  const alone = nowRuns.filter((r) => r.length === 1).map((r) => r[0]);
  const dot = (i: number, v: number, cls = "") => <span key={`${cls}${i}`} className={`bx-line-dot ${cls}`} style={{ left: `${x(i)}%`, top: `${y(v)}%` }} aria-hidden="true" />;

  if (b.compact) {
    return (
      <div
        className="bx-line-compact"
        role="img"
        aria-label={known.length ? `${b.label}, ${b.now.label}: highest ${shown(peak)}${b.before ? `, with ${b.before.label} dashed behind` : ""}` : `${b.label}, ${b.now.label}: nothing to show`}
      >
        {drawing}
        {alone.map((i) => dot(i, b.now.values[i] as number))}
        {lastAt !== null && !alone.includes(lastAt) && dot(lastAt, b.now.values[lastAt] as number)}
      </div>
    );
  }

  const indexAt = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (r.width <= 0 || n === 0) return null;
    return Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left) / r.width) * (n - 1))));
  };
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (n === 0) return;
    const at = active ?? (e.key === "ArrowLeft" ? n : -1);
    let next: number | null;
    if (e.key === "ArrowRight") next = Math.min(n - 1, at + 1);
    else if (e.key === "ArrowLeft") next = Math.max(0, at - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = n - 1;
    else if (e.key === "Escape") next = null;
    else return;
    e.preventDefault();
    setActive(next);
  };
  const read = active === null ? "" : `${b.now.names[active]}: ${shown(b.now.values[active])}${b.before ? `. ${b.before.names[active]}: ${shown(b.before.values[active])}` : ""}`;
  const picks = axisPicks(n);

  return (
    <div className="bx-line">
      <div className="bx-line-body" style={{ height: b.height ?? 150 }}>
        <div className="bx-line-scale" aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} style={{ top: `${y(t)}%` }}>
              {seriesTickText(t, b.unit)}
            </span>
          ))}
        </div>
        <div
          className="bx-line-plot"
          role="group"
          tabIndex={0}
          aria-label={`${b.label}, ${b.now.label}${b.before ? ` against ${b.before.label}` : ""}. Use the left and right arrow keys to read each point.`}
          onPointerMove={(e) => setActive(indexAt(e))}
          onPointerDown={(e) => setActive(indexAt(e))}
          onPointerLeave={(e) => e.pointerType === "mouse" && setActive(null)}
          onBlur={() => setActive(null)}
          onKeyDown={onKey}
          data-testid="stats-line"
        >
          {ticks.map((t) => (
            <span key={t} className={`bx-line-rule${t === 0 ? " zero" : ""}`} style={{ top: `${y(t)}%` }} aria-hidden="true" />
          ))}
          {drawing}
          {alone.map((i) => dot(i, b.now.values[i] as number))}
          {active !== null && (
            <>
              <span className="bx-line-cross" style={{ left: `${x(active)}%` }} aria-hidden="true" />
              {b.before && b.before.values[active] !== null && dot(active, b.before.values[active] as number, "before")}
              {b.now.values[active] !== null && dot(active, b.now.values[active] as number, "on")}
              {/* Beside the crosshair, on the side with room, so it never covers the point it reads. */}
              <span className={`bx-line-tip${x(active) > 50 ? " left" : ""}`} style={x(active) > 50 ? { right: `${100 - x(active)}%` } : { left: `${x(active)}%` }} aria-hidden="true" data-testid="stats-line-tip">
                <span>
                  <i className="bx-key" />
                  <strong>{shown(b.now.values[active])}</strong>
                  <em>{b.now.names[active]}</em>
                </span>
                {b.before && (
                  <span>
                    <i className="bx-key before" />
                    <strong>{shown(b.before.values[active])}</strong>
                    <em>{b.before.names[active]}</em>
                  </span>
                )}
              </span>
            </>
          )}
          <span className="bx-srnote" aria-live="polite">
            {read}
          </span>
        </div>
      </div>
      <div className="bx-line-axis" aria-hidden="true">
        {picks.map((i, at) => (
          <span key={i} className={at === 0 ? "first" : at === picks.length - 1 ? "last" : at % 2 === 1 ? "extra" : ""} style={{ left: `${x(i)}%` }}>
            {b.now.points[i]}
          </span>
        ))}
      </div>
      <div className="bx-legend bx-line-legend">
        <span>
          <i className="bx-key" aria-hidden="true" />
          {b.now.label}
        </span>
        {b.before && (
          <span>
            <i className="bx-key before" aria-hidden="true" />
            {b.before.label}
          </span>
        )}
      </div>
    </div>
  );
}
