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

export type BentoFilters = { range: BentoRange; mode: BentoMode; country: BentoCountry };

export const DEFAULT_BENTO_FILTERS: BentoFilters = { range: "today", mode: "all", country: "all" };

function pick<T extends string>(list: readonly { key: T }[], value: unknown, fallback: T): T {
  return list.some((x) => x.key === value) ? (value as T) : fallback;
}

export function parseBentoRange(value: unknown): BentoRange {
  return pick(BENTO_RANGES, value, DEFAULT_BENTO_FILTERS.range);
}
export function parseBentoMode(value: unknown): BentoMode {
  return pick(BENTO_MODES, value, "all");
}
export function parseBentoCountry(value: unknown): BentoCountry {
  return pick(BENTO_COUNTRIES, value, "all");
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
  "moneyHero", "orders", "liveNow", "today", "unassigned", "owed", "moneyIn", "moneyStatus",
  "refunds", "abandoned", "trusted", "recs", "clinical", "trustedPatients", "packages", "notesOverdue",
  "sessions", "funnel", "moneyOut", "payLater", "settlements", "pl", "business", "healthReviews",
  "payouts", "modes", "approvals", "countries", "locations", "sources", "actions", "dashboards",
  "feed", "ratings", "dashRecords", "referrals", "availability", "people", "profileChanges", "risk",
  "grievances", "deletions", "downloads", "adminActivity", "declined", "consents", "conditions",
  "condCountry", "homeAreas", "pricing", "waitlist", "messages", "announcements", "promos", "ops",
  "settings",
] as const;
export type BentoWidgetId = (typeof BENTO_WIDGET_IDS)[number];

export function isBentoWidgetId(value: unknown): value is BentoWidgetId {
  return typeof value === "string" && (BENTO_WIDGET_IDS as readonly string[]).includes(value);
}

/** Every widget, in each section's own order (the order its page lists them). */
export const BENTO_SECTION_WIDGETS: Record<Exclude<BentoSection, "overview">, BentoWidgetId[]> = {
  live: ["liveNow", "locations", "countries", "sources", "actions", "dashboards", "dashRecords", "feed", "funnel"],
  people: ["people", "approvals", "healthReviews", "profileChanges", "declined", "referrals", "trusted", "trustedPatients", "ratings"],
  sessions: ["sessions", "today", "unassigned", "notesOverdue", "recs", "packages", "availability", "modes", "clinical"],
  money: ["moneyHero", "orders", "owed", "moneyIn", "moneyStatus", "refunds", "abandoned", "moneyOut", "payLater", "settlements", "pl", "business", "payouts"],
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
};

/**
 * Home, in the chosen Bento order, with each tile's width (of 12 columns) and
 * tint. A widget listed in BENTO_NOT_HOME keeps its place here but only shows
 * on Home once it has been pinned with "Add widget".
 */
export const BENTO_HOME: { id: BentoWidgetId; span: BentoSpan; tint: BentoTint }[] = [
  { id: "moneyHero", span: 6, tint: "teal" }, { id: "orders", span: 6, tint: "card" },
  { id: "liveNow", span: 3, tint: "indigo" }, { id: "today", span: 3, tint: "card" }, { id: "unassigned", span: 3, tint: "sand" }, { id: "owed", span: 3, tint: "teal" },
  { id: "moneyIn", span: 8, tint: "card" }, { id: "moneyStatus", span: 4, tint: "teal" },
  { id: "refunds", span: 8, tint: "card" }, { id: "abandoned", span: 4, tint: "sand" },
  { id: "trusted", span: 6, tint: "card" }, { id: "recs", span: 3, tint: "card" }, { id: "clinical", span: 3, tint: "teal" },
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
];

/** Widgets that live in their own section and join Home only when pinned. */
export const BENTO_NOT_HOME: BentoWidgetId[] = [
  "dashRecords", "healthReviews", "declined", "referrals", "trustedPatients", "notesOverdue", "packages", "refunds",
  "abandoned", "business", "waitlist", "adminActivity", "consents", "settings", "announcements", "messages",
];

/** On a phone or tablet Home keeps to the essentials (plus anything pinned). */
export const BENTO_HOME_COMPACT: BentoWidgetId[] = [
  "moneyHero", "orders", "liveNow", "today", "unassigned", "moneyIn", "owed", "moneyStatus", "trusted", "recs", "feed",
];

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
