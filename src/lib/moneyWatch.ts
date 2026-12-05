// What the gateway account itself is doing, worked out from evidence the app
// already keeps.
//
// Razorpay does not let an integration read two things an owner would most like
// to know: whether the account captures payments automatically or holds them
// for a manual capture, and how much balance there is to refund from. Both
// are visible only in the Razorpay dashboard. What the app *can* see is what
// the gateway did about them:
//
//  - every webhook delivery is stored (`payment_webhook_events`, never
//    deleted), so a payment that was authorized and never captured is a row,
//    and a run of them is what a manual-capture account looks like from here;
//  - every refund the app asks for is stored (`refund_attempts`, append-only),
//    with the gateway's own refusal, so "your account does not have enough
//    balance" is a row, and a refund that went through after it is the proof
//    the balance was topped up.
//
// QA Payment section K asks for warnings on both. This module is the judgement
// and nothing else -- dependency-free, so it is unit-tested (moneyWatch.test.ts)
// and the server file only fetches rows.

/** An authorization older than this has had its chance: under auto-capture the
 *  capture follows within seconds, so an hour is generous, and Razorpay voids
 *  an uncaptured authorization after a few days. The QA document's own figure. */
export const AUTHORIZED_STALE_AFTER_MINUTES = 60;

/** How long a refund may sit at `processing` before an admin is told, when
 *  the clinic has not chosen its own figure. A refund is legitimately
 *  `processing` for the length of one gateway call; the System Health check
 *  has always counted anything past ten minutes as unrecorded, and an hour is
 *  the point at which waiting stops being a reasonable answer. */
export const DEFAULT_STUCK_REFUND_ALERT_MINUTES = 60;
export const MIN_STUCK_REFUND_ALERT_MINUTES = 5;
/** A week. Past it the warning would arrive after the refund window has
 *  closed on the patient's own side, so a mistyped 100000 is refused rather
 *  than quietly switching the warning off. */
export const MAX_STUCK_REFUND_ALERT_MINUTES = 10_080;

/** The clinic's figure, or the default when it was never set or is unusable. */
export function resolveStuckRefundAlertMinutes(stored: unknown): number {
  if (
    typeof stored === "number" &&
    Number.isInteger(stored) &&
    stored >= MIN_STUCK_REFUND_ALERT_MINUTES &&
    stored <= MAX_STUCK_REFUND_ALERT_MINUTES
  ) {
    return stored;
  }
  return DEFAULT_STUCK_REFUND_ALERT_MINUTES;
}

// ---------------------------------------------------------------------------
// K1, K2: authorized and never captured
// ---------------------------------------------------------------------------

export type AuthorizationEvent = {
  paymentId: string | null;
  orderId: string | null;
  amountPaise: number | null;
  receivedAt: string;
};

export type StaleAuthorization = {
  razorpayPaymentId: string;
  razorpayOrderId: string | null;
  amountPaise: number | null;
  receivedAt: string;
  ageMinutes: number;
};

/**
 * Payments the gateway authorized more than `afterMinutes` ago that it has
 * never reported captured, oldest first.
 *
 * `capturedPaymentIds` is every payment id the app knows was captured: a
 * `payments` row, or a `payment.captured` event. A payment refunded or
 * voided by the gateway is reported through `settledPaymentIds` so it stops
 * being a finding once it has been dealt with.
 */
export function findStaleAuthorizations(
  events: AuthorizationEvent[],
  capturedPaymentIds: ReadonlySet<string>,
  settledPaymentIds: ReadonlySet<string>,
  nowMs: number,
  afterMinutes: number = AUTHORIZED_STALE_AFTER_MINUTES
): StaleAuthorization[] {
  const seen = new Set<string>();
  const out: StaleAuthorization[] = [];
  const cutoff = nowMs - Math.max(1, afterMinutes) * 60_000;
  for (const ev of events) {
    const id = ev.paymentId;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    if (capturedPaymentIds.has(id) || settledPaymentIds.has(id)) continue;
    const at = Date.parse(ev.receivedAt);
    if (!Number.isFinite(at) || at > cutoff) continue;
    out.push({
      razorpayPaymentId: id,
      razorpayOrderId: ev.orderId,
      amountPaise: ev.amountPaise,
      receivedAt: ev.receivedAt,
      ageMinutes: Math.floor((nowMs - at) / 60_000),
    });
  }
  return out.sort((a, b) => Date.parse(a.receivedAt) - Date.parse(b.receivedAt));
}

export type CaptureModeVerdict = {
  /**
   * - `ok`: payments are being captured, nothing is waiting.
   * - `manual_suspected`: authorizations are waiting and no payment has been
   *   captured since the oldest of them -- what an account switched to manual
   *   capture looks like.
   * - `some_waiting`: authorizations are waiting but captures are still
   *   arriving, so the account is capturing and these particular payments
   *   need a look.
   * - `unknown`: there is no recent payment at all to judge by.
   */
  status: "ok" | "manual_suspected" | "some_waiting" | "unknown";
  waiting: number;
  /** Plain words for the finding. */
  detail: string;
};

/**
 * Whether the gateway account appears to capture automatically, from what
 * happened to recent payments.
 *
 * `latestCaptureAt` is when the app last recorded a capture; `recentActivity`
 * says whether there was any payment event at all in the window being judged
 * (an account with no traffic is "unknown", not "fine").
 */
export function captureModeVerdict(args: {
  stale: StaleAuthorization[];
  latestCaptureAt: string | null;
  recentActivity: boolean;
}): CaptureModeVerdict {
  const { stale, latestCaptureAt, recentActivity } = args;
  if (stale.length === 0) {
    return recentActivity
      ? { status: "ok", waiting: 0, detail: "Payments are being captured as they arrive." }
      : { status: "unknown", waiting: 0, detail: "No recent payments to judge the account's capture setting by." };
  }
  const oldest = Date.parse(stale[0].receivedAt);
  const lastCapture = latestCaptureAt ? Date.parse(latestCaptureAt) : NaN;
  const capturedSince = Number.isFinite(lastCapture) && lastCapture > oldest;
  if (!capturedSince) {
    return {
      status: "manual_suspected",
      waiting: stale.length,
      detail:
        "Payments are being authorized and not captured, and nothing has been captured since. The Razorpay account looks switched to manual capture: patients pay and their bookings stay unpaid.",
    };
  }
  return {
    status: "some_waiting",
    waiting: stale.length,
    detail:
      "Some payments were authorized and never captured, though others are being captured. Capture them in the Razorpay dashboard, or Razorpay will return the hold.",
  };
}

// ---------------------------------------------------------------------------
// K3, K4: the stuck-refund queue
// ---------------------------------------------------------------------------

export type RefundAttemptRow = {
  id: string;
  purpose: string;
  subjectId: string | null;
  razorpayPaymentId: string;
  amountPaise: number;
  status: string;
  createdAt: string;
  failureDetail?: string | null;
  resolvedAt?: string | null;
};

export type StuckRefund = RefundAttemptRow & {
  ageMinutes: number;
  /** Past the clinic's limit: the ones that raise an alert. */
  overLimit: boolean;
};

/**
 * Refunds sent to the gateway whose answer was never recorded, oldest first.
 * A refund younger than `graceMinutes` is simply in flight and is left out.
 */
export function stuckRefundQueue(
  rows: RefundAttemptRow[],
  nowMs: number,
  limitMinutes: number,
  graceMinutes = 10
): StuckRefund[] {
  const out: StuckRefund[] = [];
  for (const r of rows) {
    if (r.status !== "processing") continue;
    const created = Date.parse(r.createdAt);
    if (!Number.isFinite(created)) continue;
    const age = Math.max(0, Math.floor((nowMs - created) / 60_000));
    if (age < graceMinutes) continue;
    out.push({ ...r, ageMinutes: age, overLimit: age >= limitMinutes });
  }
  return out.sort((a, b) => b.ageMinutes - a.ageMinutes);
}

/** "12 min", "3 h 5 min", "2 days" -- how long money has been unaccounted for. */
export function ageBadge(minutes: number): string {
  const m = Math.max(0, Math.floor(minutes));
  if (m < 60) return `${m} min`;
  if (m < 60 * 24) {
    const h = Math.floor(m / 60);
    const rest = m % 60;
    return rest === 0 ? `${h} h` : `${h} h ${rest} min`;
  }
  const d = Math.floor(m / (60 * 24));
  return d === 1 ? "1 day" : `${d} days`;
}

/**
 * What an admin may do with a stuck refund, from the one thing the gateway
 * says about it. A refund with a matching gateway refund is `record` (the
 * money did move; write it down). One with none is `release` (the request
 * never landed; free it so the refund can be sent again). When the gateway
 * could not be asked, neither is safe, and the answer is `unknown`.
 */
export function resolveStuckRefund(args: {
  gatewayRefunds: { id: string; amountPaise: number; status?: string }[] | null;
  attemptAmountPaise: number;
}):
  | { action: "record"; gatewayRefundId: string }
  | { action: "release" }
  | { action: "unknown" } {
  if (args.gatewayRefunds === null) return { action: "unknown" };
  const match = args.gatewayRefunds.find(
    (r) => r.amountPaise === args.attemptAmountPaise && r.status !== "failed"
  );
  if (match) return { action: "record", gatewayRefundId: match.id };
  return { action: "release" };
}

// ---------------------------------------------------------------------------
// K5, K6: the balance
// ---------------------------------------------------------------------------

/** Whether a gateway refusal was because the account could not fund it. */
export function isBalanceFailure(detail: string | null | undefined): boolean {
  if (!detail) return false;
  return /(?:not have|insufficient|not enough)[^.]{0,40}(?:balance|funds)|enough balance|low balance/i.test(detail);
}

export type BalanceWatch = {
  /** True while the most recent balance refusal has not been followed by a
   *  refund the gateway accepted. */
  short: boolean;
  /** The refusals still waiting on funds, newest first. */
  waiting: { attemptId: string; amountPaise: number; at: string }[];
  /** The money the account would need to cover them all. */
  neededPaise: number;
};

/**
 * Whether the Razorpay balance looks short, from refund attempts.
 *
 * A refusal for balance raises the warning. A refund the gateway accepted
 * *after* it proves the account was funded again, so the warning clears on
 * its own; an admin who tops up and retries is the normal way that happens.
 */
export function balanceWatch(attempts: RefundAttemptRow[]): BalanceWatch {
  const succeededAt = attempts
    .filter((a) => a.status === "succeeded" && a.resolvedAt)
    .map((a) => Date.parse(a.resolvedAt as string))
    .filter(Number.isFinite);
  const lastSuccess = succeededAt.length ? Math.max(...succeededAt) : -Infinity;

  const waiting = attempts
    .filter((a) => a.status === "failed" && isBalanceFailure(a.failureDetail))
    .map((a) => ({
      attemptId: a.id,
      amountPaise: a.amountPaise,
      at: (a.resolvedAt ?? a.createdAt) as string,
    }))
    .filter((w) => Date.parse(w.at) > lastSuccess)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  return {
    short: waiting.length > 0,
    waiting,
    neededPaise: waiting.reduce((sum, w) => sum + w.amountPaise, 0),
  };
}
