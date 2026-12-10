// The stats page's Catalog, Trust and Health tabs, worked out here rather
// than inside the components so every figure is tested without a database.
//
// Same rules as the other tabs (statsOverview.ts, statsPeopleSessions.ts):
// only counts, sums and times leave this file -- never a name, an email or
// an id. Catalog titles, home-visit area names and promo codes are the
// clinic's own public catalogue, not anybody's personal data, so they may be
// shown; a grievance, a data request or a consent is only ever counted.

import { statsRangeBounds, type StatsAppointment, type StatsRangeKey } from "@/lib/statsOverview";
import { sessionState } from "@/lib/statsPeopleSessions";
import { promoCodeState } from "@/lib/promoCodes";
import { CHECKOUT_SPEED_MIN_SAMPLES, CHECKOUT_SPEED_SLOW_P90_MS, type CheckoutSpeedHealth } from "@/lib/systemHealth";

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

export type StatsRow = { label: string; value: number };

/** Biggest first; anything past `top` folds into one "Other" row. */
export function topRows(counts: Map<string, number>, top: number): StatsRow[] {
  const sorted = [...counts.entries()]
    .map(([label, value]) => ({ label, value }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
  if (sorted.length <= top + 1) return sorted;
  const head = sorted.slice(0, top);
  const rest = sorted.slice(top).reduce((sum, r) => sum + r.value, 0);
  return [...head, { label: "Other", value: rest }];
}

function inRange(iso: string | null | undefined, fromMs: number, toMs: number): boolean {
  if (!iso) return false;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && ms >= fromMs && ms < toMs;
}

function bump(map: Map<string, number>, key: string, by = 1) {
  map.set(key, (map.get(key) ?? 0) + by);
}

/** A booking that is going ahead or done -- what "booked" means on this page. */
function goingAhead(a: StatsAppointment): boolean {
  const state = sessionState(a);
  return state === "done" || state === "booked";
}

// ---------------------------------------------------------------- Catalog

export type StatsCatalogInputs = {
  appointments: StatsAppointment[];
  categories: { id: string; title: string; active: boolean | null }[];
  areas: { id: string; area_name: string; city: string | null; active: boolean | null }[];
  /** Countries outside India; India always sees the Indian price. */
  countries: { country_code: string; enabled: boolean | null }[];
  promos: { id: string; code: string; active: boolean; starts_at: string | null; ends_at: string | null }[];
  waitlist: { status: string; created_at: string }[];
};

export type StatsCatalog = {
  conditionsOnOffer: number;
  /** Conditions on offer that at least one booking in the range was for. */
  conditionsBooked: number;
  areasActive: number;
  citiesActive: number;
  /** Countries outside India switched on with their own price. */
  otherCountries: number;
  promosRunning: number;
  /** Home visits done in the range, by area. */
  homeVisitsByArea: StatsRow[];
  homeVisitsDone: number;
  /** Waitlist sign-ups in the range, by where they got to. */
  waitlist: { new: number; contacted: number; served: number; declined: number };
  /** Everyone on the waitlist nobody has called yet, whenever they joined. */
  waitlistWaitingNow: number;
  promo: { uses: number; discountPaise: number; byCode: StatsRow[] };
};

export function buildStatsCatalog(inputs: StatsCatalogInputs, range: StatsRangeKey, nowMs: number): StatsCatalog {
  const { fromMs, toMs } = statsRangeBounds(range, nowMs);
  const activeCategories = new Set(inputs.categories.filter((c) => c.active !== false).map((c) => c.id));
  const areaName = new Map(inputs.areas.map((a) => [a.id, a.area_name]));
  const codeName = new Map(inputs.promos.map((p) => [p.id, p.code]));

  const booked = inputs.appointments.filter((a) => inRange(a.slot_time, fromMs, toMs) && goingAhead(a));
  const bookedCategories = new Set(
    booked.map((a) => a.category_id).filter((id): id is string => !!id && activeCategories.has(id))
  );

  const byArea = new Map<string, number>();
  let homeVisitsDone = 0;
  for (const a of booked) {
    if (a.visit_mode !== "home_visit" || sessionState(a) !== "done") continue;
    homeVisitsDone += 1;
    bump(byArea, (a.visit_area_id && areaName.get(a.visit_area_id)) || "Area not set");
  }

  const byCode = new Map<string, number>();
  let uses = 0;
  let discountPaise = 0;
  for (const a of booked) {
    if (a.discount_source !== "promo_code") continue;
    uses += 1;
    discountPaise += Math.max(0, a.discount_paise ?? 0);
    bump(byCode, (a.promo_code_id && codeName.get(a.promo_code_id)) || "Code since removed");
  }

  const waitlist = { new: 0, contacted: 0, served: 0, declined: 0 };
  for (const w of inputs.waitlist) {
    if (!inRange(w.created_at, fromMs, toMs)) continue;
    if (w.status in waitlist) waitlist[w.status as keyof typeof waitlist] += 1;
  }

  const activeAreas = inputs.areas.filter((a) => a.active !== false);
  const now = new Date(nowMs);
  return {
    conditionsOnOffer: activeCategories.size,
    conditionsBooked: bookedCategories.size,
    areasActive: activeAreas.length,
    citiesActive: new Set(activeAreas.map((a) => (a.city ?? "").trim().toLowerCase()).filter(Boolean)).size,
    otherCountries: inputs.countries.filter((c) => c.enabled === true && c.country_code !== "IN").length,
    promosRunning: inputs.promos.filter(
      (p) => promoCodeState({ active: p.active, startsAt: p.starts_at, endsAt: p.ends_at }, now) === "running"
    ).length,
    homeVisitsByArea: topRows(byArea, 5),
    homeVisitsDone,
    waitlist,
    waitlistWaitingNow: inputs.waitlist.filter((w) => w.status === "new").length,
    promo: { uses, discountPaise, byCode: topRows(byCode, 5) },
  };
}

// ---------------------------------------------------------------- Trust

export type StatsTrustInputs = {
  risks: { severity: string; status: string; detected_at: string }[];
  grievances: { category: string; status: string; created_at: string; resolved_at: string | null }[];
  dataRequests: { kind: string; status: string; created_at: string; resolved_at: string | null }[];
  deletions: { reason: string; deleted_at: string }[];
  trustedCodes: { status: string }[];
  cookieConsents: { action: string; created_at: string }[];
  /** Every choice ever made; the newest per patient is where they stand. */
  whatsappConsents: { patient_id: string; choice: string; created_at: string }[];
};

export const GRIEVANCE_CATEGORY_LABEL: Record<string, string> = {
  service: "The service",
  payment: "A payment",
  privacy: "Privacy",
  therapist: "A therapist",
  other: "Something else",
};

export const DELETION_REASON_LABEL: Record<string, string> = {
  user_request: "They asked",
  duplicate: "Duplicate account",
  left_clinic: "Left the clinic",
  fraud: "Fraud",
  test_account: "Test account",
  other: "Other",
};

export type StatsTrust = {
  /** Flags still waiting on a person (open or being reviewed), by severity. */
  risksOpen: { high: number; medium: number; low: number };
  risksRaised: number;
  risksClosed: number;
  /** Complaints received in the range, by where they stand now. */
  grievances: { new: number; acknowledged: number; resolved: number };
  grievancesOpenNow: number;
  /** Median days from received to resolved, for those resolved in the range. */
  grievanceMedianDays: number | null;
  grievancesByCategory: StatsRow[];
  /** Data requests still open (any age). */
  requestsOpen: { deletion: number; export: number };
  requestsCompleted: number;
  deletions: number;
  deletionsByReason: StatsRow[];
  trustedCodes: { active: number; redeemed: number; revoked: number };
  cookies: { acceptAll: number; chose: number; rejectAll: number; dismissed: number };
  whatsapp: { optedIn: number; optedOut: number };
};

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function buildStatsTrust(inputs: StatsTrustInputs, range: StatsRangeKey, nowMs: number): StatsTrust {
  const { fromMs, toMs } = statsRangeBounds(range, nowMs);

  const risksOpen = { high: 0, medium: 0, low: 0 };
  let risksRaised = 0;
  let risksClosed = 0;
  for (const r of inputs.risks) {
    const waiting = r.status === "open" || r.status === "reviewing";
    if (waiting && r.severity in risksOpen) risksOpen[r.severity as keyof typeof risksOpen] += 1;
    if (inRange(r.detected_at, fromMs, toMs)) {
      risksRaised += 1;
      if (!waiting) risksClosed += 1;
    }
  }

  const grievances = { new: 0, acknowledged: 0, resolved: 0 };
  const byCategory = new Map<string, number>();
  const daysToResolve: number[] = [];
  for (const g of inputs.grievances) {
    if (inRange(g.created_at, fromMs, toMs)) {
      if (g.status in grievances) grievances[g.status as keyof typeof grievances] += 1;
      bump(byCategory, GRIEVANCE_CATEGORY_LABEL[g.category] ?? "Something else");
    }
    if (g.status === "resolved" && g.resolved_at && inRange(g.resolved_at, fromMs, toMs)) {
      const days = (Date.parse(g.resolved_at) - Date.parse(g.created_at)) / DAY_MS;
      if (Number.isFinite(days)) daysToResolve.push(Math.max(0, days));
    }
  }

  const requestsOpen = { deletion: 0, export: 0 };
  let requestsCompleted = 0;
  for (const d of inputs.dataRequests) {
    if ((d.status === "open" || d.status === "in_progress") && d.kind in requestsOpen) {
      requestsOpen[d.kind as keyof typeof requestsOpen] += 1;
    }
    if (d.status === "completed" && inRange(d.resolved_at, fromMs, toMs)) requestsCompleted += 1;
  }

  const byReason = new Map<string, number>();
  let deletions = 0;
  for (const d of inputs.deletions) {
    if (!inRange(d.deleted_at, fromMs, toMs)) continue;
    deletions += 1;
    bump(byReason, DELETION_REASON_LABEL[d.reason] ?? "Other");
  }

  const trustedCodes = { active: 0, redeemed: 0, revoked: 0 };
  for (const t of inputs.trustedCodes) {
    if (t.status in trustedCodes) trustedCodes[t.status as keyof typeof trustedCodes] += 1;
  }

  const cookies = { acceptAll: 0, chose: 0, rejectAll: 0, dismissed: 0 };
  for (const c of inputs.cookieConsents) {
    if (!inRange(c.created_at, fromMs, toMs)) continue;
    if (c.action === "accept_all") cookies.acceptAll += 1;
    else if (c.action === "save") cookies.chose += 1;
    else if (c.action === "reject_all") cookies.rejectAll += 1;
    else if (c.action === "dismiss") cookies.dismissed += 1;
  }

  const latest = new Map<string, { choice: string; at: number }>();
  for (const w of inputs.whatsappConsents) {
    const at = Date.parse(w.created_at);
    const seen = latest.get(w.patient_id);
    if (!seen || at >= seen.at) latest.set(w.patient_id, { choice: w.choice, at });
  }
  let optedIn = 0;
  let optedOut = 0;
  for (const { choice } of latest.values()) {
    if (choice === "granted") optedIn += 1;
    else if (choice === "withdrawn") optedOut += 1;
  }

  return {
    risksOpen,
    risksRaised,
    risksClosed,
    grievances,
    grievancesOpenNow: inputs.grievances.filter((g) => g.status !== "resolved").length,
    grievanceMedianDays: median(daysToResolve),
    grievancesByCategory: topRows(byCategory, 5),
    requestsOpen,
    requestsCompleted,
    deletions,
    deletionsByReason: topRows(byReason, 5),
    trustedCodes,
    cookies,
    whatsapp: { optedIn, optedOut },
  };
}

// ---------------------------------------------------------------- Health

/** Words first: the colour only repeats what the word says. */
export type StatsHealthStatus = "good" | "look" | "broken" | "unknown";

export const HEALTH_STATUS_LABEL: Record<StatsHealthStatus, string> = {
  good: "All good",
  look: "Needs a look",
  broken: "Not working",
  unknown: "Can't tell yet",
};

export type StatsHealthCheck = {
  id: "messages" | "whatsapp" | "payments" | "video" | "speed" | "scan";
  label: string;
  icon: string;
  status: StatsHealthStatus;
  /** One line saying what is true right now. */
  headline: string;
};

type SendCounts = { sent: number; skipped: number; failed: number };

export type StatsHealthInputs = {
  appointments: StatsAppointment[];
  /** Rows created in the range only. */
  emails: { status: string }[];
  whatsapp: { status: string }[];
  paymentTries: { outcome: string }[];
  /** Payments the gateway reported failed, in the range. */
  paymentFailures: number;
  /** The last seven days; null when it could not be read. */
  checkoutSpeed: CheckoutSpeedHealth | null;
  /** The last safety scan; null when none has run yet. */
  sweep: { finished_at: string; complete: boolean } | null;
};

export type StatsHealth = {
  checks: StatsHealthCheck[];
  good: number;
  emails: SendCounts;
  whatsapp: SendCounts;
  payments: { bankDeclined: number; closedByPatient: number; ourError: number };
  video: { upcoming: number; ready: number; missing: number; missingSoon: number };
};

function countSends(rows: { status: string }[]): SendCounts {
  const out = { sent: 0, skipped: 0, failed: 0 };
  for (const r of rows) if (r.status in out) out[r.status as keyof SendCounts] += 1;
  return out;
}

function plural(n: number, one: string, many: string): string {
  return `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;
}

/** "3 hr ago", "2 days ago": how long since a thing happened, roughly. */
export function sinceText(atMs: number, nowMs: number): string {
  const mins = Math.max(0, Math.floor((nowMs - atMs) / 60_000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hr ago`;
  return plural(Math.floor(hours / 24), "day", "days") + " ago";
}

function sendCheck(id: "messages" | "whatsapp", label: string, icon: string, c: SendCounts, rangeNoun: string): StatsHealthCheck {
  const total = c.sent + c.skipped + c.failed;
  if (total === 0) return { id, label, icon, status: "good", headline: `None needed sending in the ${rangeNoun}` };
  if (c.failed === 0) {
    // Held back on purpose (switched off, or a test redirect) is not a fault.
    const headline =
      c.sent === 0
        ? `None sent: ${c.skipped.toLocaleString("en-IN")} held back on purpose`
        : `${plural(c.sent, "sent", "sent")}, none failed`;
    return { id, label, icon, status: "good", headline };
  }
  // Most failing is a broken channel; a few is a bad address worth a look.
  const status: StatsHealthStatus = c.failed * 2 > c.sent + c.failed ? "broken" : "look";
  return { id, label, icon, status, headline: `${plural(c.failed, "failed", "failed")} of ${(c.sent + c.failed).toLocaleString("en-IN")} tried` };
}

export function buildStatsHealth(inputs: StatsHealthInputs, rangeNoun: string, nowMs: number): StatsHealth {
  const emails = countSends(inputs.emails);
  const whatsapp = countSends(inputs.whatsapp);

  const payments = { bankDeclined: inputs.paymentFailures, closedByPatient: 0, ourError: 0 };
  for (const t of inputs.paymentTries) {
    if (t.outcome === "dismissed") payments.closedByPatient += 1;
    else if (t.outcome === "server_error") payments.ourError += 1;
  }

  // Video sessions coming up that still have no meeting link.
  const video = { upcoming: 0, ready: 0, missing: 0, missingSoon: 0 };
  for (const a of inputs.appointments) {
    if (a.visit_mode === "home_visit" || sessionState(a) !== "booked" || !a.slot_time) continue;
    const start = Date.parse(a.slot_time);
    if (!(start >= nowMs)) continue;
    video.upcoming += 1;
    if (a.has_meet_link) video.ready += 1;
    else {
      video.missing += 1;
      if (start - nowMs <= 24 * HOUR_MS) video.missingSoon += 1;
    }
  }

  const checks: StatsHealthCheck[] = [
    sendCheck("messages", "Emails", "fa-envelope", emails, rangeNoun),
    sendCheck("whatsapp", "WhatsApp", "fa-comment", whatsapp, rangeNoun),
    {
      id: "payments",
      label: "Payments",
      icon: "fa-credit-card",
      status: payments.ourError > 0 ? "look" : "good",
      headline:
        payments.ourError > 0
          ? `${plural(payments.ourError, "checkout", "checkouts")} stopped by an error on our side`
          : "No checkout stopped by an error on our side",
    },
    {
      id: "video",
      label: "Video links",
      icon: "fa-video",
      status: video.missingSoon > 0 ? "broken" : video.missing > 0 ? "look" : "good",
      headline:
        video.upcoming === 0
          ? "No video sessions coming up"
          : video.missing === 0
            ? video.upcoming === 1
              ? "The one upcoming session has its link"
              : `All ${video.upcoming.toLocaleString("en-IN")} upcoming sessions have a link`
            : video.missingSoon > 0
              ? `${plural(video.missingSoon, "session", "sessions")} in the next 24 hours ${video.missingSoon === 1 ? "has" : "have"} no link yet`
              : `${plural(video.missing, "upcoming session", "upcoming sessions")} without a link yet`,
    },
    speedCheck(inputs.checkoutSpeed),
    scanCheck(inputs.sweep, nowMs),
  ];

  return { checks, good: checks.filter((c) => c.status === "good").length, emails, whatsapp, payments, video };
}

function speedCheck(speed: CheckoutSpeedHealth | null): StatsHealthCheck {
  const base = { id: "speed" as const, label: "Checkout speed", icon: "fa-gauge-high" };
  if (!speed) return { ...base, status: "unknown", headline: "We couldn't read the checkout timings" };
  if (speed.samples < CHECKOUT_SPEED_MIN_SAMPLES || speed.p90Ms === null) {
    return { ...base, status: "unknown", headline: `Too few checkouts in 7 days to tell (${speed.samples})` };
  }
  const seconds = (speed.p90Ms / 1000).toFixed(1);
  return {
    ...base,
    status: speed.p90Ms > CHECKOUT_SPEED_SLOW_P90_MS ? "look" : "good",
    headline: `9 in 10 payment screens opened within ${seconds}\u00a0s`,
  };
}

function scanCheck(sweep: StatsHealthInputs["sweep"], nowMs: number): StatsHealthCheck {
  const base = { id: "scan" as const, label: "Safety scan", icon: "fa-shield-halved" };
  if (!sweep) return { ...base, status: "unknown", headline: "Hasn't run yet" };
  const ago = sinceText(Date.parse(sweep.finished_at), nowMs);
  return sweep.complete
    ? { ...base, status: "good", headline: `Last ran ${ago} and checked everything` }
    : { ...base, status: "look", headline: `Last ran ${ago} but skipped some checks` };
}
