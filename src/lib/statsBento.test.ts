import { describe, expect, it } from "vitest";
import {
  BENTO_HOME,
  BENTO_HOME_COMPACT,
  BENTO_NOT_HOME,
  BENTO_SECTION_WIDGETS,
  BENTO_SECTIONS,
  BENTO_WIDGET_IDS,
  bentoFilterBounds,
  bentoFilterDays,
  bentoFilterPreviousBounds,
  bentoDayPreset,
  BENTO_PICKER_PRESETS,
  istMinuteOfKey,
  istTimeKey,
  bentoFiltersLabel,
  bentoFiltersNoun,
  bentoFiltersSlug,
  bentoPreviousBounds,
  bentoRangeBounds,
  customRangeLimits,
  parseBentoFilters,
  parseCustomRange,
  bentoVisibleWidgets,
  bentoFillRows,
  bentoTabletSpans,
  bentoTile,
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
  addHomeItem,
  defaultHomeLayout,
  homeSizeOf,
  isDefaultHomeLayout,
  moveHomeItem,
  moveHomeItemBefore,
  parseHomeLayout,
  removeHomeItem,
  resizeHomeItem,
  serializeHomeLayout,
  widgetsOffHome,
  type BentoWidgetId,
} from "./statsBento";
import { BENTO_UNREADABLE, REPORT_COLUMNS, crc32, isQuietWidget, quietLast, splitConnected, statsReportRows, unreadableWidget, widgetsCsv, zipFiles, type BentoWidgetData } from "./statsBentoBlocks";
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
  it("every widget lives in a section of its own, once", () => {
    const lists = BENTO_SECTIONS.filter((s) => s.id !== "overview").map((s) => BENTO_SECTION_WIDGETS[s.id as Exclude<typeof s.id, "overview">]);
    for (const list of lists) expect(new Set(list).size).toBe(list.length);
    expect([...new Set(lists.flat())].sort()).toEqual([...BENTO_WIDGET_IDS].sort());
    expect(BENTO_WIDGET_IDS.filter((id) => lists.filter((l) => l.includes(id)).length > 1)).toEqual([]);
    const home = BENTO_HOME.map((w) => w.id);
    expect(new Set(home).size).toBe(home.length);
    for (const id of BENTO_WIDGET_IDS) expect(BENTO_SECTION_WIDGETS[bentoWidgetSection(id)]).toContain(id);
  });

  it("Home leads with money and orders, holds back the not-on-Home ones until pinned", () => {
    const home = bentoVisibleWidgets("overview", []);
    // A page one can take in at a glance: everything else lives in its section.
    expect(home.length).toBeLessThanOrEqual(8);
    expect(home.slice(0, 2)).toEqual(["moneyHero", "orders"]);
    for (const id of BENTO_NOT_HOME) expect(home).not.toContain(id);
    const pinned = bentoVisibleWidgets("overview", [BENTO_NOT_HOME[0]]);
    expect(pinned).toContain(BENTO_NOT_HOME[0]);
    // A phone shows the same cards, in its own order.
    expect([...BENTO_HOME_COMPACT].sort()).toEqual([...home].sort());
    expect(bentoVisibleWidgets("money", [])).toEqual(BENTO_SECTION_WIDGETS.money);
  });

  it("every row of every section, and of Home, fills its twelve columns", () => {
    const rows = (spans: number[]) => {
      const out: number[] = [];
      for (const s of spans) {
        if (!out.length || out[out.length - 1] + s > 12) out.push(s);
        else out[out.length - 1] += s;
      }
      return out;
    };
    for (const r of rows(BENTO_HOME.map((w) => w.span))) expect(r).toBe(12);
    for (const [section, ids] of Object.entries(BENTO_SECTION_WIDGETS)) {
      const shown = (list: readonly BentoWidgetId[]) => rows(bentoFillRows(list.map((id) => ({ id, span: bentoTile(id).span }))).map((t) => t.span));
      for (const r of shown(ids)) expect(r, section).toBe(12);
      // Whichever card is missing (a service not connected), the rest close up.
      for (const gone of ids) for (const r of shown(ids.filter((id) => id !== gone))) expect(r, `${section} without ${gone}`).toBe(12);
    }
  });

  it("on a tablet, two cards share a row and one left alone takes all of it", () => {
    expect(bentoTabletSpans([4, 4, 4])).toEqual([3, 3, 6]);
    expect(bentoTabletSpans([4, 8, 4, 4])).toEqual([6, 6, 3, 3]);
    expect(bentoTabletSpans([])).toEqual([]);
  });

  it("reads pins defensively: unknown, on-Home-already and repeated ids are dropped", () => {
    const one = BENTO_NOT_HOME[1];
    expect(parsePinnedWidgets(JSON.stringify([one, one, "moneyHero", "nope", 3]))).toEqual([one]);
    expect(parsePinnedWidgets("{not json")).toEqual([]);
    expect(parsePinnedWidgets(JSON.stringify({ a: 1 }))).toEqual([]);
    expect(parsePinnedWidgets(null)).toEqual([]);
  });
});

describe("Home, as edited (Edit mode)", () => {
  it("starts as the shipped Home, which is the same list the page always showed", () => {
    const d = defaultHomeLayout();
    expect(d.custom).toBe(false);
    expect(d.items.map((x) => x.id)).toEqual(bentoVisibleWidgets("overview", []));
    expect(isDefaultHomeLayout(d)).toBe(true);
  });

  it("moves, resizes, removes and adds, and every edit marks it custom", () => {
    const d = defaultHomeLayout();
    const [a, b] = d.items;
    const moved = moveHomeItem(d, a.id, 1);
    expect(moved.items.slice(0, 2).map((x) => x.id)).toEqual([b.id, a.id]);
    expect(moved.custom).toBe(true);
    // At an end it stays, unchanged.
    expect(moveHomeItem(d, a.id, -1)).toBe(d);
    const last = d.items[d.items.length - 1].id;
    expect(moveHomeItemBefore(d, last, a.id).items[0].id).toBe(last);
    expect(resizeHomeItem(d, a.id, 12).items[0].span).toBe(12);
    const removed = removeHomeItem(d, a.id);
    expect(removed.items.some((x) => x.id === a.id)).toBe(false);
    const added = addHomeItem(removed, a.id);
    expect(added.items[added.items.length - 1].id).toBe(a.id);
    expect(addHomeItem(added, a.id)).toBe(added);
    expect(isDefaultHomeLayout(added)).toBe(false);
  });

  it("offers every widget that is off Home, once, by its section", () => {
    const off = widgetsOffHome(defaultHomeLayout()).flatMap((g) => g.ids);
    expect(new Set(off).size).toBe(off.length);
    for (const id of BENTO_NOT_HOME) expect(off).toContain(id);
    expect(off).not.toContain("moneyHero");
    const everything = BENTO_WIDGET_IDS.reduce((l, id) => addHomeItem(l, id), defaultHomeLayout());
    expect(widgetsOffHome(everything)).toEqual([]);
  });

  it("round-trips through storage, and reads it defensively", () => {
    const edited = resizeHomeItem(removeHomeItem(defaultHomeLayout(), "orders"), "moneyHero", 12);
    expect(parseHomeLayout(serializeHomeLayout(edited))).toEqual(edited);
    const odd = JSON.stringify({ items: [{ id: "moneyHero", span: 9 }, { id: "moneyHero", span: 3 }, { id: "nope", span: 3 }, "x", { id: "pl" }] });
    expect(parseHomeLayout(odd).items).toEqual([{ id: "moneyHero", span: 6 }, { id: "pl", span: 4 }]);
    expect(parseHomeLayout("{not json")).toEqual(defaultHomeLayout());
    // An emptied Home is a choice, not a fault.
    expect(parseHomeLayout(JSON.stringify({ items: [] }))).toEqual({ custom: true, items: [] });
  });

  it("keeps the widgets pinned before Edit mode existed, after the shipped ones", () => {
    const pinned = parseHomeLayout(null, JSON.stringify(["refunds"]));
    expect(pinned.items.map((x) => x.id)).toEqual([...BENTO_HOME.map((w) => w.id), "refunds"]);
  });

  it("lights the nearest size", () => {
    expect(homeSizeOf(3)).toBe("s");
    expect(homeSizeOf(4)).toBe("s");
    expect(homeSizeOf(5)).toBe("m");
    // A tie goes to the smaller size.
    expect(homeSizeOf(7)).toBe("m");
    expect(homeSizeOf(8)).toBe("l");
    expect(homeSizeOf(12)).toBe("xl");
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

describe("a section with a service not connected", () => {
  const w = (id: BentoWidgetId, title: string, notConnected?: string): BentoWidgetData => ({ id, title, ...(notConnected ? { notConnected } : {}), panes: [{ label: "", blocks: [{ k: "note", text: "x" }] }] });

  it("says it once for every widget waiting on it, and shows the rest", () => {
    const widgets = { liveNow: w("liveNow", "Live visitors"), locations: w("locations", "Where visitors are", "No GA"), sources: w("sources", "How visitors found us", "No GA"), searchPages: w("searchPages", "Search", "No GSC") } as unknown as Record<BentoWidgetId, BentoWidgetData>;
    const { on, waiting } = splitConnected(["locations", "liveNow", "sources", "searchPages"] as BentoWidgetId[], widgets);
    expect(on).toEqual(["liveNow"]);
    expect(waiting).toEqual([
      { note: "No GA", titles: ["Where visitors are", "How visitors found us"] },
      { note: "No GSC", titles: ["Search"] },
    ]);
  });

  it("a card with only words is a quiet one", () => {
    expect(isQuietWidget(w("liveNow", "Live visitors"))).toBe(true);
    // Unreadable is not quiet: it has to be seen where it belongs.
    expect(isQuietWidget(unreadableWidget("ops", "Is everything working?"))).toBe(false);
    expect(isQuietWidget({ id: "orders", title: "Orders", panes: [{ label: "", blocks: [{ k: "big", value: "0" }] }] })).toBe(false);
  });
});

describe("quiet cards", () => {
  it("go last and keep their order, so none stands tall and empty beside a full one", () => {
    const quiet = (id: BentoWidgetId): BentoWidgetData => ({ id, title: id, panes: [{ label: "", blocks: [{ k: "note", text: "Nobody is waiting." }] }] });
    const full = (id: BentoWidgetId): BentoWidgetData => ({ id, title: id, panes: [{ label: "", blocks: [{ k: "big", value: "3" }] }] });
    const widgets = { approvals: quiet("approvals"), people: full("people"), declined: quiet("declined"), ratings: full("ratings") } as unknown as Record<BentoWidgetId, BentoWidgetData>;
    expect(quietLast(["approvals", "people", "declined", "ratings"], widgets)).toEqual(["people", "ratings", "approvals", "declined"]);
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

  it("the PDF is the export table: one row per figure, each section and widget named where it starts", () => {
    expect(REPORT_COLUMNS).toEqual(["Section", "Widget", "View", "What", "Value"]);
    const two: BentoWidgetData = { id: "orders", title: "Orders", panes: [{ label: "Today", blocks: [{ k: "rows", items: [{ label: "Paid", value: "3" }, { label: "Open", value: "1" }] }] }] };
    const rows = statsReportRows([{ label: "Money", widgets: [widget, two] }, { label: "Health", widgets: [unreadableWidget("ops", "System health")] }]);
    expect(rows[0]).toEqual(["Money", "Money in", "", "Total", "₹1,000"]);
    expect(rows[1].slice(0, 2)).toEqual(["", ""]);
    expect(rows[2]).toEqual(["", "Orders", "Today", "Paid", "3"]);
    expect(rows[3]).toEqual(["", "", "", "Open", "1"]);
    // A widget that couldn't be read says so in the report too -- never a zero.
    expect(rows[4]).toEqual(["Health", "System health", "", "Note", BENTO_UNREADABLE]);
    for (const r of rows) expect(r).toHaveLength(REPORT_COLUMNS.length);
    // A chart prints as its total and highest point, not every point.
    const chart: BentoWidgetData = { id: "sessions", title: "Sessions booked", panes: [{ label: "", blocks: [{ k: "bars", label: "Per day", values: [1, 0, 4], tone: "brand", axis: [] }] }] };
    expect(statsReportRows([{ label: "Sessions", widgets: [chart] }])[0][4]).toBe("3 points · total 5 · highest 4");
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
    moneyMonth: null,
    moneyQuarter: null,
    // A clinic before Google Analytics is connected: the GA widgets say so.
    ga: { state: "not-set-up" },
    // Likewise Google Search Console.
    gsc: { state: "not-set-up" },
    gscIndex: { state: "not-set-up" },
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
    const badges = bentoBadges(full, NOW);
    expect(badges.people).toBe("1");
    // Nothing waiting is no count at all: a row of zeros asks to be read for nothing.
    expect(badges.money).toBeUndefined();
    expect(badges.trust).toBeUndefined();
    expect(bentoBadges({ ...full, payoutRequests: [{ status: "pending" }, { status: "reviewing" }, { status: "paid" }] } as unknown as BentoInputs, NOW).money).toBe("2");
    // While an admin has shown names, the same rows carry them.
    const shown = JSON.stringify(buildAllBentoWidgets(full, { range: "all", mode: "all", country: "all" }, {}, NOW, true));
    expect(shown).toContain("Asha Ramanathan");
    expect(shown).toContain("Dr. Kiran Venkatesh");
  });
});

describe("picked dates (?range=custom&from=&to=)", () => {
  // 12 Dec 2026, 6 pm IST.
  const NOW = Date.parse("2026-12-12T12:30:00Z");

  it("reads real dates in order inside the last 90 days", () => {
    expect(parseCustomRange("2026-11-03", "2026-11-15", NOW)).toEqual({ from: "2026-11-03", to: "2026-11-15" });
    expect(parseCustomRange("2026-12-12", "2026-12-12", NOW)).toEqual({ from: "2026-12-12", to: "2026-12-12" });
  });

  it("refuses anything the page would show wrong: reversed, future, too old, not a date", () => {
    expect(parseCustomRange("2026-11-15", "2026-11-03", NOW)).toBeNull();
    expect(parseCustomRange("2026-12-01", "2026-12-13", NOW)).toBeNull();
    expect(parseCustomRange("2026-09-13", "2026-10-01", NOW)).toBeNull();
    expect(parseCustomRange("2026-02-30", "2026-03-01", NOW)).toBeNull();
    expect(parseCustomRange("12/11/2026", "2026-12-12", NOW)).toBeNull();
    expect(customRangeLimits(NOW)).toEqual({ min: "2026-09-14", max: "2026-12-12" });
  });

  it("falls back to the preset range when the dates don't parse", () => {
    const q: Record<string, string> = { range: "custom", from: "2026-11-15", to: "2026-11-03", mode: "online" };
    expect(parseBentoFilters((k) => q[k], NOW)).toEqual({ range: "today", mode: "online", country: "all" });
  });

  it("covers whole IST days, and compares with as many days just before", () => {
    const f = parseBentoFilters((k) => ({ range: "custom", from: "2026-11-03", to: "2026-11-05" })[k], NOW);
    const b = bentoFilterBounds(f, NOW);
    expect(new Date(b.fromMs).toISOString()).toBe("2026-11-02T18:30:00.000Z");
    expect(new Date(b.toMs).toISOString()).toBe("2026-11-05T18:30:00.000Z");
    const prev = bentoFilterPreviousBounds(f, NOW);
    expect(prev).toMatchObject({ toMs: b.fromMs, fromMs: b.fromMs - 3 * 86_400_000, label: "vs the 3 days before" });
    expect(bentoFilterDays(f, NOW)).toBe(3);
  });

  it("names the stretch in words and in a file name", () => {
    const f = parseBentoFilters((k) => ({ range: "custom", from: "2026-11-03", to: "2026-11-15" })[k], NOW);
    expect(bentoFiltersLabel(f)).toBe("3 Nov – 15 Nov");
    expect(bentoFiltersNoun(f)).toBe("between 3 Nov and 15 Nov");
    expect(bentoFiltersSlug(f)).toBe("2026-11-03-to-2026-11-15");
    const one = parseBentoFilters((k) => ({ range: "custom", from: "2026-11-03", to: "2026-11-03" })[k], NOW);
    expect(bentoFiltersNoun(one)).toBe("on 3 Nov");
    expect(bentoFilterPreviousBounds(one, NOW)?.label).toBe("vs the day before");
  });

  it("leaves the presets as they were", () => {
    const f = parseBentoFilters((k) => ({ range: "7d" })[k as "range"], NOW);
    expect(bentoFiltersLabel(f)).toBe("Last 7 days");
    expect(bentoFiltersSlug(f)).toBe("7d");
    expect(bentoFilterBounds(f, NOW)).toEqual(bentoRangeBounds("7d", NOW));
  });
});

describe("the time range picker: windows ending now, yesterday, picked minutes", () => {
  // 12 Dec 2026, 6 pm IST.
  const NOW = Date.parse("2026-12-12T12:30:00Z");
  const HOUR = 3_600_000;
  const read = (q: Record<string, string>) => parseBentoFilters((k) => q[k], NOW);

  it("lists the quick ranges in the picker's order", () => {
    expect(BENTO_PICKER_PRESETS.map((p) => p.label)).toEqual([
      "Last 15 minutes", "Last hour", "Last 6 hours", "Last 24 hours", "Today", "Yesterday", "Last 7 days", "Last 30 days", "Last 90 days", "All time",
    ]);
  });

  it("counts a window of minutes or hours back from now, against as long before it", () => {
    const f = read({ range: "6h" });
    expect(f.range).toBe("6h");
    expect(bentoFilterBounds(f, NOW)).toEqual({ fromMs: NOW - 6 * HOUR, toMs: NOW });
    expect(bentoFilterPreviousBounds(f, NOW)).toEqual({ fromMs: NOW - 12 * HOUR, toMs: NOW - 6 * HOUR, label: "vs the 6 hours before" });
    expect(bentoFiltersLabel(read({ range: "15m" }))).toBe("Last 15 minutes");
    expect(bentoFiltersNoun(read({ range: "1h" }))).toBe("in the last hour");
    expect(bentoFiltersSlug(read({ range: "24h" }))).toBe("24h");
    // 24 hours back from 6 pm touches yesterday and today.
    expect(bentoFilterDays(read({ range: "24h" }), NOW)).toBe(2);
    expect(bentoFilterDays(read({ range: "1h" }), NOW)).toBe(1);
  });

  it("reads yesterday as the whole IST day before today, against the same weekday a week earlier", () => {
    const f = read({ range: "yesterday" });
    const b = bentoFilterBounds(f, NOW);
    expect(new Date(b.fromMs).toISOString()).toBe("2026-12-10T18:30:00.000Z");
    expect(new Date(b.toMs).toISOString()).toBe("2026-12-11T18:30:00.000Z");
    expect(bentoFilterPreviousBounds(f, NOW)).toMatchObject({ fromMs: b.fromMs - 7 * 86_400_000, label: "vs the same day last week" });
    expect(bentoFiltersLabel(f)).toBe("Yesterday");
    expect(bentoFiltersNoun(f)).toBe("yesterday");
  });

  it("keeps Google's day reports to the five whole-day presets", () => {
    expect(bentoDayPreset(read({ range: "30d" }))).toBe("30d");
    expect(bentoDayPreset(read({ range: "today" }))).toBe("today");
    expect(bentoDayPreset(read({ range: "1h" }))).toBeNull();
    expect(bentoDayPreset(read({ range: "yesterday" }))).toBeNull();
    expect(bentoDayPreset(read({ range: "custom", from: "2026-11-03", to: "2026-11-05" }))).toBeNull();
  });

  it("reads IST minutes, and refuses ones that are not real", () => {
    expect(new Date(istMinuteOfKey("2026-12-12T09:30") as number).toISOString()).toBe("2026-12-12T04:00:00.000Z");
    expect(istMinuteOfKey("2026-12-12T24:00")).toBeNull();
    expect(istMinuteOfKey("2026-12-12T9:30")).toBeNull();
    expect(istMinuteOfKey("2026-02-30T09:30")).toBeNull();
    expect(istTimeKey(NOW)).toBe("18:00");
  });

  it("takes a picked stretch to the minute, or until now", () => {
    const f = read({ range: "custom", from: "2026-12-10T09:00", to: "2026-12-11T18:00" });
    expect(f.custom).toEqual({ from: "2026-12-10T09:00", to: "2026-12-11T18:00" });
    const b = bentoFilterBounds(f, NOW);
    expect(b.toMs - b.fromMs).toBe(33 * HOUR);
    expect(bentoFiltersLabel(f)).toBe("10 Dec, 09:00 – 11 Dec, 18:00");
    expect(bentoFiltersNoun(f)).toBe("between 10 Dec, 09:00 and 11 Dec, 18:00");
    expect(bentoFiltersSlug(f)).toBe("2026-12-10T0900-to-2026-12-11T1800");
    expect(bentoFilterPreviousBounds(f, NOW)).toMatchObject({ toMs: b.fromMs, fromMs: b.fromMs - 33 * HOUR, label: "vs the 33 hours before" });
    expect(bentoFilterDays(f, NOW)).toBe(2);

    const sameDay = read({ range: "custom", from: "2026-12-12T09:00", to: "2026-12-12T11:30" });
    expect(bentoFiltersLabel(sameDay)).toBe("12 Dec, 09:00 – 11:30");

    const since = read({ range: "custom", from: "2026-12-12T09:00", to: "now" });
    expect(bentoFilterBounds(since, NOW)).toEqual({ fromMs: istMinuteOfKey("2026-12-12T09:00"), toMs: NOW });
    expect(bentoFiltersLabel(since)).toBe("Since 12 Dec, 09:00");
    expect(bentoFiltersNoun(since)).toBe("since 12 Dec, 09:00");
    expect(bentoFiltersSlug(since)).toBe("since-2026-12-12T0900");
    expect(bentoFilterPreviousBounds(since, NOW)?.label).toBe("vs the 9 hours before");

    const sinceDay = read({ range: "custom", from: "2026-12-01", to: "now" });
    expect(bentoFiltersLabel(sinceDay)).toBe("Since 1 Dec");
    expect(bentoFilterPreviousBounds(sinceDay, NOW)?.label).toBe("vs the same length of time before");
  });

  it("refuses a picked stretch that is reversed, empty, too old or past today", () => {
    expect(parseCustomRange("2026-12-12T10:00", "2026-12-12T09:00", NOW)).toBeNull();
    expect(parseCustomRange("2026-12-12T10:00", "2026-12-12T10:00", NOW)).toBeNull();
    expect(parseCustomRange("2026-09-13T23:00", "now", NOW)).toBeNull();
    expect(parseCustomRange("2026-12-12T09:00", "2026-12-13T00:10", NOW)).toBeNull();
    expect(parseCustomRange("2026-12-12T09:00", "later", NOW)).toBeNull();
    // Later today is allowed, as a whole today is.
    expect(parseCustomRange("2026-12-12T09:00", "2026-12-12T23:30", NOW)).toEqual({ from: "2026-12-12T09:00", to: "2026-12-12T23:30" });
    expect(read({ range: "15x" }).range).toBe("today");
  });
});
