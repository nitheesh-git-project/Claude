import type { BentoBlock, BentoChip, BentoTone } from "@/lib/statsBentoBlocks";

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

export function BentoBlocks({ blocks }: { blocks: BentoBlock[] }) {
  return (
    <>
      {blocks.map((b, i) => (
        <Block key={i} b={b} />
      ))}
    </>
  );
}

function Block({ b }: { b: BentoBlock }) {
  switch (b.k) {
    case "big":
      return (
        <div className="bx-bigrow">
          <span className={`bx-big ${b.size ?? "lg"}`}>{b.value}</span>
          {b.label && <span className="bx-label">{b.label}</span>}
          {b.chips?.map((c, i) => <Chip key={i} chip={c} />)}
        </div>
      );
    case "label":
      return <span className="bx-label">{b.text}</span>;
    case "note":
      return <p className="bx-note">{b.text}</p>;
    case "empty":
      return <p className="bx-empty">{b.text}</p>;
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
                <span>{m.value}</span>
              </div>
              <div className="bx-track" aria-hidden="true">
                <div className={`bx-fill ${toneClass(m.tone)}`} style={{ width: `${Math.max(0, Math.min(100, m.pct))}%` }} />
              </div>
            </div>
          ))}
        </div>
      );
    case "rows":
      return (
        <div className="bx-rows">
          {b.items.map((r, i) => (
            <div className="bx-kv" key={i}>
              <span>
                {r.tone && <span className={`bx-dot ${toneClass(r.tone)}`} aria-hidden="true" />}
                <span>{r.label}</span>
              </span>
              <span>
                {r.value}
                {r.chip && <Chip chip={r.chip} />}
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
              <span className="bx-av" aria-hidden="true">
                {initial(r.title)}
              </span>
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
        <div className="bx-tiles" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(${b.min ?? 96}px, 1fr))` }}>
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
        <div className="bx-tiles" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(84px, 1fr))", gap: 6 }}>
          {b.items.map((t, i) => (
            <div key={i} className={`bx-tile ${t.tone === "hi" ? "hi" : t.tone === "rose" ? "rose" : t.tone === "amber" ? "amber" : ""}`} style={{ padding: 10, borderRadius: 14 }}>
              <span style={{ fontSize: 11 }}>{t.label}</span>
              <strong>{t.value}</strong>
              {t.note && <small>{t.note}</small>}
            </div>
          ))}
        </div>
      );
    case "bubbles":
      return (
        <div className="bx-bubbles" role="img" aria-label={b.label}>
          {b.items.map((x, i) => {
            const size = Math.round(56 + 84 * Math.max(0, Math.min(1, x.weight)));
            return (
              <span className="bx-bubble" key={i}>
                <span className={`bub-${x.tone}`} style={{ width: `min(${size}px, ${Math.round(size / 3.2)}cqi)`, fontSize: `clamp(12px, ${(size / 16).toFixed(1)}cqi, ${Math.round(size / 4.2)}px)` }}>
                  {x.value}
                </span>
                <span>{x.label}</span>
              </span>
            );
          })}
        </div>
      );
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
    case "bars": {
      const max = Math.max(0, ...b.values);
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div className="bx-bars" role="img" aria-label={b.label} style={{ height: b.height ?? 64 }}>
            {b.values.map((v, i) => {
              const h = max > 0 && v > 0 ? Math.max(6, Math.round((v / max) * 100)) : 4;
              const last = b.highlightLast && i === b.values.length - 1;
              return <span key={i} className={v > 0 ? `${toneClass(b.tone)}${last ? " last" : ""}` : "zero"} style={{ height: `${h}%` }} />;
            })}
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
              <BentoBlocks blocks={g.blocks} />
            </div>
          ))}
        </div>
      );
  }
}
