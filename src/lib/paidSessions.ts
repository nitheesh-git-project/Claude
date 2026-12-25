// Sessions a patient has already paid for and not yet put in the diary, and
// the words every booking screen uses to say so before it charges for another.
// Dependency-free, so the rule is testable without a browser.

export type PaidSessions = { sessions: number; visits: number };

export const NO_PAID_SESSIONS: PaidSessions = { sessions: 0, visits: 0 };

type SessionPack = { status: string; expires_at: string | null; session_count: number; sessions_used: number };
type VisitPack = { status: string; expires_at: string | null; visit_count: number; visits_used: number };

/** Usable means it can still be booked: active, and not past its date. */
function usable(p: { status: string; expires_at: string | null }, nowMs: number): boolean {
  if (p.status !== "active") return false;
  if (!p.expires_at) return true;
  const ends = new Date(p.expires_at).getTime();
  return Number.isNaN(ends) || ends > nowMs;
}

export function countPaidSessions(sessionPacks: SessionPack[], visitPacks: VisitPack[], nowMs: number): PaidSessions {
  return {
    sessions: sessionPacks.reduce((n, p) => n + (usable(p, nowMs) ? Math.max(p.session_count - p.sessions_used, 0) : 0), 0),
    visits: visitPacks.reduce((n, p) => n + (usable(p, nowMs) ? Math.max(p.visit_count - p.visits_used, 0) : 0), 0),
  };
}

function amount(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * "You already have 5 paid sessions." -- null when there is nothing left to
 * book, so a screen that has nothing to say draws nothing.
 */
export function paidSessionsLine(paid: PaidSessions): string | null {
  const parts = [
    ...(paid.sessions > 0 ? [amount(paid.sessions, "paid session", "paid sessions")] : []),
    ...(paid.visits > 0 ? [amount(paid.visits, "paid home visit", "paid home visits")] : []),
  ];
  return parts.length === 0 ? null : `You already have ${parts.join(" and ")} left to book.`;
}
