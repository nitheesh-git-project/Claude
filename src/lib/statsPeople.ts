// Who came and who registered: the rows behind the stats page's Today,
// Visitors and Registrations screens.
//
// What somebody did is read from two places. The visit record holds the pages
// and booking steps of a visitor who agreed to analytics; everything that
// matters -- an account made, a booking started, money paid -- is taken from
// the clinic's own records, never from what a browser said.
//
// Pure. A name leaves here through person()/therapist() only, so it is
// initials unless a signed-in admin has shown names (which is logged), and no
// row carries an id.

import { clinicDayParts, formatClinicDate, formatClinicDateShort, formatClinicDateTime, formatClinicDayDate, formatClinicTime } from "./formatDateTime";
import { bentoFiltersLabel, countryMatches, istDayStart, modeMatches, type BentoFilters } from "./statsBento";
import { countText, plural } from "./statsBentoBlocks";
import { bounds, DAY_MS, inr, isCaptured, capturedPaise, isGoingAhead, MINUTE_MS, ms, paymentFacts, person, therapist, within, type BentoCtx } from "./statsBentoCommon";
import type { BAppt, BPayment, BProfile, BSiteVisit } from "./statsBentoInputs";
import { add, inSpan, salesOf, signed, totalSales, type Sale } from "./statsBentoAnalytics";
import { countryName, pageWord } from "./statsBentoLive";
import { HERE_NOW_MS, seenSince, visitCounts, visitsIn } from "./statsVisits";
import { isUserActivityAction, USER_ACTIVITY_META } from "./userActivity";
import { VISIT_GAP_MINUTES, visitSourceText, type VisitStep } from "./visitRecord";

/** The most rows a list sends to the browser; the screen says when there are more. */
export const PEOPLE_ROWS = 200;

const GAP_MS = VISIT_GAP_MINUTES * MINUTE_MS;

export type PillTone = "good" | "wait" | "bad" | "plain";
export type Pill = { text: string; tone: PillTone };

// ---------------------------------------------------------------- one visit, with what the clinic's records say of it

export type VisitFacts = {
  v: BSiteVisit;
  fromMs: number;
  lastMs: number;
  /** Until when something this person did still belongs to the visit. */
  untilMs: number;
  user: BProfile | null;
  /** Made their account during this visit. */
  registered: boolean;
  bookings: BAppt[];
  payments: { at: number; paise: number; p: BPayment | null; a: BAppt | null }[];
};

function groupBy<T>(rows: readonly T[], key: (r: T) => string | null): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    if (k === null) continue;
    const had = out.get(k);
    if (had) had.push(r);
    else out.set(k, [r]);
  }
  return out;
}

/** Every followed visit with what its person did during it, oldest first. Null when a source could not be read. */
export function visitFacts(c: BentoCtx): VisitFacts[] | null {
  const { visits, profiles, appointments, payments } = c.inputs;
  if (!visits || !profiles || !appointments || !payments) return null;
  const users = new Map(profiles.map((p) => [p.id, p]));
  const bookings = groupBy(appointments, (a) => a.patient_id);
  const paid = groupBy(payments.filter((p) => isCaptured(p) && p.captured_at), (p) => p.patient_id);
  const apptById = new Map(appointments.map((a) => [a.id, a]));
  const rows = visits
    .filter((v) => v.visitor_id)
    .map((v) => ({ v, fromMs: ms(v.started_at) ?? 0, lastMs: ms(v.last_at) ?? ms(v.started_at) ?? 0 }))
    .sort((x, y) => x.fromMs - y.fromMs);
  // A person's next visit ends this one's reach: one booking is never told twice.
  const nextStart = new Map<BSiteVisit, number>();
  const upcoming = new Map<string, number>();
  for (let i = rows.length - 1; i >= 0; i--) {
    const { v, fromMs } = rows[i];
    const keys = [`v:${v.visitor_id}`, ...(v.user_id ? [`u:${v.user_id}`] : [])];
    nextStart.set(v, Math.min(...keys.map((k) => upcoming.get(k) ?? Infinity)));
    for (const k of keys) upcoming.set(k, fromMs);
  }
  return rows.map(({ v, fromMs, lastMs }) => {
    const user = v.user_id ? users.get(v.user_id) ?? null : null;
    const untilMs = Math.min(lastMs + GAP_MS, nextStart.get(v) ?? Infinity);
    const during = (t: number | null) => t !== null && t >= fromMs - MINUTE_MS && t < untilMs;
    const own = user ? bookings.get(user.id) ?? [] : [];
    return {
      v,
      fromMs,
      lastMs,
      untilMs,
      user,
      registered: !!user && during(ms(user.created_at)),
      bookings: own.filter((a) => during(ms(a.created_at))),
      payments: (user ? paid.get(user.id) ?? [] : [])
        .filter((p) => during(ms(p.captured_at)))
        .map((p) => ({ at: ms(p.captured_at) as number, paise: capturedPaise(p), p, a: p.target_appointment_id ? apptById.get(p.target_appointment_id) ?? null : null })),
    };
  });
}

// ---------------------------------------------------------------- from a visit to a payment

export type VisitFunnel = { visited: number; opened: number; started: number; paid: number };

const BOOKING_STEPS = new Set(["booking", "service", "slot", "checkout", "pay-failed", "pay-closed", "booked"]);
const PAY_STEPS = new Set(["checkout", "pay-failed", "pay-closed", "booked"]);
const BOOKING_PAGE = /^\/(book|book-home-visit|get-started)(\/|$)/;
const openedBooking = (v: BSiteVisit) => v.steps.some((s) => BOOKING_STEPS.has(s.k) || (s.k === "page" && BOOKING_PAGE.test(s.p ?? "")));

/** The step that says they got as far as paying, or all the way, when the clinic has no record of it under this visit. */
const wentToPay = (v: BSiteVisit, mode: (m: "online" | "home_visit" | null) => boolean = () => true) =>
  v.steps.some((s) => PAY_STEPS.has(s.k) && mode(s.w === "home" ? "home_visit" : s.w === "video" ? "online" : null));

/** How far each followed visit got. Whoever did a later step counts in every earlier one, so no step can be larger than the one before. */
export function visitFunnel(facts: readonly VisitFacts[], b: { fromMs: number; toMs: number }, f: Pick<BentoFilters, "mode" | "country">): VisitFunnel {
  const out: VisitFunnel = { visited: 0, opened: 0, started: 0, paid: 0 };
  for (const x of facts) {
    if (x.fromMs < b.fromMs || x.fromMs >= b.toMs || !countryMatches(f.country, x.v.country)) continue;
    out.visited += 1;
    const mode = (m: "online" | "home_visit" | null) => modeMatches(f.mode, m);
    const paid = x.payments.some((p) => mode(p.a?.visit_mode ?? (p.p ? paymentFacts(p.p, new Map(), new Map()).mode : null)));
    const started = paid || x.bookings.some((a) => mode(a.visit_mode)) || wentToPay(x.v, mode);
    if (paid) out.paid += 1;
    if (started) out.started += 1;
    if (started || openedBooking(x.v)) out.opened += 1;
  }
  return out;
}

// ---------------------------------------------------------------- words

const WHICH_BOOKING: Record<string, string> = { video: "a video session", home: "a home visit" };
const REACH: Record<string, string> = { phone: "Tapped the phone number", email: "Tapped the email address", whatsapp: "Opened WhatsApp" };

function stepText(s: VisitStep): string {
  const what = s.w ? WHICH_BOOKING[s.w] : undefined;
  switch (s.k) {
    case "page": {
      const word = pageWord(s.p ?? null);
      return word === "Other" ? "Opened another page" : `Opened ${word}`;
    }
    case "contact":
      return REACH[s.w ?? ""] ?? "Tapped a way to reach the clinic";
    case "booking":
      return `Began booking ${what ?? "a session"}`;
    case "service":
      return `Chose ${what ?? "a service"}`;
    case "slot":
      return "Picked a time";
    case "checkout":
      return "Went to pay";
    case "pay-failed":
      return "The payment did not go through";
    case "pay-closed":
      return "Closed the payment without paying";
    case "booked":
      return "Finished booking";
    case "signed-in":
      return "Signed in";
  }
}

const ROLE: Record<string, string> = { patient: "Patient", therapist: "Therapist", hospital: "Hospital" };
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** "Sat 2 Jan". */
export const dayText = (t: number) => {
  const d = clinicDayParts(t);
  return `${d.weekday} ${d.day} ${d.month}`;
};
/** "2:10 pm" for something today, "Sat 2 Jan, 2:10 pm" for any other day. */
const atText = (t: number, todayMs: number) => (t >= todayMs && t < todayMs + DAY_MS ? formatClinicTime(t) : `${dayText(t)}, ${formatClinicTime(t)}`);

/** A number in place of a name, the same one each time this browser comes. It says nothing about who it is. */
export function visitorNumber(visitorId: string): string {
  return String((parseInt(visitorId.replace(/[^0-9a-f]/gi, "").slice(0, 8), 16) % 9000) + 1000);
}

/** Somebody with an account, as the page names them. */
function accountName(c: BentoCtx, p: BProfile): string {
  if (p.role === "hospital") return p.organization_name?.trim() || "A hospital";
  return p.role === "therapist" ? therapist(c, p.full_name) : person(c, p.full_name);
}

const place = (v: Pick<BSiteVisit, "city" | "country">) => [v.city, v.country ? countryName(v.country) : null].filter(Boolean).join(", ") || "Not known";

/** "Knee pain, video session": what a booking or a payment was for. */
function bookingWhat(a: Pick<BAppt, "category_id" | "visit_mode"> | null, cats: Map<string, string>, purpose?: string): string {
  if (purpose === "session_package") return "a programme";
  if (purpose === "home_visit_package") return "a home-visit pack";
  if (!a) return "a session";
  const kind = a.visit_mode === "home_visit" ? "home visit" : "video session";
  const condition = a.category_id ? cats.get(a.category_id) : undefined;
  return condition ? `${condition}, ${kind}` : kind;
}

/** Nothing left to pay on it: paid, free, or agreed to be paid later. */
function settled(a: BAppt): boolean {
  return a.payment_status === "paid" || a.payment_terms === "pay_later";
}

/** The stretch a screen covers, in dates: "Sat 2 Jan 2027, up to 2:30 pm" or "4 Dec – 2 Jan, up to 2:30 pm". */
export function periodText(f: BentoFilters, nowMs: number): string {
  const label = bentoFiltersLabel(f);
  if (f.range === "all") return label;
  const b = bounds({ f, nowMs });
  const upTo = b.toMs > nowMs ? `, up to ${formatClinicTime(nowMs)}` : "";
  const whole = istDayStart(b.fromMs) === b.fromMs && istDayStart(b.toMs) === b.toMs;
  if (!whole) return f.range === "custom" ? label : `${label}, up to ${formatClinicTime(nowMs)}`;
  if (b.toMs - b.fromMs <= DAY_MS) return `${formatClinicDayDate(b.fromMs)}${upTo}`;
  const end = Math.min(b.toMs - 1, nowMs);
  const sameYear = formatClinicDate(b.fromMs).slice(-4) === formatClinicDate(end).slice(-4);
  return `${sameYear ? formatClinicDateShort(b.fromMs) : formatClinicDate(b.fromMs)} to ${formatClinicDate(end)}${upTo}`;
}

// ---------------------------------------------------------------- visitors

export type VisitorTag = "here" | "registered" | "paid" | "unpaid" | "first" | "abroad";

export type VisitorRow = {
  /** Tells two rows apart while the list refreshes: a moment and a number, never an id. */
  key: string;
  who: string;
  /** "Patient · first visit", "Not registered · came before". */
  sub: string;
  date: string;
  time: string;
  place: string;
  device: string;
  source: string;
  last: string;
  lastAt: string;
  stayed: string;
  result: Pill;
  tags: VisitorTag[];
  steps: { at: string; text: string }[];
};

export type Shares = { label: string; value: number }[];

export type VisitorsData = {
  /** Every visit in the stretch, followed or only counted. */
  total: number;
  /** Visits with no row: people who said no to analytics, or days Google counted. */
  notFollowed: number;
  rows: VisitorRow[];
  /** Followed visits, when there are more than the rows sent. */
  followed: number;
  places: Shares;
  sources: Shares;
  recordStart: string | null;
};

function stayedText(x: VisitFacts, here: boolean): string {
  const minutes = Math.round((x.lastMs - x.fromMs) / MINUTE_MS);
  const long = minutes < 1 ? "less than a minute" : plural(minutes, "minute");
  return here ? `Here now, ${long} so far` : capital(long);
}

function timeline(c: BentoCtx, x: VisitFacts, cats: Map<string, string>, activity: Map<string, { t: number; action: string }[]>): { t: number; text: string }[] {
  const out: { t: number; text: string }[] = [];
  const known = x.bookings.length > 0 || x.payments.length > 0;
  for (const s of x.v.steps) {
    // The clinic's own records say these better.
    if ((s.k === "booked" && known) || (s.k === "signed-in" && x.registered)) continue;
    const text = stepText(s);
    if (out.length && out[out.length - 1].text === text) continue;
    out.push({ t: s.t, text });
  }
  if (x.user && x.registered) out.push({ t: ms(x.user.created_at) as number, text: `Registered as a ${(ROLE[x.user.role] ?? "user").toLowerCase()}` });
  for (const a of x.bookings) out.push({ t: ms(a.created_at) as number, text: `Started booking: ${bookingWhat(a, cats)}` });
  for (const p of x.payments) out.push({ t: p.at, text: `Paid ${inr(p.paise)} for ${bookingWhat(p.a, cats, p.p?.purpose)}` });
  const told = new Set(["account.created", "appointment.requested", "payment.captured", "programme.purchased"]);
  for (const a of x.user ? activity.get(x.user.id) ?? [] : []) {
    if (told.has(a.action) || a.t < x.fromMs - MINUTE_MS || a.t >= x.untilMs || !isUserActivityAction(a.action)) continue;
    out.push({ t: a.t, text: capital(USER_ACTIVITY_META[a.action].verb) });
  }
  return out.sort((p, q) => p.t - q.t);
}

function resultOf(x: VisitFacts): Pill {
  if (x.payments.length) return { text: `Paid ${inr(add(x.payments, (p) => p.paise))}`, tone: "good" };
  if (x.bookings.some((a) => settled(a))) return { text: "Booked", tone: "good" };
  if (x.bookings.length) return { text: "Didn't pay", tone: "bad" };
  if (x.v.steps.some((s) => s.k === "booked")) return { text: "Booked", tone: "good" };
  if (wentToPay(x.v)) return { text: "Didn't pay", tone: "bad" };
  if (x.registered && x.user) return x.user.role !== "patient" && x.user.approved === false ? { text: "Needs approval", tone: "wait" } : { text: "Registered", tone: "wait" };
  if (x.user) return { text: "Used account", tone: "plain" };
  return openedBooking(x.v) ? { text: "Looked at booking", tone: "plain" } : { text: "Looked around", tone: "plain" };
}

function shares(rows: readonly string[]): Shares {
  const by = new Map<string, number>();
  for (const r of rows) by.set(r, (by.get(r) ?? 0) + 1);
  return [...by.entries()].map(([label, value]) => ({ label, value })).sort((x, y) => y.value - x.value || x.label.localeCompare(y.label));
}

function activityByUser(c: BentoCtx): Map<string, { t: number; action: string }[]> {
  const out = new Map<string, { t: number; action: string }[]>();
  for (const a of c.inputs.activity ?? []) {
    const t = ms(a.created_at);
    if (!a.actor_id || t === null) continue;
    const had = out.get(a.actor_id);
    if (had) had.push({ t, action: a.action });
    else out.set(a.actor_id, [{ t, action: a.action }]);
  }
  for (const list of out.values()) list.sort((x, y) => x.t - y.t);
  return out;
}

/** The visitors of the context's range, newest first. Null when a source could not be read. */
export function buildVisitors(c: BentoCtx, facts: readonly VisitFacts[] | null = visitFacts(c)): VisitorsData | null {
  const b = bounds(c);
  const counts = visitCounts(c.inputs, istDayStart(b.fromMs) === b.fromMs);
  if (!facts || !counts || !c.inputs.activity || !c.inputs.categories) return null;
  const today = istDayStart(c.nowMs);
  const cats = new Map(c.inputs.categories.map((x) => [x.id, x.title]));
  const activity = activityByUser(c);
  // Whether somebody came before is asked of every visit kept, not of the stretch shown.
  const firstOf = new Map<string, number>();
  for (const x of facts) {
    const id = x.v.visitor_id as string;
    if (!firstOf.has(id)) firstOf.set(id, x.fromMs);
  }
  const inRange = facts.filter((x) => x.fromMs >= b.fromMs && x.fromMs < b.toMs).reverse();
  const rows = inRange.slice(0, PEOPLE_ROWS).map((x): VisitorRow => {
    const here = x.lastMs >= c.nowMs - HERE_NOW_MS;
    const olderAccount = !!x.user && !x.registered;
    const first = firstOf.get(x.v.visitor_id as string) === x.fromMs && !olderAccount;
    const steps = timeline(c, x, cats, activity);
    const last = steps[steps.length - 1] ?? { t: x.lastMs, text: "Opened the website" };
    const result = resultOf(x);
    return {
      key: `${x.fromMs}-${visitorNumber(x.v.visitor_id as string)}`,
      who: x.user ? accountName(c, x.user) : `Visitor ${visitorNumber(x.v.visitor_id as string)}`,
      sub: `${x.user ? ROLE[x.user.role] ?? "Signed in" : "Not registered"} · ${first ? "first visit" : "came before"}`,
      date: dayText(x.fromMs),
      time: formatClinicTime(x.fromMs),
      place: place(x.v),
      device: x.v.device ?? "Device not known",
      source: visitSourceText(x.v.source),
      last: last.text,
      lastAt: atText(last.t, istDayStart(x.fromMs)),
      stayed: stayedText(x, here),
      result,
      tags: [
        ...(here ? (["here"] as const) : []),
        ...(x.registered ? (["registered"] as const) : []),
        ...(x.payments.length ? (["paid"] as const) : []),
        ...(result.tone === "bad" ? (["unpaid"] as const) : []),
        ...(first ? (["first"] as const) : []),
        ...(x.v.country && x.v.country !== "IN" ? (["abroad"] as const) : []),
      ],
      steps: steps.map((s) => ({ at: atText(s.t, istDayStart(x.fromMs)), text: s.text })),
    };
  });
  const total = visitsIn(counts, b);
  const start = (c.inputs.visits ?? []).length ? (c.inputs.visits ?? []).reduce((t, v) => Math.min(t, ms(v.started_at) ?? t), Infinity) : null;
  return {
    total,
    notFollowed: Math.max(0, total - inRange.length),
    rows,
    followed: inRange.length,
    places: shares(inRange.map((x) => place(x.v))),
    sources: shares(inRange.map((x) => visitSourceText(x.v.source))),
    recordStart: start !== null && Number.isFinite(start) && start > b.fromMs && today >= istDayStart(start) ? formatClinicDateTime(start) : null,
  };
}

// ---------------------------------------------------------------- registrations

export type RegistrationRow = {
  key: string;
  who: string;
  role: "patient" | "therapist" | "hospital";
  as: string;
  date: string;
  time: string;
  place: string;
  source: string;
  next: string;
  status: Pill;
};

export type RegistrationsData = { total: number; byRole: Record<RegistrationRow["role"], number>; rows: RegistrationRow[] };

const isRole = (role: string): role is RegistrationRow["role"] => role === "patient" || role === "therapist" || role === "hospital";

/** Accounts made in a stretch and still open. */
export function registeredIn(profiles: readonly BProfile[], b: { fromMs: number; toMs: number }): (BProfile & { role: RegistrationRow["role"] })[] {
  return profiles.filter((p): p is BProfile & { role: RegistrationRow["role"] } => isRole(p.role) && !p.deleted_at && within(p.created_at, b));
}

function statusOf(p: BProfile, bookings: readonly BAppt[], paid: boolean): Pill {
  if (p.role !== "patient") return p.approved === false ? { text: "Needs approval", tone: "wait" } : { text: "Approved", tone: "good" };
  if (paid) return { text: "Paid", tone: "good" };
  if (bookings.some((a) => isGoingAhead(a) || a.status === "completed")) return { text: "Booked", tone: "good" };
  return bookings.length ? { text: "Didn't pay", tone: "bad" } : { text: "Not booked", tone: "plain" };
}

/** Everybody who registered in the context's range, newest first. */
export function buildRegistrations(c: BentoCtx, facts: readonly VisitFacts[] | null = visitFacts(c)): RegistrationsData | null {
  const { profiles, appointments, payments, categories } = c.inputs;
  if (!facts || !profiles || !appointments || !payments || !categories || !c.inputs.activity) return null;
  const list = registeredIn(profiles, bounds(c)).sort((x, y) => (ms(y.created_at) ?? 0) - (ms(x.created_at) ?? 0));
  const bookings = groupBy(appointments, (a) => a.patient_id);
  const payers = new Set([...payments.filter(isCaptured).map((p) => p.patient_id), ...appointments.filter((a) => (a.cash_collected_amount_paise ?? 0) > 0).map((a) => a.patient_id)]);
  const paid = groupBy(payments.filter((p) => isCaptured(p) && p.captured_at), (p) => p.patient_id);
  const apptById = new Map(appointments.map((a) => [a.id, a]));
  const cats = new Map(categories.map((x) => [x.id, x.title]));
  const visitsOf = groupBy(facts, (x) => x.v.user_id);
  const activity = activityByUser(c);
  const rows = list.slice(0, PEOPLE_ROWS).map((p, i): RegistrationRow => {
    const at = ms(p.created_at) as number;
    const mine = visitsOf.get(p.id) ?? [];
    // The visit it happened in, else the last one before it.
    const visit = mine.find((x) => x.registered) ?? [...mine].reverse().find((x) => x.fromMs <= at) ?? null;
    // What says most of them: the first payment, else the first booking, else whatever they did first.
    const first = <T,>(rows: readonly T[], t: (r: T) => number | null) => rows.map((r) => ({ r, t: t(r) ?? 0 })).filter((x) => x.t >= at).sort((x, y) => x.t - y.t)[0];
    const pay = first((paid.get(p.id) ?? []), (x) => ms(x.captured_at));
    const book = first(bookings.get(p.id) ?? [], (a) => ms(a.created_at));
    const did = (activity.get(p.id) ?? []).find((a) => a.t > at && a.action !== "account.created" && isUserActivityAction(a.action));
    const next = pay
      ? { t: pay.t, text: `Paid ${inr(capturedPaise(pay.r))} for ${bookingWhat(pay.r.target_appointment_id ? apptById.get(pay.r.target_appointment_id) ?? null : null, cats, pay.r.purpose)}` }
      : book
        ? { t: book.t, text: `Started booking: ${bookingWhat(book.r, cats)}` }
        : did && { t: did.t, text: capital(USER_ACTIVITY_META[did.action as keyof typeof USER_ACTIVITY_META].verb) };
    return {
      // Counted from the oldest, so a new name on top changes no other row's key.
      key: `${at}-${list.length - i}`,
      who: accountName(c, p),
      role: p.role,
      as: ROLE[p.role],
      date: dayText(at),
      time: formatClinicTime(at),
      place: visit ? place(visit.v) : "Not known",
      source: visit ? visitSourceText(visit.v.source) : "Not known",
      next: next ? `${next.text}, ${atText(next.t, istDayStart(at))}` : "Nothing yet",
      status: statusOf(p, bookings.get(p.id) ?? [], payers.has(p.id)),
    };
  });
  const n = (role: string) => list.filter((p) => p.role === role).length;
  return { total: list.length, byRole: { patient: n("patient"), therapist: n("therapist"), hospital: n("hospital") }, rows };
}

// ---------------------------------------------------------------- today

export type TodayTile = { key: "visits" | "registered" | "paid" | "here"; label: string; value: string; sub: string };
export type TodayLine = { title: string; sub: string; right?: string; pill?: Pill };

export type TodayData = {
  /** "Sat 2 Jan 2027". */
  date: string;
  upTo: string;
  tiles: TodayTile[];
  latest: VisitorRow[] | null;
  /** Visits today that have a row. */
  followed: number;
  needs: { items: TodayLine[]; total: number } | null;
  payments: { items: TodayLine[]; total: number } | null;
};

const SALE_WORD: Record<Sale["kind"], string> = { "Online sessions": "Video session", "Home visits": "Home visit", Programmes: "Programme", "Home-visit packs": "Home-visit pack", Other: "Payment" };
const UNKNOWN = "-";
const LATEST = 5;
const NEEDS = 6;

/** What happened today, whatever the page's own range is. */
export function buildToday(page: BentoCtx, facts: readonly VisitFacts[] | null = visitFacts(page)): TodayData {
  const c: BentoCtx = { ...page, f: { range: "today", mode: "all", country: "all" } };
  const start = istDayStart(c.nowMs);
  const today = { fromMs: start, toMs: start + DAY_MS };
  const yesterday = { fromMs: start - DAY_MS, toMs: start };
  const names = new Map((c.inputs.profiles ?? []).map((p) => [p.id, p]));
  const who = (id: string | null) => {
    const p = id ? names.get(id) : undefined;
    return p ? accountName(c, p) : "Someone";
  };

  const counts = visitCounts(c.inputs, true);
  const fresh = c.inputs.profiles ? registeredIn(c.inputs.profiles, today) : null;
  const roles = (["patient", "therapist", "hospital"] as const).map((r) => [r, fresh?.filter((p) => p.role === r).length ?? 0] as const).filter(([, n]) => n > 0);
  const d = salesOf(c);
  const sold = d?.sales.filter(inSpan(today)) ?? null;
  const back = d ? add(d.refunds.filter(inSpan(today)), (r) => r.paise) : 0;
  const here = seenSince(c.inputs, c.nowMs - HERE_NOW_MS);
  const tiles: TodayTile[] = [
    { key: "visits", label: "Visits", value: counts ? countText(visitsIn(counts, today)) : UNKNOWN, sub: counts ? `Yesterday, whole day: ${countText(visitsIn(counts, yesterday))}` : "We couldn't read this just now" },
    { key: "registered", label: "Registered", value: fresh ? countText(fresh.length) : UNKNOWN, sub: !fresh ? "We couldn't read this just now" : roles.length ? roles.map(([r, n]) => plural(n, r)).join(", ") : "Nobody yet today" },
    {
      key: "paid",
      label: "Paid",
      value: d ? signed(totalSales(d, today)) : UNKNOWN,
      sub: !d || !sold ? "We couldn't read this just now" : [plural(sold.length, "payment"), back ? `${inr(back)} refunded` : null, `yesterday ${signed(totalSales(d, yesterday))}`].filter(Boolean).join(" · "),
    },
    { key: "here", label: "Here now", value: here ? countText(here.all) : UNKNOWN, sub: here ? "In the last 5 minutes" : "We couldn't read this just now" },
  ];

  const visitors = buildVisitors(c, facts);

  let needs: TodayData["needs"] = null;
  if (c.inputs.profiles && c.inputs.appointments) {
    const waiting = c.inputs.profiles
      .filter((p) => (p.role === "therapist" || p.role === "hospital") && p.approved === false && !p.deleted_at)
      .map((p) => ({ t: ms(p.created_at) ?? 0, line: { title: accountName(c, p), sub: `${ROLE[p.role]} · registered ${whenLong(ms(p.created_at) ?? 0, start)}`, pill: { text: "Needs approval", tone: "wait" } as Pill } }));
    // One line a person: their last try today, and only while they still have nothing booked.
    const booked = new Set(c.inputs.appointments.filter((a) => within(a.created_at, today) && settled(a)).map((a) => a.patient_id));
    const tried = new Map<string, number>();
    for (const a of c.inputs.appointments) {
      const t = ms(a.created_at);
      if (t === null || !within(a.created_at, today) || settled(a) || booked.has(a.patient_id)) continue;
      tried.set(a.patient_id, Math.max(tried.get(a.patient_id) ?? 0, t));
    }
    const unpaid = [...tried.entries()].map(([id, t]) => ({ t, line: { title: who(id), sub: `Patient · started booking ${whenLong(t, start)}`, pill: { text: "Didn't pay", tone: "bad" } as Pill } }));
    const all = [...unpaid, ...waiting].sort((x, y) => y.t - x.t);
    needs = { items: all.slice(0, NEEDS).map((x) => x.line), total: all.length };
  }

  return {
    date: formatClinicDayDate(c.nowMs),
    upTo: formatClinicTime(c.nowMs),
    tiles,
    latest: visitors ? visitors.rows.slice(0, LATEST) : null,
    followed: visitors?.followed ?? 0,
    needs,
    payments: sold && {
      total: sold.length,
      items: [...sold].reverse().slice(0, NEEDS).map((s) => ({
        title: who(s.patientId),
        sub: [SALE_WORD[s.kind], s.condition === "No condition set" ? null : s.condition, s.cash ? "cash" : null, whenLong(s.t, start)].filter(Boolean).join(" · "),
        right: inr(s.paise),
      })),
    },
  };
}

/** "today, 2:10 pm" or "28 Dec 2026, 2:10 pm". */
function whenLong(t: number, todayMs: number): string {
  return t >= todayMs && t < todayMs + DAY_MS ? `today, ${formatClinicTime(t)}` : formatClinicDateTime(t);
}
