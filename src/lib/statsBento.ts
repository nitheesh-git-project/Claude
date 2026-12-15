// The stats page's Bento layout (/stats, behind its door): which widgets
// exist, which section each lives in, how wide each tile is, and the three
// filters every widget reads (time range, mode, country).
//
// Dependency-free so the layout and the filter maths can be tested without
// rendering. The figures themselves are built in statsBentoWidgets.ts.

export const BENTO_SECTIONS = [
  { id: "overview", label: "Overview" },
  { id: "live", label: "Live" },
  { id: "people", label: "People" },
  { id: "sessions", label: "Sessions" },
  { id: "money", label: "Money" },
  { id: "catalog", label: "Catalog & pricing" },
  { id: "trust", label: "Trust & safety" },
  { id: "settings", label: "Settings" },
  { id: "health", label: "System health" },
] as const;

export type BentoSection = (typeof BENTO_SECTIONS)[number]["id"];

export function parseBentoSection(value: unknown): BentoSection {
  return BENTO_SECTIONS.some((s) => s.id === value) ? (value as BentoSection) : "overview";
}

export function bentoSectionLabel(section: BentoSection): string {
  return BENTO_SECTIONS.find((s) => s.id === section)?.label ?? "Overview";
}

/** What each sidebar number counts, said beside it ("8 unassigned"). */
export const BADGE_MEANINGS: Partial<Record<string, string>> = {
  money: "taken today",
  live: "active now",
  people: "waiting for approval",
  sessions: "unassigned",
  trust: "open",
  catalog: "conditions on sale",
  health: "failed payments in 24 hours",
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

/** A preset range, or dates the viewer picked (`?range=custom&from=&to=`). */
export type BentoRangeKey = BentoRange | "custom";

/** Picked dates, whole IST days, both ends included: "YYYY-MM-DD". */
export type BentoCustomRange = { from: string; to: string };

export type BentoFilters = { range: BentoRangeKey; mode: BentoMode; country: BentoCountry; custom?: BentoCustomRange | null };

export const DEFAULT_BENTO_FILTERS: BentoFilters = { range: "today", mode: "all", country: "all" };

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
  return pick(BENTO_RANGES, value, "today");
}
export function parseBentoMode(value: unknown): BentoMode {
  return pick(BENTO_MODES, value, "all");
}
export function parseBentoCountry(value: unknown): BentoCountry {
  return pick(BENTO_COUNTRIES, value, "all");
}

/** The IST calendar date of an instant, "YYYY-MM-DD". */
export function istDateKey(ms: number): string {
  return new Date(istDayStart(ms) + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Midnight IST of a "YYYY-MM-DD", or null for anything that is not a real date. */
export function istDayStartOfKey(key: unknown): number | null {
  if (typeof key !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const utc = Date.parse(`${key}T00:00:00Z`);
  if (!Number.isFinite(utc) || new Date(utc).toISOString().slice(0, 10) !== key) return null;
  return utc - IST_OFFSET_MS;
}

/** The earliest and latest date a custom range may name, as of now. */
export function customRangeLimits(nowMs: number): { min: string; max: string } {
  const today = istDayStart(nowMs);
  return { min: istDateKey(today - (CUSTOM_RANGE_MAX_DAYS - 1) * DAY_MS), max: istDateKey(today) };
}

/**
 * Picked dates, checked: real dates, in order, inside the window the page can
 * count. Anything else is null and the page keeps its preset range -- a
 * hand-edited link never shows a stretch the page would undercount.
 */
export function parseCustomRange(from: unknown, to: unknown, nowMs: number): BentoCustomRange | null {
  const a = istDayStartOfKey(from);
  const b = istDayStartOfKey(to);
  if (a === null || b === null || a > b) return null;
  const { min, max } = customRangeLimits(nowMs);
  const lo = istDayStartOfKey(min) as number;
  const hi = istDayStartOfKey(max) as number;
  if (a < lo || b > hi) return null;
  return { from: from as string, to: to as string };
}

/** The page's filters from its query string (or the report's body). */
export function parseBentoFilters(get: (key: string) => unknown, nowMs: number): BentoFilters {
  const mode = parseBentoMode(get("mode"));
  const country = parseBentoCountry(get("country"));
  if (get("range") === "custom") {
    const custom = parseCustomRange(get("from"), get("to"), nowMs);
    if (custom) return { range: "custom", mode, country, custom };
  }
  return { range: parseBentoRange(get("range")), mode, country };
}

function customDays(c: BentoCustomRange): number {
  return Math.round(((istDayStartOfKey(c.to) as number) - (istDayStartOfKey(c.from) as number)) / DAY_MS) + 1;
}

/** "3 Nov" from "2026-11-03", in the clinic's words. */
function dayWords(key: string): string {
  const [, m, d] = key.split("-").map(Number);
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m - 1];
  return `${d} ${month}`;
}

/** "3 Nov – 15 Nov", or "3 Nov" for one day. */
export function customRangeLabel(c: BentoCustomRange): string {
  return c.from === c.to ? dayWords(c.from) : `${dayWords(c.from)} – ${dayWords(c.to)}`;
}

/** The range's name for a heading: "Last 7 days", "3 Nov – 15 Nov". */
export function bentoFiltersLabel(f: BentoFilters): string {
  if (f.range === "custom" && f.custom) return customRangeLabel(f.custom);
  return bentoRangeLabel(f.range === "custom" ? "today" : f.range);
}

/** The range inside a sentence: "in 7 days", "between 3 Nov and 15 Nov", "on 3 Nov". */
export function bentoFiltersNoun(f: BentoFilters): string {
  if (f.range === "custom" && f.custom) {
    return f.custom.from === f.custom.to ? `on ${dayWords(f.custom.from)}` : `between ${dayWords(f.custom.from)} and ${dayWords(f.custom.to)}`;
  }
  return bentoRangeNoun(f.range === "custom" ? "today" : f.range);
}

/** A file-name-safe word for the range: "7d", "2026-11-03-to-2026-11-15". */
export function bentoFiltersSlug(f: BentoFilters): string {
  if (f.range === "custom" && f.custom) return f.custom.from === f.custom.to ? f.custom.from : `${f.custom.from}-to-${f.custom.to}`;
  return f.range === "custom" ? "today" : f.range;
}

/** The instants the filters cover: a preset, or the picked days. */
export function bentoFilterBounds(f: BentoFilters, nowMs: number): { fromMs: number; toMs: number } {
  if (f.range === "custom" && f.custom) {
    return { fromMs: istDayStartOfKey(f.custom.from) as number, toMs: (istDayStartOfKey(f.custom.to) as number) + DAY_MS };
  }
  return bentoRangeBounds(f.range === "custom" ? "today" : f.range, nowMs);
}

/** What the filters' stretch is compared with; picked days against as many days just before. */
export function bentoFilterPreviousBounds(f: BentoFilters, nowMs: number): { fromMs: number; toMs: number; label: string } | null {
  if (f.range === "custom" && f.custom) {
    const { fromMs, toMs } = bentoFilterBounds(f, nowMs);
    const n = customDays(f.custom);
    return { fromMs: fromMs - (toMs - fromMs), toMs: fromMs, label: n === 1 ? "vs the day before" : `vs the ${n} days before` };
  }
  return bentoPreviousBounds(f.range === "custom" ? "today" : f.range, nowMs);
}

/** How many whole days the filters cover, capped for a chart (All counts 30). */
export function bentoFilterDays(f: BentoFilters): number {
  if (f.range === "custom" && f.custom) return customDays(f.custom);
  if (f.range === "today" || f.range === "custom") return 1;
  if (f.range === "all") return 30;
  return Number(f.range.replace("d", ""));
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

export type BentoSpan = 3 | 4 | 5 | 6 | 7 | 8 | 12;
export type BentoTint = "card" | "indigo" | "teal" | "sand" | "slate";

export type BentoWidgetMeta = {
  id: BentoWidgetId;
  title: string;
  /** The section the widget's arrow opens. */
  section: Exclude<BentoSection, "overview">;
  /** Where else it is listed (Trusted codes sit under People and Trust). */
  alsoIn?: Exclude<BentoSection, "overview">[];
};

export const BENTO_WIDGET_IDS = [
  "moneyHero", "orders", "goals", "liveNow", "today", "unassigned", "owed", "moneyIn", "moneyStatus",
  "refunds", "abandoned", "trusted", "recs", "clinical", "trustedPatients", "packages", "notesOverdue",
  "sessions", "funnel", "moneyOut", "payLater", "settlements", "pl", "business", "healthReviews",
  "payouts", "modes", "approvals", "countries", "locations", "sources", "actions", "dashboards",
  "feed", "ratings", "dashRecords", "referrals", "availability", "people", "profileChanges", "risk",
  "grievances", "deletions", "downloads", "adminActivity", "declined", "consents", "conditions",
  "condCountry", "homeAreas", "pricing", "waitlist", "messages", "announcements", "promos", "ops",
  "settings", "searchOverview", "searchQueries", "searchPages", "searchWhere", "searchIndex",
] as const;
export type BentoWidgetId = (typeof BENTO_WIDGET_IDS)[number];

export function isBentoWidgetId(value: unknown): value is BentoWidgetId {
  return typeof value === "string" && (BENTO_WIDGET_IDS as readonly string[]).includes(value);
}

/** Every widget, in each section's own order (the order its page lists them). */
export const BENTO_SECTION_WIDGETS: Record<Exclude<BentoSection, "overview">, BentoWidgetId[]> = {
  live: ["liveNow", "locations", "countries", "sources", "searchOverview", "searchIndex", "searchQueries", "searchPages", "searchWhere", "actions", "dashboards", "dashRecords", "feed", "funnel"],
  people: ["people", "approvals", "healthReviews", "profileChanges", "declined", "referrals", "trusted", "trustedPatients", "ratings"],
  sessions: ["sessions", "today", "unassigned", "notesOverdue", "recs", "packages", "availability", "modes", "clinical"],
  money: ["moneyHero", "orders", "goals", "owed", "moneyIn", "moneyStatus", "refunds", "abandoned", "moneyOut", "payLater", "settlements", "pl", "business", "payouts"],
  catalog: ["conditions", "condCountry", "homeAreas", "waitlist", "pricing", "promos"],
  trust: ["risk", "grievances", "deletions", "downloads", "trusted", "trustedPatients", "adminActivity", "consents"],
  settings: ["settings", "announcements"],
  health: ["ops", "messages"],
};

/** The section a widget's arrow opens: the first one that lists it. */
export function bentoWidgetSection(id: BentoWidgetId): Exclude<BentoSection, "overview"> {
  for (const [section, ids] of Object.entries(BENTO_SECTION_WIDGETS)) {
    if (ids.includes(id)) return section as Exclude<BentoSection, "overview">;
  }
  return "live";
}

export const BENTO_WIDGET_TITLES: Record<BentoWidgetId, string> = {
  moneyHero: "Money in",
  goals: "This month's goals",
  orders: "Orders",
  liveNow: "Live visitors",
  today: "Sessions today",
  unassigned: "Unassigned sessions",
  owed: "Owed to therapists",
  moneyIn: "Revenue from patients",
  moneyStatus: "Every money status",
  refunds: "Refunds",
  abandoned: "Abandoned checkouts",
  trusted: "Trusted patient codes",
  recs: "Session recommendations",
  clinical: "Clinical outcomes",
  trustedPatients: "Trusted patients",
  packages: "Programmes & packages",
  notesOverdue: "Session notes overdue",
  sessions: "Sessions booked",
  funnel: "Visit to first payment",
  moneyOut: "Money out",
  payLater: "Patients owe",
  settlements: "Razorpay settlements",
  pl: "Profit & loss",
  business: "Business health",
  healthReviews: "Health Profile reviews",
  payouts: "Therapist payouts",
  modes: "Online vs home visit",
  approvals: "Pending approval",
  countries: "Visitor countries",
  locations: "Where visitors are",
  sources: "How visitors found us",
  actions: "What visitors did",
  dashboards: "In their dashboards",
  feed: "Recent activity",
  ratings: "Ratings & feedback",
  dashRecords: "What people did in their dashboards",
  referrals: "Hospital referrals",
  availability: "Therapists' availability",
  people: "Registered",
  profileChanges: "Profile change requests",
  risk: "Risk & safety",
  grievances: "Grievances",
  deletions: "Account deletion requests",
  downloads: "Data downloads",
  adminActivity: "Admin activity",
  declined: "Declined applications",
  consents: "Consents",
  conditions: "Conditions",
  condCountry: "Conditions by country",
  homeAreas: "Home-visit locations",
  pricing: "Prices & areas by country",
  waitlist: "Home-visit waitlist",
  messages: "Emails & WhatsApp",
  announcements: "Announcements",
  promos: "Promo codes",
  ops: "System health",
  settings: "Every admin setting",
  searchOverview: "Google search performance",
  searchQueries: "Top search queries",
  searchPages: "Top pages in search",
  searchWhere: "Search by country & device",
  searchIndex: "Pages Google has indexed",
};

/**
 * Home, in the chosen Bento order, with each tile's width (of 12 columns) and
 * tint. A widget listed in BENTO_NOT_HOME keeps its place here but only shows
 * on Home once it has been pinned with "Add widget".
 */
export const BENTO_HOME: { id: BentoWidgetId; span: BentoSpan; tint: BentoTint }[] = [
  { id: "moneyHero", span: 6, tint: "teal" }, { id: "orders", span: 6, tint: "card" },
  { id: "liveNow", span: 3, tint: "indigo" }, { id: "today", span: 3, tint: "card" }, { id: "unassigned", span: 3, tint: "sand" }, { id: "owed", span: 3, tint: "teal" },
  { id: "goals", span: 4, tint: "teal" }, { id: "moneyIn", span: 8, tint: "card" },
  { id: "moneyStatus", span: 4, tint: "teal" }, { id: "trusted", span: 8, tint: "card" },
  { id: "refunds", span: 8, tint: "card" }, { id: "abandoned", span: 4, tint: "sand" },
  { id: "recs", span: 6, tint: "card" }, { id: "clinical", span: 6, tint: "teal" },
  { id: "trustedPatients", span: 6, tint: "card" }, { id: "packages", span: 3, tint: "card" }, { id: "notesOverdue", span: 3, tint: "sand" },
  { id: "sessions", span: 8, tint: "card" }, { id: "funnel", span: 4, tint: "indigo" },
  { id: "moneyOut", span: 3, tint: "card" }, { id: "payLater", span: 3, tint: "sand" }, { id: "settlements", span: 3, tint: "teal" }, { id: "pl", span: 3, tint: "card" },
  { id: "business", span: 8, tint: "card" }, { id: "healthReviews", span: 4, tint: "sand" },
  { id: "payouts", span: 5, tint: "card" }, { id: "modes", span: 4, tint: "card" }, { id: "approvals", span: 3, tint: "sand" },
  { id: "countries", span: 3, tint: "indigo" }, { id: "locations", span: 3, tint: "card" }, { id: "sources", span: 3, tint: "card" }, { id: "actions", span: 3, tint: "card" },
  { id: "dashboards", span: 4, tint: "indigo" }, { id: "feed", span: 5, tint: "card" }, { id: "ratings", span: 3, tint: "sand" },
  { id: "dashRecords", span: 8, tint: "card" }, { id: "referrals", span: 4, tint: "indigo" },
  { id: "availability", span: 6, tint: "card" }, { id: "people", span: 3, tint: "sand" }, { id: "profileChanges", span: 3, tint: "card" },
  { id: "risk", span: 3, tint: "slate" }, { id: "grievances", span: 3, tint: "card" }, { id: "deletions", span: 3, tint: "card" }, { id: "downloads", span: 3, tint: "card" },
  { id: "adminActivity", span: 6, tint: "card" }, { id: "declined", span: 3, tint: "sand" }, { id: "consents", span: 3, tint: "card" },
  { id: "conditions", span: 6, tint: "card" }, { id: "condCountry", span: 6, tint: "card" },
  { id: "homeAreas", span: 6, tint: "teal" }, { id: "pricing", span: 6, tint: "card" },
  { id: "waitlist", span: 4, tint: "sand" }, { id: "messages", span: 4, tint: "card" }, { id: "announcements", span: 4, tint: "indigo" },
  { id: "promos", span: 7, tint: "card" }, { id: "ops", span: 5, tint: "indigo" },
  { id: "settings", span: 12, tint: "card" },
  { id: "searchOverview", span: 6, tint: "indigo" }, { id: "searchIndex", span: 6, tint: "card" },
  { id: "searchQueries", span: 6, tint: "card" }, { id: "searchPages", span: 6, tint: "card" },
  { id: "searchWhere", span: 12, tint: "card" },
];

/** Widgets that live in their own section and join Home only when pinned. */
export const BENTO_NOT_HOME: BentoWidgetId[] = [
  "dashRecords", "healthReviews", "declined", "referrals", "trustedPatients", "notesOverdue", "packages", "refunds",
  "abandoned", "business", "waitlist", "adminActivity", "consents", "settings", "announcements", "messages",
  "searchOverview", "searchQueries", "searchPages", "searchWhere", "searchIndex",
];

/**
 * On a phone or tablet Home keeps to the essentials (plus anything pinned),
 * and on a phone stacks them in this order -- what needs a person first --
 * rather than the wide screen's left-to-right reading order.
 */
export const BENTO_HOME_COMPACT: BentoWidgetId[] = [
  "moneyHero", "goals", "today", "unassigned", "orders", "liveNow", "owed", "moneyIn", "moneyStatus", "recs", "trusted", "feed",
];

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

/** The tile a widget gets in its own section: as on Home, or a sensible width. */
export function bentoTile(id: BentoWidgetId): { span: BentoSpan; tint: BentoTint } {
  const home = BENTO_HOME.find((w) => w.id === id);
  return home ? { span: home.span, tint: home.tint } : { span: 6, tint: "card" };
}

/**
 * The widgets a page shows, in order. Home: everything not held back, plus
 * whatever has been pinned. A section: its own list.
 */
export function bentoVisibleWidgets(section: BentoSection, pinned: readonly BentoWidgetId[], compact: boolean): BentoWidgetId[] {
  if (section !== "overview") return BENTO_SECTION_WIDGETS[section];
  return BENTO_HOME.map((w) => w.id).filter((id) => {
    if (pinned.includes(id)) return true;
    if (BENTO_NOT_HOME.includes(id)) return false;
    return compact ? BENTO_HOME_COMPACT.includes(id) : true;
  });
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

const SPANS: readonly BentoSpan[] = [3, 4, 5, 6, 7, 8, 12];

/** Home as shipped: the chosen Bento order, without the held-back widgets. */
export function defaultHomeLayout(): HomeLayout {
  return {
    custom: false,
    items: BENTO_HOME.filter((w) => !BENTO_NOT_HOME.includes(w.id)).map((w) => ({ id: w.id, span: w.span })),
  };
}

/**
 * The layout saved in this browser, read defensively: an unknown widget, a
 * repeat or an odd width is dropped rather than trusted. With nothing saved,
 * the widgets pinned before Edit mode existed (`legacyPins`) join the default
 * at their usual place, so nobody loses what they had pinned.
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
  if (pins.length === 0) return defaultHomeLayout();
  return {
    custom: false,
    items: BENTO_HOME.filter((w) => !BENTO_NOT_HOME.includes(w.id) || pins.includes(w.id)).map((w) => ({ id: w.id, span: w.span })),
  };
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
export function widgetsOffHome(layout: HomeLayout): { section: Exclude<BentoSection, "overview">; ids: BentoWidgetId[] }[] {
  const on = new Set(layout.items.map((x) => x.id));
  const seen = new Set<BentoWidgetId>();
  const out: { section: Exclude<BentoSection, "overview">; ids: BentoWidgetId[] }[] = [];
  for (const [section, ids] of Object.entries(BENTO_SECTION_WIDGETS) as [Exclude<BentoSection, "overview">, BentoWidgetId[]][]) {
    const off = ids.filter((id) => !on.has(id) && !seen.has(id));
    off.forEach((id) => seen.add(id));
    if (off.length) out.push({ section, ids: off });
  }
  return out;
}

/** Whether a layout is the same as the default (Reset has nothing to do). */
export function isDefaultHomeLayout(layout: HomeLayout): boolean {
  const d = defaultHomeLayout().items;
  return layout.items.length === d.length && layout.items.every((x, i) => x.id === d[i].id && x.span === d[i].span);
}
