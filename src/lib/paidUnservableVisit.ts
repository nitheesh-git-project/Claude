// A home visit the patient has paid for and the clinic cannot staff as
// booked: the admin's "Paid, cannot be served" queue (QA Booking M1/M2).
//
// `/api/home-visit/verify` deliberately does not re-check the master switch,
// the service area or the slot after the money has moved -- refusing there
// would take a payment and give nothing back (docs/rules/home-visit.md). The
// visit is booked `requested` and unassigned instead, which until now put it
// in the same "Sessions with no therapist" list as every ordinary booking. A
// paid visit the clinic can no longer honour as booked needs a person to
// choose between a new time and a refund, and it needs it sooner than an
// ordinary row does, so it gets its own queue, with an age.
//
// Derived from rows that already exist -- no new table, no cron: the rule is
// asked wherever the queue is drawn. A check that could not be run is not a
// check that came back negative: an unreadable switch, area or roster is
// `null` here and never counts as a reason.
//
// Dependency-free so the rule can be tested without a database.

export type UnservableReason = "switch_off" | "area_deactivated" | "area_unknown" | "slot_taken" | "slot_passed";

export const UNSERVABLE_REASON_LABELS: Record<UnservableReason, string> = {
  switch_off: "Home visits are switched off",
  area_deactivated: "The area is deactivated",
  area_unknown: "The pincode is no longer in any service area",
  slot_taken: "Nobody is free at that time",
  slot_passed: "The time has passed",
};

export type UnservableVisitRow = {
  visit_mode?: string | null;
  home_visit_purchase_id?: string | null;
  status: string;
  no_show?: boolean | null;
  therapist_id: string | null;
  payment_status: string;
  slot_time: string | null;
  paid_at?: string | null;
  created_at?: string | null;
};

/** What the clinic knows about serving this visit right now. `null` is "could
 *  not be read" -- never a reason. */
export type ServiceContext = {
  homeVisitsEnabled: boolean | null;
  /** `served`: an active area row; `deactivated`: a row exists but is off;
   *  `unknown`: no row for the pincode; null: unreadable. */
  area: "served" | "deactivated" | "unknown" | null;
  /** Whether some therapist can take the slot (open-hours check); null when
   *  the roster was not checked. */
  slotOpen: boolean | null;
};

function isPaidHomeVisit(row: UnservableVisitRow): boolean {
  return (row.visit_mode === "home_visit" || !!row.home_visit_purchase_id) && row.payment_status === "paid";
}

/** Live, unassigned and still `requested`: nobody has taken it on yet. */
function isWaitingForAPerson(row: UnservableVisitRow): boolean {
  return row.status === "requested" && !row.no_show && !row.therapist_id;
}

export function unservableReasons(row: UnservableVisitRow, ctx: ServiceContext, nowMs: number): UnservableReason[] {
  if (!isPaidHomeVisit(row) || !isWaitingForAPerson(row)) return [];
  const reasons: UnservableReason[] = [];
  if (ctx.homeVisitsEnabled === false) reasons.push("switch_off");
  if (ctx.area === "deactivated") reasons.push("area_deactivated");
  if (ctx.area === "unknown") reasons.push("area_unknown");
  const slotMs = row.slot_time ? Date.parse(row.slot_time) : NaN;
  if (Number.isFinite(slotMs) && slotMs <= nowMs) reasons.push("slot_passed");
  else if (ctx.slotOpen === false) reasons.push("slot_taken");
  return reasons;
}

export function isPaidButUnservable(row: UnservableVisitRow, ctx: ServiceContext, nowMs: number): boolean {
  return unservableReasons(row, ctx, nowMs).length > 0;
}

/** How long the patient has been waiting on the clinic, from the payment. */
export function unservableAgeMs(row: Pick<UnservableVisitRow, "paid_at" | "created_at">, nowMs: number): number | null {
  const from = Date.parse(row.paid_at ?? row.created_at ?? "");
  if (!Number.isFinite(from)) return null;
  return Math.max(0, nowMs - from);
}

export type AgeBadge = { label: string; tone: "info" | "warn" | "bad" };

/**
 * "35m", "5h", "2d" -- and how loudly. Under half the response window is
 * information, past half is a warning, past the window itself is red: the
 * window is the promise made to the patient (`responseHours`).
 */
export function unservableAgeBadge(ageMs: number | null, responseHours: number): AgeBadge | null {
  if (ageMs === null) return null;
  const minutes = Math.floor(ageMs / 60_000);
  const label = minutes < 60 ? `${minutes}m` : minutes < 48 * 60 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`;
  const windowMs = responseHours * 3_600_000;
  const tone = ageMs >= windowMs ? "bad" : ageMs >= windowMs / 2 ? "warn" : "info";
  return { label, tone };
}

/** The queue's hint under its count. */
export function unservableQueueHint(count: number, overdue: number, responseHours: number): string {
  if (count === 0) return "";
  const tail = overdue > 0 ? ` ${overdue} ${overdue === 1 ? "is" : "are"} past the ${responseHours}-hour window.` : "";
  return `A patient has paid and the visit cannot go ahead as booked. Offer a new time or refund it.${tail}`;
}

/**
 * What the patient is told, in the clinic's voice. The options are the two
 * honest ones; nothing changes without the patient's answer, and the window
 * is stated so nobody waits without knowing for how long.
 */
export function unservablePatientMessage(reasons: UnservableReason[], responseHours: number): { title: string; detail: string } {
  const why = reasons.includes("slot_taken") || reasons.includes("slot_passed")
    ? "we can't send a physiotherapist at the time you picked"
    : "we can't confirm this visit as booked";
  return {
    title: "Your paid home visit needs a new time",
    detail:
      `You've paid, and ${why}. Pick another time, or take a full refund - ` +
      `tell us within ${responseHours} hour${responseHours === 1 ? "" : "s"} and we'll sort it. Nothing changes until you do.`,
  };
}

/** Whether a response window has run out, from when the patient was told. */
export function responseWindowOpen(toldAtMs: number | null, nowMs: number, responseHours: number): boolean {
  if (toldAtMs === null) return true;
  return nowMs < toldAtMs + responseHours * 3_600_000;
}
