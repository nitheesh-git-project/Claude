// The clinic's policy for a session the patient did not attend.
//
// Three decisions live here so the route that marks a no-show, the route that
// excuses one, the dispute route and every screen that explains the policy
// agree -- and so they are tested without a request:
//
//   1. What the therapist is paid. A no-show keeps the session used and the
//      therapist's time reserved, so their share stays payable -- scaled by
//      an admin setting (default 100 = unchanged). The scaled percentage is
//      FROZEN on the appointment (therapist_share_percent_at_completion),
//      which every money screen already reads, so no screen needed to learn
//      about no-shows to pay it correctly. The therapist's ordinary rate is
//      kept beside it (no_show_base_share_percent) so an excuse can re-derive
//      the share from it rather than from an already-scaled number.
//   2. What an excuse may do. An admin can excuse a no-show with a reason; the
//      patient is then made whole in whichever way the booking was paid.
//   3. When a patient may dispute. For a limited time after it is marked, once.
//
// Percentages are 0-100, times are epoch milliseconds, money is integer paise.

/** The patient-facing statement of the policy, one sentence per rule. */
export function noShowPolicyLines(input: {
  therapistSharePercent: number;
  disputeHours: number;
}): string[] {
  const lines = [
    "If you do not attend an online session and do not cancel in time, it is marked as a no-show. The session counts as used: a paid session is not refunded and a programme session is not returned.",
  ];
  lines.push(
    input.disputeHours > 0
      ? `If we marked you absent by mistake, tell us within ${input.disputeHours} ${input.disputeHours === 1 ? "hour" : "hours"} from your dashboard and the clinic will review it.`
      : "If you think a no-show was marked in error, please contact the clinic."
  );
  return lines;
}

/** A single sentence for places with room for one (the confirmation, the email). */
export function noShowPolicyShort(disputeHours: number): string {
  return disputeHours > 0
    ? `Missing a session without cancelling in time counts it as used (no refund). If we mark you absent by mistake you can dispute it within ${disputeHours} ${disputeHours === 1 ? "hour" : "hours"}.`
    : "Missing a session without cancelling in time counts it as used (no refund).";
}

/**
 * The therapist's percentage on a no-show: their ordinary rate scaled by the
 * policy percentage, rounded to two places (the column is numeric(5,2)).
 * `null` base means the therapist has no stored rate, so nothing can be scaled
 * and the live fallback the money maths already applies keeps governing.
 */
export function scaledNoShowSharePercent(
  basePercent: number | null,
  policyPercent: number
): number | null {
  if (basePercent === null || !Number.isFinite(basePercent)) return null;
  const p = Math.min(100, Math.max(0, policyPercent));
  return Math.round(((basePercent * p) / 100) * 100) / 100;
}

/** True when `value` is an acceptable policy percentage (whole, 0-100). */
export function isPolicyPercent(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100;
}

/** What an admin's excuse does for the patient, decided by how it was paid. */
export type ExcuseOutcome = "credit_restored" | "refunded" | "written_off" | "nothing_owed";

export const EXCUSE_OUTCOMES: readonly ExcuseOutcome[] = [
  "credit_restored",
  "refunded",
  "written_off",
  "nothing_owed",
];

export function isExcuseOutcome(value: unknown): value is ExcuseOutcome {
  return typeof value === "string" && (EXCUSE_OUTCOMES as readonly string[]).includes(value);
}

export type ExcuseKind =
  | { kind: "package"; purchaseId: string }
  | { kind: "home_visit"; purchaseId: string }
  | { kind: "pay_later"; amountDuePaise: number }
  | { kind: "paid"; amountPaidPaise: number }
  | { kind: "unpaid" };

/**
 * How a no-show is made good, from how the session was booked. The branches
 * are exclusive and ordered the way the money is: a programme credit first
 * (the session was never paid for on its own), then pay-later still owed, then
 * anything actually paid -- a settled pay-later session included, which is
 * handed back like any other payment. Anything else owes nothing either way.
 */
export function excuseKindFor(a: {
  package_purchase_id: string | null;
  home_visit_purchase_id: string | null;
  payment_terms: string | null;
  payment_status: string | null;
  amount_paid_paise: number | null;
  amount_due_paise: number | null;
}): ExcuseKind {
  if (a.package_purchase_id) return { kind: "package", purchaseId: a.package_purchase_id };
  if (a.home_visit_purchase_id) return { kind: "home_visit", purchaseId: a.home_visit_purchase_id };
  if (a.payment_terms === "pay_later" && a.payment_status !== "paid") {
    return { kind: "pay_later", amountDuePaise: Math.max(0, a.amount_due_paise ?? 0) };
  }
  if (a.payment_status === "paid" && (a.amount_paid_paise ?? 0) > 0) {
    return { kind: "paid", amountPaidPaise: a.amount_paid_paise ?? 0 };
  }
  return { kind: "unpaid" };
}

export const NO_SHOW_EXCUSE_REASON_MIN = 5;
export const NO_SHOW_EXCUSE_REASON_MAX = 500;
export const NO_SHOW_DISPUTE_REASON_MIN = 5;
export const NO_SHOW_DISPUTE_REASON_MAX = 500;

export function excuseReasonProblem(raw: unknown): string | null {
  if (typeof raw !== "string") return "Say why this no-show is being excused.";
  const t = raw.trim();
  if (t.length < NO_SHOW_EXCUSE_REASON_MIN) return `Please give a few words (at least ${NO_SHOW_EXCUSE_REASON_MIN} characters).`;
  if (t.length > NO_SHOW_EXCUSE_REASON_MAX) return `Please keep it to ${NO_SHOW_EXCUSE_REASON_MAX} characters.`;
  return null;
}

export function disputeReasonProblem(raw: unknown): string | null {
  if (typeof raw !== "string") return "Tell us what happened.";
  const t = raw.trim();
  if (t.length < NO_SHOW_DISPUTE_REASON_MIN) return `Please give a few words (at least ${NO_SHOW_DISPUTE_REASON_MIN} characters).`;
  if (t.length > NO_SHOW_DISPUTE_REASON_MAX) return `Please keep it to ${NO_SHOW_DISPUTE_REASON_MAX} characters.`;
  return null;
}

export type DisputeState =
  | { open: true; closesAtMs: number }
  | { open: false; reason: "off" | "not_a_no_show" | "excused" | "already_disputed" | "closed" | "unknown_time" };

/**
 * Whether the patient may dispute this no-show now. The window runs from the
 * moment it was marked (completed_at). A missing time is "we couldn't say",
 * never "open".
 */
export function disputeState(input: {
  noShow: boolean;
  excused: boolean;
  disputed: boolean;
  completedAtMs: number | null;
  nowMs: number;
  windowHours: number;
}): DisputeState {
  if (!input.noShow) return { open: false, reason: "not_a_no_show" };
  if (input.windowHours <= 0) return { open: false, reason: "off" };
  if (input.excused) return { open: false, reason: "excused" };
  if (input.disputed) return { open: false, reason: "already_disputed" };
  if (input.completedAtMs === null || !Number.isFinite(input.completedAtMs)) {
    return { open: false, reason: "unknown_time" };
  }
  const closesAtMs = input.completedAtMs + input.windowHours * 3_600_000;
  if (input.nowMs >= closesAtMs) return { open: false, reason: "closed" };
  return { open: true, closesAtMs };
}
