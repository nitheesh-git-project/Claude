import { describe, expect, it } from "vitest";
import {
  BENTO_HOME,
  BENTO_HOME_COMPACT,
  BENTO_NOT_HOME,
  BENTO_SECTION_WIDGETS,
  BENTO_SECTIONS,
  BENTO_WIDGET_IDS,
  bentoPreviousBounds,
  bentoRangeBounds,
  bentoVisibleWidgets,
  bentoWidgetSection,
  countryMatches,
  istDayStart,
  maskName,
  maskTherapist,
  modeMatches,
  parseBentoCountry,
  parseBentoMode,
  parseBentoRange,
  parseBentoSection,
  parsePinnedWidgets,
  parseWidgetFilter,
  widgetFilterParam,
} from "./statsBento";
import { crc32, widgetsCsv, zipFiles, type BentoWidgetData } from "./statsBentoBlocks";
import { buildAllBentoWidgets, bentoBadges } from "./statsBentoWidgets";
import type { BentoInputs } from "./statsBentoInputs";
import { parseAdminSettings } from "./adminSettings";
import { person, therapist } from "./statsBentoCommon";

const DAY = 86_400_000;
// 10 Dec 2026, 14:46 IST.
const NOW = Date.parse("2026-12-10T09:16:00Z");

describe("filters from the URL", () => {
  it("reads each filter, and anything odd is the default", () => {
    expect(parseBentoSection("money")).toBe("money");
    expect(parseBentoSection("admin")).toBe("overview");
    expect(parseBentoSection(undefined)).toBe("overview");
    expect(parseBentoRange("7d")).toBe("7d");
    expect(parseBentoRange("12m")).toBe("today");
    expect(parseBentoMode("home")).toBe("home");
    expect(parseBentoMode("x")).toBe("all");
    expect(parseBentoCountry("abroad")).toBe("abroad");
    expect(parseBentoCountry(["india"])).toBe("all");
  });

  it("a widget's own filter round-trips, and all/all is no override", () => {
    expect(parseWidgetFilter("online.india")).toEqual({ mode: "online", country: "india" });
    expect(parseWidgetFilter(widgetFilterParam("home", "all"))).toEqual({ mode: "home", country: "all" });
    expect(widgetFilterParam("all", "all")).toBeNull();
    expect(parseWidgetFilter("all.all")).toBeNull();
    expect(parseWidgetFilter("nonsense")).toBeNull();
    expect(parseWidgetFilter(undefined)).toBeNull();
  });

  it("matches modes and countries; an unknown mode only matches All", () => {
    expect(modeMatches("all", null)).toBe(true);
    expect(modeMatches("online", null)).toBe(false);
    expect(modeMatches("home", "home_visit")).toBe(true);
    expect(modeMatches("online", "home_visit")).toBe(false);
    expect(countryMatches("india", null)).toBe(true);
    expect(countryMatches("india", "in")).toBe(true);
    expect(countryMatches("abroad", "US")).toBe(true);
    expect(countryMatches("abroad", null)).toBe(false);
  });
});

describe("ranges, in whole IST days", () => {
  it("today runs from IST midnight to the next", () => {
    const { fromMs, toMs } = bentoRangeBounds("today", NOW);
    expect(new Date(fromMs).toISOString()).toBe("2026-12-09T18:30:00.000Z");
    expect(toMs - fromMs).toBe(DAY);
    expect(istDayStart(fromMs)).toBe(fromMs);
  });

  it("7D is today and the six days before; All starts at the epoch", () => {
    const week = bentoRangeBounds("7d", NOW);
    expect(week.toMs - week.fromMs).toBe(7 * DAY);
    expect(bentoRangeBounds("all", NOW).fromMs).toBe(0);
  });

  it("today compares with the same weekday last week; 30D with the 30 days before; All with nothing", () => {
    const today = bentoRangeBounds("today", NOW);
    const prev = bentoPreviousBounds("today", NOW)!;
    expect(today.fromMs - prev.fromMs).toBe(7 * DAY);
    const month = bentoRangeBounds("30d", NOW);
    const before = bentoPreviousBounds("30d", NOW)!;
    expect(before.toMs).toBe(month.fromMs);
    expect(before.toMs - before.fromMs).toBe(30 * DAY);
    expect(bentoPreviousBounds("all", NOW)).toBeNull();
  });
});

describe("layout", () => {
  it("every widget lives in a section (trusted codes in People and Trust both), and each list holds it once", () => {
    const lists = BENTO_SECTIONS.filter((s) => s.id !== "overview").map((s) => BENTO_SECTION_WIDGETS[s.id as Exclude<typeof s.id, "overview">]);
    for (const list of lists) expect(new Set(list).size).toBe(list.length);
    expect([...new Set(lists.flat())].sort()).toEqual([...BENTO_WIDGET_IDS].sort());
    const twice = BENTO_WIDGET_IDS.filter((id) => lists.filter((l) => l.includes(id)).length > 1);
    expect(twice.sort()).toEqual(["trusted", "trustedPatients"]);
    const home = BENTO_HOME.map((w) => w.id);
    expect(new Set(home).size).toBe(home.length);
    for (const id of BENTO_WIDGET_IDS) expect(BENTO_SECTION_WIDGETS[bentoWidgetSection(id)]).toContain(id);
  });

  it("Home leads with money and orders, holds back the not-on-Home ones until pinned", () => {
    const home = bentoVisibleWidgets("overview", [], false);
    expect(home.slice(0, 2)).toEqual(["moneyHero", "orders"]);
    for (const id of BENTO_NOT_HOME) expect(home).not.toContain(id);
    const pinned = bentoVisibleWidgets("overview", [BENTO_NOT_HOME[0]], false);
    expect(pinned).toContain(BENTO_NOT_HOME[0]);
    expect(bentoVisibleWidgets("overview", [], true).every((id) => BENTO_HOME_COMPACT.includes(id))).toBe(true);
    expect(bentoVisibleWidgets("money", [], false)).toEqual(BENTO_SECTION_WIDGETS.money);
  });

  it("reads pins defensively: unknown, on-Home-already and repeated ids are dropped", () => {
    const one = BENTO_NOT_HOME[1];
    expect(parsePinnedWidgets(JSON.stringify([one, one, "moneyHero", "nope", 3]))).toEqual([one]);
    expect(parsePinnedWidgets("{not json")).toEqual([]);
    expect(parsePinnedWidgets(JSON.stringify({ a: 1 }))).toEqual([]);
    expect(parsePinnedWidgets(null)).toEqual([]);
  });
});

describe("names", () => {
  it("shows initials only", () => {
    expect(maskName("Asha Rao")).toBe("A••• R•••");
    expect(maskName("  dr. kiran  sharma menon ")).toBe("Dr. K••• S•••");
    expect(maskName("")).toBe("Someone");
    expect(maskName(null)).toBe("Someone");
    expect(maskTherapist("Kiran Sharma")).toBe("Dr. K••• S•••");
    expect(maskTherapist(undefined)).toBe("A therapist");
  });
});

describe("names shown by an admin", () => {
  it("initials by default; full names only with the flag", () => {
    expect(person({}, "Asha Rao")).toBe("A••• R•••");
    expect(person({ names: true }, " Asha Rao ")).toBe("Asha Rao");
    expect(person({ names: true }, "")).toBe("Someone");
    expect(therapist({}, "Kiran Sharma")).toBe("Dr. K••• S•••");
    expect(therapist({ names: true }, "Kiran Sharma")).toBe("Dr. Kiran Sharma");
    expect(therapist({ names: true }, "Dr. Kiran Sharma")).toBe("Dr. Kiran Sharma");
    expect(therapist({ names: true }, null)).toBe("A therapist");
  });
});

describe("the report", () => {
  const widget: BentoWidgetData = {
    id: "moneyHero",
    title: "Money in",
    panes: [{ label: "", blocks: [{ k: "big", value: "₹1,000", label: "Total" }, { k: "label", text: "=HYPERLINK(\"x\")" }] }],
  };

  it("writes one row per figure, and a formula can never run", () => {
    const csv = widgetsCsv([widget], "Staging · Today");
    const rows = csv.trim().split("\r\n");
    expect(rows[0]).toBe("Widget,View,What,Value");
    expect(rows[1]).toContain("Staging · Today");
    expect(csv).toContain("₹1,000");
    expect(csv).not.toMatch(/(^|,)=HYPERLINK/m);
    expect(csv).toContain("'=HYPERLINK");
  });

  it("zips the files with the right checksums", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    const zip = zipFiles([{ name: "a.csv", text: "x" }, { name: "b.csv", text: "y" }]);
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    // End of central directory: two entries.
    const end = zip.byteLength - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    expect(view.getUint16(end + 10, true)).toBe(2);
  });
});

function emptyInputs(): BentoInputs {
  const base: Record<string, unknown> = {
    nowMs: NOW,
    notedAppointmentIds: new Set<string>(),
    riskRules: new Map<string, string>(),
    riskSweepAt: null,
    cookiesAllTime: { total: 0, analytics: 0 },
    policyAcceptors: 0,
    testimonial: null,
    settings: parseAdminSettings(null),
    settingsChangedAt: null,
    moneyMonth: null,
    moneyQuarter: null,
    // A clinic before Google Analytics is connected: the GA widgets say so.
    ga: { state: "not-set-up" },
  };
  return new Proxy(base, { get: (t, k: string) => (k in t ? t[k] : []) }) as unknown as BentoInputs;
}

describe("building every widget", () => {
  const filters = { range: "30d", mode: "all", country: "all" } as const;

  it("nothing read at all: every widget still comes back, each saying it couldn't read", () => {
    const nothing = new Proxy({ nowMs: NOW } as Record<string, unknown>, { get: (t, k: string) => (k in t ? t[k] : null) }) as unknown as BentoInputs;
    const widgets = buildAllBentoWidgets(nothing, filters, {}, NOW);
    expect(Object.keys(widgets).sort()).toEqual([...BENTO_WIDGET_IDS].sort());
    for (const w of Object.values(widgets)) expect(w.panes.length).toBeGreaterThan(0);
  });

  it("an empty clinic reads as zeros, not as a failure", () => {
    const widgets = buildAllBentoWidgets(emptyInputs(), filters, {}, NOW);
    const unreadable = Object.values(widgets)
      .filter((w) => JSON.stringify(w).includes("We couldn't read this one"))
      .map((w) => w.id);
    // Profit & loss and the business view need Money's own figures.
    expect(unreadable.filter((id) => id !== "pl" && id !== "business")).toEqual([]);
  });

  it("names nobody: a patient's and a therapist's full names never reach a widget", () => {
    const inputs = emptyInputs() as unknown as Record<string, unknown>;
    const at = new Date(NOW - 2 * 3_600_000).toISOString();
    const profiles = [
      { id: "p1", role: "patient", full_name: "Asha Ramanathan", organization_name: null, created_at: at, approved: true, active: true, on_leave: false, on_leave_from: null, on_leave_to: null, admin_scope: null, deleted_at: null, specialization: null },
      { id: "t1", role: "therapist", full_name: "Kiran Venkatesh", organization_name: null, created_at: at, approved: false, active: true, on_leave: false, on_leave_from: null, on_leave_to: null, admin_scope: null, deleted_at: null, specialization: "ortho" },
    ];
    const appointments = [
      { id: "a1", patient_id: "p1", therapist_id: "t1", session_code: "SS1", slot_time: new Date(NOW + 3_600_000).toISOString(), created_at: at, status: "confirmed", payment_status: "paid", payment_terms: "upfront", visit_mode: "online", pricing_country: null, amount_paid_paise: 49_900, amount_due_paise: 0, list_price_paise: 49_900, discount_paise: 0, category_id: null, cash_collected_amount_paise: null, cash_collected_at: null, refund_status: null, refund_amount_paise: null, refunded_at: null, completed_at: null, cancelled_at: null, no_show: false, patient_rating: null, patient_rating_excluded: false, therapist_rating: null, therapist_rating_excluded: false, duration_minutes: 45, visit_area_id: null, visit_city: null, promo_code_id: null, package_purchase_id: null, home_visit_purchase_id: null, therapist_payout_paid_at: null, pay_later_outcome: null, pay_later_forgiven_paise: null, has_meet_link: true },
    ];
    const activity = [{ actor_id: "p1", actor_role: "patient", action: "appointment.booked", created_at: at, metadata: {} }];
    const trustedCodes = [{ status: "active", patient_name: "Asha Ramanathan", created_at: at, redeemed_at: null, revoked_at: null, redeemed_by: null }];
    const full = new Proxy({ ...inputs, profiles, appointments, activity, trustedCodes }, { get: (t, k: string) => (k in t ? (t as Record<string, unknown>)[k] : []) }) as unknown as BentoInputs;
    const widgets = buildAllBentoWidgets(full, { range: "all", mode: "all", country: "all" }, {}, NOW);
    const text = JSON.stringify(widgets);
    for (const part of ["Asha", "Ramanathan", "Kiran", "Venkatesh"]) expect(text).not.toContain(part);
    expect(bentoBadges(widgets, full, NOW).people).toBe("1");
    // While an admin has shown names, the same rows carry them.
    const shown = JSON.stringify(buildAllBentoWidgets(full, { range: "all", mode: "all", country: "all" }, {}, NOW, true));
    expect(shown).toContain("Asha Ramanathan");
    expect(shown).toContain("Dr. Kiran Venkatesh");
  });
});
