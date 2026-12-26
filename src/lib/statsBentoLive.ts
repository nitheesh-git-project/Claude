// The Bento page's Live, Trust, Catalog, Health and Settings widgets.
//
// Visitors: most "visitors" here are what the site itself records -- the
// cookie banner every new visitor answers (with the country Vercel saw and
// the page they were on) and what signed-in people did. Two widgets read
// Google Analytics 4 (googleAnalyticsServer.ts): where visitors are (cities,
// and who is on the site now) and how they found us (channels). Until GA is
// connected they say so rather than show a figure the page does not have.

import { countryInfo, priceForCountry, type PriceRounding } from "./countryPricing";
import { formatClinicDateShort, formatClinicTime } from "./formatDateTime";
import { promoCodeState } from "./promoCodes";
import { RISK_SEVERITY_LABELS, type RiskSeverity } from "./riskSignals";
import { isUserActivityAction, USER_ACTIVITY_META } from "./userActivity";
import { bentoDayPreset, bentoFiltersNoun, istDayStart } from "./statsBento";
import {
  countText,
  pctOf,
  pctText,
  plural,
  scaled,
  tally,
  unreadableWidget,
  type BentoBlock,
  type BentoTone,
  type BentoWidgetData,
} from "./statsBentoBlocks";
import {
  ageText,
  apptMatches,
  type BentoCtx,
  bounds,
  DAY_MS,
  inr,
  inrShort,
  isCaptured,
  isGoingAhead,
  lastDays,
  MINUTE_MS,
  LOG_DAYS,
  logBounds,
  MESSAGE_LOG_DAYS,
  ms,
  person,
  therapist,
  whenText,
  within,
} from "./statsBentoCommon";
import type { BActivity } from "./statsBentoInputs";

/** "Now" means active in the last five minutes, here and in Live View (statsLive.ts). */
export const LIVE_WINDOW_MS = 5 * MINUTE_MS;

const ROLE_WORD: Record<string, string> = { patient: "Patient", therapist: "Therapist", hospital: "Hospital", system: "System" };
// Four hues checked for colour-blind readers, in a fixed order; a fifth or
// later item is slate, never a repeated or a near-duplicate hue (teal2 sat
// too close to brand to tell apart). Every item is named beside its mark.
const TONES: BentoTone[] = ["brand", "amber", "indigo", "rose", "slate"];
export const toneAt = (i: number): BentoTone => TONES[Math.min(i, TONES.length - 1)];

export function countryName(code: string | null | undefined): string {
  if (!code) return "Unknown";
  return countryInfo(code)?.name ?? code.toUpperCase();
}

export const GA_NOTE = "Google Analytics isn't connected to this page yet. The figures elsewhere on this page come from the site's own records.";

// ---------------------------------------------------------------- live visitors

export type LivePulse = { now: number; publicNow: number; signedIn: number; lastAtMs: number | null };

/** Who is on the site now: signed-in people who did something, and visitors who answered the cookie banner, in the last 5 minutes. */
export function livePulse(c: Pick<BentoCtx, "inputs" | "nowMs">): LivePulse | null {
  if (!c.inputs.activity || !c.inputs.cookies) return null;
  const since = c.nowMs - LIVE_WINDOW_MS;
  const signed = new Set(c.inputs.activity.filter((a) => (ms(a.created_at) ?? 0) >= since && a.actor_id && a.actor_role !== "system").map((a) => a.actor_id));
  const pub = new Set(c.inputs.cookies.filter((x) => (ms(x.created_at) ?? 0) >= since).map((x) => x.visitor_id));
  // A loop, not Math.max(...rows): tens of thousands of arguments overflow the stack.
  let last = 0;
  for (const a of c.inputs.activity) last = Math.max(last, ms(a.created_at) ?? 0);
  for (const x of c.inputs.cookies) last = Math.max(last, ms(x.created_at) ?? 0);
  return { now: signed.size + pub.size, publicNow: pub.size, signedIn: signed.size, lastAtMs: last > 0 ? last : null };
}

export function liveNow(c: BentoCtx): BentoWidgetData {
  const pulse = livePulse(c);
  if (!pulse || !c.inputs.activity || !c.inputs.cookies) return unreadableWidget("liveNow", "Live visitors");
  // Thirty one-minute bars of activity, oldest first.
  const minutes = Array.from({ length: 30 }, (_, i) => c.nowMs - (29 - i) * MINUTE_MS);
  const bucket = (list: { created_at: string }[]) => {
    const out = minutes.map(() => 0);
    for (const x of list) {
      const t = ms(x.created_at);
      if (t === null) continue;
      const idx = 29 - Math.floor((c.nowMs - t) / MINUTE_MS);
      if (idx >= 0 && idx < 30) out[idx] += 1;
    }
    return out;
  };
  const signedEvents = c.inputs.activity.filter((a) => a.actor_role !== "system");
  const pane = (label: string, big: number, events: { created_at: string }[], what: string): { label: string; blocks: BentoBlock[] } => ({
    label,
    blocks: [
      { k: "big", value: countText(big), label: what, size: "lg" },
      ...(pulse.now === 0 ? [{ k: "note" as const, text: "Nobody on the site right now." }] : []),
      {
        k: "rows",
        items: [
          { label: "Public visitors", value: countText(pulse.publicNow) },
          { label: "Signed in", value: countText(pulse.signedIn) },
        ],
      },
      { k: "bars", label: "Activity on the site, last 30 minutes", values: bucket(events), points: Array.from({ length: 30 }, (_, i) => (i === 29 ? "This minute" : `${29 - i} min ago`)), tone: "indigo", axis: ["30 min ago", "15", "now"], height: 64, highlightLast: true },
    ],
  });
  return {
    id: "liveNow",
    title: "Live visitors",
    subtitle: "Active in the last 5 minutes",
    panes: [
      pane("All", pulse.now, [...signedEvents, ...c.inputs.cookies], "on the site now"),
      pane("Public", pulse.publicNow, c.inputs.cookies, "visitors answering the cookie banner"),
      pane("Signed in", pulse.signedIn, signedEvents, "signed-in people active"),
    ],
  };
}

// ---------------------------------------------------------------- Google Analytics widgets

/** What a Google Analytics widget says while the page shows picked dates. */
export const GA_CUSTOM_NOTE = "Google Analytics keeps whole-day reports for Today, the last 7, 30 or 90 days and All time. Pick one of those in the time range to see visits.";

/** The GA figures for this widget's range, or the widget to show instead. */
function gaWindow(c: BentoCtx, id: "locations" | "sources", title: string, subtitle: string) {
  const ga = c.inputs.ga;
  if (!ga || ga.state === "not-set-up") {
    return { blocked: { id, title, subtitle, notConnected: GA_NOTE, panes: [{ label: "", blocks: [{ k: "empty", text: GA_NOTE, tone: "off" }] }] } as BentoWidgetData };
  }
  // Google Analytics' reports are fetched for the whole-day presets only; a
  // window of hours, yesterday or a picked stretch says so rather than show
  // another window's visits as its own.
  const range = bentoDayPreset(c.f);
  if (!range) {
    return { blocked: { id, title, subtitle, panes: [{ label: "", blocks: [{ k: "empty", text: GA_CUSTOM_NOTE, tone: "off" }] }] } as BentoWidgetData };
  }
  if (ga.state !== "ok" || !ga.data?.byRange?.[range]) return { blocked: unreadableWidget(id, title) };
  return { data: ga.data, window: ga.data.byRange[range] };
}

/** "From Google Analytics · as of 10:52 am IST" -- its reports are kept for minutes, so say how fresh. */
export function gaSubtitle(asOfMs: number | undefined): string {
  return asOfMs ? `From Google Analytics · as of ${formatClinicTime(asOfMs)} IST` : "From Google Analytics";
}

export function locations(c: BentoCtx): BentoWidgetData {
  const title = "Where visitors are";
  const g = gaWindow(c, "locations", title, "From Google Analytics");
  if (g.blocked) return g.blocked;
  const subtitle = gaSubtitle(g.data.asOfMs);
  const blocks: BentoBlock[] = [];
  if (g.data.now) {
    blocks.push({
      k: "big",
      value: countText(g.data.now.users),
      label: "on the site in the last 30 minutes",
      size: "lg",
      chips: g.data.now.countries.slice(0, 3).map((x) => ({ text: `${x.country} ${countText(x.users)}`, tone: "soft" as const })),
    });
  }
  const top = g.window.cities.slice(0, 6);
  if (top.length === 0) {
    blocks.push({ k: "note", text: `No visits recorded ${bentoFiltersNoun(c.f)}.` });
  } else {
    const widths = scaled(top, (x) => x.users);
    blocks.push({
      k: "meters",
      items: top.map((x, i) => ({ label: `${x.city}, ${x.country}`, value: countText(x.users), pct: widths[i], tone: toneAt(i) })),
    });
    blocks.push({ k: "note", text: `Visitors by city ${bentoFiltersNoun(c.f)}; a visitor seen in two cities counts in each.` });
  }
  return { id: "locations", title, subtitle, panes: [{ label: "", blocks }] };
}

export function sources(c: BentoCtx): BentoWidgetData {
  const title = "How visitors found us";
  const g = gaWindow(c, "sources", title, "From Google Analytics");
  if (g.blocked) return g.blocked;
  const subtitle = gaSubtitle(g.data.asOfMs);
  const { channels, sessions } = g.window;
  if (channels.length === 0) {
    return { id: "sources", title, subtitle, panes: [{ label: "", blocks: [{ k: "note", text: `No visits recorded ${bentoFiltersNoun(c.f)}.` }] }] };
  }
  const top = channels.slice(0, 5);
  const rest = channels.slice(5).reduce((t, x) => t + x.sessions, 0);
  const parts = [...top.map((x) => [x.channel, x.sessions] as const), ...(rest ? [["Other", rest] as const] : [])];
  return {
    id: "sources",
    title,
    subtitle,
    panes: [
      {
        label: "",
        blocks: [
          {
            k: "donut",
            label: `Visits by how they arrived: ${parts.map(([n, v]) => `${n} ${pctText(v, sessions)}`).join(", ")}`,
            center: countText(sessions),
            sub: sessions === 1 ? "visit" : "visits",
            items: parts.map(([n, v], i) => ({ label: n, value: v, amount: pctText(v, sessions), tone: toneAt(i) })),
          },
          { k: "note", text: `Visits ${bentoFiltersNoun(c.f)}, by Google Analytics' channel: search, social, direct, a link from another site.` },
        ],
      },
    ],
  };
}

// ---------------------------------------------------------------- what visitors did

// The public pages by name. A path not listed here is "Other": the banner is
// answered on sign-in doors and on this page too, and this page's readers
// are not all admins, so a path is never printed as it is.
const PAGE_WORDS: [RegExp, string][] = [
  [/^\/$/, "Home"],
  [/^\/conditions/, "Conditions"],
  [/^\/book-home-visit/, "Book a home visit"],
  [/^\/book|^\/get-started/, "Book a session"],
  [/^\/home-visit/, "Home visits"],
  [/^\/how-it-works/, "How it works"],
  [/^\/hospitals/, "For hospitals"],
  [/^\/mission/, "Mission"],
  [/^\/team/, "Team"],
  [/^\/faq/, "FAQ"],
  [/^\/contact/, "Contact"],
  [/^\/(privacy|terms|refunds|cookies|medical-disclaimer|grievances)/, "Legal pages"],
];

export function pageWord(path: string | null): string {
  const clean = (path ?? "").split(/[?#]/)[0];
  return PAGE_WORDS.find(([re]) => re.test(clean))?.[1] ?? "Other";
}

export function actions(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.cookies || !c.inputs.activity || !c.inputs.payments) return unreadableWidget("actions", "What visitors did");
  const b = bounds(c);
  const landings = c.inputs.cookies.filter((x) => within(x.created_at, b));
  const pages = tally(landings, (x) => pageWord(x.page_path)).slice(0, 5);
  const widths = scaled(pages, (p) => p[1]);
  const act = c.inputs.activity.filter((a) => within(a.created_at, b));
  const n = (action: string) => act.filter((a) => a.action === action).length;
  const paid = c.inputs.payments.filter((p) => isCaptured(p) && within(p.captured_at, b)).length;
  const events: Extract<BentoBlock, { k: "chips" }> = {
    k: "chips",
    items: [
      { text: `Started booking · ${countText(n("appointment.requested"))}` },
      { text: `Signed up · ${countText(n("account.created"))}` },
      { text: `Paid · ${countText(paid)}` },
      { text: `Health Profiles sent · ${countText(n("health_profile.submitted"))}` },
    ],
  };
  const happened = events.items.some((e) => !/· 0$/.test(e.text));
  if (!pages.length && !happened) {
    return { id: "actions", title: "What visitors did", panes: [{ label: "", blocks: [{ k: "note", text: `No visitors ${bentoFiltersNoun(c.f)}.` }] }] };
  }
  return {
    id: "actions",
    title: "What visitors did",
    ...(happened ? { brief: events.items.filter((e) => !/· 0$/.test(e.text)).slice(0, 2).map((e) => e.text.replace(" · ", ": ")).join(" · ") } : {}),
    subtitle: bentoRangeLabelShort(c),
    panes: [
      {
        label: "Pages",
        blocks: pages.length
          ? [{ k: "meters", items: pages.map(([p, v], i) => ({ label: p, value: `${countText(v)} first visits`, pct: widths[i], tone: "brand" })) }, events]
          : [{ k: "note", text: `No first visits ${bentoFiltersNoun(c.f)}.` }, events],
      },
      { label: "Events", blocks: [events, { k: "note", text: "Pages are where new visitors answered the cookie banner; page views need Google Analytics." }] },
    ],
  };
}

function bentoRangeLabelShort(c: BentoCtx): string {
  const noun = bentoFiltersNoun(c.f);
  return noun.charAt(0).toUpperCase() + noun.slice(1);
}

// ---------------------------------------------------------------- dashboards

function roleCounts(list: BActivity[]): Record<string, number> {
  const out: Record<string, Set<string>> = { patient: new Set(), therapist: new Set(), hospital: new Set() };
  for (const a of list) if (a.actor_id && out[a.actor_role]) out[a.actor_role].add(a.actor_id);
  return { patient: out.patient.size, therapist: out.therapist.size, hospital: out.hospital.size };
}

export function dashboards(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.activity) return unreadableWidget("dashboards", "Who used their dashboard");
  const now = roleCounts(c.inputs.activity.filter((a) => (ms(a.created_at) ?? 0) >= c.nowMs - LIVE_WINDOW_MS));
  const today = istDayStart(c.nowMs);
  const todayList = c.inputs.activity.filter((a) => within(a.created_at, { fromMs: today, toMs: today + DAY_MS }));
  const day = roleCounts(todayList);
  const days = lastDays(7, c.nowMs);
  const perDayActive = days.map((d) => {
    const r = roleCounts(c.inputs.activity?.filter((a) => within(a.created_at, { fromMs: d, toMs: d + DAY_MS })) ?? []);
    return r.patient + r.therapist + r.hospital;
  });
  const max = Math.max(1, now.patient, now.therapist, now.hospital);
  const nobody = now.patient + now.therapist + now.hospital === 0;
  const pane = (label: string, roles: string[]): { label: string; blocks: BentoBlock[] } => ({
    label,
    blocks: [
      {
        k: "bubbles",
        label: `In dashboards now: ${roles.map((r) => `${now[r]} ${r}s`).join(", ")}`,
        items: roles.map((r, i) => ({ value: countText(now[r]), label: `${r}s now`, weight: Math.max(0.35, now[r] / max), tone: (["brand", "indigo", "slate"] as BentoTone[])[["patient", "therapist", "hospital"].indexOf(r)] ?? toneAt(i) })),
      },
      ...(nobody ? [{ k: "note" as const, text: "Nobody is in a dashboard right now." }] : []),
      { k: "bars", label: "People active in their dashboards per day, last 7 days", values: perDayActive, points: days.map((d, i) => (i === days.length - 1 ? "Today" : formatClinicDateShort(d))), tone: "indigo", axis: [formatClinicDateShort(days[0]), "", "Today"], height: 48, highlightLast: true },
      { k: "rows", items: roles.map((r) => ({ label: `${ROLE_WORD[r]}s active today`, value: countText(day[r]) })) },
    ],
  });
  return {
    id: "dashboards",
    title: "Who used their dashboard",
    subtitle: "Who is active right now, and today",
    panes: [pane("All", ["patient", "therapist", "hospital"]), pane("Patients", ["patient"]), pane("Therapists", ["therapist"]), pane("Hospitals", ["hospital"])],
  };
}

// ---------------------------------------------------------------- recent activity feed

export function feed(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.activity) return unreadableWidget("feed", "Recent activity");
  const list = [...c.inputs.activity]
    .filter((a) => isUserActivityAction(a.action))
    .sort((x, y) => (ms(y.created_at) ?? 0) - (ms(x.created_at) ?? 0))
    .slice(0, 7);
  const blocks: BentoBlock[] = list.length
    ? [
        {
          k: "list",
          items: list.map((a) => {
            const meta = USER_ACTIVITY_META[a.action as keyof typeof USER_ACTIVITY_META];
            const who = a.actor_role === "therapist" ? therapist(c, a.actor_name) : a.actor_role === "system" ? "The system" : person(c, a.actor_name);
            return {
              title: `${who} · ${ROLE_WORD[a.actor_role] ?? "Someone"}`,
              sub: `${formatClinicTime(a.created_at)} · ${meta.verb}${a.condition_name ? ` · ${a.condition_name}` : ""}${a.session_code ? ` · ${a.session_code}` : ""}`,
              right: a.amount_paise ? inr(a.amount_paise) : undefined,
            };
          }),
        },
        { k: "note", text: c.names ? "Names are shown to you for now; each reveal is logged." : "Names show as initials; each reveal is logged." },
      ]
    : [{ k: "note", text: "Nothing has happened yet." }];
  return { id: "feed", title: "Recent activity", panes: [{ label: "", blocks }], hasNames: true };
}

// ---------------------------------------------------------------- funnel

export type FunnelSteps = { visited: number; signedUp: number; started: number; paid: number };

/** New visitors, the patients who joined, those who booked and those who paid, in one stretch. */
export function funnelSteps(c: BentoCtx, b: { fromMs: number; toMs: number }, mode: "all" | "online" | "home"): FunnelSteps {
  const visited = new Set((c.inputs.cookies ?? []).filter((x) => within(x.created_at, b)).map((x) => x.visitor_id)).size;
  const fresh = new Set((c.inputs.profiles ?? []).filter((p) => p.role === "patient" && within(p.created_at, b)).map((p) => p.id));
  const appts = (c.inputs.appointments ?? []).filter((a) => fresh.has(a.patient_id) && (mode === "all" || (mode === "home") === (a.visit_mode === "home_visit")));
  const started = new Set(appts.map((a) => a.patient_id)).size;
  const paidIds = new Set(
    (c.inputs.payments ?? []).filter((p) => isCaptured(p) && fresh.has(p.patient_id) && within(p.captured_at, b)).map((p) => p.patient_id)
  );
  const paid = mode === "all" ? paidIds.size : new Set(appts.filter((a) => paidIds.has(a.patient_id) && a.payment_status === "paid").map((a) => a.patient_id)).size;
  return { visited, signedUp: fresh.size, started, paid };
}

// ---------------------------------------------------------------- what people did in dashboards

const DASH_GROUPS: { role: string; title: string; items: [string, string[]][] }[] = [
  {
    role: "patient",
    title: "Patients",
    items: [
      ["Booked sessions", ["appointment.requested", "appointment.booked_free", "appointment.booked_pay_later", "appointment.booked_from_programme", "home_visit.booked"]],
      ["Health Profile updates", ["health_profile.submitted"]],
      ["Pain Map entries", ["pain_assessment.recorded"]],
      ["Diary entries", ["patient_diary.added", "patient_diary.corrected", "patient_diary.confirmed"]],
      ["Payments", ["payment.captured", "payment.declared", "programme.purchased"]],
      ["Feedback", ["feedback.submitted"]],
    ],
  },
  {
    role: "therapist",
    title: "Therapists",
    items: [
      ["Session notes", ["session_note.written", "session_summary.written"]],
      ["Care plans", ["care_plan.recommended"]],
      ["Exercise plans", ["exercise_plan.published"]],
      ["Assessments", ["pain_assessment.recorded", "neuro_assessment.recorded", "peds_assessment.recorded", "outcome_measurement.recorded", "assessment_run.started"]],
      ["Sessions completed", ["session.completed"]],
    ],
  },
  { role: "hospital", title: "Hospitals", items: [["Referrals", ["referral.submitted"]], ["Referrals withdrawn", ["referral.withdrawn"]]] },
];

export function dashRecords(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.activity) return unreadableWidget("dashRecords", "What they did there");
  const b = logBounds(c, LOG_DAYS);
  const list = c.inputs.activity.filter((a) => within(a.created_at, b));
  const active = roleCounts(list);
  const groups = DASH_GROUPS.map((g) => ({
    title: `${g.title} · ${countText(active[g.role])} active`,
    items: g.items.map(([label, acts]) => ({ label, n: list.filter((a) => a.actor_role === g.role && acts.includes(a.action)).length })).filter((x) => x.n > 0),
  })).filter((g) => g.items.length > 0);
  const blocks: BentoBlock[] = groups.length
    ? [{ k: "groups", items: groups.map((g) => ({ title: g.title, blocks: [{ k: "rows" as const, items: g.items.map((x) => ({ label: x.label, value: countText(x.n) })) }] })) }]
    : [{ k: "note", text: `Nobody added anything ${b.noun}.` }];
  return { id: "dashRecords", title: "What they did there", subtitle: `Records created ${b.noun}, by role`, panes: [{ label: "", blocks }] };
}

// ---------------------------------------------------------------- risk & safety

function riskPane(c: BentoCtx, open: boolean): BentoBlock[] {
  const list = (c.inputs.risks ?? []).filter((r) => (open ? r.status === "open" || r.status === "reviewing" : true));
  const n = (s: RiskSeverity) => list.filter((r) => r.severity === s).length;
  const max = Math.max(1, n("high"), n("medium"), n("low"));
  const checked: BentoBlock = { k: "note", text: c.inputs.riskSweepAt ? `Last checked ${whenText(c.inputs.riskSweepAt, c.nowMs)}` : "Not checked yet." };
  if (!list.length) return [{ k: "note", text: !c.inputs.riskSweepAt ? "Not checked yet." : `${open ? "Nothing flagged" : "Nothing flagged so far"}. Last checked ${whenText(c.inputs.riskSweepAt, c.nowMs)}.` }];
  const top = [...list].sort((x, y) => sevRank(y.severity) - sevRank(x.severity) || (ms(y.detected_at) ?? 0) - (ms(x.detected_at) ?? 0)).slice(0, 2);
  return [
    {
      k: "bubbles",
      label: `${open ? "Open" : "All"} risk signals: ${n("high")} high, ${n("medium")} medium, ${n("low")} low`,
      items: [
        { value: countText(n("high")), label: "high", weight: Math.max(0.35, n("high") / max), tone: "rose" },
        { value: countText(n("medium")), label: "medium", weight: Math.max(0.35, n("medium") / max), tone: "amber" },
        { value: countText(n("low")), label: "low", weight: Math.max(0.35, n("low") / max), tone: "slate" },
      ],
    },
    { k: "rows", items: top.map((r) => ({ label: c.inputs.riskRules?.get(r.rule_key) ?? r.rule_key.replace(/_/g, " "), value: RISK_SEVERITY_LABELS[r.severity as RiskSeverity] ?? r.severity, tone: (r.severity === "high" ? "rose" : r.severity === "medium" ? "amber" : "slate") as BentoTone })) },
    checked,
  ];
}

function sevRank(s: string): number {
  return s === "high" ? 3 : s === "medium" ? 2 : 1;
}

export function risk(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.risks) return unreadableWidget("risk", "Safety flags");
  return { id: "risk", title: "Safety flags", panes: [{ label: "Open", blocks: riskPane(c, true) }, { label: "All", blocks: riskPane(c, false) }] };
}

// ---------------------------------------------------------------- grievances

const GRIEVANCE_WORDS: Record<string, string> = { service: "Service", payment: "Billing", privacy: "Privacy", therapist: "Therapist", other: "Other" };

function grievancesPane(c: BentoCtx, open: boolean): BentoBlock[] {
  const all = c.inputs.grievances ?? [];
  const list = open ? all.filter((g) => g.status !== "resolved") : all;
  const n = (s: string) => all.filter((g) => g.status === s).length;
  if (!list.length) return [{ k: "note", text: open && all.length ? `Nothing open. ${plural(all.length, "complaint")} resolved so far.` : "No complaints yet." }];
  const cats = tally(list, (g) => GRIEVANCE_WORDS[g.category] ?? "Other");
  const oldest = all.filter((g) => g.status === "new").sort((x, y) => (ms(x.created_at) ?? 0) - (ms(y.created_at) ?? 0))[0];
  return [
    {
      k: "stages",
      items: [
        { label: "New", value: countText(n("new")), tone: n("new") ? "rose" : undefined },
        { label: "Being looked at", value: countText(n("acknowledged")) },
        { label: "Resolved", value: countText(n("resolved")), tone: "hi" },
      ],
    },
    { k: "chips", items: cats.slice(0, 4).map(([k, v]) => ({ text: `${k} · ${countText(v)}` })) },
    ...(oldest ? [{ k: "rows" as const, items: [{ label: `${oldest.reference ?? "Oldest"} · ${GRIEVANCE_WORDS[oldest.category] ?? "Other"}`, value: `open ${ageText(oldest.created_at, c.nowMs)}`, tone: "rose" as BentoTone }] }] : []),
  ];
}

export function grievances(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.grievances) return unreadableWidget("grievances", "Complaints");
  return { id: "grievances", title: "Complaints", panes: [{ label: "Open", blocks: grievancesPane(c, true) }, { label: "All", blocks: grievancesPane(c, false) }] };
}

// ---------------------------------------------------------------- deletions and downloads

function roleWord(role: string | null): string {
  return role ? (ROLE_WORD[role] ?? "Account") : "Account";
}

export function deletions(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.dataRequests || !c.inputs.deletionsDone) return unreadableWidget("deletions", "Account deletion requests");
  const reqs = c.inputs.dataRequests.filter((r) => r.kind === "deletion");
  const pending = reqs.filter((r) => r.status === "open" || r.status === "in_progress").sort((x, y) => (ms(x.created_at) ?? 0) - (ms(y.created_at) ?? 0));
  const done = c.inputs.deletionsDone;
  const doneNow = done.filter((d) => within(d.deleted_at, bounds(c))).length;
  const pendingBlocks: BentoBlock[] = [
    { k: "tiles", min: 110, items: [{ label: "Pending", value: countText(pending.length), tone: pending.length ? "amber" : undefined }, { label: `Done ${bentoFiltersNoun(c.f)}`, value: countText(doneNow) }] },
    pending.length
      ? { k: "list", items: pending.slice(0, 3).map((r) => ({ title: r.reference ?? "Request", sub: `${roleWord(r.role)} · asked ${ageText(r.created_at, c.nowMs) === "today" ? "today" : `${ageText(r.created_at, c.nowMs)} ago`}`, chip: { text: r.status === "in_progress" ? "In progress" : "Pending", tone: "amber" as BentoTone } })) }
      : { k: "note", text: "No deletion requests waiting." },
  ];
  const doneBlocks: BentoBlock[] = !done.length ? [{ k: "note", text: "No accounts deleted yet." }] : [
    { k: "big", value: countText(done.length), label: "accounts deleted, all time", size: "md" },
    { k: "rows", items: tally(done, (d) => roleWord(d.role)).map(([k, v]) => ({ label: k, value: countText(v) })) },
  ];
  return { id: "deletions", title: "Account deletion requests", panes: [{ label: "Pending", blocks: pendingBlocks }, { label: "Done", blocks: doneBlocks }] };
}

function downloadsBlocks(c: BentoCtx): BentoBlock[] {
  const list = (c.inputs.dataRequests ?? []).filter((r) => r.kind === "export").filter((r) => r.status === "open" || r.status === "in_progress" || within(r.created_at, bounds(c)));
  const n = (...s: string[]) => list.filter((r) => s.includes(r.status)).length;
  const latest = [...list].sort((x, y) => (ms(y.created_at) ?? 0) - (ms(x.created_at) ?? 0)).slice(0, 2);
  return [
    { k: "tiles", min: 92, items: [{ label: "Requested", value: countText(n("open")), tone: "amber" }, { label: "In progress", value: countText(n("in_progress")) }, { label: "Delivered", value: countText(n("completed")), tone: "hi" }] },
    latest.length
      ? { k: "list", items: latest.map((r) => ({ title: `${r.reference ?? "Request"} · ${roleWord(r.role)}`, sub: `Full record · ${whenText(r.created_at, c.nowMs)}`, chip: { text: r.status === "completed" ? "Delivered" : r.status === "in_progress" ? "In progress" : r.status === "open" ? "Requested" : "Closed", tone: (r.status === "completed" ? "hi" : "soft") as BentoTone } })) }
      : { k: "note", text: `No downloads asked for ${bentoFiltersNoun(c.f)}.` },
  ];
}

export function downloads(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.dataRequests) return unreadableWidget("downloads", "Data downloads");
  return { id: "downloads", title: "Data downloads", panes: [{ label: "", blocks: downloadsBlocks(c) }] };
}

// ---------------------------------------------------------------- admin activity

const SCOPE_WORDS: Record<string, string> = { all: "Owner", full: "Owner", money: "Finance", catalog: "Catalog", people: "People", clinical: "Clinical lead", support: "Front desk" };

export function adminActivity(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.adminLog || !c.inputs.profiles || !c.inputs.impersonations) return unreadableWidget("adminActivity", "What admins did");
  const b = logBounds(c, LOG_DAYS);
  const log = c.inputs.adminLog.filter((x) => within(x.created_at, b));
  const admins = c.inputs.profiles.filter((p) => p.role === "admin" && !p.deleted_at);
  const scopeOf = new Map(admins.map((a) => [a.id, SCOPE_WORDS[a.admin_scope ?? "all"] ?? (a.admin_scope ?? "Admin")]));
  const byScope = tally(log, (x) => scopeOf.get(x.actor_id ?? "") ?? "Admin").slice(0, 4);
  const widths = scaled(byScope, (s) => s[1]);
  const reveals = log.filter((x) => x.action === "stats.names_revealed").length;
  const impersonations = c.inputs.impersonations.filter((x) => within(x.started_at, b)).length;
  const settingsChanged = log.filter((x) => /setting/i.test(x.action)).length;
  const lastReveal = c.inputs.adminLog.filter((x) => x.action === "stats.names_revealed").sort((x, y) => (ms(y.created_at) ?? 0) - (ms(x.created_at) ?? 0))[0];
  const blocks: BentoBlock[] = byScope.length
    ? [
        { k: "tiles", min: 110, items: [{ label: "Names shown", value: countText(reveals) }, { label: "Signed in as someone", value: countText(impersonations) }, { label: "Settings changed", value: countText(settingsChanged) }] },
        { k: "meters", items: byScope.map(([k, v], i) => ({ label: k, value: `${plural(v, "action")}`, pct: widths[i], tone: "brand" })) },
        { k: "note", text: `Names last shown ${lastReveal ? whenText(lastReveal.created_at, c.nowMs) : "never"} · each time is kept in History.` },
      ]
    : [{ k: "note", text: `No admin actions ${b.noun}.` }];
  return { id: "adminActivity", title: "What admins did", subtitle: `${plural(admins.length, "admin")} · ${plural(log.length, "action")} ${b.noun}`, panes: [{ label: "", blocks }] };
}

// ---------------------------------------------------------------- consents

/** The cookie answers follow the page's range; the policies and WhatsApp are everyone who has said yes, which is what holds today. */
function consentsBlocks(c: BentoCtx): BentoBlock[] {
  const allTime = c.f.range === "all";
  const cookies = (c.inputs.cookies ?? []).filter((x) => within(x.created_at, bounds(c)));
  // Each visitor's newest answer is what holds.
  const latest = new Map<string, (typeof cookies)[number]>();
  for (const x of cookies.sort((p, q) => (ms(p.created_at) ?? 0) - (ms(q.created_at) ?? 0))) latest.set(x.visitor_id, x);
  const answers = [...latest.values()];
  const totalVisitors = allTime ? c.inputs.cookiesAllTime?.total ?? 0 : answers.length;
  const accepted = allTime ? null : answers.filter((x) => x.action === "accept_all").length;
  const analytics = allTime ? c.inputs.cookiesAllTime?.analytics ?? 0 : answers.filter((x) => x.analytics).length;
  const patients = (c.inputs.profiles ?? []).filter((p) => p.role === "patient" && !p.deleted_at).length;
  const wa = new Map<string, string>();
  for (const x of [...(c.inputs.whatsappConsents ?? [])].sort((p, q) => (ms(p.created_at) ?? 0) - (ms(q.created_at) ?? 0))) wa.set(x.patient_id, x.choice);
  const optedIn = [...wa.values()].filter((v) => v === "granted").length;
  const items = [
    ...(accepted !== null ? [{ label: `Accepted all cookies · ${plural(totalVisitors, "visitor")}`, value: pctText(accepted, totalVisitors), pct: pctOf(accepted, totalVisitors), tone: "brand" as BentoTone }] : []),
    { label: `Allowed visit counting · ${plural(totalVisitors, "answer")}`, value: pctText(analytics, totalVisitors), pct: pctOf(analytics, totalVisitors), tone: "brand" as BentoTone },
    { label: `Policies accepted · ${plural(c.inputs.policyAcceptors ?? 0, "person", "people")}`, value: pctText(Math.min(c.inputs.policyAcceptors ?? 0, patients), patients), pct: pctOf(Math.min(c.inputs.policyAcceptors ?? 0, patients), patients), tone: "brand" as BentoTone },
    { label: `Said yes to WhatsApp · ${plural(optedIn, "patient")}`, value: pctText(optedIn, patients), pct: pctOf(optedIn, patients), tone: "brand" as BentoTone },
  ];
  // Nobody asked is not nobody agreed: a line about no visitors is left out.
  return [{ k: "meters", items: totalVisitors ? items : items.slice(-2) }, ...(totalVisitors ? [] : [{ k: "note" as const, text: `Nobody answered the cookie banner ${bentoFiltersNoun(c.f)}.` }])];
}

export function consents(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.cookies || !c.inputs.cookiesAllTime || c.inputs.policyAcceptors === null || !c.inputs.whatsappConsents || !c.inputs.profiles) return unreadableWidget("consents", "Permissions given");
  const patients = c.inputs.profiles.filter((p) => p.role === "patient" && !p.deleted_at).length;
  return { id: "consents", title: "Permissions given", ...(patients ? { brief: `${pctText(Math.min(c.inputs.policyAcceptors, patients), patients)} accepted the policies` } : {}), panes: [{ label: "", blocks: consentsBlocks(c) }] };
}

// ---------------------------------------------------------------- conditions

function conditionRows(c: BentoCtx) {
  const b = bounds(c);
  const cats = new Map((c.inputs.categories ?? []).map((x) => [x.id, x.title]));
  const list = (c.inputs.appointments ?? []).filter((a) => (isGoingAhead(a) || a.status === "completed") && within(a.slot_time, b) && apptMatches(a, c.f));
  const by = new Map<string, { n: number; paise: number; countries: Map<string, number> }>();
  for (const a of list) {
    const k = (a.category_id && cats.get(a.category_id)) || "Other";
    const cur = by.get(k) ?? { n: 0, paise: 0, countries: new Map() };
    cur.n += 1;
    cur.paise += (a.amount_paid_paise ?? 0) + (a.cash_collected_amount_paise ?? 0);
    const cn = countryName(a.pricing_country ?? "IN");
    cur.countries.set(cn, (cur.countries.get(cn) ?? 0) + 1);
    by.set(k, cur);
  }
  return { list, rows: [...by.entries()] };
}

export function conditions(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.appointments || !c.inputs.categories) return unreadableWidget("conditions", "Conditions");
  const { list, rows } = conditionRows(c);
  const on = c.inputs.categories.filter((x) => x.active).length;
  const off = c.inputs.categories.length - on;
  const pane = (label: string, v: (r: (typeof rows)[number]) => number): { label: string; blocks: BentoBlock[] } => {
    const top = [...rows].sort((x, y) => v(y) - v(x)).slice(0, 8);
    const widths = scaled(top, v);
    return {
      label,
      blocks: top.length
        ? [{ k: "meters", items: top.map((r, i) => ({ label: r[0], value: `${countText(r[1].n)} · ${inrShort(r[1].paise)}`, pct: widths[i], tone: "brand" })) }]
        : [{ k: "note", text: `No sessions ${bentoFiltersNoun(c.f)}.` }],
    };
  };
  const byCountry = tally(list, (a) => countryName(a.pricing_country ?? "IN"));
  const most = [...rows].sort((x, y) => y[1].n - x[1].n)[0];
  return {
    id: "conditions",
    title: "Conditions",
    ...(most ? { brief: `Most booked: ${most[0]}, ${plural(most[1].n, "session")}` } : {}),
    subtitle: `${countText(on)} on · ${countText(off)} off · ${bentoFiltersNoun(c.f)}`,
    filterable: true,
    panes: [
      pane("Sessions", (r) => r[1].n),
      pane("Revenue", (r) => r[1].paise),
      { label: "By country", blocks: byCountry.length ? [{ k: "chips", items: byCountry.slice(0, 6).map(([k, v]) => ({ text: `${k} ${pctText(v, list.length)}` })) }] : [{ k: "note", text: `No sessions ${bentoFiltersNoun(c.f)}.` }] },
    ],
  };
}

export function condCountry(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.appointments || !c.inputs.categories) return unreadableWidget("condCountry", "Conditions by country");
  const { list, rows } = conditionRows(c);
  const countriesTop = tally(list, (a) => countryName(a.pricing_country ?? "IN")).slice(0, 4).map(([k]) => k);
  const pane = (label: string, byRevenue: boolean): { label: string; blocks: BentoBlock[] } => {
    const top = [...rows].sort((x, y) => (byRevenue ? y[1].paise - x[1].paise : y[1].n - x[1].n)).slice(0, 5);
    if (!top.length) return { label, blocks: [{ k: "note", text: `No sessions ${bentoFiltersNoun(c.f)}.` }] };
    const value = (cond: string, country: string) =>
      list.filter((a) => {
        const cats = new Map((c.inputs.categories ?? []).map((x) => [x.id, x.title]));
        return ((a.category_id && cats.get(a.category_id)) || "Other") === cond && countryName(a.pricing_country ?? "IN") === country;
      }).reduce((s, a) => s + (byRevenue ? (a.amount_paid_paise ?? 0) : 1), 0);
    const colMax = countriesTop.map((ct) => Math.max(1, ...top.map((r) => value(r[0], ct))));
    return {
      label,
      blocks: [
        {
          k: "heat",
          columns: countriesTop,
          rows: top.map((r) => ({ label: r[0], cells: countriesTop.map((ct, i) => { const v = value(r[0], ct); return { text: byRevenue ? inrShort(v) : countText(v), level: v / colMax[i] }; }) })),
          caption: `Top conditions by country, ${bentoFiltersNoun(c.f)}`,
        },
        { k: "note", text: "The darker the box, the more it is asked for there." },
      ],
    };
  };
  return { id: "condCountry", title: "Conditions by country", subtitle: "Top 5 conditions", panes: [pane("Sessions", false), pane("Revenue", true)], filterable: true };
}

// ---------------------------------------------------------------- home-visit locations

export function homeAreas(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.areas || !c.inputs.appointments) return unreadableWidget("homeAreas", "Home-visit locations");
  const areas = c.inputs.areas;
  const sold = c.inputs.appointments.filter((a) => a.visit_mode === "home_visit" && (a.payment_status === "paid" || a.status === "completed" || (a.cash_collected_amount_paise ?? 0) > 0));
  const stat = (id: string) => {
    const list = sold.filter((a) => a.visit_area_id === id);
    return { n: list.length, paise: list.reduce((s, a) => s + (a.amount_paid_paise ?? 0) + (a.cash_collected_amount_paise ?? 0), 0) };
  };
  const live = areas.filter((a) => a.active).length;
  if (!sold.some((a) => a.visit_area_id)) {
    return { id: "homeAreas", title: "Home-visit locations", panes: [{ label: "", blocks: [{ k: "note", text: areas.length ? `${plural(live, "area")} open, no visits sold there yet.` : "No home-visit areas set up yet." }] }] };
  }
  const pane = (label: string, keep: (a: (typeof areas)[number]) => boolean): { label: string; blocks: BentoBlock[] } => {
    const list = areas.filter(keep).map((a) => ({ a, s: stat(a.id) })).sort((x, y) => y.s.n - x.s.n).slice(0, 8);
    const widths = scaled(list, (x) => x.s.n);
    return {
      label,
      blocks: list.length
        ? [{ k: "meters", items: list.map((x, i) => ({ label: `${x.a.area_name}, ${x.a.city}${x.a.active ? "" : " · paused"}`, value: `${countText(x.s.n)} · ${inrShort(x.s.paise)}`, pct: widths[i], tone: x.a.active ? "brand" : "slate" })) }]
        : [{ k: "note", text: "No areas here yet." }],
    };
  };
  return {
    id: "homeAreas",
    title: "Home-visit locations",
    subtitle: `${countText(live)} live · ${countText(areas.length - live)} paused · ${plural(sold.length, "visit")} sold`,
    panes: [pane("Live", (a) => a.active), pane("Paused", (a) => !a.active), pane("All", () => true)],
  };
}

// ---------------------------------------------------------------- prices by country

export function pricing(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.countryPricing || !c.inputs.categories || !c.inputs.appointments) return unreadableWidget("pricing", "Prices by country");
  const base = c.inputs.categories.find((x) => x.is_default && x.active) ?? c.inputs.categories.find((x) => x.active);
  const basePaise = base?.price_paise ?? 0;
  const sessionsIn = (code: string) => c.inputs.appointments?.filter((a) => (a.pricing_country ?? "IN").toUpperCase() === code && (a.payment_status === "paid" || a.status === "completed")).length ?? 0;
  const rows = [
    { code: "IN", name: "India", price: `${inr(basePaise)} · base`, live: true, note: c.inputs.areas?.some((a) => a.active) ? `online + home visits in ${plural(c.inputs.areas.filter((a) => a.active).length, "area")}` : "online" },
    ...c.inputs.countryPricing.map((p) => {
      const price = priceForCountry(basePaise, { code: p.country_code, currency: p.currency_code, enabled: p.enabled, markupPercent: Number(p.markup_percent), unitsPerInr: p.units_per_inr === null ? null : Number(p.units_per_inr), rounding: (p.price_rounding as PriceRounding | null) ?? null });
      const shown = price.currency === "INR" ? inr(price.displayMinor) : new Intl.NumberFormat("en-IN", { style: "currency", currency: price.currency, minimumFractionDigits: price.decimals, maximumFractionDigits: price.decimals }).format(price.displayMinor / 10 ** price.decimals);
      return { code: p.country_code.toUpperCase(), name: countryName(p.country_code), price: `${shown} · +${Math.round(Number(p.markup_percent))}%`, live: p.enabled, note: "online only" };
    }),
  ];
  const live = rows.filter((r) => r.live).length;
  const pane = (label: string, keep: (r: (typeof rows)[number]) => boolean): { label: string; blocks: BentoBlock[] } => {
    const list = rows.filter(keep).sort((x, y) => sessionsIn(y.code) - sessionsIn(x.code)).slice(0, 8);
    return { label, blocks: list.length ? [{ k: "rows", items: list.map((r) => ({ label: `${r.name} · ${r.price} · ${r.note}`, value: plural(sessionsIn(r.code), "session"), tone: (r.live ? "brand" : "slate") as BentoTone })) }] : [{ k: "note", text: "None here." }] };
  };
  const fetched = c.inputs.countryPricing.map((p) => ms(p.rate_fetched_at) ?? 0).reduce((m, v) => Math.max(m, v), 0);
  const panes = [pane("Live", (r) => r.live), pane("Off", (r) => !r.live), pane("All", () => true)];
  if (fetched) for (const p of panes) p.blocks.push({ k: "note", text: `Exchange rates refreshed ${whenText(new Date(fetched).toISOString(), c.nowMs)}` });
  return { id: "pricing", title: "Prices by country", brief: `Open in ${plural(live, "country", "countries")} · ${inr(basePaise)} in India`, subtitle: `${countText(rows.length)} listed · ${countText(live)} live · ${countText(rows.length - live)} off`, panes };
}

// ---------------------------------------------------------------- waitlist

function waitlistPane(c: BentoCtx, open: boolean): { blocks: BentoBlock[]; subtitle: string; waiting: number } {
  const list = (c.inputs.waitlist ?? []).filter((w) => (open ? w.status === "new" || w.status === "contacted" : true));
  const places = tally(list, (w) => [w.pincode, w.city].filter(Boolean).join(", ") || "Unknown").slice(0, 5);
  const widths = scaled(places, (p) => p[1]);
  return {
    subtitle: list.length ? `${plural(list.length, "person", "people")} asked for areas you do not serve yet` : "Areas you do not serve yet",
    waiting: list.length,
    blocks: places.length ? [{ k: "meters", items: places.map(([k, v], i) => ({ label: k, value: countText(v), pct: widths[i], tone: "amber" })) }] : [{ k: "note", text: "Nobody is waiting." }],
  };
}

export function waitlist(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.waitlist) return unreadableWidget("waitlist", "Home-visit waitlist");
  const o = waitlistPane(c, true);
  const a = waitlistPane(c, false);
  return { id: "waitlist", title: "Home-visit waitlist", subtitle: o.subtitle, brief: o.waiting ? `${plural(o.waiting, "person", "people")} waiting for a visit in a new area` : undefined, panes: [{ label: "Open", subtitle: o.subtitle, blocks: o.blocks }, { label: "All", subtitle: a.subtitle, blocks: a.blocks }] };
}

// ---------------------------------------------------------------- promo codes

export function promos(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.promos || !c.inputs.appointments) return unreadableWidget("promos", "Promo codes");
  const now = new Date(c.nowMs);
  const uses = (id: string) => c.inputs.appointments?.filter((a) => a.promo_code_id === id && (a.payment_status === "paid" || a.status === "completed")) ?? [];
  const STATE: Record<string, { text: string; tone: BentoTone }> = {
    running: { text: "Running", tone: "hi" },
    scheduled: { text: "Scheduled", tone: "indigo" },
    ended: { text: "Ended", tone: "slate" },
    paused: { text: "Off", tone: "soft" },
  };
  const list = c.inputs.promos.map((p) => ({ p, state: promoCodeState({ active: p.active, startsAt: p.starts_at, endsAt: p.ends_at }, now), used: uses(p.id) }));
  // A three-month window around today: one month back, two ahead.
  const from = istDayStart(c.nowMs) - 30 * DAY_MS;
  const to = istDayStart(c.nowMs) + 60 * DAY_MS;
  const span = to - from;
  const pos = (t: number | null, fallback: number) => Math.max(0, Math.min(100, (((t ?? fallback) - from) / span) * 100));
  const row = (x: (typeof list)[number]) => {
    const s = pos(ms(x.p.starts_at), from);
    const e = pos(ms(x.p.ends_at), to);
    const saved = x.used.reduce((sum, a) => sum + (a.discount_paise ?? 0), 0);
    const offer = x.p.kind === "percent_off" ? `${x.p.value}% off` : `${inr(x.p.value)} off`;
    const window = `${x.p.starts_at ? formatClinicDateShort(x.p.starts_at) : "any time"} – ${x.p.ends_at ? formatClinicDateShort(x.p.ends_at) : "no end"}`;
    return {
      label: x.p.code,
      sub: `${offer} · ${window}${saved ? ` · ${inr(saved)} saved` : ""}`,
      chip: STATE[x.state],
      used: `${countText(x.used.length)} / ${x.p.max_redemptions ? countText(x.p.max_redemptions) : "no limit"}`,
      usedPct: x.p.max_redemptions ? pctOf(x.used.length, x.p.max_redemptions) : 0,
      startPct: s,
      widthPct: Math.max(1.5, e - s),
    };
  };
  const pane = (label: string, keep: (s: string) => boolean): { label: string; blocks: BentoBlock[] } => {
    const rows = list.filter((x) => keep(x.state)).slice(0, 8).map(row);
    return {
      label,
      blocks: rows.length
        ? [{ k: "gantt", ticks: [formatClinicDateShort(from), "Today", formatClinicDateShort(to)], todayPct: pos(c.nowMs, c.nowMs), rows }, { k: "note", text: "The dark line marks today." }]
        : [{ k: "note", text: "No codes here." }],
    };
  };
  const n = (s: string) => list.filter((x) => x.state === s).length;
  const benefited = new Set(list.flatMap((x) => x.used.map((a) => a.patient_id))).size;
  const saved = list.reduce((s, x) => s + x.used.reduce((t, a) => t + (a.discount_paise ?? 0), 0), 0);
  return {
    id: "promos",
    title: "Promo codes",
    subtitle: `${n("running")} running · ${n("scheduled")} scheduled · ${n("paused")} off · ${plural(benefited, "patient")} benefited · ${inr(saved)} saved`,
    panes: [pane("Running", (s) => s === "running"), pane("Scheduled", (s) => s === "scheduled"), pane("Ended", (s) => s === "ended" || s === "paused"), pane("All", () => true)],
  };
}

// ---------------------------------------------------------------- messages and system health

function deliveryBlocks(c: BentoCtx, b: ReturnType<typeof logBounds>): BentoBlock[] {
  const em = (c.inputs.emails ?? []).filter((x) => within(x.created_at, b));
  const wa = (c.inputs.whatsapp ?? []).filter((x) => within(x.created_at, b));
  const n = (list: { status: string }[], s: string) => list.filter((x) => x.status === s).length;
  const patients = (c.inputs.profiles ?? []).filter((p) => p.role === "patient" && !p.deleted_at).length;
  const latest = new Map<string, string>();
  for (const x of [...(c.inputs.whatsappConsents ?? [])].sort((p, q) => (ms(p.created_at) ?? 0) - (ms(q.created_at) ?? 0))) latest.set(x.patient_id, x.choice);
  const opted = [...latest.values()].filter((v) => v === "granted").length;
  // A kind nobody was sent is left out, not drawn as an empty bar.
  const line = (list: { status: string }[], label: string, s: string, tone: BentoTone) => {
    const v = n(list, s);
    return v ? [{ label, value: countText(v), pct: pctOf(v, list.length), tone }] : [];
  };
  const items = [
    ...line(em, "Emails delivered", "sent", "brand"),
    ...line(em, "Emails you turned off", "skipped", "slate"),
    ...line(em, "Emails failed", "failed", "rose"),
    ...line(wa, "WhatsApp delivered", "sent", "brand"),
    ...line(wa, "WhatsApp failed", "failed", "rose"),
  ];
  return [
    items.length ? { k: "meters", items } : { k: "note", text: `Nothing sent ${b.noun}.` },
    { k: "note", text: `${pctText(opted, patients)} of patients said yes to WhatsApp.` },
  ];
}

export function messages(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.emails || !c.inputs.whatsapp || !c.inputs.whatsappConsents || !c.inputs.profiles) return unreadableWidget("messages", "Emails & WhatsApp");
  const b = logBounds(c, MESSAGE_LOG_DAYS);
  const all = [...c.inputs.emails, ...c.inputs.whatsapp].filter((x) => within(x.created_at, b));
  const failed = all.filter((x) => x.status === "failed").length;
  const said = `${countText(all.filter((x) => x.status === "sent").length)} delivered · ${countText(failed)} failed`;
  return { id: "messages", title: "Emails & WhatsApp", ...(all.length ? { brief: said } : {}), subtitle: `Sent ${b.noun}`, panes: [{ label: "", blocks: deliveryBlocks(c, b) }] };
}

function opsBlocks(c: BentoCtx, b: ReturnType<typeof logBounds>): BentoBlock[] {
  const upcoming = (c.inputs.appointments ?? []).filter((a) => isGoingAhead(a) && a.visit_mode === "online" && (ms(a.slot_time) ?? 0) > c.nowMs);
  const linked = upcoming.filter((a) => a.has_meet_link).length;
  const hooks = (c.inputs.webhooks ?? []).filter((x) => within(x.received_at, b));
  const hookErr = hooks.filter((x) => x.processing_error).length;
  const failures = (c.inputs.failures ?? []).filter((x) => within(x.created_at, b)).length;
  const missing = upcoming.length - linked;
  // Green only for something that was checked and is fine: nothing to check is grey.
  return [
    {
      k: "rows",
      items: [
        { label: "Video links ready", value: upcoming.length ? `${countText(linked)} of ${countText(upcoming.length)}` : "None needed", tone: missing ? "amber" : upcoming.length ? "brand" : "slate" },
        { label: "Payment updates from Razorpay", value: hookErr ? `${countText(hookErr)} went wrong` : hooks.length ? `${countText(hooks.length)} fine` : "None sent", tone: hookErr ? "rose" : hooks.length ? "brand" : "slate" },
        { label: "Payments that failed", value: failures ? countText(failures) : "None", tone: failures ? "rose" : "brand" },
      ],
    },
  ];
}

export function ops(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.webhooks || !c.inputs.failures || !c.inputs.appointments) return unreadableWidget("ops", "Is everything working?");
  const b = logBounds(c, MESSAGE_LOG_DAYS);
  return { id: "ops", title: "Is everything working?", subtitle: `Links now, payments ${b.noun}`, panes: [{ label: "", blocks: opsBlocks(c, b) }] };
}

// ---------------------------------------------------------------- announcements

function announcementsBlocks(c: BentoCtx, sent: NonNullable<BentoCtx["inputs"]["announcements"]>): BentoBlock[] {
  const list = [...sent]
    .sort((x, y) => (ms(y.published_at ?? y.created_at) ?? 0) - (ms(x.published_at ?? x.created_at) ?? 0))
    .slice(0, 5);
  if (!list.length) return [{ k: "note", text: `Nothing announced ${bentoFiltersNoun(c.f)}.` }];
  return [
    {
      k: "meters",
      items: list.map((a) => ({
        label: `${a.title} · ${(a.audiences ?? []).join(", ") || "everyone"} · ${countText(a.recipients)} sent`,
        value: a.recipients ? `${pctText(a.read, a.recipients)} read` : "not sent yet",
        pct: pctOf(a.read, a.recipients),
        tone: "indigo",
      })),
    },
  ];
}

export function announcements(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.announcements) return unreadableWidget("announcements", "Announcements");
  const sent = c.inputs.announcements.filter((a) => within(a.published_at ?? a.created_at, bounds(c)));
  const said = `${countText(sent.length)} sent ${bentoFiltersNoun(c.f)}`;
  return { id: "announcements", title: "Announcements", ...(sent.length ? { subtitle: said, brief: said } : {}), panes: [{ label: "", blocks: announcementsBlocks(c, sent) }] };
}
