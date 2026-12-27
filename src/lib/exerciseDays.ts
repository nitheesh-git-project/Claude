// "I've done these today" on the patient's Home exercises card. A note the
// patient keeps for themselves on this device: which days they tapped it.
// Never sent, never on the record, and never shown to the physiotherapist,
// so nothing clinical is ever decided from it. Pure apart from the two
// storage functions, so the counting is tested without a browser.

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const KEEP_DAYS = 14;
export const RECENT_DAYS = 7;

/** One plan's own list, so two people sharing a phone do not share a tally. */
export function exerciseDaysKey(planId: string): string {
  return `moverestore:exercise-days:${planId}`;
}

/** What is stored, or an empty list for anything that is not a list of days. */
export function parseExerciseDays(raw: string | null): number[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((d): d is number => Number.isInteger(d)) : [];
  } catch {
    return [];
  }
}

export function markDay(days: readonly number[], today: number): number[] {
  return [...new Set([...days, today])].filter((d) => d > today - KEEP_DAYS && d <= today).sort((a, b) => a - b);
}

export function unmarkDay(days: readonly number[], today: number): number[] {
  return days.filter((d) => d !== today);
}

/** Days marked in the last seven, today included. */
export function recentDays(days: readonly number[], today: number): number {
  return new Set(days.filter((d) => d > today - RECENT_DAYS && d <= today)).size;
}

/** The clinic's day (India), counted from 1 January 1970. */
export function todayNumber(nowMs: number): number {
  return Math.floor((nowMs + IST_OFFSET_MS) / DAY_MS);
}
