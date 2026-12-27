import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { BAppt, BPayment } from "./statsBentoInputs";
import { gaWidgetRequest, HOURS, parseGaWidget, WIDGET_RANGE, widgetFigures, widgetSheetConfig, widgetSheetRows, type WidgetRows } from "./statsWidget";

// Sunday 27 December 2026, 6:04 PM in the clinic.
const NOW = Date.parse("2026-12-27T18:04:00+05:30");
const at = (day: number, time: string) => new Date(`2026-12-${day}T${time}:00+05:30`).toISOString();

const paid = (created: string, paise: number, over: Partial<BPayment> = {}): BPayment => ({
  purpose: "appointment", status: "captured", amount_paise: paise, captured_amount_paise: paise, refunded_paise: 0,
  target_appointment_id: null, target_package_purchase_id: null, target_home_visit_purchase_id: null,
  patient_id: "p1", created_at: created, captured_at: created, ...over,
});
const failed = (created: string) => paid(created, 129900, { status: "failed", captured_at: null, captured_amount_paise: null });
const cash = (time: string, paise: number) => ({ id: time, patient_id: "p2", visit_mode: "home_visit", cash_collected_at: time, cash_collected_amount_paise: paise }) as unknown as BAppt;
const session = (time: string, status: string, over = {}) => ({ slot_time: time, status, payment_status: "paid", payment_terms: null, ...over });

const ROWS: WidgetRows = {
  payments: [
    paid(at(27, "09:10"), 129900), paid(at(27, "11:20"), 129900), failed(at(27, "12:00")), failed(at(27, "12:30")),
    paid(at(26, "10:00"), 139900), paid(at(26, "17:59"), 139900), paid(at(26, "20:00"), 100000),
  ],
  appointments: [cash(at(27, "14:30"), 150000)],
  razorpayRefunds: [{ amount_paise: 29900, status: "processed", appointment_id: null, patient_id: "p1", first_seen_at: at(27, "15:00"), processed_at: at(27, "15:00"), failed_at: null, gateway_created_at: null }],
  sessions: [
    session(at(27, "10:00"), "completed"), session(at(27, "18:30"), "confirmed"), session(at(27, "19:30"), "confirmed", { payment_status: "unpaid", payment_terms: "pay_later" }),
    session(at(27, "17:00"), "cancelled"), session(at(27, "18:15"), "pending", { payment_status: "unpaid" }),
  ],
};

describe("today's figures", () => {
  const f = widgetFigures(ROWS, null, NOW);

  it("total sales are money in less refunds, online and cash, from midnight in India", () => {
    expect(f.sales).toMatchObject({ now: 129900 * 2 + 150000 - 29900, before: 139900 * 2, yesterday: 139900 * 2 + 100000 });
    expect(f.day).toBe("2026-12-27");
  });

  it("yesterday stops at the same minute, so a morning is never set against a whole day", () => {
    expect(f.bookings).toMatchObject({ now: 3, before: 2 });
  });

  it("the chart runs up through the day, and hours not reached are unknown rather than flat", () => {
    expect(f.sales!.hours[8]).toBe(0);
    expect(f.sales!.hours[9]).toBe(129900);
    expect(f.sales!.hours[18]).toBe(f.sales!.now);
    expect(f.sales!.hours.slice(19)).toEqual([null, null, null, null, null]);
    expect(f.sales!.yesterdayHours).toHaveLength(HOURS);
    expect(f.sales!.yesterdayHours[23]).toBe(f.sales!.yesterday);
  });

  it("the average is a whole number of paise, and nobody having paid is not an average of zero", () => {
    expect(f.average).toMatchObject({ now: 136600, before: 139900 });
    expect(f.average!.hours[0]).toBeNull();
    expect(widgetFigures({ ...ROWS, payments: [], appointments: [] }, null, NOW).average!.now).toBeNull();
  });

  it("checkouts are those opened today, as Analytics counts them", () => {
    expect(f.checkouts).toMatchObject({ opened: 4, paid: 2, openedBefore: 2, paidBefore: 2 });
    expect(f.checkouts!.hours[12]).toBe(50);
  });

  it("sessions leave out cancelled and unpaid ones, and the next is the first still to start", () => {
    expect(f.sessions).toEqual({ done: 1, total: 3, nextMs: Date.parse(at(27, "18:30")) });
  });

  it("a source that could not be read is unknown, and the rest still count", () => {
    const g = widgetFigures({ ...ROWS, razorpayRefunds: null, sessions: null }, null, NOW);
    expect([g.sales, g.bookings, g.average, g.sessions, g.visits]).toEqual([null, null, null, null, null]);
    expect(g.checkouts).not.toBeNull();
  });

  it("just after midnight everything starts again", () => {
    const g = widgetFigures(ROWS, null, Date.parse("2026-12-28T00:02:00+05:30"));
    expect(g).toMatchObject({ day: "2026-12-28", sales: { now: 0 }, bookings: { now: 0 }, checkouts: { opened: 0 } });
  });
});

describe("Google's visits", () => {
  const row = (dims: string[], values: number[]) => ({ dimensionValues: dims.map((value) => ({ value })), metricValues: values.map((v) => ({ value: String(v) })) });
  const batch = (today: ReturnType<typeof row>[]) => ({
    reports: [
      { rows: [row(["20261226"], [80, 60]), ...(today.length ? [row(["20261227"], [40, 30])] : [])] },
      { rows: [row(["20261226", "09"], [50, 40]), row(["20261226", "13"], [50, 40]), ...today] },
    ],
  });

  it("asks for two days, by day and by hour", () => {
    const [byDay, byHour] = gaWidgetRequest(NOW).requests;
    expect(byDay.dateRanges).toEqual([{ startDate: "2026-12-26", endDate: "2026-12-27" }]);
    expect(byHour.dimensions).toEqual([{ name: "date" }, { name: "hour" }]);
  });

  it("compares only as far as Google has reported today, so its delay never reads as a fall", () => {
    const { visits, visitors } = parseGaWidget(batch([row(["20261227", "09"], [25, 20]), row(["20261227", "11"], [20, 15])]), NOW);
    expect(visits).toMatchObject({ now: 40, before: 40 });
    expect(visitors).toMatchObject({ now: 30, before: 30 });
    expect(visits.hours.slice(9, 13)).toEqual([25, 0, 20, null]);
  });

  it("nothing reported yet today is no visits and no comparison", () => {
    expect(parseGaWidget(batch([]), NOW).visits).toMatchObject({ now: 0, before: null });
  });

  it("an answer of another shape is refused, never read as zero", () => {
    expect(() => parseGaWidget({ reports: [{}] }, NOW)).toThrow();
    expect(() => parseGaWidget(null, NOW)).toThrow();
  });
});

describe("the sheet", () => {
  const rows = widgetSheetRows(widgetFigures(ROWS, null, NOW));

  it("fills its range exactly, so nothing of an earlier write is left behind", () => {
    expect(WIDGET_RANGE).toBe("Today!A1:AA15");
    expect(rows).toHaveLength(15);
    for (const r of rows) expect(r).toHaveLength(27);
  });

  it("an unknown figure is an empty cell, not a zero", () => {
    const visits = rows.find((r) => r[0] === "Visits")!;
    expect(visits.slice(1).every((c) => c === "")).toBe(true);
  });

  it("holds totals and times only: no id, and nobody's details", () => {
    const text = JSON.stringify(rows);
    expect(text).not.toMatch(/p1|p2|patient/);
    for (const c of rows.slice(1, 14).flatMap((r) => r.slice(1))) expect(typeof c === "number" || c === "" || /^2026-12-\d\d(T[\d:.]+Z)?$/.test(c as string)).toBe(true);
    // Nor are anybody's details asked for: every column list in the reader.
    const server = readFileSync("src/lib/statsWidgetServer.ts", "utf8");
    const columns = [...server.matchAll(/(?:const (?:PAYMENT|CASH) = |\.select\()"([^"]+)"/g)].map((m) => m[1]);
    expect(columns).toHaveLength(4);
    expect(columns.join()).not.toMatch(/name|email|phone|concern|session_code|address|city|\*/);
  });
});

describe("settings", () => {
  const env = { STATS_WIDGET_SHEET_ID: "1zt0EjxU132D7f0TXcEP4V67", STATS_WIDGET_ACCOUNT_EMAIL: "r@p.iam.gserviceaccount.com", STATS_WIDGET_ACCOUNT_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\\nx\\n-----END PRIVATE KEY-----" };
  it("is off until all three are set", () => {
    expect(widgetSheetConfig(env)?.key).toContain("\nx\n");
    for (const k of Object.keys(env)) expect(widgetSheetConfig({ ...env, [k]: "" })).toBeNull();
    expect(widgetSheetConfig({ ...env, STATS_WIDGET_SHEET_ID: "../secrets" })).toBeNull();
  });
  it("never borrows the Analytics account", () => {
    expect(widgetSheetConfig({ STATS_WIDGET_SHEET_ID: env.STATS_WIDGET_SHEET_ID, GA4_SERVICE_ACCOUNT_EMAIL: "a@b", GA4_SERVICE_ACCOUNT_PRIVATE_KEY: env.STATS_WIDGET_ACCOUNT_PRIVATE_KEY })).toBeNull();
  });
});

it("the database's timer calls the route every five minutes", () => {
  const sql = readFileSync("supabase/schema.sql", "utf8");
  expect(sql).toMatch(/cron\.schedule\('stats-widget', '\*\/5 \* \* \* \*', 'select public\.call_stats_widget\(\)'\)/);
  expect(sql).toContain("/api/cron/stats-widget");
});
