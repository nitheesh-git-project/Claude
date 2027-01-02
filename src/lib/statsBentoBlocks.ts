// What a Bento widget is made of, as plain data: a header and a list of
// blocks (a big number, a stacked bar, meters, rows, a donut...). The page
// draws every widget with one renderer, and "Create report" walks the same
// blocks to write its CSV -- so a figure in a report is the figure on screen.
//
// Dependency-free. Text only: no name, email or phone ever goes into a block
// unmasked (statsBento.maskName), and no id or link.

import type { BentoWidgetId } from "./statsBento";
import type { BentoDelta } from "./statsCompare";

/** Colours, as roles; the page maps each to a validated palette entry. */
export type BentoTone = "brand" | "indigo" | "amber" | "rose" | "slate" | "teal2" | "soft" | "hi";

export type BentoChip = { text: string; tone?: BentoTone };

export type BentoBlock =
  | {
      k: "big";
      value: string;
      label?: string;
      size?: "hero" | "lg" | "md";
      chips?: BentoChip[];
      /** Against the stretch before (statsCompare.ts). */
      delta?: BentoDelta;
      /** A small trend line beside the figure: its last days, oldest first. */
      spark?: { values: number[]; label: string; paise?: boolean };
    }
  | { k: "label"; text: string }
  | { k: "chips"; items: BentoChip[] }
  | { k: "stack"; label: string; parts: { label: string; value: string; weight: number; tone: BentoTone }[] }
  | { k: "meters"; items: { label: string; value: string; pct: number; tone?: BentoTone; /** A thin line across the track at this percentage (a pace, a target), told in text elsewhere. */ mark?: number; /** Against the stretch before, drawn small beside the value. */ delta?: BentoDelta; /** One line under the bar. */ note?: string }[] }
  | { k: "rows"; items: { label: string; value: string; tone?: BentoTone; chip?: BentoChip; delta?: BentoDelta; /** A sum of the rows above it. */ total?: boolean }[] }
  | { k: "list"; items: { title: string; sub: string; right?: string; chip?: BentoChip }[]; /** No initial badge: the rows are not people or things with names. */ plain?: boolean }
  | { k: "tiles"; min?: number; items: { label: string; value: string; tone?: BentoTone }[] }
  | { k: "stages"; items: { label: string; value: string; note?: string; tone?: BentoTone }[] }
  | { k: "bubbles"; label: string; items: { value: string; label: string; weight: number; tone: BentoTone }[] }
  | { k: "donut"; label: string; center: string; sub: string; items: { label: string; value: number; amount: string; tone: BentoTone }[] }
  | {
      k: "bars";
      label: string;
      values: number[];
      tone: BentoTone;
      axis: string[];
      height?: number;
      highlightLast?: boolean;
      paise?: boolean;
      /** Each bar's own name ("3 Dec", "6 PM"); the axis names as many as fit. */
      points?: string[];
      /** The same in full, for the line read above it ("Week from 3 Dec"); `points` when left out. */
      names?: string[];
      /** What the height counts ("Money (₹)") and what the bottom does ("Date (IST)"). No chart is drawn without both. */
      unitLabel: string;
      axisLabel: string;
      /** One bar, when it has a plain name, for "Average a day" and "Best day". */
      each?: "hour" | "day" | "week" | null;
    }
  /** A figure over time, with the stretch before it marked behind. Null is a gap: nothing to measure there, or not there yet. */
  | {
      k: "line";
      label: string;
      unit: "count" | "paise" | "pct";
      now: { label: string; values: (number | null)[]; points: string[]; names: string[] };
      before?: { label: string; values: (number | null)[]; names: string[] };
      height?: number;
      unitLabel: string;
      axisLabel: string;
      each?: "hour" | "day" | "month" | null;
      /** The point still being counted ("so far"). */
      ongoing?: number | null;
      /** Each point is an average, so adding them up means nothing; `overall` is the figure for the whole stretch. */
      average?: boolean;
      overall?: number | null;
    }
  | { k: "table"; columns: string[]; rows: string[][]; caption: string }
  | { k: "heat"; columns: string[]; rows: { label: string; cells: { text: string; level: number }[] }[]; caption: string }
  | { k: "quote"; text: string; who: string }
  | { k: "gantt"; ticks: string[]; todayPct: number | null; rows: { label: string; sub: string; chip: BentoChip; used: string; usedPct: number; startPct: number; widthPct: number }[] }
  | { k: "groups"; items: { title: string; blocks: BentoBlock[] }[] }
  | { k: "note"; text: string }
  /** A widget with nothing to show. `error`: its rows could not be read (it
   *  offers a retry). `off`: the source is not connected. Neither is a zero. */
  | { k: "empty"; text: string; tone?: "error" | "off" };

export type BentoPane = { label: string; subtitle?: string; blocks: BentoBlock[] };

export type BentoWidgetData = {
  id: BentoWidgetId;
  title: string;
  subtitle?: string;
  /** One pane, or several behind the widget's own pills. */
  panes: BentoPane[];
  /** Shows masked names, so it carries the eye. */
  hasNames?: boolean;
  /** Reads the mode and country filters, so it carries the funnel. */
  filterable?: boolean;
  /** Set when the service behind it is not connected at all: the sentence that
   *  says so. A section says it once for every widget waiting on it. */
  notConnected?: string;
  /** What the card says when it is closed to one line, when its first figure does not say it well (statsBentoCards.ts). */
  brief?: string;
  /** The figure a page is opened for: never closed to a line, a nought included. */
  keepOpen?: boolean;
};

/** The widgets with a service behind them, and the ones still waiting for theirs, grouped by what is missing. */
export function splitConnected<T extends string>(ids: readonly T[], widgets: Record<T, BentoWidgetData>): { on: T[]; waiting: { note: string; titles: string[] }[] } {
  const on: T[] = [];
  const waiting: { note: string; titles: string[] }[] = [];
  for (const id of ids) {
    const { notConnected: note, title } = widgets[id];
    if (!note) on.push(id);
    else {
      const had = waiting.find((w) => w.note === note);
      if (had) had.titles.push(title);
      else waiting.push({ note, titles: [title] });
    }
  }
  return { on, waiting };
}

/** The one sentence a widget shows when its rows could not be read. */
export const BENTO_UNREADABLE = "We couldn't read this one just now. Every other figure on the page is unaffected.";

export function unreadableWidget(id: BentoWidgetId, title: string): BentoWidgetData {
  return { id, title, panes: [{ label: "", blocks: [{ k: "empty", text: BENTO_UNREADABLE, tone: "error" }] }] };
}

// ---------------------------------------------------------------- numbers

/** A count in the Indian grouping a reader here counts in: 1,24,800. */
export function countText(n: number): string {
  return Math.round(Number.isFinite(n) ? n : 0).toLocaleString("en-IN");
}

/** "1 session" / "3 sessions". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${countText(n)} ${n === 1 ? one : many}`;
}

/** A share of a whole, 0-100, rounded; a whole of zero is 0. */
export function pctOf(part: number, whole: number): number {
  if (!(whole > 0)) return 0;
  return Math.max(0, Math.min(100, (part / whole) * 100));
}

export function pctText(part: number, whole: number): string {
  return `${Math.round(pctOf(part, whole))}%`;
}

/** Meter widths for a list, scaled to its largest value (the biggest is full). */
export function scaled<T>(items: T[], value: (t: T) => number): number[] {
  const max = Math.max(0, ...items.map(value));
  return items.map((t) => (max > 0 ? (value(t) / max) * 100 : 0));
}

/** Counts by key, biggest first; ties in the order first seen. */
export function tally<T>(rows: T[], key: (t: T) => string | null | undefined): [string, number][] {
  const m = new Map<string, number>();
  for (const r of rows) {
    const k = key(r);
    if (!k) continue;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

// ---------------------------------------------------------------- report

/**
 * Every figure a widget shows, as (what, value) lines, in reading order.
 * `summariseBars` writes a chart's series as its total and highest point
 * rather than every point -- what a printed page can be read for; the CSV
 * keeps every point for a spreadsheet.
 */
export function blockLines(blocks: BentoBlock[], opts: { summariseBars?: boolean } = {}): [string, string][] {
  const out: [string, string][] = [];
  for (const b of blocks) {
    switch (b.k) {
      case "big":
        out.push([b.label ?? "Total", b.value]);
        if (b.delta) out.push(["Change", b.delta.aria]);
        for (const c of b.chips ?? []) out.push(["Note", c.text]);
        break;
      case "label":
      case "note":
        out.push(["Note", b.text]);
        break;
      case "chips":
        for (const c of b.items) out.push(["Note", c.text]);
        break;
      case "stack":
        for (const p of b.parts) out.push([p.label, p.value]);
        break;
      case "meters":
        for (const i of b.items) out.push([i.label, [i.value, i.delta ? `(${i.delta.aria})` : "", i.note ? `· ${i.note}` : ""].filter(Boolean).join(" ")]);
        break;
      case "rows":
        for (const i of b.items) out.push([i.label, i.delta ? `${i.value} (${i.delta.aria})` : i.value]);
        break;
      case "tiles":
      case "stages":
        for (const i of b.items) out.push([i.label, "value" in i ? i.value : ""]);
        break;
      case "list":
        for (const i of b.items) out.push([`${i.title} (${i.sub})`, [i.right, i.chip?.text].filter(Boolean).join(" ")]);
        break;
      case "bubbles":
        for (const i of b.items) out.push([i.label, i.value]);
        break;
      case "donut":
        for (const i of b.items) out.push([i.label, i.amount]);
        break;
      case "bars": {
        // Money bars are paise: the report writes them in rupees, like everything else.
        const shown = (v: number) => (b.paise ? `₹${(v / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : countText(v));
        if (opts.summariseBars) {
          const total = b.values.reduce((t, v) => t + v, 0);
          const peak = Math.max(0, ...b.values);
          out.push([b.label, `${b.values.length} points · total ${shown(total)} · highest ${shown(peak)}`]);
        } else {
          out.push([b.label, b.values.map((v) => (b.paise ? (v / 100).toFixed(2) : String(v))).join(" ")]);
        }
        break;
      }
      case "line": {
        const plain = (v: number | null) => (v === null ? "-" : b.unit === "paise" ? (v / 100).toFixed(2) : String(Math.round(v * 100) / 100));
        const shown = (v: number) => (b.unit === "paise" ? `₹${plain(v)}` : b.unit === "pct" ? `${Math.round(v * 10) / 10}%` : countText(v));
        for (const s of [b.now, ...(b.before ? [b.before] : [])]) {
          if (opts.summariseBars) {
            const known = s.values.filter((v): v is number => v !== null);
            const peak = known.reduce((m, v) => Math.max(m, v), 0);
            const total = known.reduce((t, v) => t + v, 0);
            // A total of rates or averages means nothing, so only counts and sums get one.
            const summed = b.unit !== "pct" && !b.average ? ` · total ${shown(total)}` : "";
            out.push([`${b.label}, ${s.label}`, known.length ? `${known.length} points${summed} · highest ${shown(peak)}` : "Nothing to show"]);
          } else {
            out.push([`${b.label}, ${s.label}`, s.values.map(plain).join(" ")]);
          }
        }
        break;
      }
      case "table":
        for (const r of b.rows) out.push([r[0] ?? "", r.slice(1).join(" · ")]);
        break;
      case "heat":
        for (const r of b.rows) out.push([r.label, r.cells.map((c, i) => `${b.columns[i] ?? ""} ${c.text}`).join(" · ")]);
        break;
      case "quote":
        out.push([b.who, b.text]);
        break;
      case "gantt":
        for (const r of b.rows) out.push([r.label, `${r.chip.text} · ${r.used} · ${r.sub}`]);
        break;
      case "groups":
        for (const g of b.items) for (const [k, v] of blockLines(g.blocks, opts)) out.push([`${g.title}: ${k}`, v]);
        break;
      case "empty":
        out.push(["Note", b.text]);
        break;
    }
  }
  return out;
}

/** The columns of the stats report PDF, the same table shape every admin data export prints. */
export const REPORT_COLUMNS = ["Section", "Widget", "View", "What", "Value"];

/**
 * The stats report as table rows for the shared export PDF (tablePdf.ts):
 * one row per figure, the section and widget written once where they start
 * so the printed table reads in groups rather than as a wall of repeats.
 */
export function statsReportRows(sections: { label: string; widgets: BentoWidgetData[] }[]): string[][] {
  const rows: string[][] = [];
  for (const s of sections) {
    let firstOfSection = true;
    for (const w of s.widgets) {
      let firstOfWidget = true;
      for (const pane of w.panes) {
        let firstOfPane = true;
        for (const [what, value] of blockLines(pane.blocks, { summariseBars: true })) {
          rows.push([firstOfSection ? s.label : "", firstOfWidget ? w.title : "", firstOfPane ? pane.label : "", what, value]);
          firstOfSection = false;
          firstOfWidget = false;
          firstOfPane = false;
        }
      }
    }
  }
  return rows;
}

function csvCell(value: string): string {
  // A leading = + - @ would be read as a formula by a spreadsheet: quote it
  // behind an apostrophe so a figure can never run as one.
  const safe = /^[=+\-@\t\r]/.test(value) && !/^-?[\d₹]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** One CSV for a list of widgets: widget, view, what, value. */
export function widgetsCsv(widgets: BentoWidgetData[], scope: string): string {
  const lines: string[] = [["Widget", "View", "What", "Value"].map(csvCell).join(",")];
  lines.push([csvCell("Report"), csvCell(""), csvCell("Scope"), csvCell(scope)].join(","));
  for (const w of widgets) {
    for (const pane of w.panes) {
      for (const [what, value] of blockLines(pane.blocks)) {
        lines.push([w.title, pane.label, what, value].map(csvCell).join(","));
      }
    }
  }
  return `${lines.join("\r\n")}\r\n`;
}

// ---------------------------------------------------------------- zip

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * A plain (stored, uncompressed) zip of a few small text files -- "CSV, one
 * file per section" as a single download. Names are ASCII; dates are left
 * at the zip epoch, since a report's own first line says when it was made.
 */
export function zipFiles(files: { name: string; text: string }[]): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    // A UTF-8 byte-order mark so a spreadsheet reads ₹ and • correctly.
    const body = enc.encode(`﻿${f.text}`);
    const crc = crc32(body);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, body.length, true);
    lv.setUint32(22, body.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    const cen = new Uint8Array(46 + name.length);
    const cv = new DataView(cen.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, body.length, true);
    cv.setUint32(24, body.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    cen.set(name, 46);
    parts.push(local, body);
    central.push(cen);
    offset += local.length + body.length;
  }
  const centralSize = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
