import { describe, expect, it } from "vitest";
import { buildLiveView, type LiveRows } from "./statsLive";
import { gaLiveRequests, parseGaLive, type GaLiveInput } from "./googleAnalyticsReport";

const MIN = 60_000;
// 10 Dec 2026, 14:46 IST; the clinic's day began at 18:30 UTC the evening before.
const NOW = Date.parse("2026-12-10T09:16:00Z");
const ago = (minutes: number) => new Date(NOW - minutes * MIN).toISOString();
const YESTERDAY = 60 * 24;

const appt = (id: string, more: Record<string, unknown> = {}) => ({
  id, patient_id: "p1", created_at: ago(YESTERDAY), visit_mode: "online", pricing_country: null, discount_paise: 0, category_id: "c1",
  cash_collected_amount_paise: null, cash_collected_at: null, visit_city: null, promo_code_id: null, ...more,
});
const paid = (appointment: string | null, minutes: number, paise: number, patient: string, more: Record<string, unknown> = {}) => ({
  purpose: "consultation", status: "captured", amount_paise: paise, captured_amount_paise: paise, refunded_paise: 0, target_appointment_id: appointment,
  target_package_purchase_id: null, target_home_visit_purchase_id: null, patient_id: patient, created_at: ago(minutes + 1), captured_at: ago(minutes), ...more,
});
const cookie = (visitor: string, minutes: number, country: string | null = "IN") => ({ visitor_id: visitor, country, created_at: ago(minutes) });
const seen = (actor: string | null, minutes: number, role = "patient") => ({ actor_id: actor, actor_role: role, created_at: ago(minutes) });
const live = (now: number, places: [string, string, number][] = [], steps: { pickedTime: number; openedCheckout: number } | null = null): GaLiveInput => ({
  state: "ok",
  data: { now, places: places.map(([city, country, users]) => ({ city, country, users })), steps },
});
const day = (sessions: number, cities: [string, string, number][] = [], date = "2026-12-10") =>
  ({ state: "ok", data: { daily: [{ date, sessions, users: sessions, devices: [] }], byRange: { today: { cities: cities.map(([city, country, users]) => ({ city, country, users })) } } } }) as unknown as LiveRows["ga"];

const rows = (more: Partial<Record<keyof LiveRows, unknown>> = {}) =>
  ({ payments: [], appointments: [], packages: [], categories: [{ id: "c1", title: "Knee pain" }], razorpayRefunds: [], cookies: [], activity: [], gaLive: { state: "not-set-up" }, ga: { state: "not-set-up" }, ...more }) as unknown as LiveRows;
const view = (more: Partial<Record<keyof LiveRows, unknown>> = {}, now = NOW) => buildLiveView(rows(more), now);

describe("visitors right now", () => {
  it("counts each person the site saw in the last five minutes, once", () => {
    const v = view({ cookies: [cookie("a", 1), cookie("a", 2), cookie("b", 4), cookie("c", 6)], activity: [seen("p1", 1), seen("p1", 3), seen(null, 1), seen("job", 1, "system"), seen("p2", 9)] });
    expect(v.visitorsNow).toBe(3);
  });
  it("takes the larger of Google's count and the site's, never the sum", () => {
    expect(view({ cookies: [cookie("a", 1), cookie("b", 1)], gaLive: live(7) }).visitorsNow).toBe(7);
    expect(view({ cookies: [cookie("a", 1), cookie("b", 1)], gaLive: live(1) }).visitorsNow).toBe(2);
  });
  it("is unknown when either source failed: the other alone would be a smaller figure passed off as the whole", () => {
    expect(view({ cookies: null, gaLive: live(4) }).visitorsNow).toBeNull();
    expect(view({ cookies: [cookie("a", 1)], gaLive: { state: "unreadable" } }).visitorsNow).toBeNull();
    // Google never connected is not a failure: the site's own count is all there is.
    expect(view({ cookies: [cookie("a", 1)] }).visitorsNow).toBe(1);
  });
});

describe("today", () => {
  const CLINIC = {
    appointments: [
      appt("a1", { discount_paise: 10_000 }),
      appt("a2", { patient_id: "p2", visit_mode: "home_visit", visit_city: "Pune", cash_collected_amount_paise: 130_000, cash_collected_at: ago(200) }),
      appt("a3", { patient_id: "p3", pricing_country: "AE" }),
    ],
    payments: [
      paid("a1", 100, 80_000, "p1"),
      paid("a3", 90, 200_000, "p3"),
      paid(null, 80, 400_000, "p1", { purpose: "session_package", target_package_purchase_id: "g1" }),
      // Before today: not in the totals, but it makes p3 a returning customer.
      paid(null, YESTERDAY * 3, 50_000, "p3"),
    ],
    packages: [{ id: "g1", category_id: "c1", pricing_country: null }],
    razorpayRefunds: [{ amount_paise: 30_000, status: "processed", processed_at: ago(30), first_seen_at: ago(40) }],
  };
  it("adds up money that arrived since midnight in the clinic's zone, less refunds", () => {
    const v = view(CLINIC);
    expect(v.totalSales).toBe("₹7,800");
    expect(v.orders).toBe(4);
    // 00:10 IST: yesterday evening's payment is not today's.
    const midnight = Date.parse("2026-12-09T18:40:00Z");
    expect(view({ payments: [{ ...paid(null, 0, 90_000, "p1"), captured_at: "2026-12-09T18:20:00Z" }] }, midnight).orders).toBe(0);
  });
  it("counts each customer once; a second payment ever makes them returning, as in Analytics", () => {
    expect(view(CLINIC).customers).toEqual({ fresh: 1, returning: 2 });
  });
  it("names what sold by condition and kind, largest first, and never a person", () => {
    const v = view(CLINIC);
    expect(v.products?.map((p) => [p.label, p.value])).toEqual([["Knee pain programme", "₹4,000"], ["Knee pain", "₹2,800"], ["Knee pain home visit", "₹1,300"]]);
    expect(v.products?.[0].pct).toBe(100);
    expect(JSON.stringify(v)).not.toMatch(/"p[123]"|"a[123]"|"g1"/);
  });
  it("puts an order where the visit was, else in the middle of the country it was priced in", () => {
    expect(view(CLINIC).orderDots.map((d) => [d.label, d.n])).toEqual([["India", 2], ["Pune, India", 1], ["United Arab Emirates", 1]]);
  });
  it("leaves a figure out, rather than showing a smaller one, when a source failed", () => {
    for (const missing of ["payments", "appointments", "razorpayRefunds", "packages", "categories"]) {
      const v = view({ ...CLINIC, [missing]: null });
      expect([v.totalSales, v.orders, v.customers, v.products], missing).toEqual([null, null, null, null]);
    }
  });
  it("counts today's visits from Google's day report, never below what the site saw", () => {
    expect(view({ ga: day(12), cookies: [cookie("a", 300)] }).sessions).toBe(12);
    expect(view({ ga: day(0), cookies: [cookie("a", 300), cookie("b", 200)] }).sessions).toBe(2);
    // Yesterday's row is not today's.
    expect(view({ ga: day(50, [], "2026-12-09"), cookies: [] }).sessions).toBe(0);
    expect(view({ ga: { state: "unreadable" }, cookies: [cookie("a", 300)] }).sessions).toBeNull();
  });
});

describe("customer behaviour", () => {
  it("nests: whoever paid was checking out, and whoever was checking out had a cart", () => {
    const v = view({
      appointments: [appt("a1", { patient_id: "p1", created_at: ago(8) }), appt("a4", { patient_id: "p4", created_at: ago(2) })],
      payments: [paid("a1", 3, 80_000, "p1"), paid(null, 5, 1, "p2", { status: "created", captured_at: null, captured_amount_paise: null }), paid(null, 20, 1, "p9")],
    });
    expect(v.behaviour).toEqual({ carts: 3, checkingOut: 2, purchased: 1 });
  });
  it("never shows a step larger than the one before it, whatever Google counted", () => {
    expect(view({ gaLive: live(5, [], { pickedTime: 2, openedCheckout: 4 }) }).behaviour).toEqual({ carts: 4, checkingOut: 4, purchased: 0 });
  });
  it("is unknown when bookings or Google's steps could not be read", () => {
    expect(view({ appointments: null }).behaviour).toBeNull();
    expect(view({ gaLive: { state: "unreadable" } }).behaviour).toBeNull();
    expect(view({ gaLive: live(5) }).behaviour).toBeNull();
  });
});

describe("places", () => {
  it("lists today's towns from Google, largest first, five at most", () => {
    const v = view({ ga: day(9, [["Bengaluru", "India", 6], ["Dubai", "United Arab Emirates", 9], ["", "India", 2], ["Pune", "India", 1], ["Mumbai", "India", 1], ["Kochi", "India", 1]]) });
    expect(v.locations?.map((l) => [l.label, l.value])).toEqual([["Dubai, United Arab Emirates", "9"], ["Bengaluru, India", "6"], ["India", "2"], ["Kochi, India", "1"], ["Mumbai, India", "1"]]);
  });
  it("falls back to the countries the cookie pop-up saw", () => {
    expect(view({ cookies: [cookie("a", 100), cookie("a", 90), cookie("b", 80, "AE"), cookie("c", 70, null)] }).locations?.map((l) => [l.label, l.value])).toEqual([["India", "1"], ["Somewhere else", "1"], ["United Arab Emirates", "1"]]);
    expect(view({ cookies: null }).locations).toBeNull();
    expect(view({ ga: { state: "unreadable" }, cookies: [cookie("a", 100)] }).locations).toBeNull();
  });
  it("keeps a visitor's dot for half an hour", () => {
    expect(view({ cookies: [cookie("a", 29), cookie("b", 31, "AE")] }).visitorDots.map((d) => d.label)).toEqual(["India"]);
    expect(view({ gaLive: live(1, [["Bengaluru", "India", 3]]), cookies: [cookie("a", 1)] }).visitorDots).toEqual([{ lat: 12.97, lon: 77.59, n: 3, label: "Bengaluru, India" }]);
  });
});

describe("Google's live answer", () => {
  const people = {
    dimensionHeaders: [{ name: "city" }, { name: "country" }, { name: "dateRange" }],
    metricHeaders: [{ name: "activeUsers" }],
    rows: [["Pune", "India", "now", "2"], ["Pune", "India", "recent", "5"], ["(not set)", "India", "recent", "1"], ["Dubai", "United Arab Emirates", "now", "1"]].map(([a, b, c, n]) => ({ dimensionValues: [{ value: a }, { value: b }, { value: c }], metricValues: [{ value: n }] })),
  };
  it("asks for no more than the thirty minutes a standard property keeps", () => {
    for (const r of [...gaLiveRequests().people.minuteRanges, ...gaLiveRequests().steps.minuteRanges]) expect(r.startMinutesAgo).toBeLessThanOrEqual(29);
  });
  it("splits the two windows and keeps a visitor with no town", () => {
    const d = parseGaLive(people, null);
    expect(d.now).toBe(3);
    expect(d.places).toEqual([{ city: "Pune", country: "India", users: 5 }, { city: "", country: "India", users: 1 }]);
    expect(d.steps).toBeNull();
  });
  it("reads the booking's steps, and refuses an answer that is not one", () => {
    const steps = { dimensionHeaders: [{ name: "eventName" }], rows: [{ dimensionValues: [{ value: "slot_picked" }], metricValues: [{ value: "3" }] }] };
    expect(parseGaLive(people, steps).steps).toEqual({ pickedTime: 3, openedCheckout: 0 });
    expect(() => parseGaLive(null, null)).toThrow();
  });
});
