// The Bento page's Sessions and People widgets: today's sessions, the
// unassigned queue, notes overdue, recommendations, programmes, availability,
// online vs home, clinical outcomes, sessions booked; who is registered,
// waiting for approval, asking for changes, declined, referred, trusted, and
// how they rate us. Names are masked here, on the server.

import { isOpenPayLaterSession } from "./patientBalances";
import { DECLINE_REASON_LABELS } from "./declineReasons";
import {
  countText,
  pctOf,
  pctText,
  plural,
  scaled,
  tally,
  unreadableWidget,
  type BentoBlock,
  type BentoWidgetData,
} from "./statsBentoBlocks";
import {
  ageText,
  apptMatches,
  deltaFor,
  lastDays,
  perDay,
  type BentoCtx,
  bounds,
  DAY_MS,
  HOUR_MS,
  inr,
  isGoingAhead,
  istHour,
  istWeekday,
  modeWord,
  ms,
  noun,
  person,
  sessionStateWord,
  therapist,
  whenText,
  within,
} from "./statsBentoCommon";
import type { BAppt } from "./statsBentoInputs";
import { bentoFiltersNoun, istDayStart, modeMatches, type BentoMode } from "./statsBento";
import { formatClinicDateShort, formatClinicTime } from "./formatDateTime";
import { compareFigures } from "./statsCompare";

function lookups(c: BentoCtx) {
  const names = new Map((c.inputs.profiles ?? []).map((p) => [p.id, p]));
  const cats = new Map((c.inputs.categories ?? []).map((x) => [x.id, x.title]));
  const areas = new Map((c.inputs.areas ?? []).map((x) => [x.id, x.area_name]));
  return { names, cats, areas };
}

function catOf(a: BAppt, cats: Map<string, string>): string {
  return (a.category_id && cats.get(a.category_id)) || "Session";
}

// ---------------------------------------------------------------- sessions today

function todayPane(c: BentoCtx, mode: BentoMode): BentoBlock[] {
  const { cats, areas } = lookups(c);
  const start = istDayStart(c.nowMs);
  const counted = (a: BAppt) => apptMatches(a, { ...c.f, mode }) && (isGoingAhead(a) || a.status === "completed" || a.status === "cancelled");
  const sessionsIn = (x: { fromMs: number; toMs: number }) => (c.inputs.appointments ?? []).filter((a) => within(a.slot_time, x) && counted(a));
  const list = sessionsIn({ fromMs: start, toMs: start + DAY_MS });
  const lastWeek = sessionsIn({ fromMs: start - 7 * DAY_MS, toMs: start - 6 * DAY_MS }).length;
  const days = lastDays(14, c.nowMs);
  const word = (a: BAppt) => sessionStateWord(a, c.nowMs);
  const done = list.filter((a) => a.status === "completed").length;
  const live = list.filter((a) => word(a) === "In progress").length;
  const cancelled = list.filter((a) => a.status === "cancelled").length;
  const togo = list.length - done - live - cancelled;
  const total = Math.max(1, list.length);
  const next = list
    .filter((a) => isGoingAhead(a) && (ms(a.slot_time) ?? 0) > c.nowMs)
    .sort((x, y) => (ms(x.slot_time) ?? 0) - (ms(y.slot_time) ?? 0))
    .slice(0, 2);
  const blocks: BentoBlock[] = [
    {
      k: "big",
      value: countText(list.length),
      label: "sessions",
      size: "lg",
      delta: compareFigures(list.length, lastWeek, "vs the same day last week", "up"),
      spark: {
        values: perDay(sessionsIn({ fromMs: days[0], toMs: start + DAY_MS }).map((a) => ms(a.slot_time)), days),
        label: "Sessions per day, last 14 days",
      },
    },
    {
      k: "stack",
      label: "Sessions today by status",
      parts: [
        { label: "Done", value: countText(done), weight: pctOf(done, total), tone: "brand" },
        { label: "Live", value: countText(live), weight: pctOf(live, total), tone: "teal2" },
        { label: "To go", value: countText(togo), weight: pctOf(togo, total), tone: "indigo" },
        { label: "Cancelled", value: countText(cancelled), weight: pctOf(cancelled, total), tone: "slate" },
      ],
    },
  ];
  if (next.length) {
    blocks.push({
      k: "rows",
      items: next.map((a, i) => ({
        label: `${i === 0 ? "Next" : "Then"} · ${a.session_code ?? catOf(a, cats)}`,
        value: [formatClinicTime(a.slot_time), modeWord(a.visit_mode), a.visit_area_id ? areas.get(a.visit_area_id) : null].filter(Boolean).join(" · "),
      })),
    });
  } else {
    blocks.push({ k: "note", text: list.length ? "Nothing else booked for today." : "No sessions booked for today." });
  }
  return blocks;
}

export function today(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.appointments) return unreadableWidget("today", "Sessions today");
  return {
    id: "today",
    title: "Sessions today",
    panes: [
      { label: "All", blocks: todayPane(c, c.f.mode) },
      { label: "Online", blocks: todayPane(c, "online") },
      { label: "Home", blocks: todayPane(c, "home") },
    ],
    filterable: true,
  };
}

// ---------------------------------------------------------------- unassigned

/** Booked, going ahead, and nobody to see the patient. Two readers: the card and the sidebar's number. */
export function needsTherapist(a: BAppt, nowMs: number): boolean {
  return isGoingAhead(a) && !a.therapist_id && (ms(a.slot_time) ?? 0) > nowMs - HOUR_MS;
}

export function unassigned(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.appointments) return unreadableWidget("unassigned", "No therapist yet");
  const { cats, areas } = lookups(c);
  const list = c.inputs.appointments
    .filter((a) => needsTherapist(a, c.nowMs) && apptMatches(a, c.f))
    .sort((x, y) => (ms(x.slot_time) ?? 0) - (ms(y.slot_time) ?? 0));
  const urgent = list.filter((a) => (ms(a.slot_time) ?? 0) - c.nowMs < 24 * HOUR_MS).length;
  const blocks: BentoBlock[] = [
    { k: "big", value: countText(list.length), label: list.length === 1 ? "session" : "sessions", size: "lg", chips: urgent ? [{ text: `${urgent} within 24 hours`, tone: "rose" }] : [] },
  ];
  if (list.length) {
    blocks.push({
      k: "list",
      items: list.slice(0, 3).map((a) => ({
        title: `${a.session_code ?? "Session"} · ${catOf(a, cats)}`,
        sub: [modeWord(a.visit_mode), whenText(a.slot_time, c.nowMs), a.visit_area_id ? areas.get(a.visit_area_id) : null].filter(Boolean).join(" · "),
      })),
    });
  } else {
    blocks.push({ k: "note", text: "Every booked session has a therapist." });
  }
  return { id: "unassigned", title: "No therapist yet", subtitle: "Booked, and nobody to see the patient", panes: [{ label: "", blocks }], filterable: true };
}

// ---------------------------------------------------------------- notes overdue

export function notesOverdue(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.appointments || !c.inputs.notedAppointmentIds) return unreadableWidget("notesOverdue", "Session notes missing");
  const { names } = lookups(c);
  const noted = c.inputs.notedAppointmentIds;
  const missing = c.inputs.appointments.filter((a) => a.status === "completed" && !a.no_show && !noted.has(a.id) && apptMatches(a, c.f));
  const doneAt = (a: BAppt) => ms(a.completed_at) ?? ms(a.slot_time) ?? c.nowMs;
  const old = missing.filter((a) => c.nowMs - doneAt(a) > 48 * HOUR_MS).length;
  const byTherapist = new Map<string, BAppt[]>();
  for (const a of missing) {
    const k = a.therapist_id ?? "";
    byTherapist.set(k, [...(byTherapist.get(k) ?? []), a]);
  }
  const rows = [...byTherapist.entries()].sort((x, y) => y[1].length - x[1].length).slice(0, 3);
  const blocks: BentoBlock[] = [{ k: "big", value: countText(missing.length), size: "lg", chips: old ? [{ text: `${old} over 48 hours`, tone: "rose" }] : [] }];
  if (rows.length) {
    blocks.push({
      k: "list",
      items: rows.map(([id, list]) => {
        const oldest = Math.min(...list.map(doneAt));
        return { title: therapist(c, names.get(id)?.full_name), sub: `${plural(list.length, "session")} · oldest ${ageText(new Date(oldest).toISOString(), c.nowMs)}` };
      }),
    });
  } else {
    blocks.push({ k: "note", text: "Every completed session has its notes." });
  }
  return { id: "notesOverdue", title: "Session notes missing", subtitle: "Completed sessions with no notes yet", panes: [{ label: "", blocks }], hasNames: true, filterable: true };
}

// ---------------------------------------------------------------- recommendations

function recsBlocks(c: BentoCtx): BentoBlock[] {
  const b = bounds(c);
  // One waiting to be checked waits whenever it was suggested.
  const plans = (c.inputs.carePlans ?? []).filter((p) => p.status === "pending_review" || within(p.created_at, b));
  const n = (s: string) => plans.filter((p) => p.status === s).length;
  if (!plans.length) return [{ k: "note", text: `No programmes suggested ${noun(c)}.` }];
  const sent = plans.filter((p) => p.status !== "pending_review" && p.status !== "rejected").length;
  return [
    {
      k: "stages",
      items: [
        { label: "Waiting for you", value: countText(n("pending_review")), tone: "amber" },
        { label: "With patients", value: countText(n("active")) },
        { label: "Accepted & paid", value: countText(n("accepted")), tone: "hi" },
        { label: "Said no, or ran out", value: countText(n("declined") + n("expired") + n("withdrawn")) },
      ],
    },
    { k: "note", text: sent ? `${pctText(n("accepted"), sent)} of the ones sent ${noun(c)} were accepted and paid.` : `None sent to a patient ${noun(c)}.` },
  ];
}

export function recs(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.carePlans) return unreadableWidget("recs", "Programmes suggested");
  return { id: "recs", title: "Programmes suggested", panes: [{ label: "", blocks: recsBlocks(c) }] };
}

// ---------------------------------------------------------------- packages

function packagesBlocks(c: BentoCtx): BentoBlock[] {
  const b = bounds(c);
  const onlineIn = (x: { fromMs: number; toMs: number }) =>
    (c.inputs.packages ?? []).filter((p) => p.payment_status === "paid" && within(p.paid_at ?? p.created_at, x) && modeMatches(c.f.mode, "online"));
  const homeIn = (x: { fromMs: number; toMs: number }) =>
    (c.inputs.homePacks ?? []).filter((p) => (p.payment_status === "paid" || p.payment_mode === "cash_on_visit") && within(p.paid_at ?? p.created_at, x) && modeMatches(c.f.mode, "home_visit"));
  const online = onlineIn(b);
  const home = homeIn(b);
  const amt = (list: { amount_paid_paise: number | null }[]) => list.reduce((s, p) => s + (p.amount_paid_paise ?? 0), 0);
  const activeOnline = (c.inputs.packages ?? []).filter((p) => p.status === "active");
  const activeHome = (c.inputs.homePacks ?? []).filter((p) => p.status === "active");
  const credits = activeOnline.reduce((s, p) => s + Math.max(0, p.session_count - p.sessions_used), 0) + activeHome.reduce((s, p) => s + Math.max(0, p.visit_count - p.visits_used), 0);
  const soon = [...activeOnline, ...activeHome].filter((p) => {
    const t = ms(p.expires_at);
    return t !== null && t > c.nowMs && t - c.nowMs < 14 * DAY_MS;
  }).length;
  const locked = [...activeOnline, ...activeHome].filter((p) => p.locked_therapist_id).length;
  if (!online.length && !home.length && !credits && !locked) return [{ k: "note", text: `No programmes or visit packs sold ${noun(c)}.` }];
  return [
    {
      k: "big",
      value: countText(online.length + home.length),
      label: `sold · ${inr(amt(online) + amt(home))}`,
      size: "lg",
      delta: deltaFor(c, (x) => onlineIn(x).length + homeIn(x).length, "up"),
    },
    {
      k: "rows",
      items: [
        { label: "Online programmes", value: `${countText(online.length)} · ${inr(amt(online))}` },
        { label: "Home-visit packs", value: `${countText(home.length)} · ${inr(amt(home))}` },
        { label: "Sessions still to be used", value: countText(credits) },
        { label: "Running out in 14 days", value: countText(soon), chip: soon ? { text: "Soon", tone: "amber" } : undefined },
        { label: "Kept with one therapist", value: countText(locked) },
      ],
    },
  ];
}

export function packages(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.packages || !c.inputs.homePacks) return unreadableWidget("packages", "Programmes & visit packs");
  return { id: "packages", title: "Programmes & visit packs", subtitle: "Sold, and what is still to be used", panes: [{ label: "", blocks: packagesBlocks(c) }], filterable: true };
}

// ---------------------------------------------------------------- availability

const BLOCKS = [
  { label: "6–9", from: 6, to: 9 },
  { label: "9–12", from: 9, to: 12 },
  { label: "12–3", from: 12, to: 15 },
  { label: "3–6", from: 15, to: 18 },
  { label: "6–9", from: 18, to: 21 },
  { label: "9+", from: 21, to: 24 },
];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function availabilityPane(c: BentoCtx, weekOffset: 0 | 1): BentoBlock[] {
  const therapists = (c.inputs.profiles ?? []).filter((p) => p.role === "therapist" && p.approved !== false && p.active !== false && !p.deleted_at);
  const ids = new Set(therapists.map((t) => t.id));
  const tmpl = (c.inputs.availability ?? []).filter((r) => ids.has(r.therapist_id));
  // day_of_week here is 0 = Sunday (as JavaScript and Postgres count it).
  const weekStart = istDayStart(c.nowMs) - istWeekday(c.nowMs) * DAY_MS + weekOffset * 7 * DAY_MS;
  const open = Array.from({ length: 7 }, () => BLOCKS.map(() => 0));
  for (const r of tmpl) {
    const day = (r.day_of_week + 6) % 7;
    const block = BLOCKS.findIndex((x) => r.hour >= x.from && r.hour < x.to);
    if (block >= 0) open[day][block] += 1;
  }
  // A day's override switches an hour on or off for that one date.
  for (const o of c.inputs.overrides ?? []) {
    if (!ids.has(o.therapist_id)) continue;
    const t = Date.parse(`${o.date}T00:00:00+05:30`);
    const day = Math.floor((t - weekStart) / DAY_MS);
    if (day < 0 || day > 6) continue;
    const block = BLOCKS.findIndex((x) => o.hour >= x.from && o.hour < x.to);
    if (block < 0) continue;
    const inTemplate = tmpl.some((r) => r.therapist_id === o.therapist_id && (r.day_of_week + 6) % 7 === day && r.hour === o.hour);
    if (o.available && !inTemplate) open[day][block] += 1;
    if (!o.available && inTemplate) open[day][block] = Math.max(0, open[day][block] - 1);
  }
  const openHours = open.flat().reduce((s, v) => s + v, 0);
  const booked = (c.inputs.appointments ?? []).filter((a) => isGoingAhead(a) || a.status === "completed").filter((a) => within(a.slot_time, { fromMs: weekStart, toMs: weekStart + 7 * DAY_MS }));
  const bookedHours = booked.reduce((s, a) => s + (a.duration_minutes ?? 60) / 60, 0);
  const max = Math.max(1, ...open.flat());
  const onLeave = therapists.filter((t) => t.on_leave || (t.on_leave_from && t.on_leave_to && Date.parse(`${t.on_leave_from}T00:00:00+05:30`) < weekStart + 7 * DAY_MS && Date.parse(`${t.on_leave_to}T23:59:59+05:30`) >= weekStart)).length;
  if (openHours === 0) return [{ k: "note", text: therapists.length ? `None of your ${plural(therapists.length, "therapist")} has opened any hours ${weekOffset ? "next" : "this"} week.` : "No active therapists yet." }];
  return [
    {
      k: "tiles",
      min: 92,
      items: [
        { label: "Active therapists", value: countText(therapists.length) },
        { label: "Open hours / week", value: countText(openHours) },
        { label: "Booked", value: pctText(bookedHours, openHours) },
      ],
    },
    {
      k: "heat",
      columns: BLOCKS.map((x) => x.label),
      rows: WEEKDAYS.map((d, i) => ({ label: d, cells: open[i].map((v) => ({ text: countText(v), level: v / max })) })),
      caption: `Open therapist-hours by day and time, ${weekOffset ? "next" : "this"} week`,
    },
    { k: "note", text: `${plural(onLeave, "therapist")} on leave ${weekOffset ? "next" : "this"} week · week of ${formatClinicDateShort(weekStart)}` },
  ];
}

export function availability(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.profiles || !c.inputs.availability || !c.inputs.overrides || !c.inputs.appointments) return unreadableWidget("availability", "Therapists' availability");
  return { id: "availability", title: "Therapists' availability", panes: [{ label: "This week", blocks: availabilityPane(c, 0) }, { label: "Next week", blocks: availabilityPane(c, 1) }] };
}

// ---------------------------------------------------------------- online vs home

function modesPane(c: BentoCtx, byRevenue: boolean): BentoBlock[] {
  const b = bounds(c);
  const list = (c.inputs.appointments ?? []).filter((a) => (isGoingAhead(a) || a.status === "completed") && within(a.slot_time, b) && apptMatches(a, { ...c.f, mode: "all" }));
  const val = (a: BAppt) => (byRevenue ? (a.amount_paid_paise ?? 0) + (a.cash_collected_amount_paise ?? 0) : 1);
  const online = list.filter((a) => a.visit_mode === "online");
  const home = list.filter((a) => a.visit_mode === "home_visit");
  const on = online.reduce((s, a) => s + val(a), 0);
  const hv = home.reduce((s, a) => s + val(a), 0);
  const total = on + hv;
  if (!list.length) return [{ k: "note", text: `No sessions ${noun(c)}.` }];
  const parts = [
    { label: "Morning", from: 5, to: 12 },
    { label: "Midday", from: 12, to: 16 },
    { label: "Evening", from: 16, to: 21 },
    { label: "Night", from: 21, to: 29 },
  ];
  const slot = (a: BAppt) => {
    const t = ms(a.created_at) ?? 0;
    const h = istHour(t);
    const hh = h < 5 ? h + 24 : h;
    return parts.findIndex((p) => hh >= p.from && hh < p.to);
  };
  return [
    {
      k: "bubbles",
      label: `Online ${pctText(on, total)}, home visit ${pctText(hv, total)}`,
      items: [
        { value: pctText(on, total), label: `Online · ${byRevenue ? inr(on) : countText(online.length)}`, weight: Math.max(0.35, pctOf(on, total) / 100), tone: "indigo" },
        { value: pctText(hv, total), label: `Home · ${byRevenue ? inr(hv) : countText(home.length)}`, weight: Math.max(0.35, pctOf(hv, total) / 100), tone: "brand" },
      ],
    },
    { k: "label", text: "When they book" },
    {
      k: "heat",
      columns: ["Online", "Home visit"],
      rows: parts.map((p, i) => {
        const o = online.filter((a) => slot(a) === i).length;
        const h = home.filter((a) => slot(a) === i).length;
        return { label: p.label, cells: [{ text: pctText(o, online.length || 1), level: pctOf(o, online.length || 1) / 100 }, { text: pctText(h, home.length || 1), level: pctOf(h, home.length || 1) / 100 }] };
      }),
      caption: "Share of each mode's bookings by time of day",
    },
  ];
}

export function modes(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.appointments) return unreadableWidget("modes", "Online vs home visit");
  return { id: "modes", title: "Online vs home visit", subtitle: `Which one, and what time of day · ${bentoFiltersNoun(c.f)}`, panes: [{ label: "Sessions", blocks: modesPane(c, false) }, { label: "Revenue", blocks: modesPane(c, true) }] };
}

// ---------------------------------------------------------------- clinical outcomes

function clinicalBlocks(c: BentoCtx): BentoBlock[] {
  const b = bounds(c);
  const pain = (c.inputs.painAssessments ?? []).filter((p) => p.pain_percent !== null);
  // Pain drop: each patient's first score against their latest, for patients
  // with a reading in the window and at least two in all.
  const byPatient = new Map<string, { t: number; v: number }[]>();
  for (const p of pain) {
    const t = ms(p.created_at);
    if (t === null) continue;
    byPatient.set(p.patient_id, [...(byPatient.get(p.patient_id) ?? []), { t, v: p.pain_percent as number }]);
  }
  const drops: number[] = [];
  for (const list of byPatient.values()) {
    if (list.length < 2) continue;
    list.sort((x, y) => x.t - y.t);
    const last = list[list.length - 1];
    if (last.t < b.fromMs || last.t >= b.toMs) continue;
    const first = list[0];
    if (first.v > 0) drops.push(((first.v - last.v) / first.v) * 100);
  }
  const plansActive = (c.inputs.carePlans ?? []).filter((p) => p.status === "accepted" || p.status === "active").length;
  const accepted = (c.inputs.carePlans ?? []).filter((p) => p.status === "accepted" && within(p.accepted_at, b)).length;
  const entries = pain.filter((p) => within(p.created_at, b)).length;
  if (!drops.length && !plansActive && !accepted && !entries) return [{ k: "note", text: `No pain readings or programmes ${noun(c)}.` }];
  const drop = drops.length ? Math.round(drops.reduce((s, d) => s + d, 0) / drops.length) : null;
  return [
    {
      k: "tiles",
      min: 110,
      items: [
        ...(drop === null ? [] : [{ label: drop < 0 ? "Pain went up by, on average" : "Pain went down by, on average", value: `${Math.abs(drop)}%`, tone: drop > 0 ? ("hi" as const) : undefined }]),
        { label: "Programmes running", value: countText(plansActive) },
        { label: "Programmes accepted", value: countText(accepted) },
        { label: "Pain Map entries", value: countText(entries) },
      ],
    },
    ...(drops.length ? [{ k: "note" as const, text: `From ${plural(drops.length, "patient")} with two or more pain readings.` }] : []),
  ];
}

export function clinical(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.painAssessments || !c.inputs.carePlans) return unreadableWidget("clinical", "How patients are doing");
  return { id: "clinical", title: "How patients are doing", subtitle: "Totals only, nobody named", panes: [{ label: "", blocks: clinicalBlocks(c) }] };
}

// ---------------------------------------------------------------- sessions booked

function sessionsPane(c: BentoCtx, keep: (a: BAppt) => boolean): { blocks: BentoBlock[]; subtitle: string } {
  const { names, cats } = lookups(c);
  const all = (c.inputs.appointments ?? []).filter((a) => apptMatches(a, c.f) && keep(a) && (a.payment_status === "paid" || a.payment_terms === "pay_later" || a.status === "completed" || a.status === "cancelled"));
  const b = bounds(c);
  const inRange = all.filter((a) => within(a.slot_time, b));
  const completed = inRange.filter((a) => a.status === "completed" && !a.no_show).length;
  const noShow = inRange.filter((a) => a.status === "completed" && a.no_show).length;
  const cancelled = inRange.filter((a) => a.status === "cancelled").length;
  const upcoming = inRange.filter((a) => isGoingAhead(a)).length;
  const total = Math.max(1, completed + noShow + cancelled + upcoming);
  const booked = all.filter((a) => within(a.created_at, b)).length;
  const recent = [...all].sort((x, y) => Math.abs((ms(x.slot_time) ?? 0) - c.nowMs) - Math.abs((ms(y.slot_time) ?? 0) - c.nowMs)).slice(0, 6);
  return {
    subtitle: `${countText(all.length)} overall${c.f.range === "all" ? "" : ` · ${countText(booked)} booked ${noun(c)}`}`,
    blocks: [
      {
        k: "stack",
        label: `Sessions ${bentoFiltersNoun(c.f)} by state`,
        parts: [
          { label: "Completed", value: countText(completed), weight: pctOf(completed, total), tone: "brand" },
          { label: "Upcoming", value: countText(upcoming), weight: pctOf(upcoming, total), tone: "indigo" },
          { label: "Cancelled", value: countText(cancelled), weight: pctOf(cancelled, total), tone: "slate" },
          { label: "No-show", value: countText(noShow), weight: pctOf(noShow, total), tone: "rose" },
        ],
      },
      recent.length
        ? {
            k: "table",
            caption: "The sessions nearest to now",
            columns: ["Session", "Patient", "Therapist", "Condition", "Mode", "When (IST)", "Status", "Amount"],
            rows: recent.map((a) => [
              a.session_code ?? "-",
              person(c, names.get(a.patient_id)?.full_name),
              a.therapist_id ? therapist(c, names.get(a.therapist_id)?.full_name) : "—",
              catOf(a, cats),
              modeWord(a.visit_mode),
              whenText(a.slot_time, c.nowMs),
              sessionStateWord(a, c.nowMs),
              inr(a.amount_paid_paise ?? a.amount_due_paise ?? a.list_price_paise ?? 0),
            ]),
          }
        : { k: "note", text: "No sessions booked yet." },
    ],
  };
}

export function sessions(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.appointments) return unreadableWidget("sessions", "Sessions booked");
  const panes = [
    { label: "All", ...sessionsPane(c, () => true) },
    { label: "Online", ...sessionsPane(c, (a) => a.visit_mode === "online") },
    { label: "Home visit", ...sessionsPane(c, (a) => a.visit_mode === "home_visit") },
    { label: "Programmes", ...sessionsPane(c, (a) => !!a.package_purchase_id || !!a.home_visit_purchase_id) },
  ];
  return { id: "sessions", title: "Sessions booked", subtitle: panes[0].subtitle, panes, hasNames: true, filterable: true };
}

// ---------------------------------------------------------------- people

function peoplePane(c: BentoCtx, which: "all" | "active" | "pending"): BentoBlock[] {
  const ps = (c.inputs.profiles ?? []).filter((p) => !p.deleted_at);
  const keep = (p: (typeof ps)[number]) =>
    which === "all" ? true : which === "active" ? p.active !== false && p.approved !== false : p.approved === false;
  const count = (role: string) => ps.filter((p) => p.role === role && keep(p)).length;
  const b = bounds(c);
  const fresh = (role: string) => ps.filter((p) => p.role === role && within(p.created_at, b)).length;
  const joined = [["patient", fresh("patient")], ["therapist", fresh("therapist")], ["hospital", fresh("hospital")]] as const;
  const patients = count("patient");
  const therapists = count("therapist");
  const hospitals = count("hospital");
  const max = Math.max(1, patients, therapists, hospitals);
  const weeks = Array.from({ length: 12 }, (_, i) => istDayStart(c.nowMs) - (11 - i) * 7 * DAY_MS - istWeekday(c.nowMs) * DAY_MS);
  const signups = weeks.map((w) => ps.filter((p) => p.role === "patient" && within(p.created_at, { fromMs: w, toMs: w + 7 * DAY_MS })).length);
  return [
    {
      k: "bubbles",
      label: `${plural(patients, "patient")}, ${plural(therapists, "therapist")}, ${plural(hospitals, "hospital")}`,
      items: [
        { value: countText(patients), label: "patients", weight: Math.max(0.4, patients / max), tone: "brand" },
        { value: countText(therapists), label: "therapists", weight: Math.max(0.4, therapists / max), tone: "indigo" },
        { value: countText(hospitals), label: "hospitals", weight: Math.max(0.4, hospitals / max), tone: "slate" },
      ],
    },
    ...(c.f.range === "all"
      ? []
      : [{ k: "note" as const, text: joined.some(([, n]) => n > 0) ? `New ${noun(c)}: ${joined.filter(([, n]) => n > 0).map(([role, n]) => plural(n, role)).join(", ")}.` : `Nobody new ${noun(c)}.` }]),
    { k: "bars", label: "New patient sign-ups per week, last 12 weeks", values: signups, points: weeks.map((w) => formatClinicDateShort(w)), names: weeks.map((w) => `Week from ${formatClinicDateShort(w)}`), tone: "brand", axis: [formatClinicDateShort(weeks[0]), formatClinicDateShort(weeks[6]), formatClinicDateShort(weeks[11])], unitLabel: "New patients", axisLabel: "Week starting (IST)", each: "week", highlightLast: true },
  ];
}

export function people(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.profiles) return unreadableWidget("people", "People registered");
  return { id: "people", title: "People registered", panes: [{ label: "All", blocks: peoplePane(c, "all") }, { label: "Active", blocks: peoplePane(c, "active") }, { label: "Waiting", blocks: peoplePane(c, "pending") }] };
}

// ---------------------------------------------------------------- pending approval

export function approvals(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.profiles) return unreadableWidget("approvals", "Waiting for approval");
  const waiting = c.inputs.profiles
    .filter((p) => (p.role === "therapist" || p.role === "hospital") && p.approved === false && !p.deleted_at)
    .sort((x, y) => (ms(x.created_at) ?? 0) - (ms(y.created_at) ?? 0));
  const t = waiting.filter((p) => p.role === "therapist").length;
  const h = waiting.length - t;
  const blocks: BentoBlock[] = waiting.length
    ? [
        {
          k: "list",
          items: waiting.slice(0, 3).map((p, i) => ({
            title: p.role === "hospital" ? p.organization_name || "A hospital" : therapist(c, p.full_name),
            sub: [p.role === "hospital" ? "Hospital" : "Therapist", p.specialization, ageText(p.created_at, c.nowMs)].filter(Boolean).join(" · "),
            ...(i === 0 ? { chip: { text: "Waiting", tone: "amber" as const } } : {}),
          })),
        },
        { k: "note", text: `${plural(t, "therapist")} · ${plural(h, "hospital")} · oldest ${ageText(waiting[0].created_at, c.nowMs)}` },
      ]
    : [{ k: "note", text: "Nobody is waiting for approval." }];
  return { id: "approvals", title: "Waiting for approval", subtitle: `${countText(waiting.length)} waiting`, ...(waiting.length ? { brief: `${countText(waiting.length)} waiting · oldest ${ageText(waiting[0].created_at, c.nowMs)}` } : {}), panes: [{ label: "", blocks }], hasNames: true };
}

// ---------------------------------------------------------------- profile change requests

const FIELD_WORDS: Record<string, string> = {
  full_name: "name",
  phone: "phone number",
  email: "email",
  languages: "languages",
  specialization: "specialisation",
  bio: "bio",
  date_of_birth: "date of birth",
  gender: "gender",
  emergency_contact_name: "emergency contact",
  emergency_contact_phone: "emergency contact",
  credentials: "credentials",
  years_experience: "experience",
  organization_name: "organisation name",
  preferred_language: "language",
};

function changesBlocks(c: BentoCtx): BentoBlock[] {
  const b = bounds(c);
  const { names } = lookups(c);
  // One waiting to be checked waits whenever it was asked.
  const reqs = (c.inputs.profileChanges ?? []).filter((r) => r.status === "pending" || within(r.created_at, b));
  if (!reqs.length) return [{ k: "note", text: "No changes waiting for a look." }];
  const n = (s: string) => reqs.filter((r) => r.status === s).length;
  const total = Math.max(1, reqs.length);
  const pending = reqs.filter((r) => r.status === "pending").sort((x, y) => (ms(x.created_at) ?? 0) - (ms(y.created_at) ?? 0));
  return [
    {
      k: "stack",
      label: "Profile change requests by outcome",
      parts: [
        { label: "Waiting", value: countText(n("pending")), weight: pctOf(n("pending"), total), tone: "amber" },
        { label: "Approved", value: countText(n("approved")), weight: pctOf(n("approved"), total), tone: "brand" },
        { label: "Declined", value: countText(n("declined")), weight: pctOf(n("declined"), total), tone: "slate" },
      ],
    },
    pending.length
      ? {
          k: "list",
          items: pending.slice(0, 2).map((r) => {
            const p = names.get(r.user_id);
            const who = p?.role === "therapist" ? therapist(c, p.full_name) : person(c, p?.full_name);
            const fields = [...new Set(r.fields.map((f) => FIELD_WORDS[f] ?? f.replace(/_/g, " ")))].slice(0, 2).join(", ");
            return { title: who, sub: `${p?.role === "therapist" ? "Therapist" : p?.role === "hospital" ? "Hospital" : "Patient"} · ${fields || "details"}`, chip: { text: "Waiting", tone: "amber" as const } };
          }),
        }
      : { k: "note", text: "No changes waiting for a look." },
  ];
}

export function profileChanges(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.profileChanges || !c.inputs.profiles) return unreadableWidget("profileChanges", "Profile changes to check");
  return { id: "profileChanges", title: "Profile changes to check", panes: [{ label: "", blocks: changesBlocks(c) }], hasNames: true };
}

// ---------------------------------------------------------------- health profile reviews

const SPECIALTY_WORDS: Record<string, string> = { ortho: "Orthopaedic", neuro: "Neurological", pediatrics: "Paediatric", geriatric: "Geriatric", cardiopulmonary: "Cardiopulmonary" };

export function healthReviews(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.conditionProfiles || !c.inputs.conditionChanges || !c.inputs.profiles) return unreadableWidget("healthReviews", "Health Profiles to check");
  const { names } = lookups(c);
  const items = [
    ...c.inputs.conditionProfiles.filter((p) => p.status === "pending_review").map((p) => ({ who: p.patient_id, at: p.updated_at, what: `${SPECIALTY_WORDS[p.specialty ?? ""] ?? "Health Profile"} · first profile` })),
    ...c.inputs.conditionChanges.filter((r) => r.status === "pending").map((r) => ({ who: r.patient_id, at: r.created_at, what: `${SPECIALTY_WORDS[r.proposed_specialty ?? ""] ?? "Health Profile"} · changed answers` })),
  ].sort((x, y) => (ms(x.at) ?? 0) - (ms(y.at) ?? 0));
  const blocks: BentoBlock[] = items.length
    ? [{ k: "list", items: items.slice(0, 4).map((i, at) => ({ title: person(c, names.get(i.who)?.full_name), sub: `${i.what} · ${ageText(i.at, c.nowMs)}`, ...(at === 0 ? { chip: { text: "Waiting", tone: "amber" as const } } : {}) })) }]
    : [{ k: "note", text: "No Health Profiles waiting for review." }];
  return { id: "healthReviews", title: "Health Profiles to check", subtitle: items.length ? `${countText(items.length)} waiting · oldest ${ageText(items[0].at, c.nowMs)}` : "None waiting", panes: [{ label: "", blocks }], hasNames: true };
}

// ---------------------------------------------------------------- declined applications

function declinedBlocks(c: BentoCtx): BentoBlock[] {
  const b = bounds(c);
  const list = (c.inputs.declined ?? []).filter((d) => within(d.declined_at, b));
  const reasons = tally(list, (d) => d.reason_code ?? "other").slice(0, 4);
  return [
    { k: "tiles", min: 96, items: [{ label: "Therapists", value: countText(list.filter((d) => d.kind === "therapist").length) }, { label: "Hospitals", value: countText(list.filter((d) => d.kind === "hospital").length) }, { label: "Patients", value: countText(list.filter((d) => d.kind === "patient").length) }] },
    reasons.length
      ? { k: "rows", items: reasons.map(([code, n]) => ({ label: DECLINE_REASON_LABELS[code as keyof typeof DECLINE_REASON_LABELS] ?? "Other", value: countText(n) })) }
      : { k: "note", text: `Nobody declined ${noun(c)}.` },
  ];
}

export function declined(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.declined) return unreadableWidget("declined", "Declined applications");
  const list = c.inputs.declined.filter((d) => within(d.declined_at, bounds(c)));
  const said = (["therapist", "hospital", "patient"] as const).map((kind) => [kind, list.filter((d) => d.kind === kind).length] as const).filter(([, n]) => n > 0);
  return { id: "declined", title: "Declined applications", ...(said.length ? { brief: said.map(([kind, n]) => plural(n, kind)).join(" · ") } : {}), panes: [{ label: "", blocks: declinedBlocks(c) }] };
}

// ---------------------------------------------------------------- hospital referrals

export function referrals(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.referrals || !c.inputs.profiles) return unreadableWidget("referrals", "Hospital referrals");
  const b = bounds(c);
  const { names } = lookups(c);
  const list = c.inputs.referrals.filter((r) => within(r.created_at, b));
  const booked = (r: (typeof list)[number]) => r.status === "converted";
  const byHospital = new Map<string, { n: number; booked: number }>();
  for (const r of list) {
    const cur = byHospital.get(r.hospital_id) ?? { n: 0, booked: 0 };
    byHospital.set(r.hospital_id, { n: cur.n + 1, booked: cur.booked + (booked(r) ? 1 : 0) });
  }
  const rows = [...byHospital.entries()].sort((x, y) => y[1].n - x[1].n).slice(0, 5);
  const widths = scaled(rows, (r) => r[1].n);
  const totalBooked = list.filter(booked).length;
  const said = `${countText(list.length)} referred · ${countText(totalBooked)} booked`;
  return {
    id: "referrals",
    title: "Hospital referrals",
    ...(list.length ? { subtitle: `${said} · ${pctText(totalBooked, list.length)}`, brief: said } : {}),
    panes: [
      {
        label: "",
        blocks: rows.length
          ? [{ k: "meters", items: rows.map(([id, v], i) => ({ label: names.get(id)?.organization_name || "A hospital", value: `${countText(v.n)} → ${countText(v.booked)} booked`, pct: widths[i], tone: "brand" })) }]
          : [{ k: "note", text: `No referrals ${noun(c)}.` }],
      },
    ],
  };
}

// ---------------------------------------------------------------- trusted patients

export function trustedPatients(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.trustedCodes || !c.inputs.appointments) return unreadableWidget("trustedPatients", "Trusted patients");
  const codes = [...c.inputs.trustedCodes].sort((x, y) => (ms(y.created_at) ?? 0) - (ms(x.created_at) ?? 0));
  const owedBy = (patient: string | null) =>
    patient
      ? (c.inputs.appointments ?? []).filter((a) => a.patient_id === patient && isOpenPayLaterSession(a)).reduce((s, a) => s + (a.amount_due_paise ?? 0), 0)
      : 0;
  const stillOwed = codes.filter((x) => x.status !== "revoked").reduce((s, x) => s + owedBy(x.redeemed_by), 0);
  const row = (x: (typeof codes)[number]) => {
    const o = owedBy(x.redeemed_by);
    const when = x.status === "revoked" ? `cancelled ${formatClinicDateShort(x.revoked_at)}` : x.status === "redeemed" ? `used ${formatClinicDateShort(x.redeemed_at)}` : `given ${ageText(x.created_at, c.nowMs) === "today" ? "today" : formatClinicDateShort(x.created_at)}`;
    return {
      title: person(c, x.patient_name),
      sub: `${when}${o ? ` · owes ${inr(o)}` : x.status === "redeemed" ? " · nothing owed" : ""}`,
      chip: { text: x.status === "active" ? "Active" : x.status === "redeemed" ? "Used" : "Cancelled", tone: (x.status === "active" ? "hi" : "soft") as "hi" | "soft" },
    };
  };
  const pane = (label: string, keep: (s: string) => boolean) => {
    const list = codes.filter((x) => keep(x.status)).slice(0, 5);
    return { label, blocks: list.length ? [{ k: "list" as const, items: list.map(row) }] : [{ k: "note" as const, text: codes.length ? "None here." : "Nobody has been given a pay-later code yet." }] };
  };
  const active = codes.filter((x) => x.status === "active").length;
  return {
    id: "trustedPatients",
    title: "Trusted patients",
    brief: codes.length ? `${plural(active, "patient")} can pay later${stillOwed ? ` · ${inr(stillOwed)} owed` : ""}` : undefined,
    subtitle: `${plural(active, "patient")} can book now and pay later · ${inr(stillOwed)} still owed`,
    panes: [pane("Active", (s) => s === "active"), pane("Used", (s) => s === "redeemed"), pane("Cancelled", (s) => s === "revoked"), pane("All", () => true)],
    hasNames: true,
  };
}

// ---------------------------------------------------------------- ratings

function ratingsPane(c: BentoCtx, who: "patients" | "therapists"): BentoBlock[] {
  const list = (c.inputs.appointments ?? [])
    .filter((a) => a.status === "completed" && apptMatches(a, c.f))
    .map((a) => (who === "patients" ? (a.patient_rating_excluded ? null : a.patient_rating) : a.therapist_rating_excluded ? null : a.therapist_rating))
    .filter((r): r is number => typeof r === "number" && r > 0);
  const avg = list.length ? list.reduce((s, r) => s + r, 0) / list.length : null;
  const buckets = [
    { label: "5 stars", n: list.filter((r) => r === 5).length },
    { label: "4 stars", n: list.filter((r) => r === 4).length },
    { label: "3 stars", n: list.filter((r) => r === 3).length },
    { label: "2 stars or less", n: list.filter((r) => r <= 2).length },
  ];
  if (avg === null) return [{ k: "note", text: who === "patients" ? "No ratings from patients yet." : "No ratings from therapists yet." }];
  const blocks: BentoBlock[] = [
    { k: "big", value: avg.toFixed(1), label: `★ from ${plural(list.length, "rating")}`, size: "lg" },
    { k: "meters", items: buckets.map((b, i) => ({ label: b.label, value: countText(b.n), pct: pctOf(b.n, list.length), tone: i < 2 ? "brand" : "slate" })) },
  ];
  if (who === "patients" && c.inputs.testimonial) {
    const t = c.inputs.testimonial;
    blocks.push({ k: "quote", text: t.quote, who: ["A patient", t.condition_label, t.rating ? `${t.rating}★` : null].filter(Boolean).join(" · ") });
  }
  return blocks;
}

export function ratings(c: BentoCtx): BentoWidgetData {
  if (!c.inputs.appointments) return unreadableWidget("ratings", "Ratings & feedback");
  return { id: "ratings", title: "Ratings & feedback", panes: [{ label: "Patients", blocks: ratingsPane(c, "patients") }, { label: "Therapists", blocks: ratingsPane(c, "therapists") }], filterable: true };
}

