// The stats page's weekly summary email: last week (Monday to Sunday, IST)
// against the week before, the week ahead, and the month's goals as the week
// ended. Pure, so the timing, the figures and the wording are tested without
// sending anything; statsWeeklyServer.ts claims the week and sends it.
//
// Figures only. No patient, therapist or partner is named, and nothing a
// reader could use to find one (no session codes, no amounts per person).
import type { BentoInputs } from "./statsBentoInputs";
import { isGoingAhead, ms } from "./statsBentoCommon";
import { goalSentence, moneyInPaise, sessionsDoneIn } from "./statsBentoGoals";
import { compareFigures, type BentoDelta } from "./statsCompare";
import { goalProgress, istMonth, type StatsGoals } from "./statsGoals";
import { escapeHtml, layout, type Email, type EmailBrand } from "./legalEmails";
import { formatInr } from "./formatMoney";

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 330 * 60_000;
/** Not before 8 AM IST on Monday: the summary arrives with the working day. */
export const WEEKLY_SUMMARY_HOUR_IST = 8;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function istDayStart(t: number): number {
  return Math.floor((t + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS;
}

/** "2026-12-07" for the IST day an instant falls in. */
function dayKey(t: number): string {
  return new Date(t + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function dayWords(t: number): string {
  const d = new Date(t + IST_OFFSET_MS);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

export type SummaryWeek = { fromMs: number; toMs: number; key: string; label: string; thisWeekFromMs: number };

/** The last whole Monday-to-Sunday week (IST) before the one `nowMs` is in. */
export function weekToSummarise(nowMs: number): SummaryWeek {
  const today = istDayStart(nowMs);
  const weekday = (Math.floor((nowMs + IST_OFFSET_MS) / DAY_MS) + 3) % 7; // Monday is 0
  const thisWeekFromMs = today - weekday * DAY_MS;
  const fromMs = thisWeekFromMs - 7 * DAY_MS;
  return { fromMs, toMs: thisWeekFromMs, key: dayKey(fromMs), label: `${dayWords(fromMs)} – ${dayWords(thisWeekFromMs - DAY_MS)}`, thisWeekFromMs };
}

/** How long after Monday 8 AM a missed summary may still go: through Tuesday. */
export const WEEKLY_SUMMARY_LATEST_DAYS = 2;

/**
 * Whether a summary is due: from 8 AM IST on Monday until the end of
 * Tuesday, for a week not yet sent. A sweep that missed Monday morning still
 * sends it; one switched on later in the week waits for next Monday rather
 * than send a stale week.
 */
export function weeklySummaryDue(nowMs: number, lastWeekKey: string | null): boolean {
  const week = weekToSummarise(nowMs);
  if (nowMs < week.thisWeekFromMs + WEEKLY_SUMMARY_HOUR_IST * 3_600_000) return false;
  if (nowMs >= week.thisWeekFromMs + WEEKLY_SUMMARY_LATEST_DAYS * DAY_MS) return false;
  return !lastWeekKey || lastWeekKey < week.key;
}

export type WeeklyLine = { label: string; value: string; change: string | null };

export type WeeklyFigures = {
  week: SummaryWeek;
  lines: WeeklyLine[];
  goals: { label: string; lines: string[] } | null;
  moneyPaise: number;
  sessions: number;
};

function changeWords(d: BentoDelta): string {
  return d.aria;
}

/** The week's figures, or null when a source they need could not be read. */
export function weeklyFigures(inputs: Pick<BentoInputs, "payments" | "appointments" | "profiles">, goals: StatsGoals | null, nowMs: number): WeeklyFigures | null {
  const week = weekToSummarise(nowMs);
  const span = { fromMs: week.fromMs, toMs: week.toMs };
  const before = { fromMs: week.fromMs - 7 * DAY_MS, toMs: week.fromMs };
  const money = moneyInPaise(inputs, span);
  const moneyBefore = moneyInPaise(inputs, before);
  const sessions = sessionsDoneIn(inputs, span);
  const sessionsBefore = sessionsDoneIn(inputs, before);
  if (money === null || moneyBefore === null || sessions === null || sessionsBefore === null || !inputs.profiles || !inputs.appointments) return null;
  const joined = (b: { fromMs: number; toMs: number }) =>
    inputs.profiles!.filter((p) => p.role === "patient" && (() => {
      const t = ms(p.created_at);
      return t !== null && t >= b.fromMs && t < b.toMs;
    })()).length;
  const patients = joined(span);
  const patientsBefore = joined(before);
  const ahead = inputs.appointments.filter((a) => {
    const t = ms(a.slot_time);
    return isGoingAhead(a) && t !== null && t >= week.toMs && t < week.toMs + 7 * DAY_MS;
  }).length;
  const against = "vs the week before";
  const lines: WeeklyLine[] = [
    { label: "Money in", value: formatInr(money), change: changeWords(compareFigures(money, moneyBefore, against, "up")) },
    { label: "Completed sessions", value: sessions.toLocaleString("en-IN"), change: changeWords(compareFigures(sessions, sessionsBefore, against, "up")) },
    { label: "New patients", value: patients.toLocaleString("en-IN"), change: changeWords(compareFigures(patients, patientsBefore, against, "up")) },
    { label: "Booked for this week", value: ahead.toLocaleString("en-IN"), change: null },
  ];

  // The goals as the week ended, in the month it ended in.
  let goalBlock: WeeklyFigures["goals"] = null;
  if (goals && (goals.moneyPaise !== null || goals.sessions !== null)) {
    const at = week.toMs - 1;
    const m = istMonth(at);
    const sofar = { fromMs: m.fromMs, toMs: week.toMs };
    const out: string[] = [];
    if (goals.moneyPaise !== null) {
      const p = goalProgress(moneyInPaise(inputs, sofar) ?? 0, goals.moneyPaise, at);
      out.push(`Money in: ${formatInr(p.actual)} of ${formatInr(p.goal)} (${p.pct}%). ${goalSentence(p, true)}.`);
    }
    if (goals.sessions !== null) {
      const p = goalProgress(sessionsDoneIn(inputs, sofar) ?? 0, goals.sessions, at);
      out.push(`Completed sessions: ${p.actual.toLocaleString("en-IN")} of ${p.goal.toLocaleString("en-IN")} (${p.pct}%). ${goalSentence(p, false)}.`);
    }
    goalBlock = { label: `${m.label} goals, as the week ended (day ${m.day} of ${m.days})`, lines: out };
  }
  return { week, lines, goals: goalBlock, moneyPaise: money, sessions };
}

const FOOTNOTE =
  "You get this because an admin chose you for the stats page's weekly summary (Settings → Sign-in & security). Figures only: no names, ever. The stats page still asks for its identity.";

export function weeklySummaryEmail(brand: EmailBrand, f: WeeklyFigures): Email {
  const subject = `Week of ${f.week.label}: ${formatInr(f.moneyPaise)} in, ${f.sessions.toLocaleString("en-IN")} ${f.sessions === 1 ? "session" : "sessions"}`;
  const url = `${brand.siteUrl.replace(/\/$/, "")}/stats`;
  const lineText = (l: WeeklyLine) => `${l.label}: ${l.value}${l.change ? ` (${l.change})` : ""}`;
  const text = [
    `Last week at ${brand.siteName}, ${f.week.label}:`,
    "",
    ...f.lines.map((l) => `- ${lineText(l)}`),
    ...(f.goals ? ["", `${f.goals.label}:`, ...f.goals.lines.map((l) => `- ${l}`)] : []),
    "",
    `The stats page: ${url}`,
    "",
    FOOTNOTE,
  ].join("\n");
  const rows = f.lines
    .map(
      (l) =>
        `<tr><td style="padding:8px 0;border-bottom:1px solid #e2e8f0;color:#475569">${escapeHtml(l.label)}</td><td style="padding:8px 0;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:700;color:#0f172a">${escapeHtml(l.value)}${
          l.change ? `<br><span style="font-weight:500;font-size:12px;color:#64748b">${escapeHtml(l.change)}</span>` : ""
        }</td></tr>`
    )
    .join("");
  const paragraphs = [
    escapeHtml(`Last week, ${f.week.label}:`),
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px">${rows}</table>`,
    ...(f.goals ? [`<strong>${escapeHtml(f.goals.label)}</strong><br>${f.goals.lines.map(escapeHtml).join("<br>")}`] : []),
    `<a href="${escapeHtml(url)}" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:10px">Open the stats page</a>`,
  ];
  return { subject, text, html: layout(brand, "Your weekly summary", paragraphs, FOOTNOTE) };
}
