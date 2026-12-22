// Every Bento widget, built from the rows the page read. Each widget reads
// the page's filters, or its own override (`?f_<widget>=mode.country`).
// A builder that throws becomes "we couldn't read this one" for that widget
// alone: one odd row must never blank the whole page.

import {
  BENTO_WIDGET_IDS,
  BENTO_WIDGET_TITLES,
  type BentoCountry,
  type BentoFilters,
  type BentoMode,
  type BentoWidgetId,
} from "./statsBento";
import { formatInrCompact } from "./statsOverview";
import { unreadableWidget, type BentoWidgetData } from "./statsBentoBlocks";
import type { BentoCtx } from "./statsBentoCommon";
import type { BentoInputs } from "./statsBentoInputs";
import * as live from "./statsBentoLive";
import * as money from "./statsBentoMoney";
import * as goalsWidget from "./statsBentoGoals";
import * as ops from "./statsBentoSessions";
import * as analytics from "./statsBentoAnalytics";
import * as search from "./statsBentoSearch";

const BUILDERS: Record<BentoWidgetId, (c: BentoCtx) => BentoWidgetData> = {
  moneyHero: money.moneyHero,
  goals: goalsWidget.goals,
  orders: money.orders,
  owed: money.owed,
  moneyIn: money.moneyIn,
  moneyStatus: money.moneyStatus,
  refunds: money.refunds,
  abandoned: money.abandoned,
  moneyOut: money.moneyOut,
  payLater: money.payLater,
  settlements: money.settlements,
  pl: money.pl,
  business: money.business,
  payouts: money.payouts,
  today: ops.today,
  unassigned: ops.unassigned,
  notesOverdue: ops.notesOverdue,
  recs: ops.recs,
  packages: ops.packages,
  availability: ops.availability,
  modes: ops.modes,
  clinical: ops.clinical,
  sessions: ops.sessions,
  people: ops.people,
  approvals: ops.approvals,
  profileChanges: ops.profileChanges,
  healthReviews: ops.healthReviews,
  declined: ops.declined,
  referrals: ops.referrals,
  trusted: ops.trusted,
  trustedPatients: ops.trustedPatients,
  ratings: ops.ratings,
  liveNow: live.liveNow,
  locations: live.locations,
  countries: live.countries,
  sources: live.sources,
  actions: live.actions,
  dashboards: live.dashboards,
  feed: live.feed,
  funnel: live.funnel,
  dashRecords: live.dashRecords,
  risk: live.risk,
  grievances: live.grievances,
  deletions: live.deletions,
  downloads: live.downloads,
  adminActivity: live.adminActivity,
  consents: live.consents,
  conditions: live.conditions,
  condCountry: live.condCountry,
  homeAreas: live.homeAreas,
  pricing: live.pricing,
  waitlist: live.waitlist,
  promos: live.promos,
  messages: live.messages,
  ops: live.ops,
  announcements: live.announcements,
  settings: live.settings,
  searchOverview: search.searchOverview,
  searchQueries: search.searchQueries,
  searchPages: search.searchPages,
  searchWhere: search.searchWhere,
  searchIndex: search.searchIndex,
  anGross: analytics.anGross,
  anReturning: analytics.anReturning,
  anCompleted: analytics.anCompleted,
  anOrders: analytics.anOrders,
  anSales: analytics.anSales,
  anBreakdown: analytics.anBreakdown,
  anByType: analytics.anByType,
  anAverage: analytics.anAverage,
  anByCondition: analytics.anByCondition,
  anVisits: analytics.anVisits,
  anConversion: analytics.anConversion,
  anFunnel: analytics.anFunnel,
  anDevices: analytics.anDevices,
  anPlaces: analytics.anPlaces,
  anLanding: analytics.anLanding,
  anCohorts: analytics.anCohorts,
  anPromo: analytics.anPromo,
};

export type WidgetOverrides = Partial<Record<BentoWidgetId, { mode: BentoMode; country: BentoCountry }>>;

export function buildBentoWidget(
  id: BentoWidgetId,
  inputs: BentoInputs,
  filters: BentoFilters,
  overrides: WidgetOverrides,
  nowMs: number,
  names = false
): BentoWidgetData {
  const own = overrides[id];
  const f: BentoFilters = own ? { ...filters, mode: own.mode, country: own.country } : filters;
  try {
    return BUILDERS[id]({ inputs, f, nowMs, names });
  } catch {
    return unreadableWidget(id, BENTO_WIDGET_TITLES[id]);
  }
}

export function buildAllBentoWidgets(
  inputs: BentoInputs,
  filters: BentoFilters,
  overrides: WidgetOverrides,
  nowMs: number,
  /** Full names, only while a signed-in admin has shown them (logged). */
  names = false
): Record<BentoWidgetId, BentoWidgetData> {
  const out = {} as Record<BentoWidgetId, BentoWidgetData>;
  for (const id of BENTO_WIDGET_IDS) out[id] = buildBentoWidget(id, inputs, filters, overrides, nowMs, names);
  return out;
}

/** The sidebar's small counts: what needs a look in each section. */
export function bentoBadges(w: Record<BentoWidgetId, BentoWidgetData>, inputs: BentoInputs, nowMs: number): Partial<Record<string, string>> {
  const pulse = live.livePulse({ inputs, nowMs });
  const n = (v: number | undefined) => (v === undefined ? undefined : v.toLocaleString("en-IN"));
  const pendingPeople = inputs.profiles?.filter((p) => (p.role === "therapist" || p.role === "hospital") && p.approved === false && !p.deleted_at).length;
  const unassigned = inputs.appointments?.filter((a) => a.status !== "cancelled" && a.status !== "completed" && a.payment_status === "paid" && !a.therapist_id && Date.parse(a.slot_time ?? "") > nowMs).length;
  const openRisk = inputs.risks?.filter((r) => r.status === "open").length;
  const openGrievances = inputs.grievances?.filter((g) => g.status === "new").length;
  const failures = inputs.failures?.filter((f) => Date.parse(f.created_at) >= nowMs - 86_400_000).length;
  void w;
  const dayStart = Math.floor((nowMs + 19_800_000) / 86_400_000) * 86_400_000 - 19_800_000;
  const todayIn = inputs.payments
    ?.filter((p) => (p.status === "captured" || p.status === "refunded" || p.status === "partially_refunded") && Date.parse(p.captured_at ?? "") >= dayStart)
    .reduce((s, p) => s + (p.captured_amount_paise ?? p.amount_paise), 0);
  return {
    money: todayIn === undefined ? undefined : formatInrCompact(todayIn),
    liveview: pulse ? n(pulse.now) : undefined,
    people: n(pendingPeople),
    sessions: n(unassigned),
    trust: openRisk === undefined || openGrievances === undefined ? undefined : n(openRisk + openGrievances),
    catalog: n(inputs.categories?.filter((c) => c.active).length),
    health: n(failures),
  };
}
