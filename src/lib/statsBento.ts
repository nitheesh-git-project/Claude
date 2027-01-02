// The stats page's Bento layout (/stats, behind its door): which widgets
// exist, which section each lives in, how wide each tile is, and the three
// filters every widget reads (time range, mode, country).
//
// Dependency-free so the layout and the filter maths can be tested without
// rendering. The figures themselves are built in statsBentoWidgets.ts.

/** The page's menu, in groups a person can guess from: what is happening, who it is, what it adds up to, how the clinic runs, what to check. */
export const BENTO_SECTIONS = [
  { id: "overview", label: "Today", group: "Now" },
  { id: "liveview", label: "Live View", group: "Now" },
  { id: "visitors", label: "Visitors", group: "People" },
  { id: "registrations", label: "Registrations", group: "People" },
  { id: "analytics", label: "Dashboard", group: "Analytics" },
  { id: "reports", label: "Reports", group: "Analytics" },
  { id: "sessions", label: "Sessions", group: "Clinic" },
  { id: "money", label: "Money", group: "Clinic" },
  { id: "catalog", label: "Prices & areas", group: "Clinic" },
  { id: "trust", label: "Safety & privacy", group: "Checks" },
  { id: "health", label: "Messages & system", group: "Checks" },
  { id: "settings", label: "Settings in use", group: "Checks" },
] as const;

export type BentoSection = (typeof BENTO_SECTIONS)[number]["id"];

export const BENTO_SECTION_GROUPS = ["Now", "People", "Analytics", "Clinic", "Checks"] as const;

/** Addresses saved or emailed before the menu was regrouped still open what they meant. */
const OLD_SECTIONS: Record<string, BentoSection> = { live: "visitors", people: "registrations" };

export function parseBentoSection(value: unknown): BentoSection {
  if (BENTO_SECTIONS.some((s) => s.id === value)) return value as BentoSection;
  return (typeof value === "string" && Object.hasOwn(OLD_SECTIONS, value) && OLD_SECTIONS[value]) || "overview";
}

export function bentoSectionLabel(section: BentoSection): string {
  return BENTO_SECTIONS.find((s) => s.id === section)?.label ?? "Today";
}

/** The sections a report can hold, in its order: those made of cards. The lists of people stay on the page. */
export const BENTO_REPORT_SECTIONS: Exclude<BentoSection, "overview" | "liveview" | "settings">[] = ["analytics", "reports", "money", "sessions", "visitors", "registrations", "catalog", "trust", "health"];

/** What a report calls a section: cards only Reports shows are "More figures", not a report inside a report. */
export function bentoReportLabel(section: BentoSection): string {
  return section === "reports" ? "More figures & Google search" : section === "visitors" ? "What visitors did" : bentoSectionLabel(section);
}

/** What each sidebar number counts, said beside it ("8 unassigned"). */
export const BADGE_MEANINGS: Partial<Record<string, string>> = {
  money: "payout requests waiting",
  liveview: "active now",
  registrations: "waiting to be approved",
  sessions: "without a therapist",
  trust: "open",
};

// ---------------------------------------------------------------- filters

export const BENTO_RANGES = [
  { key: "today", label: "Today", noun: "today" },
  { key: "7d", label: "7D", noun: "in 7 days" },
  { key: "30d", label: "30D", noun: "in 30 days" },
  { key: "90d", label: "90D", noun: "in 90 days" },
  { key: "all", label: "All", noun: "so far" },
] as const;
export type BentoRange = (typeof BENTO_RANGES)[number]["key"];

export const BENTO_MODES = [
  { key: "all", label: "All modes" },
  { key: "online", label: "Online" },
  { key: "home", label: "Home visit" },
] as const;
export type BentoMode = (typeof BENTO_MODES)[number]["key"];

export const BENTO_COUNTRIES = [
  { key: "all", label: "All countries" },
  { key: "india", label: "India" },
  { key: "abroad", label: "Outside India" },
] as const;
export type BentoCountry = (typeof BENTO_COUNTRIES)[number]["key"];

/**
 * Rolling windows ending now, for "what just happened": counted to the minute
 * from the page's own logs. Google's reports are whole days, so their widgets
 * say to pick a day range instead.
 */
export const BENTO_ROLLING = [
  { key: "15m", label: "Last 15 minutes", noun: "in the last 15 minutes", span: 15 * 60_000, before: "vs the 15 minutes before" },
  { key: "1h", label: "Last hour", noun: "in the last hour", span: 60 * 60_000, before: "vs the hour before" },
  { key: "6h", label: "Last 6 hours", noun: "in the last 6 hours", span: 6 * 60 * 60_000, before: "vs the 6 hours before" },
  { key: "24h", label: "Last 24 hours", noun: "in the last 24 hours", span: 24 * 60 * 60_000, before: "vs the 24 hours before" },
] as const;
export type BentoRolling = (typeof BENTO_ROLLING)[number]["key"];

/** A preset, a rolling window, yesterday, or a stretch the viewer picked (`?range=custom&from=&to=`). */
export type BentoRangeKey = BentoRange | BentoRolling | "yesterday" | "custom";

/** The time range picker's quick list, in its order (the rail beside the calendar). */
export const BENTO_PICKER_PRESETS: { key: Exclude<BentoRangeKey, "custom">; label: string }[] = [
  ...BENTO_ROLLING.map((r) => ({ key: r.key, label: r.label })),
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "7d", label: "Last 7 days" },
  { key: "30d", label: "Last 30 days" },
  { key: "90d", label: "Last 90 days" },
  { key: "all", label: "All time" },
];

/**
 * A picked stretch, in IST, as the address holds it. `from` is a day
 * ("YYYY-MM-DD", from its midnight) or a minute ("YYYY-MM-DDTHH:MM"); `to` is
 * a day (to the end of it), a minute, or "now" (keeps moving).
 */
export type BentoCustomRange = { from: string; to: string };

export type BentoFilters = { range: BentoRangeKey; mode: BentoMode; country: BentoCountry; custom?: BentoCustomRange | null };

/** A month, not today: every card follows this one range, and a day alone leaves most of them with nothing to say. */
export const DEFAULT_BENTO_RANGE: BentoRange = "30d";
export const DEFAULT_BENTO_FILTERS: BentoFilters = { range: DEFAULT_BENTO_RANGE, mode: "all", country: "all" };

/**
 * How far back picked dates may start. The page reads its logs for the last
 * 90 days (statsBentoServer.ts), so a stretch further back would show some
 * figures smaller than they were -- the 90D button's reach, and no further.
 */
export const CUSTOM_RANGE_MAX_DAYS = 90;

function pick<T extends string>(list: readonly { key: T }[], value: unknown, fallback: T): T {
  return list.some((x) => x.key === value) ? (value as T) : fallback;
}

export function parseBentoRange(value: unknown): BentoRange {
  return pick(BENTO_RANGES, value, DEFAULT_BENTO_RANGE);
}
export function parseBentoMode(value: unknown): BentoMode {
  return pick(BENTO_MODES, value, "all");
}
export function parseBentoCountry(value: unknown): BentoCountry {
  return pick(BENTO_COUNTRIES, value, "all");
}

/** The whole-day preset the filters are on (Today to All), or null for anything else. Google's reports exist only for these. */
export function bentoDayPreset(f: BentoFilters): BentoRange | null {
  return BENTO_RANGES.some((r) => r.key === f.range) ? (f.range as BentoRange) : null;
}

function rollingOf(range: BentoRangeKey) {
  return BENTO_ROLLING.find((r) => r.key === range) ?? null;
}

/** The IST calendar date of an instant, "YYYY-MM-DD". */
export function istDateKey(ms: number): string {
  return new Date(istDayStart(ms) + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** The IST wall-clock minute of an instant, "HH:MM". */
export function istTimeKey(ms: number): string {
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(11, 16);
}

/** Midnight IST of a "YYYY-MM-DD", or null for anything that is not a real date. */
export function istDayStartOfKey(key: unknown): number | null {
  if (typeof key !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const utc = Date.parse(`${key}T00:00:00Z`);
  if (!Number.isFinite(utc) || new Date(utc).toISOString().slice(0, 10) !== key) return null;
  return utc - IST_OFFSET_MS;
}

/** The instant of an IST "YYYY-MM-DDTHH:MM", or null for anything that is not a real minute. */
export function istMinuteOfKey(key: unknown): number | null {
  if (typeof key !== "string") return null;
  const m = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)$/.exec(key);
  if (!m) return null;
  const day = istDayStartOfKey(m[1]);
  return day === null ? null : day + (Number(m[2]) * 60 + Number(m[3])) * 60_000;
}

/** The earliest and latest date a custom range may name, as of now. */
export function customRangeLimits(nowMs: number): { min: string; max: string } {
  const today = istDayStart(nowMs);
  return { min: istDateKey(today - (CUSTOM_RANGE_MAX_DAYS - 1) * DAY_MS), max: istDateKey(today) };
}

/** Where a picked `from` starts: a day's midnight, or its minute. */
function customStartMs(from: string): number | null {
  return istDayStartOfKey(from) ?? istMinuteOfKey(from);
}

/** Where a picked `to` ends: the end of a day, its minute, or now. */
function customEndMs(to: string, nowMs: number): number | null {
  if (to === "now") return nowMs;
  const day = istDayStartOfKey(to);
  return day !== null ? day + DAY_MS : istMinuteOfKey(to);
}

/** The instants a picked stretch covers; null when either end is unreadable. */
export function customRangeBounds(c: BentoCustomRange, nowMs: number): { fromMs: number; toMs: number } | null {
  const fromMs = customStartMs(c.from);
  const toMs = customEndMs(c.to, nowMs);
  return fromMs === null || toMs === null ? null : { fromMs, toMs };
}

/**
 * A picked stretch, checked: real days or minutes, start before end, inside
 * the window the page can count (from the first of the last 90 days to the
 * end of today). Anything else is null and the page keeps its preset range --
 * a hand-edited link never shows a stretch the page would undercount.
 */
export function parseCustomRange(from: unknown, to: unknown, nowMs: number): BentoCustomRange | null {
  if (typeof from !== "string" || typeof to !== "string") return null;
  const b = customRangeBounds({ from, to }, nowMs);
  if (!b || b.fromMs >= b.toMs) return null;
  const lo = istDayStartOfKey(customRangeLimits(nowMs).min) as number;
  const hi = istDayStart(nowMs) + DAY_MS;
  if (b.fromMs < lo || b.toMs > hi) return null;
  return { from, to };
}

/** The page's filters from its query string (or the report's body). */
export function parseBentoFilters(get: (key: string) => unknown, nowMs: number): BentoFilters {
  const mode = parseBentoMode(get("mode"));
  const country = parseBentoCountry(get("country"));
  const range = get("range");
  if (range === "custom") {
    const custom = parseCustomRange(get("from"), get("to"), nowMs);
    if (custom) return { range: "custom", mode, country, custom };
  }
  if (range === "yesterday" || rollingOf(range as BentoRangeKey)) return { range: range as BentoRangeKey, mode, country };
  return { range: parseBentoRange(range), mode, country };
}

/** Both ends whole days: the stretch reads as days ("3 Nov – 15 Nov"). */
function customIsWholeDays(c: BentoCustomRange): boolean {
  return istDayStartOfKey(c.from) !== null && istDayStartOfKey(c.to) !== null;
}

function customDays(c: BentoCustomRange): number {
  return Math.round(((istDayStartOfKey(c.to) as number) - (istDayStartOfKey(c.from) as number)) / DAY_MS) + 1;
}

/** "3 Nov" from "2026-11-03", in the clinic's words. */
function dayWords(key: string): string {
  const [, m, d] = key.slice(0, 10).split("-").map(Number);
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1];
  return `${d} ${month}`;
}

/** A picked end in words: "3 Nov" for a day, "3 Nov, 09:30" for a minute. */
function pointWords(key: string): string {
  return key.length > 10 ? `${dayWords(key)}, ${key.slice(11, 16)}` : dayWords(key);
}

/** "3 Nov – 15 Nov", "3 Nov", "12 Dec, 09:00 – 18:00", "Since 12 Dec, 09:00". */
export function customRangeLabel(c: BentoCustomRange): string {
  if (c.to === "now") return `Since ${pointWords(c.from)}`;
  if (c.from === c.to) return dayWords(c.from);
  // Two minutes on one day name the day once.
  if (c.from.length > 10 && c.to.length > 10 && c.from.slice(0, 10) === c.to.slice(0, 10)) return `${pointWords(c.from)} – ${c.to.slice(11, 16)}`;
  return `${pointWords(c.from)} – ${pointWords(c.to)}`;
}

/** The range's name for a heading: "Last 7 days", "Last hour", "3 Nov – 15 Nov". */
export function bentoFiltersLabel(f: BentoFilters): string {
  if (f.range === "custom" && f.custom) return customRangeLabel(f.custom);
  if (f.range === "yesterday") return "Yesterday";
  const rolling = rollingOf(f.range);
  if (rolling) return rolling.label;
  return bentoRangeLabel(bentoDayPreset(f) ?? "today");
}

/** The range inside a sentence: "in 7 days", "in the last hour", "between 3 Nov and 15 Nov", "since 12 Dec, 09:00". */
export function bentoFiltersNoun(f: BentoFilters): string {
  if (f.range === "custom" && f.custom) {
    const c = f.custom;
    if (c.to === "now") return `since ${pointWords(c.from)}`;
    if (c.from === c.to) return `on ${dayWords(c.from)}`;
    const label = customRangeLabel(c);
    return `between ${label.replace(" – ", " and ")}`;
  }
  if (f.range === "yesterday") return "yesterday";
  const rolling = rollingOf(f.range);
  if (rolling) return rolling.noun;
  return bentoRangeNoun(bentoDayPreset(f) ?? "today");
}

/** A file-name-safe word for the range: "7d", "1h", "2026-11-03-to-2026-11-15", "since-2026-12-12T0900". */
export function bentoFiltersSlug(f: BentoFilters): string {
  if (f.range === "custom" && f.custom) {
    const safe = (k: string) => k.replace(":", "");
    const c = f.custom;
    if (c.to === "now") return `since-${safe(c.from)}`;
    return c.from === c.to ? c.from : `${safe(c.from)}-to-${safe(c.to)}`;
  }
  return f.range === "custom" ? "today" : f.range;
}

/** The instants the filters cover: a preset, a window ending now, yesterday, or the picked stretch. */
export function bentoFilterBounds(f: BentoFilters, nowMs: number): { fromMs: number; toMs: number } {
  if (f.range === "custom" && f.custom) {
    const b = customRangeBounds(f.custom, nowMs);
    if (b) return b;
  }
  const rolling = rollingOf(f.range);
  if (rolling) return { fromMs: nowMs - rolling.span, toMs: nowMs };
  if (f.range === "yesterday") {
    const today = istDayStart(nowMs);
    return { fromMs: today - DAY_MS, toMs: today };
  }
  return bentoRangeBounds(bentoDayPreset(f) ?? "today", nowMs);
}

/** "vs the 3 days before", "vs the 5 hours before", or the same length of time when it is neither. */
function spanBefore(spanMs: number): string {
  if (spanMs % DAY_MS === 0) return spanMs === DAY_MS ? "vs the day before" : `vs the ${spanMs / DAY_MS} days before`;
  const HOUR = 3_600_000;
  if (spanMs % HOUR === 0 && spanMs < 3 * DAY_MS) return spanMs === HOUR ? "vs the hour before" : `vs the ${spanMs / HOUR} hours before`;
  if (spanMs % 60_000 === 0 && spanMs < HOUR) return `vs the ${spanMs / 60_000} minutes before`;
  return "vs the same length of time before";
}

/**
 * What the filters' stretch is compared with: a picked stretch or a window
 * against as long just before it, yesterday against the same weekday the
 * week before (as Today is).
 */
export function bentoFilterPreviousBounds(f: BentoFilters, nowMs: number): { fromMs: number; toMs: number; label: string } | null {
  if (f.range === "custom" && f.custom) {
    const { fromMs, toMs } = bentoFilterBounds(f, nowMs);
    const span = toMs - fromMs;
    const label = customIsWholeDays(f.custom) ? spanBefore(customDays(f.custom) * DAY_MS) : spanBefore(span);
    return { fromMs: fromMs - span, toMs: fromMs, label };
  }
  const rolling = rollingOf(f.range);
  if (rolling) return { fromMs: nowMs - 2 * rolling.span, toMs: nowMs - rolling.span, label: rolling.before };
  if (f.range === "yesterday") {
    const { fromMs, toMs } = bentoFilterBounds(f, nowMs);
    return { fromMs: fromMs - 7 * DAY_MS, toMs: toMs - 7 * DAY_MS, label: "vs the same day last week" };
  }
  return bentoPreviousBounds(bentoDayPreset(f) ?? "today", nowMs);
}

/** How many IST days the filters touch, capped for a chart (All counts 30). */
export function bentoFilterDays(f: BentoFilters, nowMs: number): number {
  const preset = bentoDayPreset(f);
  if (preset === "today") return 1;
  if (preset === "all") return 30;
  if (preset) return Number(preset.replace("d", ""));
  const { fromMs, toMs } = bentoFilterBounds(f, nowMs);
  return Math.round((istDayStart(Math.max(fromMs, toMs - 1)) - istDayStart(fromMs)) / DAY_MS) + 1;
}

export function bentoRangeLabel(range: BentoRange): string {
  if (range === "today") return "Today";
  if (range === "all") return "All time";
  return `Last ${range.replace("d", "")} days`;
}

export function bentoRangeNoun(range: BentoRange): string {
  return BENTO_RANGES.find((r) => r.key === range)?.noun ?? "today";
}

/**
 * A widget's own filter, from `?f_<widget>=<mode>.<country>`: it overrides the
 * page's mode and country for that one widget. Anything unreadable is "no
 * override", never an error.
 */
export function parseWidgetFilter(value: unknown): { mode: BentoMode; country: BentoCountry } | null {
  if (typeof value !== "string") return null;
  const [m, c] = value.split(".");
  const mode = parseBentoMode(m);
  const country = parseBentoCountry(c);
  if (mode === "all" && country === "all") return null;
  return { mode, country };
}

export function widgetFilterParam(mode: BentoMode, country: BentoCountry): string | null {
  return mode === "all" && country === "all" ? null : `${mode}.${country}`;
}

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 330 * 60_000;

/** Midnight in the clinic's zone (IST) of the day `ms` falls on. */
export function istDayStart(ms: number): number {
  return Math.floor((ms + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;
}

/**
 * The instants a range covers, in whole IST days ending with today: "Today"
 * is midnight to midnight, "7D" is today and the six days before it, "All"
 * starts at the epoch.
 */
export function bentoRangeBounds(range: BentoRange, nowMs: number): { fromMs: number; toMs: number } {
  const toMs = istDayStart(nowMs) + DAY_MS;
  if (range === "all") return { fromMs: 0, toMs };
  const days = range === "today" ? 1 : Number(range.replace("d", ""));
  return { fromMs: toMs - days * DAY_MS, toMs };
}

/**
 * What a range is compared with: today against the same weekday last week
 * (a Wednesday is not a Sunday), any other range against the stretch just
 * before it. "All" has nothing before it.
 */
export function bentoPreviousBounds(range: BentoRange, nowMs: number): { fromMs: number; toMs: number; label: string } | null {
  if (range === "all") return null;
  const { fromMs, toMs } = bentoRangeBounds(range, nowMs);
  if (range === "today") return { fromMs: fromMs - 7 * DAY_MS, toMs: toMs - 7 * DAY_MS, label: "vs the same day last week" };
  const span = toMs - fromMs;
  return { fromMs: fromMs - span, toMs: fromMs, label: `vs the ${range.replace("d", "")} days before` };
}

/** "online" / "home_visit" / null (not known) to the filter's words. */
export function modeMatches(filter: BentoMode, mode: "online" | "home_visit" | null): boolean {
  if (filter === "all") return true;
  if (mode === null) return false;
  return filter === "home" ? mode === "home_visit" : mode === "online";
}

/** An ISO country code (null means priced at home, India) against the filter. */
export function countryMatches(filter: BentoCountry, country: string | null | undefined): boolean {
  if (filter === "all") return true;
  const india = !country || country.toUpperCase() === "IN";
  return filter === "india" ? india : !india;
}

// ---------------------------------------------------------------- widgets

export type BentoSpan = 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;
export type BentoTint = "card" | "indigo" | "teal" | "sand" | "slate";

export const BENTO_WIDGET_IDS = [
  "moneyHero", "orders", "goals", "liveNow", "today", "unassigned", "owed", "moneyIn", "moneyStatus",
  "refunds", "abandoned", "recs", "clinical", "trustedPatients", "packages", "notesOverdue",
  "sessions", "moneyOut", "payLater", "settlements", "pl", "business", "healthReviews",
  "payouts", "modes", "approvals", "locations", "sources", "actions", "dashboards",
  "feed", "ratings", "dashRecords", "referrals", "availability", "people", "profileChanges", "risk",
  "grievances", "deletions", "downloads", "adminActivity", "declined", "consents", "conditions",
  "condCountry", "homeAreas", "pricing", "waitlist", "messages", "announcements", "promos", "ops",
  "searchOverview", "searchQueries", "searchPages", "searchWhere", "searchIndex",
  "anGross", "anReturning", "anCompleted", "anOrders", "anSales", "anBreakdown",
  "anByType", "anAverage", "anByCondition", "anVisits", "anConversion", "anFunnel",
  "anDevices", "anPlaces", "anLanding", "anCohorts", "anPromo",
  "kpSales", "kpVisits", "kpPaid", "regByDay", "sessByCondition",
] as const;
export type BentoWidgetId = (typeof BENTO_WIDGET_IDS)[number];

export function isBentoWidgetId(value: unknown): value is BentoWidgetId {
  return typeof value === "string" && (BENTO_WIDGET_IDS as readonly string[]).includes(value);
}

/** Analytics' headline figures: short cards, four across, two across on a phone. */
export const BENTO_KPI_WIDGETS: BentoWidgetId[] = ["kpSales", "kpVisits", "anOrders", "kpPaid"];

type Tile = [id: BentoWidgetId, span: BentoSpan, tint?: BentoTint];
type WidgetSection = Exclude<BentoSection, "overview">;

/**
 * Every widget, once, in the section it belongs to: row by row, each row
 * twelve columns wide, cards of a like height side by side. One tint only, on
 * Money in: everywhere else colour is kept for what needs a person.
 */
const SECTION_ROWS: Record<WidgetSection, Tile[][]> = {
  analytics: [
    [["kpSales", 3], ["kpVisits", 3], ["anOrders", 3], ["kpPaid", 3]],
    [["anSales", 8], ["anBreakdown", 4]],
    [["anVisits", 6], ["anFunnel", 6]],
    [["locations", 4], ["sources", 4], ["anByCondition", 4]],
    [["anAverage", 6], ["anCompleted", 6]],
    [["anByType", 12]],
  ],
  // Not widgets: one screen of its own, read by itself (statsLive.ts).
  liveview: [],
  // Under the list of visitors (statsPeople.ts): what they and the people signed in did, taken together.
  visitors: [
    [["liveNow", 6], ["actions", 6]],
    [["dashboards", 6], ["feed", 6]],
    [["dashRecords", 12]],
  ],
  // Under the list of who registered.
  registrations: [
    [["regByDay", 6], ["people", 6]],
    [["approvals", 4], ["trustedPatients", 4], ["declined", 4]],
  ],
  // What only Reports shows; its list (statsReports.ts) also opens cards of other sections.
  reports: [
    [["anGross", 6], ["anConversion", 6]],
    [["anReturning", 6], ["anPromo", 6]],
    [["anPlaces", 4], ["anLanding", 4], ["anDevices", 4]],
    [["anCohorts", 12]],
    [["sessByCondition", 12]],
    [["searchOverview", 6], ["searchIndex", 6]],
    [["searchQueries", 6], ["searchPages", 6]],
    [["searchWhere", 12]],
  ],
  // Not widgets: a list of the clinic's own values (statsSettings.ts).
  settings: [],
  sessions: [
    [["today", 4], ["unassigned", 4], ["notesOverdue", 4]],
    [["sessions", 12]],
    [["availability", 6], ["modes", 6]],
    [["packages", 4], ["recs", 4], ["clinical", 4]],
    [["ratings", 6], ["referrals", 6]],
  ],
  money: [
    [["moneyHero", 6, "teal"], ["orders", 6]],
    [["owed", 4], ["payLater", 4], ["moneyOut", 4]],
    [["moneyIn", 8], ["goals", 4]],
    [["refunds", 6], ["moneyStatus", 6]],
    [["payouts", 4], ["abandoned", 4], ["settlements", 4]],
    [["pl", 4], ["business", 8]],
  ],
  catalog: [
    [["conditions", 6], ["condCountry", 6]],
    [["homeAreas", 4], ["waitlist", 4], ["pricing", 4]],
    [["promos", 12]],
  ],
  trust: [
    [["risk", 4], ["grievances", 4], ["deletions", 4]],
    [["profileChanges", 6], ["healthReviews", 6]],
    [["downloads", 4], ["consents", 4], ["adminActivity", 4]],
  ],
  health: [[["ops", 4], ["messages", 4], ["announcements", 4]]],
};

const TILES = new Map(
  Object.values(SECTION_ROWS).flat(2).map(([id, span, tint]) => [id, { span, tint: tint ?? ("card" as BentoTint) }])
);

/** The same on a tablet, six columns across: a half or the full width, and a card left alone in its row takes all of it. */
export function bentoTabletSpans(spans: readonly BentoSpan[]): (3 | 6)[] {
  const out: (3 | 6)[] = [];
  let open = -1;
  spans.forEach((s, i) => {
    if (s <= 4) {
      out.push(3);
      open = open < 0 ? i : -1;
    } else {
      if (open >= 0) out[open] = 6;
      open = -1;
      out.push(6);
    }
  });
  if (open >= 0) out[open] = 6;
  return out;
}

/** Every widget, in each section's own order (the order its page lists them). */
export const BENTO_SECTION_WIDGETS = Object.fromEntries(
  Object.entries(SECTION_ROWS).map(([section, rows]) => [section, rows.flat().map(([id]) => id)])
) as Record<WidgetSection, BentoWidgetId[]>;

/**
 * Widths that leave no hole: walks the cards into rows of twelve and widens
 * the ones in a row that would fall short. The rows above already add up; this
 * is for a section missing a card or two (Google not connected yet).
 */
export function bentoFillRows<T extends { span: BentoSpan }>(tiles: readonly T[]): T[] {
  const out: T[] = [];
  let row: T[] = [];
  const close = () => {
    const left = 12 - row.reduce((s, t) => s + t.span, 0);
    const even = row.every((t) => t.span === row[0].span) && 12 % row.length === 0;
    row.forEach((t, i) => out.push({ ...t, span: (even ? 12 / row.length : t.span + (i === row.length - 1 ? left : 0)) as BentoSpan }));
    row = [];
  };
  for (const t of tiles) {
    if (row.reduce((s, x) => s + x.span, 0) + t.span > 12) close();
    row.push(t);
  }
  if (row.length) close();
  return out;
}

/** The section a widget lives in, which its arrow opens. */
export function bentoWidgetSection(id: BentoWidgetId): WidgetSection {
  for (const [section, ids] of Object.entries(BENTO_SECTION_WIDGETS)) {
    if (ids.includes(id)) return section as WidgetSection;
  }
  return "visitors";
}

export const BENTO_WIDGET_TITLES: Record<BentoWidgetId, string> = {
  moneyHero: "Money in",
  goals: "This month's goals",
  orders: "Online payments",
  liveNow: "On the site now",
  today: "Sessions today",
  unassigned: "No therapist yet",
  owed: "You owe",
  moneyIn: "Money in by kind",
  moneyStatus: "Where payments stand",
  refunds: "Refunds",
  abandoned: "Started, didn't pay",
  recs: "Programmes suggested",
  clinical: "How patients are doing",
  trustedPatients: "Trusted patients",
  packages: "Programmes & visit packs",
  notesOverdue: "Session notes missing",
  sessions: "Sessions booked",
  moneyOut: "Money out",
  payLater: "Patients owe",
  settlements: "Reaching your bank",
  pl: "Profit & loss",
  business: "Business health",
  healthReviews: "Health Profiles to check",
  payouts: "Therapist payouts",
  modes: "Online vs home visit",
  approvals: "Waiting for approval",
  locations: "Visits by city",
  sources: "Visits by source",
  actions: "What visitors did",
  dashboards: "Who used their dashboard",
  feed: "Recent activity",
  ratings: "Ratings & feedback",
  dashRecords: "What they did there",
  referrals: "Hospital referrals",
  availability: "Therapists' availability",
  people: "People registered",
  profileChanges: "Profile changes to check",
  risk: "Safety flags",
  grievances: "Complaints",
  deletions: "Account deletion requests",
  downloads: "Data downloads",
  adminActivity: "What admins did",
  declined: "Declined applications",
  consents: "Permissions given",
  conditions: "Conditions",
  condCountry: "Conditions by country",
  homeAreas: "Home-visit locations",
  pricing: "Prices by country",
  waitlist: "Home-visit waitlist",
  messages: "Emails & WhatsApp",
  announcements: "Announcements",
  promos: "Promo codes",
  ops: "Is everything working?",
  searchOverview: "Google search performance",
  searchQueries: "Top search queries",
  searchPages: "Top pages in search",
  searchWhere: "Search by country & device",
  searchIndex: "Pages Google has indexed",
  anGross: "Sales before discounts, by day",
  anReturning: "New and returning patients",
  anCompleted: "Sessions completed by day",
  anOrders: "Payments",
  anSales: "Total sales by day",
  anBreakdown: "How the total adds up",
  anByType: "Sales by type",
  anAverage: "Average payment by day",
  anByCondition: "Sales by condition",
  anVisits: "Visits by day",
  anConversion: "How many finish paying",
  anFunnel: "From visit to payment",
  anDevices: "Visits by device",
  anPlaces: "Visits by country",
  anLanding: "Visits by first page",
  anCohorts: "Patients who came back",
  anPromo: "Sales by promo code",
  kpSales: "Total sales",
  kpVisits: "Visits",
  kpPaid: "Visits that paid",
  regByDay: "Registrations by day",
  sessByCondition: "Sessions by condition",
};

/**
 * The cards under Today's own screen, as shipped: what a person has to act
 * on, and how the month is going. Sales, visits and who is here are already
 * at the top of the page, so they are not repeated. Anything else is one tap
 * away in its own section, or added with Edit.
 */
export const BENTO_HOME: { id: BentoWidgetId; span: BentoSpan; tint: BentoTint }[] = [
  { id: "today", span: 4, tint: "card" }, { id: "unassigned", span: 4, tint: "sand" }, { id: "goals", span: 4, tint: "card" },
  { id: "owed", span: 6, tint: "card" }, { id: "payLater", span: 6, tint: "card" },
];

/** Widgets that live in their own section and join Home only when added. */
export const BENTO_NOT_HOME: BentoWidgetId[] = BENTO_WIDGET_IDS.filter((id) => !BENTO_HOME.some((w) => w.id === id));

/** Home on a phone: what needs a person before what is only good to know. */
export const BENTO_HOME_COMPACT: BentoWidgetId[] = ["today", "unassigned", "owed", "payLater", "goals"];

/**
 * Home as a phone stacks it: the essentials in BENTO_HOME_COMPACT's order,
 * then anything else (pinned widgets) in the page's own order.
 */
export function bentoPhoneStack(ids: readonly BentoWidgetId[]): BentoWidgetId[] {
  const rank = (id: BentoWidgetId) => {
    const i = BENTO_HOME_COMPACT.indexOf(id);
    return i < 0 ? BENTO_HOME_COMPACT.length : i;
  };
  return ids.map((id, i) => ({ id, i })).sort((a, b) => rank(a.id) - rank(b.id) || a.i - b.i).map((x) => x.id);
}

/** The tile a widget gets in its own section, and when it is added to Home. */
export function bentoTile(id: BentoWidgetId): { span: BentoSpan; tint: BentoTint } {
  return TILES.get(id) ?? { span: 6, tint: "card" };
}

/** The widgets a page shows, in order: Home and whatever was added to it, or a section's own list. */
export function bentoVisibleWidgets(section: BentoSection, pinned: readonly BentoWidgetId[]): BentoWidgetId[] {
  if (section !== "overview") return BENTO_SECTION_WIDGETS[section];
  return [...BENTO_HOME.map((w) => w.id), ...pinned.filter((id) => BENTO_NOT_HOME.includes(id))];
}

/** The pins saved in this browser, read defensively: anything odd is dropped. */
export function parsePinnedWidgets(raw: string | null): BentoWidgetId[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: BentoWidgetId[] = [];
    for (const v of parsed) if (isBentoWidgetId(v) && BENTO_NOT_HOME.includes(v) && !out.includes(v)) out.push(v);
    return out;
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------- names

/**
 * A person's name as the page shows it: the first
 * letter of each word and three dots ("A••• R•••"), a "Dr. " kept in front.
 * An empty or missing name reads "Someone".
 */
export function maskName(name: string | null | undefined): string {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return "Someone";
  const dr = /^dr\.?\s+/i.test(trimmed);
  const rest = trimmed.replace(/^dr\.?\s+/i, "");
  const words = rest.split(/\s+/).filter(Boolean).slice(0, 2);
  const masked = words.map((w) => `${Array.from(w)[0]?.toUpperCase() ?? ""}•••`).join(" ");
  return dr ? `Dr. ${masked}` : masked;
}

/** A therapist's name, masked, always with the "Dr." the canvas shows. */
export function maskTherapist(name: string | null | undefined): string {
  const masked = maskName(name);
  if (masked === "Someone") return "A therapist";
  return masked.startsWith("Dr. ") ? masked : `Dr. ${masked}`;
}

// ---------------------------------------------------------------- Home, as edited

/**
 * The sizes a widget can take on Home in Edit mode, as columns of 12. A
 * tablet and a phone fold these the way they fold every tile.
 */
export const HOME_SIZES = [
  { key: "s", label: "S", name: "Small", span: 3 },
  { key: "m", label: "M", name: "Medium", span: 6 },
  { key: "l", label: "L", name: "Large", span: 8 },
  { key: "xl", label: "Full", name: "Full width", span: 12 },
] as const satisfies readonly { key: string; label: string; name: string; span: BentoSpan }[];

/** One widget on Home: which one, and how wide (columns of 12). */
export type HomeItem = { id: BentoWidgetId; span: BentoSpan };

/**
 * Home as this browser has arranged it. `custom` is false while it is still
 * the chosen default, which keeps the phone's shorter Home; once the viewer
 * has edited it, every device shows exactly what they chose.
 */
export type HomeLayout = { custom: boolean; items: HomeItem[] };

/** The widths a saved Home may hold; the ones between only ever close a row. */
const SPANS: readonly BentoSpan[] = [3, 4, 5, 6, 7, 8, 12];

/** Home as shipped. */
export function defaultHomeLayout(): HomeLayout {
  return {
    custom: false,
    items: BENTO_HOME.map((w) => ({ id: w.id, span: w.span })),
  };
}

/**
 * The layout saved in this browser, read defensively: an unknown widget, a
 * repeat or an odd width is dropped rather than trusted. With nothing saved,
 * the widgets pinned before Edit mode existed (`legacyPins`) follow the
 * default ones, so nobody loses what they had pinned.
 */
export function parseHomeLayout(raw: string | null, legacyPins: string | null = null): HomeLayout {
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      const list = parsed && typeof parsed === "object" && Array.isArray((parsed as { items?: unknown }).items) ? (parsed as { items: unknown[] }).items : null;
      if (list) {
        const items: HomeItem[] = [];
        for (const v of list) {
          if (!v || typeof v !== "object") continue;
          const { id, span } = v as { id?: unknown; span?: unknown };
          if (!isBentoWidgetId(id) || items.some((x) => x.id === id)) continue;
          items.push({ id, span: SPANS.includes(span as BentoSpan) ? (span as BentoSpan) : bentoTile(id).span });
        }
        return { custom: true, items };
      }
    } catch {
      // Unreadable: fall through to the default.
    }
  }
  const pins = parsePinnedWidgets(legacyPins);
  const home = defaultHomeLayout();
  return { custom: false, items: [...home.items, ...pins.map((id) => ({ id, span: bentoTile(id).span }))] };
}

/** What goes into this browser's storage for a layout. */
export function serializeHomeLayout(layout: HomeLayout): string {
  return JSON.stringify({ v: 1, items: layout.items.map(({ id, span }) => ({ id, span })) });
}

function edited(items: HomeItem[]): HomeLayout {
  return { custom: true, items };
}

/** Moves a widget one place earlier (-1) or later (+1); at an end it stays. */
export function moveHomeItem(layout: HomeLayout, id: BentoWidgetId, delta: -1 | 1): HomeLayout {
  const i = layout.items.findIndex((x) => x.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= layout.items.length) return layout;
  const items = [...layout.items];
  [items[i], items[j]] = [items[j], items[i]];
  return edited(items);
}

/** Moves a widget to just before another (a drag dropped on that card). */
export function moveHomeItemBefore(layout: HomeLayout, id: BentoWidgetId, beforeId: BentoWidgetId): HomeLayout {
  if (id === beforeId) return layout;
  const moving = layout.items.find((x) => x.id === id);
  if (!moving || !layout.items.some((x) => x.id === beforeId)) return layout;
  const rest = layout.items.filter((x) => x.id !== id);
  const at = rest.findIndex((x) => x.id === beforeId);
  return edited([...rest.slice(0, at), moving, ...rest.slice(at)]);
}

export function removeHomeItem(layout: HomeLayout, id: BentoWidgetId): HomeLayout {
  if (!layout.items.some((x) => x.id === id)) return layout;
  return edited(layout.items.filter((x) => x.id !== id));
}

/** Adds a widget at the end of Home, at its usual width. */
export function addHomeItem(layout: HomeLayout, id: BentoWidgetId): HomeLayout {
  if (layout.items.some((x) => x.id === id)) return layout;
  return edited([...layout.items, { id, span: bentoTile(id).span }]);
}

export function resizeHomeItem(layout: HomeLayout, id: BentoWidgetId, span: BentoSpan): HomeLayout {
  if (!SPANS.includes(span)) return layout;
  return edited(layout.items.map((x) => (x.id === id ? { ...x, span } : x)));
}

/** The size button a width lights up: the nearest of S, M, L, Full. */
export function homeSizeOf(span: BentoSpan): (typeof HOME_SIZES)[number]["key"] {
  let best: (typeof HOME_SIZES)[number] = HOME_SIZES[0];
  for (const s of HOME_SIZES) if (Math.abs(s.span - span) < Math.abs(best.span - span)) best = s;
  return best.key;
}

/** Every widget not on Home, by the section it lives in, for "Add widgets". */
export function widgetsOffHome(layout: HomeLayout): { section: WidgetSection; ids: BentoWidgetId[] }[] {
  const on = new Set(layout.items.map((x) => x.id));
  const out: { section: WidgetSection; ids: BentoWidgetId[] }[] = [];
  for (const [section, ids] of Object.entries(BENTO_SECTION_WIDGETS) as [WidgetSection, BentoWidgetId[]][]) {
    const off = ids.filter((id) => !on.has(id));
    if (off.length) out.push({ section, ids: off });
  }
  return out;
}

/** Whether a layout is the same as the default (Reset has nothing to do). */
export function isDefaultHomeLayout(layout: HomeLayout): boolean {
  const d = defaultHomeLayout().items;
  return layout.items.length === d.length && layout.items.every((x, i) => x.id === d[i].id && x.span === d[i].span);
}
