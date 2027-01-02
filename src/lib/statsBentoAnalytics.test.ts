import { describe, expect, it } from "vitest";
import * as an from "./statsBentoAnalytics";
import { BENTO_KPI_WIDGETS, BENTO_SECTION_WIDGETS, parseBentoFilters, type BentoWidgetId } from "./statsBento";
import { BENTO_UNREADABLE, widgetsCsv, type BentoBlock, type BentoWidgetData } from "./statsBentoBlocks";
import type { BentoCtx } from "./statsBentoCommon";
import type { BentoInputs } from "./statsBentoInputs";
import { GA_CUSTOM_NOTE, GA_NOTE } from "./statsBentoLive";

const DAY = 86_400_000;
// 10 Dec 2026, 14:46 IST.
const NOW = Date.parse("2026-12-10T09:16:00Z");
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();

const appt = (id: string, more: Record<string, unknown> = {}) => ({
  id, patient_id: "p1", slot_time: ago(1), created_at: ago(1), status: "confirmed", payment_status: "paid", visit_mode: "online", pricing_country: null,
  discount_paise: 0, category_id: "c1", cash_collected_amount_paise: null, cash_collected_at: null, completed_at: null, no_show: false, promo_code_id: null, ...more,
});
const paid = (appointment: string | null, days: number, paise: number, more: Record<string, unknown> = {}) => ({
  purpose: "consultation", status: "captured", amount_paise: paise, captured_amount_paise: paise, refunded_paise: 0, target_appointment_id: appointment,
  target_package_purchase_id: null, target_home_visit_purchase_id: null, patient_id: "p1", created_at: ago(days), captured_at: ago(days), ...more,
});

function ctx(more: Record<string, unknown> = {}, query: Record<string, string> = { range: "7d" }): BentoCtx {
  const base: Record<string, unknown> = { nowMs: NOW, ga: { state: "not-set-up" }, categories: [{ id: "c1", title: "Knee pain" }, { id: "c2", title: "Back pain" }], ...more };
  const inputs = new Proxy(base, { get: (t, k: string) => (k in t ? t[k] : []) }) as unknown as BentoInputs;
  return { inputs, f: parseBentoFilters((k) => query[k], NOW), nowMs: NOW };
}
const blocks = (w: BentoWidgetData) => w.panes[0].blocks;
function block<K extends BentoBlock["k"]>(w: BentoWidgetData, k: K, nth = 0) {
  return blocks(w).filter((b) => b.k === k)[nth] as Extract<BentoBlock, { k: K }>;
}
const total = (values: (number | null)[]) => values.reduce<number>((s, v) => s + (v ?? 0), 0);

// This week: ₹800 online after ₹100 off with a code, ₹1,300 cash at a home
// visit, a ₹4,000 programme, and ₹300 back. The week before: ₹500 online.
const CLINIC = {
  appointments: [
    appt("a1", { discount_paise: 10_000, promo_code_id: "k1", status: "completed", completed_at: ago(1) }),
    appt("a2", { patient_id: "p2", visit_mode: "home_visit", category_id: "c2", cash_collected_amount_paise: 130_000, cash_collected_at: ago(3), status: "completed", completed_at: ago(3), no_show: true }),
    appt("a3", { patient_id: "p1" }),
  ],
  payments: [
    paid("a1", 2, 80_000),
    paid(null, 4, 400_000, { purpose: "session_package", target_package_purchase_id: "g1", patient_id: "p3" }),
    paid("a3", 9, 50_000),
    paid("a3", 1, 90_000, { status: "failed", captured_amount_paise: null, captured_at: null }),
  ],
  packages: [{ id: "g1", patient_id: "p3", category_id: "c1", pricing_country: null }],
  razorpayRefunds: [
    { amount_paise: 30_000, status: "processed", appointment_id: "a1", patient_id: "p1", first_seen_at: ago(1), processed_at: ago(1) },
    { amount_paise: 99_000, status: "failed", appointment_id: "a1", patient_id: "p1", first_seen_at: ago(1), processed_at: null },
  ],
  promos: [{ id: "k1", code: "KNEE100", kind: "amount_off", value: 10_000, active: true }],
};

describe("sales", () => {
  it("add up: gross, less discounts, less refunds, is the total", () => {
    const rows = block(an.anBreakdown(ctx(CLINIC)), "rows").items;
    expect(rows.map((r) => [r.label, r.value])).toEqual([
      ["Sales before discounts", "₹6,200"],
      ["Discounts", "-₹100"],
      ["Refunds", "-₹300"],
      ["Total sales", "₹5,800"],
    ]);
    expect(rows[3].total).toBe(true);
    expect(block(an.anBreakdown(ctx(CLINIC)), "rows", 1).items.map((r) => r.value)).toEqual(["₹4,800", "₹1,300"]);
  });

  it("draw the same total, against the stretch before", () => {
    const w = an.anSales(ctx(CLINIC));
    const line = block(w, "line");
    expect(block(w, "big").value).toBe("₹5,800");
    expect(total(line.now.values)).toBe(580_000);
    expect(total(line.before!.values)).toBe(50_000);
    expect(line.now.values).toHaveLength(line.before!.values.length);
    expect(block(w, "big").delta?.text).toBe("▲ 12×");
  });

  it("a day of refunds goes below zero, never hidden", () => {
    const w = an.anSales(ctx({ ...CLINIC, payments: [], appointments: [appt("a1")] }));
    expect(block(w, "big").value).toBe("-₹300");
    expect(Math.min(...block(w, "line").now.values.map((v) => v ?? 0))).toBe(-30_000);
  });

  it("a session paid in two goes was discounted once", () => {
    const c = ctx({ ...CLINIC, payments: [paid("a1", 2, 50_000), paid("a1", 1, 30_000)], razorpayRefunds: [] });
    expect(block(an.anBreakdown(c), "rows").items[1].value).toBe("-₹100");
  });

  it("count orders and their average, cash included", () => {
    expect(block(an.anOrders(ctx(CLINIC)), "big").value).toBe("3");
    // ₹6,100 received over 3 orders.
    expect(block(an.anAverage(ctx(CLINIC)), "big").value).toBe("₹2,033");
    expect(block(an.anAverage(ctx()), "big").value).toBe("-");
  });

  it("split by type and condition, a programme under its own condition, the colours fixed", () => {
    const type = block(an.anByType(ctx(CLINIC)), "donut").items;
    expect(type.map((x) => [x.label, x.amount])).toEqual([["Online sessions", "₹800"], ["Home visits", "₹1,300"], ["Programmes", "₹4,000"]]);
    const home = block(an.anByType(ctx(CLINIC, { range: "7d", mode: "home" })), "donut").items;
    expect(home[0].tone).toBe(type[1].tone);
    expect(block(an.anByCondition(ctx(CLINIC)), "meters").items.map((m) => [m.label, m.value])).toEqual([["Knee pain", "₹4,800"], ["Back pain", "₹1,300"]]);
  });

  it("name the promo code and what it took off", () => {
    expect(block(an.anPromo(ctx(CLINIC)), "list").items).toEqual([{ title: "KNEE100", sub: "1 payment · ₹100 off", right: "₹800" }]);
    expect(JSON.stringify(blocks(an.anPromo(ctx())))).toContain("No payment used a promo code");
  });
});

describe("patients and sessions", () => {
  it("returning means a second payment, not a first", () => {
    // p1 paid last week and again this week; p2 and p3 are new.
    expect(JSON.stringify(blocks(an.anReturning(ctx(CLINIC))))).toContain("33%");
  });

  it("a rate with nothing before it claims no change", () => {
    // Everything here was this week, so there is no rate to compare with.
    const c = ctx({ ...CLINIC, payments: [paid("a1", 2, 80_000), paid("a3", 1, 90_050)] });
    for (const w of [an.anAverage(c), an.anConversion(c)]) expect(block(w, "big").delta, w.id).toBeUndefined();
    expect(block(an.anGross(c), "big").delta).toBeDefined();
    // The headline is to the rupee: ₹900.50 + ₹1,300 + ₹800 + the ₹100 taken off.
    expect(block(an.anGross(c), "big").value).toBe("₹3,101");
  });

  it("a no-show is not a session completed", () => {
    expect(block(an.anCompleted(ctx(CLINIC)), "big").value).toBe("1");
  });

  it("cohorts: who paid again in a later month, and nothing for a month still to come", () => {
    const c = ctx({ payments: [paid(null, 65, 100), paid(null, 65, 100, { patient_id: "p2" }), paid(null, 2, 100)] });
    const rows = block(an.anCohorts(c), "heat").rows;
    expect(rows.map((r) => r.label)).toEqual(["Jul 2026", "Aug 2026", "Sept 2026", "Oct 2026", "Nov 2026", "Dec 2026"]);
    expect(rows[3].cells.map((x) => x.text)).toEqual(["2", "0%", "50%", "", "", ""]);
    // Dec's only payer is not new.
    expect(rows[5].cells[0].text).toBe("0");
  });
});

describe("visits and conversion", () => {
  const own = (id: string | null, days: number, more: Record<string, unknown> = {}) => ({ visitor_id: id, user_id: null, started_at: ago(days), last_at: ago(days), steps: [{ t: NOW - days * DAY, k: "page", p: "/" }], country: "IN", city: "Pune", device: "Android phone", source: "direct", ...more });
  const visit = (id: string, days: number, more: Record<string, unknown> = {}) => ({ visitor_id: id, created_at: ago(days), country: "IN", page_path: "/", analytics: true, action: "accept", ...more });
  const ga = (daily: unknown[]) => ({ ga: { state: "ok", data: { byRange: {}, daily, now: null, asOfMs: NOW } } });
  const DAILY = [
    { date: "2026-12-10", device: "mobile", sessions: 30 },
    { date: "2026-12-10", device: "desktop", sessions: 10 },
    { date: "2026-12-09", device: "smart tv", sessions: 5 },
    { date: "2026-12-01", device: "mobile", sessions: 9 },
  ];

  it("with Google Analytics, count its visits; one day shows the week it ends", () => {
    const week = an.anVisits(ctx(ga(DAILY)));
    expect(block(week, "big").value).toBe("45");
    expect(total(block(week, "line").before!.values)).toBe(9);
    const today = an.anVisits(ctx(ga(DAILY), { range: "today" }));
    expect(block(today, "big").value).toBe("40");
    expect(block(today, "line").now.points).toHaveLength(7);
    expect(block(an.anDevices(ctx(ga(DAILY))), "donut").items.map((x) => [x.label, x.amount])).toEqual([["Phone", "30 · 67%"], ["Computer", "10 · 22%"], ["TV", "5 · 11%"]]);
  });

  it("count the site's own visits from the day the record began, refused ones too", () => {
    const c = ctx({ ...ga(DAILY), visits: [own("v1", 1), own("v1", 0.1), own(null, 0.1)] });
    // 10 Dec is the site's own two; 9 Dec, the day it began, is Google's larger five.
    expect(block(an.anVisits(c), "big").value).toBe("7");
    expect(block(an.anVisits(c), "note").text).toContain("Counted by the site since 9 Dec 2026");
    expect(JSON.stringify(blocks(an.anDevices(c)))).toContain("1 more visit by people who said no");
  });

  it("without either, say the record is still empty, and never a zero for devices", () => {
    expect(block(an.anVisits(ctx()), "note").text).toContain("The site has counted no visit yet");
    expect(block(an.anDevices(ctx()), "empty").text).toBe(GA_NOTE);
  });

  it("a window of hours cannot come from daily figures", () => {
    const c = ctx({ ...ga(DAILY), visits: [own("v1", 0.01)] }, { range: "1h" });
    expect(block(an.anVisits(c), "big").value).toBe("1");
    expect(block(an.anDevices(ctx(ga(DAILY), { range: "1h" })), "empty").text).toBe(GA_CUSTOM_NOTE);
  });

  it("claim no change against days nobody counted", () => {
    const c = ctx({ visits: [own("v1", 1), own("v2", 6)] });
    expect(block(an.anVisits(c), "big").delta).toBeUndefined();
    expect(block(an.anVisits(c), "line").before).toBeUndefined();
    const all = an.anVisits(ctx({ visits: [own("v1", 1)] }, { range: "all" }));
    expect(JSON.stringify(blocks(all))).toContain("The last 90 days");
  });

  it("share followed visits by place, source and device, under the words of the report", () => {
    const c = ctx({ visits: [own("v1", 1), own("v2", 2, { city: "Dubai", country: "AE", source: "whatsapp", device: "Mac" }), own("v3", 2)] });
    const words = (w: BentoWidgetData) => JSON.stringify(blocks(w));
    expect(words(an.locations(c))).toContain("Dubai, United Arab Emirates");
    expect(words(an.anPlaces(c))).toContain("India");
    expect(words(an.sources(c))).toContain("WhatsApp");
    expect(words(an.anDevices(c))).toContain("Phone");
  });

  it("never names a page behind a sign-in as a first page", () => {
    const c = ctx({ cookies: [visit("v1", 1, { page_path: "/admin/login" }), visit("v2", 1)] });
    const text = JSON.stringify(blocks(an.anLanding(c)));
    expect(text).not.toMatch(/admin/i);
    expect(block(an.anLanding(c), "meters").items.map((m) => m.label).sort()).toEqual(["Home", "Other"]);
  });

  it("conversion is checkouts paid over checkouts opened; a day with none is a gap", () => {
    const w = an.anConversion(ctx(CLINIC));
    expect(block(w, "big")).toMatchObject({ value: "67%", label: "2 of 3" });
    expect(block(w, "line").now.values.filter((v) => v === null)).toHaveLength(4);
  });
});

describe("the section", () => {
  const ids = BENTO_SECTION_WIDGETS.analytics;
  const build = (id: BentoWidgetId, c: BentoCtx) => (an as unknown as Record<string, (c: BentoCtx) => BentoWidgetData>)[id](c);

  it("opens on the four headline figures, each once", () => {
    expect(ids.slice(0, 4)).toEqual(BENTO_KPI_WIDGETS);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("draws for a clinic with nothing yet, on every range", () => {
    for (const range of ["15m", "today", "yesterday", "7d", "30d", "90d", "all"]) {
      for (const id of ids) expect(JSON.stringify(build(id, ctx({}, { range })).panes), `${id} ${range}`).not.toContain(BENTO_UNREADABLE);
    }
  });

  it("says a figure could not be read, never a zero", () => {
    for (const id of ids) {
      const c = ctx({ payments: null, appointments: null, cookies: null, visits: null, ga: { state: "unreadable" } });
      expect(JSON.stringify(build(id, c).panes), id).toContain(BENTO_UNREADABLE);
    }
  });

  it("puts every point of a chart in the CSV", () => {
    expect(widgetsCsv([an.anSales(ctx(CLINIC))], "t")).toContain("Total sales, 4 Dec – 10 Dec");
  });
});
