// The stats page's People, Sessions and Live tabs (/stats, behind its door).
//
// Same rules as statsOverview.ts: the same rows the back office reads, the
// same IST ranges, and only counts and shares leave this module -- never a
// name, an id or a row. A therapist is counted, not named; a treatment is
// named (it is the clinic's catalogue, not a person); the Live feed says
// "A patient booked a session", never who.
import { computeRepeatBookingRate } from "@/lib/adminMetrics";
import { USER_ACTIVITY_META, isUserActivityAction } from "@/lib/userActivity";
import {
  istMidnight,
  isUpcomingSession,
  statsRangeBounds,
  type StatsAppointment,
  type StatsPatient,
  type StatsRangeKey,
} from "@/lib/statsOverview";

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 330 * 60_000;

export type StatsProfile = {
  role: string;
  approved: boolean | null;
  active: boolean | null;
};

export type StatsCategory = { id: string; title: string };

export type StatsActivity = { actor_role: string; action: string; created_at: string };

/** What the three tabs need beyond Overview and Money's inputs. */
export type StatsPeopleInputs = {
  appointments: StatsAppointment[];
  patients: StatsPatient[];
  profiles: StatsProfile[];
  categories: StatsCategory[];
  activity: StatsActivity[];
};

function ms(value: string | null | undefined): number | null {
  if (!value) return null;
  const t = new Date(value).getTime();
  return Number.isNaN(t) ? null : t;
}

/** Hour of the day (0-23) in the clinic's zone. */
function istHour(t: number): number {
  return new Date(t + IST_OFFSET_MS).getUTCHours();
}

/** Day of the week in the clinic's zone, Monday = 0 ... Sunday = 6. */
function istWeekday(t: number): number {
  return (new Date(t + IST_OFFSET_MS).getUTCDay() + 6) % 7;
}

function inRange(a: StatsAppointment, fromMs: number, toMs: number): boolean {
  const t = ms(a.slot_time);
  return t !== null && t >= fromMs && t < toMs;
}

function isHomeVisit(a: StatsAppointment): boolean {
  return a.visit_mode === "home_visit";
}

// ---------------------------------------------------------------- People

export type StatsPeople = {
  patients: number;
  therapists: number;
  hospitals: number;
  waitingApproval: number;
  newPatients: number;
  newFromHospitals: number;
  /** Of everyone who has had a session, the share who had more than one. Lifetime. */
  returningPercent: number | null;
  /** Patients' stars on sessions done in the range, 1 to 5; excluded ratings left out. */
  stars: [number, number, number, number, number];
  therapistsWhoSawPatients: number;
};

export function buildStatsPeople(inputs: StatsPeopleInputs, range: StatsRangeKey, nowMs: number): StatsPeople {
  const { fromMs, toMs } = statsRangeBounds(range, nowMs);
  const newInRange = inputs.patients.filter((p) => {
    const t = ms(p.created_at);
    return t !== null && t >= fromMs && t < toMs;
  });
  const doneInRange = inputs.appointments.filter((a) => a.status === "completed" && inRange(a, fromMs, toMs));

  const stars: [number, number, number, number, number] = [0, 0, 0, 0, 0];
  for (const a of doneInRange) {
    const r = a.patient_rating;
    if (typeof r !== "number" || a.patient_rating_excluded) continue;
    const star = Math.round(r);
    if (star >= 1 && star <= 5) stars[star - 1] += 1;
  }

  const live = (p: StatsProfile) => p.active !== false;
  return {
    patients: inputs.patients.length,
    therapists: inputs.profiles.filter((p) => p.role === "therapist" && p.approved === true && live(p)).length,
    hospitals: inputs.profiles.filter((p) => p.role === "hospital" && live(p)).length,
    // The admin approvals queue: therapists and patients not yet approved.
    waitingApproval: inputs.profiles.filter((p) => (p.role === "therapist" || p.role === "patient") && p.approved === false).length,
    newPatients: newInRange.length,
    newFromHospitals: newInRange.filter((p) => p.referred).length,
    returningPercent: computeRepeatBookingRate(inputs.appointments),
    stars,
    therapistsWhoSawPatients: new Set(doneInRange.map((a) => a.therapist_id).filter(Boolean)).size,
  };
}

// ---------------------------------------------------------------- Sessions

export type StatsSessionStates = {
  done: number;
  booked: number;
  unpaid: number;
  cancelled: number;
};

export type StatsSessions = {
  /** Every booking dated in the range, by what became of it. */
  states: StatsSessionStates;
  total: number;
  /** Sessions done, online and at home. */
  online: number;
  homeVisit: number;
  /** Sessions done by weekday, Monday first. */
  byWeekday: number[];
  /** Sessions done by part of the day: morning (before noon), afternoon (noon-5 pm), evening (5 pm on). */
  byTimeOfDay: [number, number, number];
  /** Sessions done by treatment, most first; the tail folded into "Other". */
  topTreatments: { title: string; count: number }[];
};

export const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const TIME_OF_DAY_LABELS = ["Morning", "Afternoon", "Evening"] as const;

/** What became of a booking: done, going ahead, waiting on payment, or cancelled. */
export function sessionState(a: StatsAppointment): keyof StatsSessionStates {
  if (a.status === "cancelled") return "cancelled";
  if (a.status === "completed") return "done";
  if (isUpcomingSession(a)) return "booked";
  return "unpaid";
}

export function buildStatsSessions(
  inputs: Pick<StatsPeopleInputs, "appointments" | "categories">,
  range: StatsRangeKey,
  nowMs: number,
  topCount = 5
): StatsSessions {
  const { fromMs, toMs } = statsRangeBounds(range, nowMs);
  const dated = inputs.appointments.filter((a) => inRange(a, fromMs, toMs));
  const states: StatsSessionStates = { done: 0, booked: 0, unpaid: 0, cancelled: 0 };
  for (const a of dated) states[sessionState(a)] += 1;

  const done = dated.filter((a) => a.status === "completed");
  const byWeekday = [0, 0, 0, 0, 0, 0, 0];
  const byTimeOfDay: [number, number, number] = [0, 0, 0];
  const byCategory = new Map<string, number>();
  for (const a of done) {
    const t = ms(a.slot_time) as number;
    byWeekday[istWeekday(t)] += 1;
    const hour = istHour(t);
    byTimeOfDay[hour < 12 ? 0 : hour < 17 ? 1 : 2] += 1;
    const key = a.category_id ?? "";
    byCategory.set(key, (byCategory.get(key) ?? 0) + 1);
  }

  const titleOf = new Map(inputs.categories.map((c) => [c.id, c.title]));
  const ranked = [...byCategory.entries()]
    .map(([id, count]) => ({ title: titleOf.get(id) ?? "Not set", count }))
    .sort((a, b) => b.count - a.count || a.title.localeCompare(b.title));
  const top = ranked.slice(0, topCount);
  const rest = ranked.slice(topCount).reduce((sum, r) => sum + r.count, 0);
  if (rest > 0) top.push({ title: "Other", count: rest });

  return {
    states,
    total: dated.length,
    online: done.filter((a) => !isHomeVisit(a)).length,
    homeVisit: done.filter(isHomeVisit).length,
    byWeekday,
    byTimeOfDay,
    topTreatments: top,
  };
}

// ---------------------------------------------------------------- Live

export type StatsLiveSession = {
  startMs: number;
  endMs: number;
  homeVisit: boolean;
  /** Where it stands now. */
  state: "done" | "now" | "later" | "late";
};

export type StatsLive = {
  nowMs: number;
  /** Sessions running at this minute. */
  inProgress: { online: number; homeVisit: number };
  /** Today's sessions that are going ahead or done, earliest first. */
  today: StatsLiveSession[];
  todayCancelled: number;
  next: { startMs: number; homeVisit: boolean } | null;
  /** The newest things people did, newest first, without who. */
  feed: { text: string; atMs: number }[];
};

const DEFAULT_DURATION_MIN = 60;

const ROLE_NOUN: Record<string, string> = {
  patient: "A patient",
  therapist: "A therapist",
  hospital: "A partner hospital",
  system: "The system",
};

/** "A patient started booking a session": the log's own verb, never a name. */
export function liveFeedText(a: StatsActivity): string | null {
  if (!isUserActivityAction(a.action)) return null;
  const who = ROLE_NOUN[a.actor_role];
  if (!who) return null;
  return `${who} ${USER_ACTIVITY_META[a.action].verb}`;
}

export function buildStatsLive(
  inputs: Pick<StatsPeopleInputs, "appointments" | "activity">,
  nowMs: number,
  feedSize = 8
): StatsLive {
  const dayStart = istMidnight(nowMs);
  const dayEnd = dayStart + DAY_MS;
  const inProgress = { online: 0, homeVisit: 0 };
  const today: StatsLiveSession[] = [];
  let todayCancelled = 0;
  let next: StatsLive["next"] = null;

  for (const a of inputs.appointments) {
    const start = ms(a.slot_time);
    if (start === null) continue;
    const goingAhead = isUpcomingSession(a);
    const done = a.status === "completed";
    const end = start + (a.duration_minutes && a.duration_minutes > 0 ? a.duration_minutes : DEFAULT_DURATION_MIN) * 60_000;
    const home = isHomeVisit(a);

    if (start >= dayStart && start < dayEnd) {
      if (a.status === "cancelled") todayCancelled += 1;
      else if (done || goingAhead) {
        const state: StatsLiveSession["state"] = done
          ? "done"
          : start <= nowMs && nowMs < end
            ? "now"
            : start > nowMs
              ? "later"
              : "late";
        today.push({ startMs: start, endMs: end, homeVisit: home, state });
      }
    }
    if ((done || goingAhead) && start <= nowMs && nowMs < end) {
      if (home) inProgress.homeVisit += 1;
      else inProgress.online += 1;
    }
    if (goingAhead && start > nowMs && (next === null || start < next.startMs)) {
      next = { startMs: start, homeVisit: home };
    }
  }
  today.sort((a, b) => a.startMs - b.startMs);

  const feed = [...inputs.activity]
    .map((a) => ({ text: liveFeedText(a), atMs: ms(a.created_at) }))
    .filter((f): f is { text: string; atMs: number } => f.text !== null && f.atMs !== null && f.atMs <= nowMs)
    .sort((a, b) => b.atMs - a.atMs)
    .slice(0, feedSize);

  return { nowMs, inProgress, today, todayCancelled, next, feed };
}

/** "just now", "4 min ago", "2 hr ago", "3 days ago". */
export function timeAgo(atMs: number, nowMs: number): string {
  const minutes = Math.max(0, Math.floor((nowMs - atMs) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/** "in 25 min", "in 3 hr 10 min", "tomorrow" style countdown for the next session. */
export function startsIn(startMs: number, nowMs: number): string {
  const minutes = Math.max(0, Math.round((startMs - nowMs) / 60_000));
  if (minutes < 1) return "starting now";
  if (minutes < 60) return `in ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24) return rest > 0 ? `in ${hours} hr ${rest} min` : `in ${hours} hr`;
  const days = Math.round(hours / 24);
  return `in ${days} day${days === 1 ? "" : "s"}`;
}

/**
 * Rows for the Live timeline: sessions that overlap in time (two therapists
 * at once) go on separate rows instead of drawing over each other. Greedy:
 * each session takes the first row that is free by its start. Returns one
 * row index per session, in the order given, and the number of rows used.
 */
export function timelineLanes(sessions: Pick<StatsLiveSession, "startMs" | "endMs">[]): {
  lanes: number[];
  count: number;
} {
  const order = sessions.map((_, i) => i).sort((a, b) => sessions[a].startMs - sessions[b].startMs);
  const rowEnds: number[] = [];
  const lanes = new Array<number>(sessions.length).fill(0);
  for (const i of order) {
    const s = sessions[i];
    let row = rowEnds.findIndex((end) => end <= s.startMs);
    if (row === -1) row = rowEnds.push(0) - 1;
    rowEnds[row] = s.endMs;
    lanes[i] = row;
  }
  return { lanes, count: Math.max(1, rowEnds.length) };
}
