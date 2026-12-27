"use client";

import { useState } from "react";
import type { BentoBlock, BentoChip, BentoTone } from "@/lib/statsBentoBlocks";
import { countText } from "@/lib/statsBentoBlocks";
import type { BentoDelta } from "@/lib/statsCompare";
import LineChart from "./LineChart";

// Draws a widget's blocks. Every mark is named in text beside it (a legend,
// a label, an aria-label), so no figure is told by colour alone.

function Chip({ chip }: { chip: BentoChip }) {
  const tone = chip.tone === "hi" ? "hi" : chip.tone === "rose" ? "rose" : chip.tone === "amber" ? "amber" : chip.tone === "indigo" ? "indigo" : "";
  return <span className={`bx-chip ${tone}`}>{chip.text}</span>;
}

function toneClass(t: BentoTone | undefined): string {
  return `tone-${t ?? "brand"}`;
}

function initial(text: string): string {
  const letters = text.replace(/^Dr\.\s*/, "").replace(/[^A-Za-z]/g, "");
  return letters.charAt(0).toUpperCase() || "•";
}

function heatLevel(level: number): number {
  if (!(level > 0)) return 0;
  if (level < 0.25) return 1;
  if (level < 0.5) return 2;
  if (level < 0.8) return 3;
  return 4;
}

type FigureLink = { href: string; label: string };

/**
 * `onRetry` reads the figures again; a widget that could not be read offers
 * it. `figureLink` makes the widget's headline figure open the list it
 * counts, in the admin (a signed-in admin's own screens only).
 */
export function BentoBlocks({ blocks, onRetry, figureLink }: { blocks: BentoBlock[]; onRetry?: () => void; figureLink?: FigureLink | null }) {
  const first = figureLink ? blocks.findIndex((b) => b.k === "big") : -1;
  return (
    <>
      {blocks.map((b, i) => (
        <Block key={i} b={b} onRetry={onRetry} link={i === first ? figureLink : null} />
      ))}
    </>
  );
}

// The three ways a widget can have nothing to show, told apart by more than
// colour: an icon, the sentence, and (for a failed read) a way to try again.
const EMPTY_ICONS = {
  error: "M12 8v5M12 16.5v.01M10.3 3.9L2.6 17.5A2 2 0 004.3 20.5h15.4a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z",
  off: "M9 7V3M15 7V3M6 7h12v4a6 6 0 01-12 0zM12 17v4",
  none: "M4 13h4l2 3h4l2-3h4M5.5 6.5L4 13v5h16v-5l-1.5-6.5A1.5 1.5 0 0017 5.5H7a1.5 1.5 0 00-1.5 1z",
};

/**
 * A bar chart whose every bar tells its exact value: on hover, on a tap, and
 * from the keyboard (focus the chart, then the arrow keys walk the bars).
 * The tooltip only adds to what is already there -- the chart's label says
 * what it shows, and the CSV and the report carry every value.
 */
function Bars({ b }: { b: Extract<BentoBlock, { k: "bars" }> }) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(0, ...b.values);
  const n = b.values.length;
  const shown = (v: number) => (b.paise ? `₹${(v / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : countText(v));
  const nameOf = (i: number) => b.points?.[i] ?? `Point ${i + 1} of ${n}`;
  const indexAt = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (r.width <= 0 || n === 0) return null;
    return Math.max(0, Math.min(n - 1, Math.floor(((e.clientX - r.left) / r.width) * n)));
  };
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (n === 0) return;
    const at = active ?? (e.key === "ArrowLeft" || e.key === "End" ? n : -1);
    let next: number | null = null;
    if (e.key === "ArrowRight") next = Math.min(n - 1, at + 1);
    else if (e.key === "ArrowLeft") next = Math.max(0, at - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = n - 1;
    else if (e.key === "Escape") next = null;
    else return;
    e.preventDefault();
    setActive(next);
  };
  const tipLeft = active === null ? 0 : ((active + 0.5) / n) * 100;
  return (
    <div className="bx-barsbox">
      <div
        className="bx-barswrap"
        style={{ minHeight: b.height ?? 64 }}
        role="group"
        tabIndex={0}
        aria-label={`${b.label}. Use the left and right arrow keys to read each bar.`}
        onPointerMove={(e) => e.pointerType === "mouse" && setActive(indexAt(e))}
        onPointerDown={(e) => setActive(indexAt(e))}
        onPointerLeave={(e) => e.pointerType === "mouse" && setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={onKey}
      >
        <div className="bx-bars" aria-hidden="true">
          {b.values.map((v, i) => {
            const h = max > 0 && v > 0 ? Math.max(6, Math.round((v / max) * 100)) : 4;
            const last = b.highlightLast && i === n - 1;
            return <span key={i} className={`${v > 0 ? `${toneClass(b.tone)}${last ? " last" : ""}` : "zero"}${i === active ? " on" : ""}`} style={{ height: `${h}%` }} />;
          })}
        </div>
        {active !== null && (
          <span className="bx-tip" style={{ left: `clamp(48px, ${tipLeft}%, calc(100% - 48px))` }} aria-hidden="true" data-testid="stats-bar-tip">
            <strong>{shown(b.values[active])}</strong>
            <span>{nameOf(active)}</span>
          </span>
        )}
        <span className="bx-srnote" aria-live="polite">
          {active !== null ? `${nameOf(active)}: ${shown(b.values[active])}` : ""}
        </span>
      </div>
      {b.axis.length > 0 && (
        <div className="bx-axis" aria-hidden="true">
          {b.axis.map((a, i) => (
            <span key={i}>{a}</span>
          ))}
        </div>
      )}
    </div>
  );
}

/** "▲ 12% vs the 7 days before": the arrow and the words, never colour alone. */
function Delta({ d }: { d: BentoDelta }) {
  return (
    <span className="bx-delta" data-testid="stats-delta">
      <span className={`bx-delta-chip ${d.sense}`} aria-hidden="true">
        {d.text}
      </span>
      <span className="bx-delta-vs" aria-hidden="true">
        {d.against}
      </span>
      <span className="bx-srnote">{d.aria}</span>
    </span>
  );
}

/** The same beside one row of a list: the arrow alone, the whole sentence for a reader. */
function RowDelta({ d }: { d: BentoDelta }) {
  return (
    <span className={`bx-rowdelta ${d.sense}`} title={d.aria}>
      <span aria-hidden="true">{d.dir === "flat" ? "–" : d.text}</span>
      <span className="bx-srnote">{d.aria}</span>
    </span>
  );
}

function money(paise: number): string {
  return `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;
}

/** A small trend line: the shape of the last days, named in words for a reader. */
function Spark({ values, label, paise }: { values: number[]; label: string; paise?: boolean }) {
  if (values.length < 2) return null;
  const max = Math.max(0, ...values);
  const w = 96;
  const h = 28;
  const step = w / (values.length - 1);
  const y = (v: number) => (max > 0 ? h - 3 - ((h - 6) * v) / max : h - 3);
  const points = values.map((v, i) => `${(i * step).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const shown = (v: number) => (paise ? money(v) : countText(v));
  const last = values[values.length - 1];
  return (
    <svg className="bx-spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label={`${label}: ${shown(values[0])} to ${shown(last)}, highest ${shown(max)}`}>
      <polyline points={points} />
      <circle cx={(values.length - 1) * step} cy={y(last)} r="2.2" />
    </svg>
  );
}

const bubbleSize = (weight: number) => Math.round(56 + 84 * Math.max(0, Math.min(1, weight)));

function Block({ b, onRetry, link }: { b: BentoBlock; onRetry?: () => void; link?: FigureLink | null }) {
  switch (b.k) {
    case "big": {
      const row = (
        <div className="bx-bigrow">
          {link ? (
            <a className={`bx-big bx-biglink ${b.size ?? "lg"}`} href={link.href} target="_blank" rel="noopener noreferrer" title={`Open ${link.label} in the admin`}>
              {b.value}
              <span className="bx-srnote">{`, open ${link.label} in the admin (new tab)`}</span>
            </a>
          ) : (
            <span className={`bx-big ${b.size ?? "lg"}`}>{b.value}</span>
          )}
          {b.label && <span className="bx-label">{b.label}</span>}
          {b.delta && <Delta d={b.delta} />}
          {b.chips?.map((c, i) => <Chip key={i} chip={c} />)}
        </div>
      );
      if (!b.spark) return row;
      return (
        <div className="bx-bigline">
          {row}
          <Spark values={b.spark.values} label={b.spark.label} paise={b.spark.paise} />
        </div>
      );
    }
    case "label":
      return <span className="bx-label">{b.text}</span>;
    case "note":
      return <p className="bx-note">{b.text}</p>;
    case "empty": {
      const tone = b.tone ?? "none";
      return (
        <div className={`bx-empty bx-empty-${tone}`}>
          <svg className="bx-empty-icon" width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            <path d={EMPTY_ICONS[tone]} />
          </svg>
          <div className="bx-empty-body">
            <p>{b.text}</p>
            {tone === "error" && onRetry && (
              <button type="button" className="bx-pick bx-empty-retry" onClick={onRetry}>
                Try again
              </button>
            )}
          </div>
        </div>
      );
    }
    case "chips":
      return (
        <div className="bx-chips">
          {b.items.map((c, i) => (
            <Chip key={i} chip={c} />
          ))}
        </div>
      );
    case "stack": {
      const total = b.parts.reduce((s, p) => s + p.weight, 0);
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="bx-stack" role="img" aria-label={`${b.label}: ${b.parts.map((p) => `${p.label} ${p.value}`).join(", ")}`}>
            {total > 0 && b.parts.filter((p) => p.weight > 0).map((p, i) => <span key={i} className={toneClass(p.tone)} style={{ width: `${(p.weight / total) * 100}%` }} />)}
          </div>
          <div className="bx-legend">
            {b.parts.map((p, i) => (
              <span key={i}>
                <span className={`bx-sw ${toneClass(p.tone)}`} aria-hidden="true" />
                {p.label} <strong>{p.value}</strong>
              </span>
            ))}
          </div>
        </div>
      );
    }
    case "meters":
      return (
        <div className="bx-meters">
          {b.items.map((m, i) => (
            <div className="bx-meter" key={i}>
              <div className="bx-meterhd">
                <span>{m.label}</span>
                <span>
                  {m.value}
                  {m.delta && <RowDelta d={m.delta} />}
                </span>
              </div>
              <div className="bx-track" aria-hidden="true">
                <div className={`bx-fill ${toneClass(m.tone)}`} style={{ width: `${Math.max(0, Math.min(100, m.pct))}%` }} />
                {m.mark !== undefined && <span className="bx-mark" style={{ left: `${Math.max(0, Math.min(100, m.mark))}%` }} />}
              </div>
            </div>
          ))}
        </div>
      );
    case "rows":
      return (
        <div className="bx-rows">
          {b.items.map((r, i) => (
            <div className={`bx-kv${r.total ? " total" : ""}`} key={i}>
              <span>
                {r.tone && <span className={`bx-dot ${toneClass(r.tone)}`} aria-hidden="true" />}
                <span>{r.label}</span>
              </span>
              <span>
                {r.value}
                {r.chip && <Chip chip={r.chip} />}
                {r.delta && <RowDelta d={r.delta} />}
              </span>
            </div>
          ))}
        </div>
      );
    case "list":
      return (
        <div className="bx-list">
          {b.items.map((r, i) => (
            <div className="bx-li" key={i}>
              {!b.plain && (
                <span className="bx-av" aria-hidden="true">
                  {initial(r.title)}
                </span>
              )}
              <span className="bx-li-main">
                <strong>{r.title}</strong>
                <span>{r.sub}</span>
              </span>
              {(r.right || r.chip) && (
                <span className="bx-li-right">
                  {r.right}
                  {r.chip && <Chip chip={r.chip} />}
                </span>
              )}
            </div>
          ))}
        </div>
      );
    case "tiles":
      return (
        <div className="bx-tiles" style={{ "--tile-min": `${b.min ?? 96}px` } as React.CSSProperties}>
          {b.items.map((t, i) => (
            <div key={i} className={`bx-tile ${t.tone === "hi" ? "hi" : t.tone === "rose" ? "rose" : t.tone === "amber" ? "amber" : ""}`}>
              <span>{t.label}</span>
              <strong>{t.value}</strong>
            </div>
          ))}
        </div>
      );
    case "stages":
      return (
        <div className="bx-tiles" style={{ "--tile-min": "84px", gap: 6 } as React.CSSProperties}>
          {b.items.map((t, i) => (
            <div key={i} className={`bx-tile ${t.tone === "hi" ? "hi" : t.tone === "rose" ? "rose" : t.tone === "amber" ? "amber" : ""}`} style={{ padding: 10, borderRadius: 14 }}>
              <span style={{ fontSize: 13 }}>{t.label}</span>
              <strong>{t.value}</strong>
              {t.note && <small>{t.note}</small>}
            </div>
          ))}
        </div>
      );
    case "bubbles": {
      // Each keeps its share of the card's width, so a narrow card shrinks them together and none sits on another.
      const allBubbles = b.items.reduce((sum, x) => sum + bubbleSize(x.weight), 0);
      return (
        <div className="bx-bubbles" role="img" aria-label={b.label}>
          {b.items.map((x, i) => {
            const size = bubbleSize(x.weight);
            return (
              <span className="bx-bubble" key={i}>
                <span className={`bub-${x.tone}`} style={{ width: `min(${size}px, ${Math.floor((size * 90) / allBubbles)}cqi)`, fontSize: `clamp(13px, ${(size / 16).toFixed(1)}cqi, ${Math.round(size / 4.2)}px)` }}>
                  {x.value}
                </span>
                <span>{x.label}</span>
              </span>
            );
          })}
        </div>
      );
    }
    case "donut": {
      const total = b.items.reduce((s, x) => s + Math.max(0, x.value), 0);
      let cum = 0;
      return (
        <div className="bx-donut">
          <div className="bx-donut-chart">
            <svg viewBox="0 0 36 36" role="img" aria-label={b.label}>
              <circle cx="18" cy="18" r="15.9155" fill="none" strokeWidth="4" className="stroke-track" />
              {total > 0 &&
                b.items.map((x, i) => {
                  const pct = (Math.max(0, x.value) / total) * 100;
                  const seg = (
                    <circle
                      key={i}
                      cx="18"
                      cy="18"
                      r="15.9155"
                      fill="none"
                      strokeWidth="4"
                      className={`stroke-${x.tone}`}
                      strokeDasharray={`${pct.toFixed(2)} ${(100 - pct).toFixed(2)}`}
                      strokeDashoffset={(-cum).toFixed(2)}
                    />
                  );
                  cum += pct;
                  return pct > 0 ? seg : null;
                })}
            </svg>
            <span className="bx-donut-mid">
              <strong>{b.center}</strong>
              <span>{b.sub}</span>
            </span>
          </div>
          <div className="bx-donut-legend">
            {b.items.map((x, i) => (
              <div key={i}>
                <span>
                  <span className={`bx-dot ${toneClass(x.tone)}`} aria-hidden="true" style={{ width: 10, height: 10 }} />
                  {x.label}
                </span>
                <strong>{x.amount}</strong>
              </div>
            ))}
          </div>
        </div>
      );
    }
    case "bars":
      return <Bars b={b} />;
    case "line":
      return <LineChart b={b} />;
    case "table":
      return (
        <div className="bx-tablewrap" tabIndex={0} role="region" aria-label={b.caption}>
          <table className="bx-table">
            <caption>{b.caption}</caption>
            <thead>
              <tr>
                {b.columns.map((c) => (
                  <th key={c} scope="col">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((cell, j) => (
                    <td key={j}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "heat":
      return (
        <table className="bx-heat">
          <caption>{b.caption}</caption>
          <thead>
            <tr>
              <td />
              {b.columns.map((c, i) => (
                <th key={i} scope="col">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {b.rows.map((r) => (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                {r.cells.map((c, i) => (
                  <td key={i} className={`heat-${heatLevel(c.level)}`}>
                    {c.text}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    case "quote":
      return (
        <figure className="bx-quote">
          <blockquote>“{b.text}”</blockquote>
          <figcaption>{b.who}</figcaption>
        </figure>
      );
    case "gantt":
      return (
        <div className="bx-gantt">
          <div className="bx-gantt-head" aria-hidden="true">
            <span>Code</span>
            <span>Status</span>
            <span>Used / limit</span>
            <span className="bx-gantt-ticks">
              {b.ticks.map((t, i) => (
                <span key={i}>{t}</span>
              ))}
            </span>
          </div>
          {b.rows.map((r, i) => (
            <div className="bx-gantt-row" key={i}>
              <span>
                <strong>{r.label}</strong>
                <small>{r.sub}</small>
              </span>
              <span>
                <Chip chip={r.chip} />
              </span>
              <span>{r.used}</span>
              <span className="bx-gantt-track" role="img" aria-label={`${r.label} runs ${r.sub}`}>
                <span className="bx-gantt-bar" style={{ left: `${r.startPct}%`, width: `${r.widthPct}%` }} />
                {b.todayPct !== null && <span className="bx-gantt-today" style={{ left: `${b.todayPct}%` }} />}
              </span>
            </div>
          ))}
        </div>
      );
    case "groups":
      return (
        <div className="bx-groups">
          {b.items.map((g, i) => (
            <div className="bx-group" key={i}>
              <h3>{g.title}</h3>
              <BentoBlocks blocks={g.blocks} onRetry={onRetry} />
            </div>
          ))}
        </div>
      );
  }
}
