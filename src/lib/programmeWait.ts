// How long a programme session has waited for the clinic to confirm its
// physiotherapist (QA Booking M3/M4).
//
// A programme session is booked `requested` and unassigned, no slot held, and
// waits for an admin's one-tap assign (docs/rules/programmes.md). Until now
// neither side knew how long that was supposed to take: the patient saw
// "Booked - confirming your physiotherapist" indefinitely and the admin's
// queue was just a count. Two thresholds, both admin settings:
//
//   confirmationHours  what the clinic says is usual -- the patient is told it,
//                      and an admin's queue row turns amber past it;
//   offerAfterHours    the wait after which the patient is offered a new time
//                      without asking, and the row turns red.
//
// Offering is all this does. It never reassigns and never refunds: a new time
// is the patient's own move (the reschedule route accepts it from here), and a
// refund stays the clinic's decision. Derived at render time -- there is no
// cron to run it, and a second copy of the wait would only go stale.
//
// Dependency-free so the rule can be tested without a database.

export const DEFAULT_PROGRAMME_CONFIRMATION_HOURS = 24;
export const DEFAULT_PROGRAMME_OFFER_AFTER_HOURS = 48;

export type ProgrammeWaitRow = {
  status: string;
  no_show?: boolean | null;
  therapist_id: string | null;
  package_purchase_id?: string | null;
  home_visit_purchase_id?: string | null;
  slot_time?: string | null;
  created_at?: string | null;
};

export type ProgrammeWaitSettings = { confirmationHours: number; offerAfterHours: number };

function wholeHours(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

/** Both thresholds from raw settings, the offer never sooner than the usual wait. */
export function programmeWaitSettings(raw: { confirmationHours?: unknown; offerAfterHours?: unknown } = {}): ProgrammeWaitSettings {
  const confirmationHours = wholeHours(raw.confirmationHours, 1, 168, DEFAULT_PROGRAMME_CONFIRMATION_HOURS);
  const offerAfterHours = Math.max(
    wholeHours(raw.offerAfterHours, 1, 336, DEFAULT_PROGRAMME_OFFER_AFTER_HOURS),
    confirmationHours
  );
  return { confirmationHours, offerAfterHours };
}

/** A programme session still waiting for someone to be put on it. */
export function isWaitingProgrammeSession(row: ProgrammeWaitRow): boolean {
  return (
    row.status === "requested" &&
    !row.no_show &&
    !row.therapist_id &&
    !!(row.package_purchase_id || row.home_visit_purchase_id)
  );
}

export function waitedMs(row: Pick<ProgrammeWaitRow, "created_at">, nowMs: number): number | null {
  const from = Date.parse(row.created_at ?? "");
  return Number.isFinite(from) ? Math.max(0, nowMs - from) : null;
}

export type ProgrammeWaitState = "none" | "usual" | "slow" | "offer";

/**
 * `none`: not waiting (or the booking time is unknown -- unknown is not late);
 * `usual`: within what the clinic says is normal; `slow`: past it; `offer`:
 * past the point where the patient is offered a new time. A session whose time
 * has already passed is the clinic's missed-session follow-up, not a wait.
 */
export function programmeWaitState(row: ProgrammeWaitRow, nowMs: number, settings: ProgrammeWaitSettings): ProgrammeWaitState {
  if (!isWaitingProgrammeSession(row)) return "none";
  const slotMs = row.slot_time ? Date.parse(row.slot_time) : NaN;
  if (Number.isFinite(slotMs) && slotMs <= nowMs) return "none";
  const waited = waitedMs(row, nowMs);
  if (waited === null) return "none";
  if (waited >= settings.offerAfterHours * 3_600_000) return "offer";
  if (waited >= settings.confirmationHours * 3_600_000) return "slow";
  return "usual";
}

/** "usually within 24 hours" / "usually within 1 hour". */
export function programmeWaitPhrase(confirmationHours: number): string {
  if (confirmationHours % 24 === 0 && confirmationHours >= 48) {
    const days = confirmationHours / 24;
    return `usually within ${days} days`;
  }
  return `usually within ${confirmationHours} hour${confirmationHours === 1 ? "" : "s"}`;
}

/** The patient's status line while it waits, with the usual wait named. */
export function programmeWaitStatusLine(bookedLabel: string, confirmationHours: number): string {
  return `${bookedLabel} (${programmeWaitPhrase(confirmationHours)})`;
}

/** The patient's feed item once the offer point is reached. */
export function programmeOfferNotice(offerAfterHours: number): { title: string; detail: string } {
  return {
    title: "Still confirming your physiotherapist",
    detail:
      `It's taking longer than we'd like (over ${offerAfterHours} hours). You can pick a different time now - ` +
      "or leave it, and we'll keep working on this one. Nothing changes unless you choose.",
  };
}

/** The admin queue row's badge: amber past the usual wait, red at the offer point. */
export function programmeWaitBadge(state: ProgrammeWaitState): { label: string; tone: "warn" | "bad" } | null {
  if (state === "slow") return { label: "Waiting past the usual time", tone: "warn" };
  if (state === "offer") return { label: "Patient offered a new time", tone: "bad" };
  return null;
}

/** May the patient move this session themselves because of the wait? A move
 *  only: the offer never opens a refund. */
export function waitOffersNewTime(row: ProgrammeWaitRow, nowMs: number, settings: ProgrammeWaitSettings): boolean {
  return programmeWaitState(row, nowMs, settings) === "offer";
}
