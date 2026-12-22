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
      {
        k: "rows",
        items: [
          { label: "Public visitors", value: countText(pulse.publicNow), tone: "indigo" },
          { label: "Signed in", value: countText(pulse.signedIn), tone: "brand" },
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
    return { blocked: { id, title, subtitle, panes: [{ label: "", blocks: [{ k: "empty", text: GA_NOTE, tone: "off" }] }] } as BentoWidgetData };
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
  if (g.blocked) {
    if (c.inputs.cookies && g.blocked.panes[0].blocks[0]?.k === "empty" && g.blocked.panes[0].blocks[0].text === GA_NOTE) {
      const b = bounds(c);
      const list = c.inputs.cookies.filter((x) => within(x.created_at, b));
      g.blocked.panes[0].blocks.push({ k: "note", text: `Meanwhile: ${plural(new Set(list.map((x) => x.visitor_id)).size, "new visitor")} answered the cookie banner ${bentoFiltersNoun(c.f)}.` });
    }
    return g.blocked;
  }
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

// ---------------------------------------------------------------- visitor countries

function countriesPane(c: BentoCtx, b: { fromMs: number; toMs: number }): BentoBlock[] {
  const list = (c.inputs.cookies ?? []).filter((x) => within(x.created_at, b));
  const seen = new Map<string, string | null>();
  for (const x of list) if (!seen.has(x.visitor_id)) seen.set(x.visitor_id, x.country);
  const rows = tally([...seen.values()], (code) => countryName(code));
  const top = rows.slice(0, 4);
  const rest = rows.slice(4).reduce((s, r) => s + r[1], 0);
  if (rest) top.push(["Other", rest]);
  const total = seen.size;
  if (!total) return [{ k: "note", text: "No new visitors in this window." }];
  return [
    {
      k: "donut",
      label: `Visitors by country: ${top.map(([n, v]) => `${n} ${pctText(v, total)}`).join(", ")}`,
      center: countText(top.length),
      sub: top.length === 1 ? "country" : "countries",
      items: top.map(([n, v], i) => ({ label: n, value: v, amount: pctText(v, total), tone: toneAt(i) })),
    },
    { k: "note", text: `${plural(total, "new visitor")}, by the country they browsed from.` },
  ];
}

export function countries(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.cookies) return unreadableWidget("countries", "Visitor countries");
  const today = istDayStart(c.nowMs);
  return {
    id: "countries",
    title: "Visitor countries",
    subtitle: "New visitors, from the cookie banner",
    panes: [
      { label: "Today", blocks: countriesPane(c, { fromMs: today, toMs: today + DAY_MS }) },
      { label: "30D", blocks: countriesPane(c, { fromMs: today - 29 * DAY_MS, toMs: today + DAY_MS }) },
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
  const events: BentoBlock = {
    k: "chips",
    items: [
      { text: `Started booking · ${countText(n("appointment.requested"))}` },
      { text: `Signed up · ${countText(n("account.created"))}` },
      { text: `Paid · ${countText(paid)}`, tone: "hi" },
      { text: `Health Profiles sent · ${countText(n("health_profile.submitted"))}` },
    ],
  };
  return {
    id: "actions",
    title: "What visitors did",
    subtitle: bentoRangeLabelShort(c),
    panes: [
      {
        label: "Pages",
        blocks: pages.length
          ? [{ k: "meters", items: pages.map(([p, v], i) => ({ label: p, value: `${countText(v)} first visits`, pct: widths[i], tone: "brand" })) }, events]
          : [{ k: "note", text: "No first visits recorded in this window." }, events],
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
  if (!c.inputs.activity) return unreadableWidget("dashboards", "In their dashboards");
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
  const pane = (label: string, roles: string[]): { label: string; blocks: BentoBlock[] } => ({
    label,
    blocks: [
      {
        k: "bubbles",
        label: `In dashboards now: ${roles.map((r) => `${now[r]} ${r}s`).join(", ")}`,
        items: roles.map((r, i) => ({ value: countText(now[r]), label: `${r}s now`, weight: Math.max(0.35, now[r] / max), tone: (["amber", "brand", "indigo"] as BentoTone[])[["patient", "therapist", "hospital"].indexOf(r)] ?? toneAt(i) })),
      },
      { k: "bars", label: "People active in their dashboards per day, last 7 days", values: perDayActive, points: days.map((d, i) => (i === days.length - 1 ? "Today" : formatClinicDateShort(d))), tone: "indigo", axis: [formatClinicDateShort(days[0]), "", "Today"], height: 48, highlightLast: true },
      { k: "rows", items: roles.map((r) => ({ label: `${ROLE_WORD[r]}s active today`, value: countText(day[r]) })) },
    ],
  });
  return {
    id: "dashboards",
    title: "In their dashboards",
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

function funnelPane(c: BentoCtx, mode: "all" | "online" | "home"): BentoBlock[] {
  const b = { fromMs: istDayStart(c.nowMs) - 29 * DAY_MS, toMs: istDayStart(c.nowMs) + DAY_MS };
  const { visited, signedUp, started, paid } = funnelSteps(c, b, mode);
  const steps = [
    { label: "Visited", v: visited },
    { label: "Signed up", v: signedUp },
    { label: "Started booking", v: started },
    { label: "Paid", v: paid },
  ];
  const max = Math.max(1, ...steps.map((s) => s.v));
  return [
    { k: "meters", items: steps.map((s, i) => ({ label: s.label, value: countText(s.v), pct: (s.v / max) * 100, tone: i === 3 ? "brand" : "indigo" })) },
    { k: "note", text: `${visited ? pctText(paid, visited) : "-"} of visitors paid · ${started ? pctText(paid, started) : "-"} of started bookings paid. Visitors are new visitors who answered the cookie banner.` },
  ];
}

export function funnel(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.cookies || !c.inputs.profiles || !c.inputs.appointments || !c.inputs.payments) return unreadableWidget("funnel", "Visit to first payment");
  return {
    id: "funnel",
    title: "Visit to first payment",
    subtitle: "New visitors only · 30 days",
    panes: [
      { label: "30D", blocks: funnelPane(c, "all") },
      { label: "Online", blocks: funnelPane(c, "online") },
      { label: "Home", blocks: funnelPane(c, "home") },
    ],
  };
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

function dashRecordsPane(c: BentoCtx, days: number): BentoBlock[] {
  const b = { fromMs: istDayStart(c.nowMs) - (days - 1) * DAY_MS, toMs: istDayStart(c.nowMs) + DAY_MS };
  const list = (c.inputs.activity ?? []).filter((a) => within(a.created_at, b));
  const active = roleCounts(list);
  return [
    {
      k: "groups",
      items: DASH_GROUPS.map((g) => ({
        title: `${g.title} · ${countText(active[g.role])} active`,
        blocks: [{ k: "rows" as const, items: g.items.map(([label, acts]) => ({ label, value: countText(list.filter((a) => a.actor_role === g.role && acts.includes(a.action)).length) })) }],
      })),
    },
  ];
}

export function dashRecords(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.activity) return unreadableWidget("dashRecords", "What people did in their dashboards");
  return { id: "dashRecords", title: "What people did in their dashboards", subtitle: "Records created, by role", panes: [{ label: "Today", blocks: dashRecordsPane(c, 1) }, { label: "7D", blocks: dashRecordsPane(c, 7) }] };
}

// ---------------------------------------------------------------- risk & safety

function riskPane(c: BentoCtx, open: boolean): BentoBlock[] {
  const list = (c.inputs.risks ?? []).filter((r) => (open ? r.status === "open" || r.status === "reviewing" : true));
  const n = (s: RiskSeverity) => list.filter((r) => r.severity === s).length;
  const max = Math.max(1, n("high"), n("medium"), n("low"));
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
    top.length
      ? { k: "rows", items: top.map((r) => ({ label: c.inputs.riskRules?.get(r.rule_key) ?? r.rule_key.replace(/_/g, " "), value: RISK_SEVERITY_LABELS[r.severity as RiskSeverity] ?? r.severity, tone: (r.severity === "high" ? "rose" : r.severity === "medium" ? "amber" : "slate") as BentoTone })) }
      : { k: "note", text: open ? "No open risk signals." : "No risk signals yet." },
    { k: "note", text: c.inputs.riskSweepAt ? `Last sweep ${whenText(c.inputs.riskSweepAt, c.nowMs)}` : "No sweep has run yet." },
  ];
}

function sevRank(s: string): number {
  return s === "high" ? 3 : s === "medium" ? 2 : 1;
}

export function risk(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.risks) return unreadableWidget("risk", "Risk & safety");
  return { id: "risk", title: "Risk & safety", panes: [{ label: "Open", blocks: riskPane(c, true) }, { label: "All", blocks: riskPane(c, false) }] };
}

// ---------------------------------------------------------------- grievances

const GRIEVANCE_WORDS: Record<string, string> = { service: "Service", payment: "Billing", privacy: "Privacy", therapist: "Therapist", other: "Other" };

function grievancesPane(c: BentoCtx, open: boolean): BentoBlock[] {
  const all = c.inputs.grievances ?? [];
  const list = open ? all.filter((g) => g.status !== "resolved") : all;
  const n = (s: string) => all.filter((g) => g.status === s).length;
  const cats = tally(list, (g) => GRIEVANCE_WORDS[g.category] ?? "Other");
  const oldest = all.filter((g) => g.status === "new").sort((x, y) => (ms(x.created_at) ?? 0) - (ms(y.created_at) ?? 0))[0];
  return [
    {
      k: "stages",
      items: [
        { label: "Open", value: countText(n("new")), tone: n("new") ? "rose" : undefined },
        { label: "Acknowledged", value: countText(n("acknowledged")) },
        { label: "Resolved", value: countText(n("resolved")), tone: "hi" },
      ],
    },
    cats.length ? { k: "chips", items: cats.slice(0, 4).map(([k, v]) => ({ text: `${k} · ${countText(v)}` })) } : { k: "note", text: open ? "Nothing open." : "No grievances yet." },
    ...(oldest ? [{ k: "rows" as const, items: [{ label: `${oldest.reference ?? "Oldest"} · ${GRIEVANCE_WORDS[oldest.category] ?? "Other"}`, value: `open ${ageText(oldest.created_at, c.nowMs)}`, tone: "rose" as BentoTone }] }] : []),
  ];
}

export function grievances(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.grievances) return unreadableWidget("grievances", "Grievances");
  return { id: "grievances", title: "Grievances", panes: [{ label: "Open", blocks: grievancesPane(c, true) }, { label: "All", blocks: grievancesPane(c, false) }] };
}

// ---------------------------------------------------------------- deletions and downloads

function roleWord(role: string | null): string {
  return role ? (ROLE_WORD[role] ?? "Account") : "Account";
}

export function deletions(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.dataRequests || !c.inputs.deletionsDone) return unreadableWidget("deletions", "Account deletion requests");
  const reqs = c.inputs.dataRequests.filter((r) => r.kind === "deletion");
  const pending = reqs.filter((r) => r.status === "open" || r.status === "in_progress").sort((x, y) => (ms(x.created_at) ?? 0) - (ms(y.created_at) ?? 0));
  const month = istDayStart(c.nowMs) - 29 * DAY_MS;
  const done = c.inputs.deletionsDone;
  const pendingBlocks: BentoBlock[] = [
    { k: "tiles", min: 110, items: [{ label: "Pending", value: countText(pending.length), tone: pending.length ? "amber" : undefined }, { label: "Done in 30 days", value: countText(done.filter((d) => (ms(d.deleted_at) ?? 0) >= month).length) }] },
    pending.length
      ? { k: "list", items: pending.slice(0, 3).map((r) => ({ title: r.reference ?? "Request", sub: `${roleWord(r.role)} · asked ${ageText(r.created_at, c.nowMs) === "today" ? "today" : `${ageText(r.created_at, c.nowMs)} ago`}`, chip: { text: r.status === "in_progress" ? "In progress" : "Pending", tone: "amber" as BentoTone } })) }
      : { k: "note", text: "No deletion requests waiting." },
  ];
  const doneBlocks: BentoBlock[] = [
    { k: "big", value: countText(done.length), label: "accounts deleted, all time", size: "md" },
    { k: "rows", items: tally(done, (d) => roleWord(d.role)).map(([k, v]) => ({ label: k, value: countText(v) })) },
  ];
  return { id: "deletions", title: "Account deletion requests", panes: [{ label: "Pending", blocks: pendingBlocks }, { label: "Done", blocks: doneBlocks }] };
}

function downloadsPane(c: BentoCtx, recent: boolean): BentoBlock[] {
  const list = (c.inputs.dataRequests ?? []).filter((r) => r.kind === "export").filter((r) => !recent || (ms(r.created_at) ?? 0) >= istDayStart(c.nowMs) - 29 * DAY_MS);
  const n = (...s: string[]) => list.filter((r) => s.includes(r.status)).length;
  const latest = [...list].sort((x, y) => (ms(y.created_at) ?? 0) - (ms(x.created_at) ?? 0)).slice(0, 2);
  return [
    { k: "tiles", min: 92, items: [{ label: "Requested", value: countText(n("open")) }, { label: "In progress", value: countText(n("in_progress")) }, { label: "Delivered", value: countText(n("completed")), tone: "hi" }] },
    latest.length
      ? { k: "list", items: latest.map((r) => ({ title: `${r.reference ?? "Request"} · ${roleWord(r.role)}`, sub: `Full record · ${whenText(r.created_at, c.nowMs)}`, chip: { text: r.status === "completed" ? "Delivered" : r.status === "in_progress" ? "In progress" : r.status === "open" ? "Requested" : "Closed", tone: (r.status === "completed" ? "hi" : "soft") as BentoTone } })) }
      : { k: "note", text: recent ? "No downloads asked for in 30 days." : "No downloads asked for yet." },
  ];
}

export function downloads(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.dataRequests) return unreadableWidget("downloads", "Data downloads");
  return { id: "downloads", title: "Data downloads", panes: [{ label: "Recent", blocks: downloadsPane(c, true) }, { label: "All", blocks: downloadsPane(c, false) }] };
}

// ---------------------------------------------------------------- admin activity

const SCOPE_WORDS: Record<string, string> = { all: "Owner", full: "Owner", money: "Finance", catalog: "Catalog", people: "People", clinical: "Clinical lead", support: "Front desk" };

function adminPane(c: BentoCtx, days: number): { blocks: BentoBlock[]; subtitle: string } {
  const b = { fromMs: istDayStart(c.nowMs) - (days - 1) * DAY_MS, toMs: istDayStart(c.nowMs) + DAY_MS };
  const log = (c.inputs.adminLog ?? []).filter((x) => within(x.created_at, b));
  const admins = (c.inputs.profiles ?? []).filter((p) => p.role === "admin" && !p.deleted_at);
  const scopeOf = new Map(admins.map((a) => [a.id, SCOPE_WORDS[a.admin_scope ?? "all"] ?? (a.admin_scope ?? "Admin")]));
  const byScope = tally(log, (x) => scopeOf.get(x.actor_id ?? "") ?? "Admin").slice(0, 4);
  const widths = scaled(byScope, (s) => s[1]);
  const reveals = log.filter((x) => x.action === "stats.names_revealed").length;
  const impersonations = (c.inputs.impersonations ?? []).filter((x) => within(x.started_at, b)).length;
  const settingsChanged = log.filter((x) => /setting/i.test(x.action)).length;
  const lastReveal = (c.inputs.adminLog ?? []).filter((x) => x.action === "stats.names_revealed").sort((x, y) => (ms(y.created_at) ?? 0) - (ms(x.created_at) ?? 0))[0];
  return {
    subtitle: `${plural(admins.length, "admin")} · ${plural(log.length, "action")} ${days === 1 ? "today" : "in 7 days"}`,
    blocks: [
      { k: "tiles", min: 110, items: [{ label: "Name reveals", value: countText(reveals), tone: "hi" }, { label: "Signed in as someone", value: countText(impersonations) }, { label: "Settings changed", value: countText(settingsChanged) }] },
      byScope.length ? { k: "meters", items: byScope.map(([k, v], i) => ({ label: k, value: `${plural(v, "action")}`, pct: widths[i], tone: "indigo" })) } : { k: "note", text: "No admin actions in this window." },
      { k: "note", text: `Last name reveal ${lastReveal ? whenText(lastReveal.created_at, c.nowMs) : "never"} · every reveal and sign-in-as is in History.` },
    ],
  };
}

export function adminActivity(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.adminLog || !c.inputs.profiles || !c.inputs.impersonations) return unreadableWidget("adminActivity", "Admin activity");
  const t = adminPane(c, 1);
  const w = adminPane(c, 7);
  return { id: "adminActivity", title: "Admin activity", subtitle: t.subtitle, panes: [{ label: "Today", ...t }, { label: "7D", ...w }] };
}

// ---------------------------------------------------------------- consents

function consentsPane(c: BentoCtx, allTime: boolean): BentoBlock[] {
  const month = istDayStart(c.nowMs) - 29 * DAY_MS;
  const cookies = (c.inputs.cookies ?? []).filter((x) => (ms(x.created_at) ?? 0) >= month);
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
    { label: `Analytics allowed · ${plural(totalVisitors, "answer")}`, value: pctText(analytics, totalVisitors), pct: pctOf(analytics, totalVisitors), tone: "indigo" as BentoTone },
    { label: `Policies accepted · ${plural(c.inputs.policyAcceptors ?? 0, "person", "people")}`, value: pctText(Math.min(c.inputs.policyAcceptors ?? 0, patients), patients), pct: pctOf(Math.min(c.inputs.policyAcceptors ?? 0, patients), patients), tone: "brand" as BentoTone },
    { label: `WhatsApp opt-in · ${plural(optedIn, "patient")}`, value: pctText(optedIn, patients), pct: pctOf(optedIn, patients), tone: "amber" as BentoTone },
  ];
  return [{ k: "meters", items }];
}

export function consents(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.cookies || !c.inputs.cookiesAllTime || c.inputs.policyAcceptors === null || !c.inputs.whatsappConsents || !c.inputs.profiles) return unreadableWidget("consents", "Consents");
  return { id: "consents", title: "Consents", panes: [{ label: "All time", blocks: consentsPane(c, true) }, { label: "30D", blocks: consentsPane(c, false) }] };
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
  return {
    id: "conditions",
    title: "Conditions",
    subtitle: `${countText(on)} on · ${countText(off)} off · ${bentoFiltersNoun(c.f)}`,
    filterable: true,
    panes: [
      pane("Sessions", (r) => r[1].n),
      pane("Revenue", (r) => r[1].paise),
      { label: "By country", blocks: byCountry.length ? [{ k: "chips", items: byCountry.slice(0, 6).map(([k, v]) => ({ text: `${k} ${pctText(v, list.length)}` })) }] : [{ k: "note", text: "No sessions in this window." }] },
    ],
  };
}

export function condCountry(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.appointments || !c.inputs.categories) return unreadableWidget("condCountry", "Conditions by country");
  const sub: BentoCtx = { ...c, f: { ...c.f, range: "30d" } };
  const { list, rows } = conditionRows(sub);
  const countriesTop = tally(list, (a) => countryName(a.pricing_country ?? "IN")).slice(0, 4).map(([k]) => k);
  const pane = (label: string, byRevenue: boolean): { label: string; blocks: BentoBlock[] } => {
    const top = [...rows].sort((x, y) => (byRevenue ? y[1].paise - x[1].paise : y[1].n - x[1].n)).slice(0, 5);
    if (!top.length) return { label, blocks: [{ k: "note", text: "No sessions in 30 days." }] };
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
          caption: "Top conditions by country, 30 days",
        },
        { k: "note", text: "Dark cells are each country's biggest conditions." },
      ],
    };
  };
  return { id: "condCountry", title: "Conditions by country", subtitle: "Top 5 conditions · 30 days", panes: [pane("Sessions", false), pane("Revenue", true)], filterable: true };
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
  if (!c.inputs.countryPricing || !c.inputs.categories || !c.inputs.appointments) return unreadableWidget("pricing", "Prices & areas by country");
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
  return { id: "pricing", title: "Prices & areas by country", subtitle: `${countText(rows.length)} listed · ${countText(live)} live · ${countText(rows.length - live)} off`, panes };
}

// ---------------------------------------------------------------- waitlist

function waitlistPane(c: BentoCtx, open: boolean): { blocks: BentoBlock[]; subtitle: string } {
  const list = (c.inputs.waitlist ?? []).filter((w) => (open ? w.status === "new" || w.status === "contacted" : true));
  const places = tally(list, (w) => [w.pincode, w.city].filter(Boolean).join(", ") || "Unknown").slice(0, 5);
  const widths = scaled(places, (p) => p[1]);
  return {
    subtitle: `${plural(list.length, "person", "people")} asked for areas you do not serve yet`,
    blocks: places.length ? [{ k: "meters", items: places.map(([k, v], i) => ({ label: k, value: countText(v), pct: widths[i], tone: "amber" })) }] : [{ k: "note", text: "Nobody is waiting." }],
  };
}

export function waitlist(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.waitlist) return unreadableWidget("waitlist", "Home-visit waitlist");
  const o = waitlistPane(c, true);
  const a = waitlistPane(c, false);
  return { id: "waitlist", title: "Home-visit waitlist", subtitle: o.subtitle, panes: [{ label: "Open", ...o }, { label: "All", ...a }] };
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

function deliveryPane(c: BentoCtx, hours: number): BentoBlock[] {
  const since = c.nowMs - hours * 60 * MINUTE_MS;
  const em = (c.inputs.emails ?? []).filter((x) => (ms(x.created_at) ?? 0) >= since);
  const wa = (c.inputs.whatsapp ?? []).filter((x) => (ms(x.created_at) ?? 0) >= since);
  const n = (list: { status: string }[], s: string) => list.filter((x) => x.status === s).length;
  const patients = (c.inputs.profiles ?? []).filter((p) => p.role === "patient" && !p.deleted_at).length;
  const latest = new Map<string, string>();
  for (const x of [...(c.inputs.whatsappConsents ?? [])].sort((p, q) => (ms(p.created_at) ?? 0) - (ms(q.created_at) ?? 0))) latest.set(x.patient_id, x.choice);
  const opted = [...latest.values()].filter((v) => v === "granted").length;
  return [
    {
      k: "meters",
      items: [
        { label: "Emails delivered", value: countText(n(em, "sent")), pct: pctOf(n(em, "sent"), em.length), tone: "brand" },
        { label: "Emails held back by your controls", value: countText(n(em, "skipped")), pct: pctOf(n(em, "skipped"), em.length), tone: "slate" },
        { label: "Emails failed", value: countText(n(em, "failed")), pct: pctOf(n(em, "failed"), em.length), tone: "rose" },
        { label: "WhatsApp delivered", value: countText(n(wa, "sent")), pct: pctOf(n(wa, "sent"), wa.length), tone: "brand" },
        { label: "WhatsApp failed", value: countText(n(wa, "failed")), pct: pctOf(n(wa, "failed"), wa.length), tone: "rose" },
        { label: "Patients opted in to WhatsApp", value: pctText(opted, patients), pct: pctOf(opted, patients), tone: "amber" },
      ],
    },
  ];
}

export function messages(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.emails || !c.inputs.whatsapp || !c.inputs.whatsappConsents || !c.inputs.profiles) return unreadableWidget("messages", "Emails & WhatsApp");
  return { id: "messages", title: "Emails & WhatsApp", panes: [{ label: "24H", blocks: deliveryPane(c, 24) }, { label: "7D", blocks: deliveryPane(c, 24 * 7) }] };
}

function opsPane(c: BentoCtx, hours: number): BentoBlock[] {
  const since = c.nowMs - hours * 60 * MINUTE_MS;
  const em = (c.inputs.emails ?? []).filter((x) => (ms(x.created_at) ?? 0) >= since && x.status !== "skipped");
  const wa = (c.inputs.whatsapp ?? []).filter((x) => (ms(x.created_at) ?? 0) >= since && x.status !== "skipped");
  const okEm = em.filter((x) => x.status === "sent").length;
  const okWa = wa.filter((x) => x.status === "sent").length;
  const upcoming = (c.inputs.appointments ?? []).filter((a) => isGoingAhead(a) && a.visit_mode === "online" && (ms(a.slot_time) ?? 0) > c.nowMs);
  const linked = upcoming.filter((a) => a.has_meet_link).length;
  const hooks = (c.inputs.webhooks ?? []).filter((x) => (ms(x.received_at) ?? 0) >= since);
  const hookErr = hooks.filter((x) => x.processing_error).length;
  const failures = (c.inputs.failures ?? []).filter((x) => (ms(x.created_at) ?? 0) >= since).length;
  return [
    {
      k: "meters",
      items: [
        { label: "Emails delivered", value: `${countText(okEm)} · ${em.length ? pctText(okEm, em.length) : "-"}`, pct: pctOf(okEm, em.length), tone: "brand" },
        { label: "WhatsApp delivered", value: `${countText(okWa)} · ${wa.length ? pctText(okWa, wa.length) : "-"}`, pct: pctOf(okWa, wa.length), tone: "brand" },
        { label: "Meet links ready", value: `${countText(linked)} of ${countText(upcoming.length)}`, pct: upcoming.length ? pctOf(linked, upcoming.length) : 100, tone: "indigo" },
        { label: "Payment webhooks", value: `${countText(hooks.length - hookErr)} ok · ${countText(hookErr)} with errors`, pct: hooks.length ? pctOf(hooks.length - hookErr, hooks.length) : 100, tone: hookErr ? "amber" : "brand" },
      ],
    },
    { k: "rows", items: [{ label: `Payment failures, last ${hours === 24 ? "24 hours" : "7 days"}`, value: countText(failures), tone: failures ? "rose" : "brand" }] },
  ];
}

export function ops(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.emails || !c.inputs.whatsapp || !c.inputs.webhooks || !c.inputs.failures || !c.inputs.appointments) return unreadableWidget("ops", "System health");
  return { id: "ops", title: "System health", panes: [{ label: "24H", blocks: opsPane(c, 24) }, { label: "7D", blocks: opsPane(c, 24 * 7) }] };
}

// ---------------------------------------------------------------- announcements

function announcementsPane(c: BentoCtx, recent: boolean): BentoBlock[] {
  const list = [...(c.inputs.announcements ?? [])]
    .filter((a) => !recent || (ms(a.published_at ?? a.created_at) ?? 0) >= istDayStart(c.nowMs) - 29 * DAY_MS)
    .sort((x, y) => (ms(y.published_at ?? y.created_at) ?? 0) - (ms(x.published_at ?? x.created_at) ?? 0))
    .slice(0, 5);
  if (!list.length) return [{ k: "note", text: recent ? "Nothing announced in 30 days." : "No announcements yet." }];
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
  const month = c.inputs.announcements.filter((a) => (ms(a.published_at ?? a.created_at) ?? 0) >= istDayStart(c.nowMs) - 29 * DAY_MS).length;
  return { id: "announcements", title: "Announcements", subtitle: `${countText(month)} sent in 30 days`, panes: [{ label: "Recent", blocks: announcementsPane(c, true) }, { label: "All", blocks: announcementsPane(c, false) }] };
}

// ---------------------------------------------------------------- every admin setting

const onOff = (v: boolean | null | undefined) => (v ? "On" : "Off");
const setOrNot = (v: string | null | undefined) => (v && v.trim() ? "Set" : "Not set");
const hrs = (n: number | null | undefined) => (n === null || n === undefined ? "-" : `${n} h`);
const mins = (n: number | null | undefined) => (n === null || n === undefined ? "-" : `${n} min`);
const days = (n: number | null | undefined) => (n === null || n === undefined ? "-" : `${n} days`);
const secs = (n: number | null | undefined) => (n === null || n === undefined ? "-" : `${n} s`);

export function settings(c: BentoCtx): BentoWidgetData {
  const s = c.inputs.settings;
  if (!s) return unreadableWidget("settings", "Every admin setting");
  const groups: { key: string; title: string; rows: [string, string][] }[] = [
    {
      key: "Website",
      title: "Your website",
      rows: [
        ["Site name", s.siteName || "Not set"],
        ["Tagline", s.siteTagline || "Not set"],
        ["Site description", s.siteDescription ? `Set · ${s.siteDescription.length} characters` : "Not set"],
        ["Contact email", setOrNot(s.contactEmail)],
        ["WhatsApp number", s.whatsappNumber ? "Set (hidden here)" : "Not set"],
        ["Contact phone", s.contactPhone ? "Set (hidden here)" : "Not set"],
        ["Footer text", setOrNot(s.footerCopyrightText)],
        ["Developer contact", onOff(s.devContactEnabled)],
        ["Splash screen", onOff(s.splashEnabled)],
        ["Splash brand line", setOrNot(s.splashBrandLine)],
        ["Splash phrase", s.splashPhrase ? "Custom" : "Default"],
        ["Splash hold", secs(s.splashHoldSeconds)],
        ["Splash again after", mins(s.splashRevisitMinutes)],
        ["Follow device theme", onOff(s.followDeviceTheme)],
        ["Journey step", secs(s.journeyStepSeconds)],
        ["Farewell banner", secs(s.farewellBannerSeconds)],
        ["Home-visit page heading", s.homeVisitPageHeading || "Not set"],
        ["Home-visit page subheading", setOrNot(s.homeVisitPageSubheading)],
      ],
    },
    {
      key: "Booking",
      title: "Booking rules",
      rows: [
        ["Online lead time", hrs(s.onlineBookingLeadTimeHours)],
        ["Online refund window", hrs(s.onlineCancellationRefundHours)],
        ["Home-visit lead time", hrs(s.homeVisitLeadTimeHours)],
        ["Home-visit refund window", hrs(s.homeVisitCancellationRefundHours)],
        ["Patient cancel cut-off", mins(s.patientCancelCutoffMinutes)],
        ["Patient reschedule cut-off", hrs(s.patientRescheduleCutoffHours)],
        ["Booking horizon", days(s.bookingHorizonDays)],
        ["Booking languages", Array.isArray(s.bookingLanguages) ? s.bookingLanguages.join(", ") || "-" : "-"],
        ["Payment tries before access", String(s.paymentTriesBeforeAccess ?? "-")],
        ["Close abandoned accounts after", days(s.abandonedBookingAccountDays)],
        ["Payment gateway fee", `${s.paymentGatewayFeePercent}%`],
      ],
    },
    {
      key: "Programmes",
      title: "Programmes & home visits",
      rows: [
        ["Home visits", onOff(s.homeVisitEnabled)],
        ["Cash at the door", onOff(s.homeVisitCashEnabled)],
        ["Home-visit pack validity", days(s.homeVisitDefaultValidityDays)],
        ["Home visits per bulk schedule", String(s.homeVisitBulkScheduleMax ?? "-")],
        ["Travel buffer", mins(s.homeVisitTravelBufferMinutes)],
        ["Package validity", days(s.packageDefaultValidityDays)],
        ["Lock package to one therapist", onOff(s.packageTherapistLockEnabled)],
        ["Sessions per bulk schedule", String(s.packageBulkScheduleMax ?? "-")],
        ["Expiry reminder", `${s.packageExpiryReminderDays ?? "-"} days before`],
        ["Credit ledger is the source of truth", onOff(s.entitlementLedgerAuthoritative)],
      ],
    },
    {
      key: "Clinical",
      title: "Sessions & clinical",
      rows: [
        ["Intake specialties on", Array.isArray(s.enabledIntakeSpecialties) ? countText(s.enabledIntakeSpecialties.length) : "-"],
        ["Care plan expiry", days(s.carePlanDefaultExpiryDays)],
        ["Care plan max per week", String(s.carePlanMaxFrequencyPerWeek ?? "-")],
        ["Google Meet", onOff(s.googleMeetEnabled)],
        ["Meet open access", onOff(s.meetOpenAccessEnabled)],
        ["Join opens before start", mins(s.joinWindowMinutes)],
        ["Join stays open after start", mins(s.joinWindowAfterMinutes)],
        ["Mark completed after", mins(s.sessionCompletedAfterMinutes)],
        ["Live-check banner after", mins(s.liveCheckBannerAfterMinutes)],
        ["Sign-out after idle", s.sessionTimeoutMinutes ? mins(s.sessionTimeoutMinutes) : "Off"],
      ],
    },
    {
      key: "Safety",
      title: "Who gets in & safety",
      rows: [
        ["Mask contact details", onOff(s.contactMaskingEnabled)],
        ["Contact scan", String(s.contactScanMode ?? "-").replace(/_/g, " ")],
        ["Risk signals", onOff(s.riskSignalsEnabled)],
        ["Auto-assign therapist", onOff(s.autoAssignTherapistEnabled)],
      ],
    },
  ];
  const chipFor = (v: string) => (v === "On" ? { text: "On", tone: "hi" as BentoTone } : v === "Off" ? { text: "Off", tone: "soft" as BentoTone } : undefined);
  const groupBlock = (g: (typeof groups)[number]) => ({
    title: `${g.title} · ${g.rows.length}`,
    blocks: [{ k: "rows" as const, items: g.rows.map(([label, value]) => ({ label, value: chipFor(value) ? "" : value, chip: chipFor(value) })) }],
  });
  const total = groups.reduce((sum, g) => sum + g.rows.length, 0);
  return {
    id: "settings",
    title: "Every admin setting",
    subtitle: `${countText(total)} site settings${c.inputs.settingsChangedAt ? ` · last change ${whenText(c.inputs.settingsChangedAt, c.nowMs)}` : ""}`,
    panes: [
      { label: "All", blocks: [{ k: "groups", items: groups.map(groupBlock) }] },
      ...groups.map((g) => ({ label: g.key, blocks: [{ k: "groups" as const, items: [groupBlock(g)] }] })),
    ],
  };
}

