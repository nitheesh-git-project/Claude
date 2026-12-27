// Today's totals for the owner's phone widget, as pure functions: what is
// counted, and the rows the site writes to a private Google Sheet every five
// minutes (statsWidgetServer.ts). The widget reads that sheet; it never
// reaches this site, because a phone widget has nowhere safe to keep a
// password.
//
// Totals only. No name, email, phone, condition, address or session code is
// read or written: the one thing about a single session is the time the next
// one starts.
//
// Sales are the stats page's own rows (salesOf, totalSales), so the widget and
// /stats cannot disagree about today. Every figure is today from midnight IST;
// "yesterday by this time" is the same stretch a day earlier. A figure that
// could not be read is null, written as an empty cell, never as a zero.

import { istDayStart } from "./statsBento";
import { add, inSpan, salesOf, totalSales } from "./statsBentoAnalytics";
import { DAY_MS, HOUR_MS, isCaptured, isGoingAhead, ms, type BentoCtx } from "./statsBentoCommon";
import type { BAppt, BentoInputs } from "./statsBentoInputs";
import { istDate } from "./googleAnalyticsReport";

export const HOURS = 24;

/** The rows read for the widget: today's and yesterday's, never the whole books. */
export type WidgetRows = Pick<BentoInputs, "payments" | "appointments" | "razorpayRefunds"> & {
  /** Sessions whose slot is today (IST). */
  sessions: Pick<BAppt, "slot_time" | "status" | "payment_status" | "payment_terms">[] | null;
};

/** A figure today and yesterday by this time, with today hour by hour (null: not reached, or nothing to work out). */
export type WidgetLine = { now: number; before: number | null; hours: (number | null)[] };

export type WidgetFigures = {
  asOfMs: number;
  /** YYYY-MM-DD in IST: the day every figure below is for. */
  day: string;
  sales: (WidgetLine & { yesterday: number; yesterdayHours: number[] }) | null;
  bookings: WidgetLine | null;
  /** Null `now` when nobody has paid yet: there is nothing to average. */
  average: { now: number | null; before: number | null; hours: (number | null)[] } | null;
  checkouts: { opened: number; paid: number; openedBefore: number; paidBefore: number; hours: (number | null)[] } | null;
  visits: WidgetLine | null;
  visitors: WidgetLine | null;
  sessions: { done: number; total: number; nextMs: number | null } | null;
};

export type GaWidget = { visits: WidgetLine; visitors: WidgetLine };

// ---------------------------------------------------------------- Google Analytics

/** One `batchRunReports` body: visits and visitors for yesterday and today, by day and by hour. */
export function gaWidgetRequest(nowMs: number) {
  const dateRanges = [{ startDate: istDate(nowMs - DAY_MS), endDate: istDate(nowMs) }];
  const metrics = [{ name: "sessions" }, { name: "activeUsers" }];
  return {
    requests: [
      { dateRanges, metrics, dimensions: [{ name: "date" }] },
      { dateRanges, metrics, dimensions: [{ name: "date" }, { name: "hour" }], limit: 2 * HOURS },
    ],
  };
}

type GaRow = { dimensionValues?: { value?: string }[]; metricValues?: { value?: string }[] };

function gaRows(batch: unknown, i: number): { dims: string[]; values: number[] }[] {
  const reports = (batch as { reports?: { rows?: GaRow[] }[] } | null)?.reports;
  if (!Array.isArray(reports) || reports.length !== 2) throw new Error("unexpected Google Analytics widget answer");
  return (reports[i].rows ?? []).map((r) => ({
    dims: (r.dimensionValues ?? []).map((d) => d.value ?? ""),
    values: (r.metricValues ?? []).map((m) => Number(m.value) || 0),
  }));
}

/**
 * Reads that answer. Google runs behind on today, so "yesterday by this time"
 * stops at the last hour Google has reported for today: comparing its half a
 * morning with the whole of yesterday morning would show a fall that is only
 * a delay. Somebody here at 9 and again at 11 is in both hours, so hours are
 * not added up into a day: yesterday's own day figure is shared out by them.
 */
export function parseGaWidget(batch: unknown, nowMs: number): GaWidget {
  const [today, yesterday] = [istDate(nowMs), istDate(nowMs - DAY_MS)].map((d) => d.replaceAll("-", ""));
  const days = gaRows(batch, 0);
  const hours = gaRows(batch, 1);
  const line = (metric: 0 | 1): WidgetLine => {
    const total = (day: string) => days.find((r) => r.dims[0] === day)?.values[metric] ?? 0;
    const byHour = (day: string) => {
      const out = new Array<number>(HOURS).fill(0);
      for (const r of hours) {
        const h = Number(r.dims[1]);
        if (r.dims[0] === day && Number.isInteger(h) && h >= 0 && h < HOURS) out[h] += r.values[metric];
      }
      return out;
    };
    const [t, y] = [byHour(today), byHour(yesterday)];
    const last = t.findLastIndex((n) => n > 0);
    const whole = add(y, (n) => n);
    return {
      now: total(today),
      before: last < 0 || !whole ? null : Math.round((total(yesterday) * add(y.slice(0, last + 1), (n) => n)) / whole),
      hours: t.map((n, h) => (h <= last ? n : null)),
    };
  };
  return { visits: line(0), visitors: line(1) };
}

// ---------------------------------------------------------------- the figures

export function widgetFigures(r: WidgetRows, ga: GaWidget | null, nowMs: number): WidgetFigures {
  const start = istDayStart(nowMs);
  const today = { fromMs: start, toMs: nowMs + 1 };
  const before = { fromMs: start - DAY_MS, toMs: nowMs - DAY_MS + 1 };
  /** Midnight to the end of each hour of the day that starts at `from`, stopping at now. */
  const running = (value: (b: { fromMs: number; toMs: number }) => number | null, from = start): (number | null)[] =>
    Array.from({ length: HOURS }, (_, h) => (from + h * HOUR_MS > nowMs ? null : value({ fromMs: from, toMs: from + (h + 1) * HOUR_MS })));

  const ctx = { inputs: { nowMs, packages: null, categories: null, ...r } as unknown as BentoInputs, f: { range: "today", mode: "all", country: "all" }, nowMs } as BentoCtx;
  const d = salesOf(ctx);
  const count = (b: { fromMs: number; toMs: number }) => d!.sales.filter(inSpan(b)).length;
  const average = (b: { fromMs: number; toMs: number }) => (count(b) ? Math.round(add(d!.sales.filter(inSpan(b)), (s) => s.paise) / count(b)) : null);

  const orders = r.payments
    ?.map((p) => ({ t: ms(p.created_at), paid: isCaptured(p) }))
    .filter((x): x is { t: number; paid: boolean } => x.t !== null);
  const opened = (b: { fromMs: number; toMs: number }) => orders!.filter(inSpan(b)).length;
  const paid = (b: { fromMs: number; toMs: number }) => orders!.filter((o) => o.paid).filter(inSpan(b)).length;

  const booked = r.sessions?.filter((s) => s.status === "completed" || isGoingAhead(s as BAppt));
  const ahead = (booked ?? []).filter((s) => s.status !== "completed").map((s) => ms(s.slot_time)).filter((t): t is number => t !== null && t > nowMs);

  return {
    asOfMs: nowMs,
    day: istDate(nowMs),
    sales: d && {
      now: totalSales(d, today),
      before: totalSales(d, before),
      hours: running((b) => totalSales(d, b)),
      yesterday: totalSales(d, { fromMs: start - DAY_MS, toMs: start }),
      yesterdayHours: running((b) => totalSales(d, b), start - DAY_MS).map((n) => n ?? 0),
    },
    bookings: d && { now: count(today), before: count(before), hours: running(count) },
    average: d && { now: average(today), before: average(before), hours: running(average) },
    checkouts: orders
      ? {
          opened: opened(today),
          paid: paid(today),
          openedBefore: opened(before),
          paidBefore: paid(before),
          hours: running((b) => (opened(b) ? Math.round((paid(b) / opened(b)) * 100) : null)),
        }
      : null,
    visits: ga?.visits ?? null,
    visitors: ga?.visitors ?? null,
    sessions: booked ? { done: booked.filter((s) => s.status === "completed").length, total: booked.length, nextMs: ahead.length ? Math.min(...ahead) : null } : null,
  };
}

// ---------------------------------------------------------------- the sheet

export type Cell = string | number;

/** Where the rows go. The widget reads the same range, so the two change together. */
export const WIDGET_RANGE = "Today!A1:AA15";

const WIDTH = 3 + HOURS;

/**
 * The sheet, whole, every time: a name, today, yesterday by this time, then
 * today's 24 hours. The widget finds a row by its name, so a name changes only
 * together with the widget. Every cell is written, an unknown one as "", so
 * nothing of an earlier write can stay behind and pass for today's.
 */
export function widgetSheetRows(f: WidgetFigures): Cell[][] {
  const cell = (n: number | string | null | undefined): Cell => n ?? "";
  const row = (name: string, now?: number | string | null, before?: number | null, hours: (number | null)[] = []): Cell[] => {
    const cells = [name, cell(now), cell(before), ...hours.map(cell)];
    return [...cells, ...new Array<Cell>(WIDTH - cells.length).fill("")];
  };
  const line = (name: string, l: { now: number | null; before: number | null; hours: (number | null)[] } | null) => row(name, l?.now, l?.before, l?.hours);
  return [
    ["Figure", "Today", "Yesterday by this time", ...Array.from({ length: HOURS }, (_, h) => `${String(h).padStart(2, "0")}:00`)],
    row("Updated", new Date(f.asOfMs).toISOString()),
    row("Day", f.day),
    line("Total sales (paise)", f.sales),
    row("Total sales yesterday (paise)", f.sales?.yesterday, null, f.sales?.yesterdayHours),
    line("Paid bookings", f.bookings),
    line("Average booking (paise)", f.average),
    row("Checkouts opened", f.checkouts?.opened, f.checkouts?.openedBefore),
    row("Checkouts paid", f.checkouts?.paid, f.checkouts?.paidBefore, f.checkouts?.hours),
    line("Visits", f.visits),
    line("Visitors", f.visitors),
    row("Sessions done", f.sessions?.done),
    row("Sessions today", f.sessions?.total),
    row("Next session", f.sessions?.nextMs ? new Date(f.sessions.nextMs).toISOString() : null),
    row("Written by the MoveRestore site every 5 minutes. Totals only. Please don't edit."),
  ];
}

// ---------------------------------------------------------------- settings

export type WidgetSheetConfig = { sheetId: string; email: string; key: string };

/**
 * The sheet and the service account that may edit it, from the server's
 * environment. Null when any of the three is missing: the feature is off. The
 * account has settings of its own on purpose. Filling in GA4_SERVICE_ACCOUNT_*
 * instead would switch Google Analytics over to it (gaConfig prefers a service
 * account), and Analytics does not know this one.
 */
export function widgetSheetConfig(env: Record<string, string | undefined> = {}): WidgetSheetConfig | null {
  const sheetId = (env.STATS_WIDGET_SHEET_ID ?? "").trim();
  const email = (env.STATS_WIDGET_ACCOUNT_EMAIL ?? "").trim();
  const key = (env.STATS_WIDGET_ACCOUNT_PRIVATE_KEY ?? "").replace(/\\n/g, "\n").trim();
  return /^[\w-]{20,}$/.test(sheetId) && email && key.includes("PRIVATE KEY") ? { sheetId, email, key } : null;
}
