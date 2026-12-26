// Where each stats-page widget's rows live in the back office: "Unassigned"
// opens All sessions already filtered to the unassigned ones, "Refunds" opens
// Money -> Payments & refunds -> Refunds. A figure that cannot be followed to
// its rows has to be taken on trust; one that can, gets checked.
//
// Built on the server and only for a signed-in admin, and only for screens
// that admin's scope opens (visibleScreenKeys): the stats door can be opened
// by people who are not admins, and the page must not name the back office
// to them (CLAUDE.md, "Don't name the back office to anyone outside it").

import { adminScreenHref, visibleScreenKeys, type AdminSectionKey } from "./adminNav";
import { scopeCanManage, sectionsForScope, type AdminScope } from "./adminScope";
import type { BentoWidgetId } from "./statsBento";

export type StatsDrillTarget = {
  section: AdminSectionKey;
  tab: string;
  sub?: string;
  /** A list preset the target screen applies on arrival (adminScreenHref). */
  view?: string;
  /** Where it goes, in the admin's own words: "All sessions". */
  label: string;
};

/** Widgets whose rows have one screen; the rest (live visitors, funnels) have none. */
export const STATS_DRILL: Partial<Record<BentoWidgetId, StatsDrillTarget>> = {
  moneyHero: { section: "money", tab: "transactions", sub: "transactions", label: "Payments" },
  orders: { section: "money", tab: "transactions", sub: "transactions", label: "Payments" },
  moneyStatus: { section: "money", tab: "transactions", sub: "transactions", label: "Payments" },
  settlements: { section: "money", tab: "transactions", sub: "transactions", label: "Payments" },
  anGross: { section: "money", tab: "transactions", sub: "transactions", label: "Payments" },
  anOrders: { section: "money", tab: "transactions", sub: "transactions", label: "Payments" },
  anSales: { section: "money", tab: "transactions", sub: "transactions", label: "Payments" },
  anCompleted: { section: "sessions", tab: "all", label: "All sessions" },
  anPromo: { section: "settings", tab: "clinic", sub: "offers", label: "Offers & discounts" },
  refunds: { section: "money", tab: "transactions", sub: "refunds", label: "Refunds" },
  moneyIn: { section: "money", tab: "summary", sub: "summary", label: "Where it went" },
  pl: { section: "money", tab: "summary", sub: "summary", label: "Where it went" },
  business: { section: "money", tab: "health", sub: "health", label: "Business health" },
  owed: { section: "money", tab: "payouts", label: "Pay therapists" },
  moneyOut: { section: "money", tab: "payouts", label: "Pay therapists" },
  payouts: { section: "money", tab: "payouts", label: "Pay therapists" },
  payLater: { section: "money", tab: "owing", label: "Patients owe" },
  today: { section: "sessions", tab: "all", view: "today", label: "Today's sessions" },
  unassigned: { section: "sessions", tab: "all", view: "unassigned", label: "Unassigned sessions" },
  sessions: { section: "sessions", tab: "all", label: "All sessions" },
  modes: { section: "sessions", tab: "all", label: "All sessions" },
  ratings: { section: "sessions", tab: "ratings", label: "Ratings & feedback" },
  availability: { section: "sessions", tab: "roster", label: "Therapist rota" },
  packages: { section: "sessions", tab: "programmes", sub: "all", label: "All programmes" },
  recs: { section: "sessions", tab: "programmes", sub: "review", label: "Recommendations" },
  approvals: { section: "today", tab: "todo", sub: "approvals", label: "Approvals" },
  healthReviews: { section: "today", tab: "todo", sub: "health-reviews", label: "Health Profile reviews" },
  risk: { section: "today", tab: "risk", label: "Risk & safety" },
  people: { section: "people", tab: "patients", label: "Patients" },
  referrals: { section: "people", tab: "partners", label: "Hospitals" },
  abandoned: { section: "people", tab: "requests", sub: "abandoned", label: "Abandoned checkouts" },
  declined: { section: "people", tab: "requests", sub: "declined", label: "Declined" },
  deletions: { section: "people", tab: "requests", sub: "data-requests", label: "Data requests" },
  downloads: { section: "people", tab: "requests", sub: "data-requests", label: "Data requests" },
  conditions: { section: "catalog", tab: "conditions", label: "Conditions & prices" },
  pricing: { section: "catalog", tab: "conditions", label: "Conditions & prices" },
  condCountry: { section: "catalog", tab: "countries", label: "Other countries" },
  homeAreas: { section: "catalog", tab: "areas", label: "Home-visit areas" },
  adminActivity: { section: "settings", tab: "history", sub: "all", label: "All activity" },
  promos: { section: "settings", tab: "clinic", sub: "offers", label: "Offers & discounts" },
  announcements: { section: "settings", tab: "clinic", sub: "announcements", label: "Notifications" },
  settings: { section: "settings", tab: "clinic", sub: "booking", label: "Booking rules" },
  messages: { section: "settings", tab: "technical", sub: "emails", label: "Emails" },
  ops: { section: "settings", tab: "technical", sub: "health", label: "System health" },
};

export type StatsDrillLink = { href: string; label: string };

/** The screen key visibleScreenKeys uses for a target. */
function screenKey(t: StatsDrillTarget): string {
  return t.sub ? `${t.section}:${t.tab}/${t.sub}` : `${t.section}:${t.tab}`;
}

/**
 * The links one admin may follow from the stats page: none for anyone who is
 * not a signed-in admin, and none to a screen their scope does not open.
 * ("Sessions today" is always today, whatever the page's range, so its
 * "today" preset always matches the figure.)
 */
export function statsDrillLinks(scope: AdminScope | null): Partial<Record<BentoWidgetId, StatsDrillLink>> {
  if (!scope) return {};
  const allowed = sectionsForScope(scope);
  const manageable = allowed.filter((s) => scopeCanManage(scope, s));
  const reachable = visibleScreenKeys(allowed, manageable, scope !== "full");
  const out: Partial<Record<BentoWidgetId, StatsDrillLink>> = {};
  for (const [id, t] of Object.entries(STATS_DRILL) as [BentoWidgetId, StatsDrillTarget][]) {
    if (!reachable.has(screenKey(t))) continue;
    out[id] = { href: adminScreenHref(t.section, t.tab, t.view, t.sub), label: t.label };
  }
  return out;
}
