import type { SupabaseClient } from "@supabase/supabase-js";
import { readAllRowsByIds } from "@/lib/supabase/readAllRows";
import {
  balanceWatch,
  captureModeVerdict,
  findStaleAuthorizations,
  resolveStuckRefundAlertMinutes,
  stuckRefundQueue,
  type BalanceWatch,
  type CaptureModeVerdict,
  type RefundAttemptRow,
  type StaleAuthorization,
  type StuckRefund,
} from "@/lib/moneyWatch";

type AdminClient = SupabaseClient;

/** How far back the gateway's behaviour is judged from. A fortnight covers a
 *  weekend and a holiday without turning an old fixture into a live alarm. */
const LOOKBACK_DAYS = 14;
const ROW_LIMIT = 200;

export type MoneyWatch = {
  /** False when the evidence could not be read: "we could not check", never
   *  "nothing wrong". */
  available: boolean;
  stuckLimitMinutes: number;
  stuckRefunds: StuckRefund[];
  staleAuthorizations: StaleAuthorization[];
  captureMode: CaptureModeVerdict;
  balance: BalanceWatch;
};

export const EMPTY_MONEY_WATCH: MoneyWatch = {
  available: false,
  stuckLimitMinutes: resolveStuckRefundAlertMinutes(null),
  stuckRefunds: [],
  staleAuthorizations: [],
  captureMode: { status: "unknown", waiting: 0, detail: "Could not be checked." },
  balance: { short: false, waiting: [], neededPaise: 0 },
};

/** The clinic's own limit for how long a refund may sit unanswered. Read in
 *  its own call so a database that has not run the schema change still works. */
export async function readStuckRefundLimitMinutes(admin: AdminClient): Promise<number> {
  try {
    const { data, error } = await admin.from("site_settings").select("stuck_refund_alert_minutes").maybeSingle();
    if (error) return resolveStuckRefundAlertMinutes(null);
    return resolveStuckRefundAlertMinutes((data as { stuck_refund_alert_minutes?: number | null } | null)?.stuck_refund_alert_minutes);
  } catch {
    return resolveStuckRefundAlertMinutes(null);
  }
}

type AttemptDbRow = {
  id: string;
  purpose: string;
  appointment_id: string | null;
  package_purchase_id: string | null;
  home_visit_purchase_id: string | null;
  razorpay_payment_id: string;
  amount_paise: number;
  status: string;
  created_at: string;
  resolved_at: string | null;
  failure_detail: string | null;
};

function toAttempt(r: AttemptDbRow): RefundAttemptRow {
  return {
    id: r.id,
    purpose: r.purpose,
    subjectId: r.appointment_id ?? r.package_purchase_id ?? r.home_visit_purchase_id,
    razorpayPaymentId: r.razorpay_payment_id,
    amountPaise: r.amount_paise,
    status: r.status,
    createdAt: r.created_at,
    failureDetail: r.failure_detail,
    resolvedAt: r.resolved_at,
  };
}

/**
 * Everything QA Payment section K asks the back office to notice about the
 * gateway account: payments authorized and never captured (K1, K2), refunds
 * stuck at `processing` (K3, K4), and refunds the account could not fund
 * (K5, K6). The judgements are in moneyWatch.ts; this only reads the rows.
 */
export async function loadMoneyWatch(admin: AdminClient, nowMs: number = Date.now()): Promise<MoneyWatch> {
  try {
    const since = new Date(nowMs - LOOKBACK_DAYS * 86_400_000).toISOString();
    const cols = "id, purpose, appointment_id, package_purchase_id, home_visit_purchase_id, razorpay_payment_id, amount_paise, status, created_at, resolved_at, failure_detail";
    // Four reads in one round, not six: the admin dashboard runs this beside
    // dozens of others through a bounded connection pool, so every extra
    // query here is paid for by the whole page. One read of refund_attempts
    // returns the unanswered ones (whatever their age) and the last
    // fortnight's answered ones, and the rest is split in memory.
    const [limitMinutes, attempts, authorized, captured] = await Promise.all([
      readStuckRefundLimitMinutes(admin),
      admin
        .from("refund_attempts")
        .select(cols)
        .or(`status.eq.processing,created_at.gte.${since}`)
        .order("created_at", { ascending: false })
        .limit(ROW_LIMIT * 2),
      admin
        .from("payment_webhook_events")
        .select("razorpay_payment_id, razorpay_order_id, received_at, amount:payload->payload->payment->entity->>amount")
        .eq("event_type", "payment.authorized")
        .gte("received_at", since)
        .not("razorpay_payment_id", "is", null)
        .order("received_at", { ascending: false })
        .limit(ROW_LIMIT),
      admin.from("payments").select("razorpay_payment_id, created_at").gte("created_at", since).order("created_at", { ascending: false }).limit(ROW_LIMIT),
    ]);
    for (const r of [attempts, authorized, captured]) {
      if (r.error) return EMPTY_MONEY_WATCH;
    }
    const attemptRows = (attempts.data ?? []) as AttemptDbRow[];
    const processing = { data: attemptRows.filter((r) => r.status === "processing").reverse() };
    const failed = { data: attemptRows.filter((r) => r.status === "failed") };
    const succeeded = {
      data: attemptRows
        .filter((r) => r.status === "succeeded")
        .sort((x, y) => Date.parse(y.resolved_at ?? y.created_at) - Date.parse(x.resolved_at ?? x.created_at))
        .slice(0, 20),
    };

    const authEvents = ((authorized.data ?? []) as unknown as {
      razorpay_payment_id: string;
      razorpay_order_id: string | null;
      received_at: string;
      amount: string | number | null;
    }[]).map((r) => ({
      paymentId: r.razorpay_payment_id,
      orderId: r.razorpay_order_id,
      amountPaise: r.amount === null || r.amount === undefined || Number.isNaN(Number(r.amount)) ? null : Number(r.amount),
      receivedAt: r.received_at,
    }));

    // What happened to those payments afterwards: recorded as a capture, or
    // reported captured by the gateway, or refunded in full.
    const capturedIds = new Set<string>((captured.data ?? []).map((p) => p.razorpay_payment_id as string));
    // Only a payment the capture list above does not already explain needs
    // a second look; on a healthy account that is none, and this whole
    // second round of reads is skipped.
    const ids = [...new Set(authEvents.map((e) => e.paymentId))].filter((id) => !capturedIds.has(id));
    const settledIds = new Set<string>();
    if (ids.length > 0) {
      const [capEvents, paymentRows, refundRows] = await Promise.all([
        readAllRowsByIds<{ razorpay_payment_id: string }>(ids, (chunk) =>
          admin
            .from("payment_webhook_events")
            .select("razorpay_payment_id")
            .eq("event_type", "payment.captured")
            .in("razorpay_payment_id", chunk)
            .order("razorpay_payment_id", { ascending: true })
        ),
        readAllRowsByIds<{ razorpay_payment_id: string }>(ids, (chunk) =>
          admin.from("payments").select("razorpay_payment_id").in("razorpay_payment_id", chunk).order("razorpay_payment_id", { ascending: true })
        ),
        readAllRowsByIds<{ razorpay_payment_id: string; status: string; razorpay_refund_id: string }>(ids, (chunk) =>
          admin
            .from("razorpay_refunds")
            .select("razorpay_refund_id, razorpay_payment_id, status")
            .in("razorpay_payment_id", chunk)
            .order("razorpay_refund_id", { ascending: true })
        ),
      ]);
      if (capEvents.error || paymentRows.error) return EMPTY_MONEY_WATCH;
      for (const r of capEvents.rows) capturedIds.add(r.razorpay_payment_id);
      for (const r of paymentRows.rows) capturedIds.add(r.razorpay_payment_id);
      // A hold the gateway returned (refund/void) is dealt with.
      if (!refundRows.error) for (const r of refundRows.rows) if (r.status === "processed") settledIds.add(r.razorpay_payment_id);
    }

    const stale = findStaleAuthorizations(authEvents, capturedIds, settledIds, nowMs);
    const latestCaptureAt = (captured.data?.[0]?.created_at as string | undefined) ?? null;
    const captureMode = captureModeVerdict({
      stale,
      latestCaptureAt,
      recentActivity: authEvents.length > 0 || (captured.data?.length ?? 0) > 0,
    });

    const processingRows = ((processing.data ?? []) as AttemptDbRow[]).map(toAttempt);
    const resolvedRows = [...((failed.data ?? []) as AttemptDbRow[]), ...((succeeded.data ?? []) as AttemptDbRow[])].map(toAttempt);

    return {
      available: true,
      stuckLimitMinutes: limitMinutes,
      stuckRefunds: stuckRefundQueue(processingRows, nowMs, limitMinutes),
      staleAuthorizations: stale,
      captureMode,
      balance: balanceWatch(resolvedRows),
    };
  } catch {
    return EMPTY_MONEY_WATCH;
  }
}
