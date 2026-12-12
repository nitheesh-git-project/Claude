// Monthly goals for the stats page, and who gets its weekly summary email
// (Settings -> Sign-in & security -> Stats page door, "Goals and weekly
// summary"; stored on the stats_door_controls row). Pure, so the form, the
// route, the Home widget and the email all read one set of rules.
//
// A goal is per IST calendar month: money in (paise, captured payments plus
// cash taken at the door, every mode) and completed sessions. Either may be
// unset. Progress compares what came in with where an even pace would be by
// now, and says what each remaining day needs.

export const STATS_GOAL_MONEY_MAX_RUPEES = 1_000_000_000; // ₹100 crore: a typo guard, not a business limit
export const STATS_GOAL_SESSIONS_MAX = 100_000;
export const STATS_SUMMARY_MAX_RECIPIENTS = 10;

export type StatsGoals = { moneyPaise: number | null; sessions: number | null };

export type StatsGoalsSettings = StatsGoals & {
  /** Admin accounts the weekly summary goes to. Re-checked as active admins when it is sent. */
  summaryAdminIds: string[];
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function wholeOrNull(value: unknown): number | null | "bad" {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "string" ? Number(value.replace(/[,\s₹]/g, "")) : value;
  if (typeof n !== "number" || !Number.isInteger(n)) return "bad";
  return n;
}

/**
 * The form's body, checked. Money comes in whole rupees and is stored in
 * paise; zero or empty means "no goal".
 */
export function parseStatsGoalsSettings(body: unknown): { ok: true; value: StatsGoalsSettings } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Nothing to save." };
  const b = body as Record<string, unknown>;
  const rupees = wholeOrNull(b.goalMoneyRupees);
  if (rupees === "bad" || (rupees !== null && (rupees < 0 || rupees > STATS_GOAL_MONEY_MAX_RUPEES))) {
    return { ok: false, error: "The money goal is a whole number of rupees, up to ₹100 crore. Leave it empty for no goal." };
  }
  const sessions = wholeOrNull(b.goalSessions);
  if (sessions === "bad" || (sessions !== null && (sessions < 0 || sessions > STATS_GOAL_SESSIONS_MAX))) {
    return { ok: false, error: `The sessions goal is a whole number up to ${STATS_GOAL_SESSIONS_MAX.toLocaleString("en-IN")}. Leave it empty for no goal.` };
  }
  const raw = b.summaryAdminIds ?? [];
  if (!Array.isArray(raw) || raw.some((id) => typeof id !== "string" || !UUID_RE.test(id))) {
    return { ok: false, error: "Pick who gets the weekly summary from the list." };
  }
  const ids = [...new Set(raw.map((id) => String(id).toLowerCase()))];
  if (ids.length > STATS_SUMMARY_MAX_RECIPIENTS) {
    return { ok: false, error: `The weekly summary goes to at most ${STATS_SUMMARY_MAX_RECIPIENTS} people.` };
  }
  return {
    ok: true,
    value: {
      moneyPaise: rupees ? rupees * 100 : null,
      sessions: sessions ? sessions : null,
      summaryAdminIds: ids,
    },
  };
}

/** The stored row, read defensively: anything odd is "no goal" / nobody. */
export function parseStatsGoalsRow(row: unknown): StatsGoalsSettings {
  const r = (row ?? {}) as Record<string, unknown>;
  const money = Number(r.goal_money_paise);
  const sessions = Number(r.goal_sessions);
  const ids = Array.isArray(r.weekly_summary_admin_ids) ? r.weekly_summary_admin_ids.filter((id): id is string => typeof id === "string" && UUID_RE.test(id)) : [];
  return {
    moneyPaise: Number.isInteger(money) && money > 0 ? money : null,
    sessions: Number.isInteger(sessions) && sessions > 0 ? sessions : null,
    summaryAdminIds: ids,
  };
}

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 330 * 60_000;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The IST calendar month `nowMs` falls in: its instants, length and today's place in it. */
export function istMonth(nowMs: number): { fromMs: number; toMs: number; days: number; day: number; key: string; label: string } {
  const local = new Date(nowMs + IST_OFFSET_MS);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth();
  const fromMs = Date.UTC(y, m, 1) - IST_OFFSET_MS;
  const toMs = Date.UTC(y, m + 1, 1) - IST_OFFSET_MS;
  return {
    fromMs,
    toMs,
    days: Math.round((toMs - fromMs) / DAY_MS),
    day: local.getUTCDate(),
    key: `${y}-${String(m + 1).padStart(2, "0")}`,
    label: MONTHS[m],
  };
}

export type GoalProgress = {
  actual: number;
  goal: number;
  /** Of the goal, 0-100+ (not capped: 130 means 30% over). */
  pct: number;
  /** Where an even pace would be by the end of today, 0-100. */
  expectedPct: number;
  /** At the pace so far, the month's end. */
  projected: number;
  reached: boolean;
  onPace: boolean;
  /** Days after today left in the month. */
  daysLeft: number;
  /** What each remaining day (today included) needs to reach the goal; 0 once reached. */
  perDayNeeded: number;
};

/** How a month's figure stands against its goal, counting today as a whole day. */
export function goalProgress(actual: number, goal: number, nowMs: number): GoalProgress {
  const m = istMonth(nowMs);
  const elapsed = m.day / m.days;
  const pct = goal > 0 ? Math.round((actual / goal) * 100) : 0;
  const expectedPct = Math.round(elapsed * 100);
  const projected = elapsed > 0 ? Math.round(actual / elapsed) : actual;
  const reached = actual >= goal;
  const remainingDays = m.days - m.day + 1;
  return {
    actual,
    goal,
    pct,
    expectedPct,
    projected,
    reached,
    onPace: reached || projected >= goal,
    daysLeft: m.days - m.day,
    perDayNeeded: reached ? 0 : Math.ceil((goal - actual) / remainingDays),
  };
}
