import type { createAdminClient } from "@/lib/supabase/admin";
import { readAllRows, readAllRowsByIds } from "@/lib/supabase/readAllRows";
import { pricingFindings, type PricedBookingRow, type PricingMismatch } from "@/lib/pricingHealth";
import { countryFromStoredPhone } from "@/lib/accountCountry";
import { findSurplusCaptures, type DuplicatePayment } from "@/lib/duplicatePayments";

type AdminClient = ReturnType<typeof createAdminClient>;

// The three questions an admin needs answered about whether the money and
// the sessions still agree with each other. Read on the admin dashboard and
// shown on Settings → System Health, beside the Meet sync panel.
//
// All three report and none repair. A silent auto-fix on a money record is
// how a discrepancy becomes permanent -- the mismatch itself is the finding,
// and it wants a person, not a sweep.
//
// Every read is isolated and failure-tolerant: these tables are new, and a
// database that has not re-run schema.sql must show "not available" here
// rather than blanking the admin dashboard, which runs ~40 queries in one
// Promise.all where a single unknown-relation error takes the whole page.

export type BalanceMismatch = {
  entitlementId: string;
  patientId: string;
  problem: string;
  cachedAvailable: number;
  ledgerAvailable: number;
  legacyAvailable: number | null;
};

export type UnmatchedPayment = {
  id: string;
  razorpayPaymentId: string | null;
  amountPaise: number;
  capturedAt: string | null;
};

export type { DuplicatePayment };

export type SessionWithoutBacking = {
  id: string;
  sessionCode: string | null;
  patientId: string;
  slotTime: string | null;
};

export type AccountingHealth = {
  /** False when the ledger tables aren't present yet -- the panel says so rather than claiming all-clear. */
  available: boolean;
  balanceMismatches: BalanceMismatch[];
  unmatchedPayments: UnmatchedPayment[];
  /** Captured payments the gateway reported that nothing recorded: a second
   *  payment on an order already paid (duplicatePayments.ts). Money to refund. */
  duplicatePayments: DuplicatePayment[];
  sessionsWithoutBacking: SessionWithoutBacking[];
  /** Bookings priced abroad whose charge does not follow from their own
   *  Indian price and markup, or whose patient's account is Indian
   *  (pricingHealth.ts). Empty on a database without the pricing columns. */
  pricingMismatches: PricingMismatch[];
  /** How many rows were examined, so "0 problems" can be distinguished from "0 rows". */
  entitlementCount: number;
};

export const EMPTY_ACCOUNTING_HEALTH: AccountingHealth = {
  available: false,
  balanceMismatches: [],
  unmatchedPayments: [],
  duplicatePayments: [],
  sessionsWithoutBacking: [],
  pricingMismatches: [],
  entitlementCount: 0,
};

// Bounded, because this renders inside a page load. A hundred mismatches and
// a thousand are the same message to an admin -- "something is wrong, look
// at it" -- and paying for the full scan on every dashboard render is the
// mistake the Meet-sync sweep already documents.
const ROW_LIMIT = 50;

export async function loadAccountingHealth(admin: AdminClient): Promise<AccountingHealth> {
  const [mismatches, unmatched, unbacked, count, pricing, duplicates] = await Promise.all([
    readBalanceMismatches(admin),
    readUnmatchedPayments(admin),
    readSessionsWithoutBacking(admin),
    readEntitlementCount(admin),
    readPricingMismatches(admin),
    readDuplicatePayments(admin),
  ]);

  return {
    available: mismatches !== null && count !== null,
    balanceMismatches: mismatches ?? [],
    unmatchedPayments: unmatched ?? [],
    duplicatePayments: duplicates ?? [],
    sessionsWithoutBacking: unbacked ?? [],
    pricingMismatches: pricing ?? [],
    entitlementCount: count ?? 0,
  };
}

/** Where the cached counts, the ledger, and the legacy counter disagree. */
async function readBalanceMismatches(admin: AdminClient): Promise<BalanceMismatch[] | null> {
  try {
    const { data, error } = await admin.rpc("verify_entitlement_balances");
    if (error) return null;
    return ((data ?? []) as Record<string, unknown>[]).slice(0, ROW_LIMIT).map((r) => ({
      entitlementId: String(r.entitlement_id),
      patientId: String(r.patient_id),
      problem: String(r.problem),
      cachedAvailable: Number(r.cached_available ?? 0),
      ledgerAvailable: Number(r.ledger_available ?? 0),
      legacyAvailable: r.legacy_available === null ? null : Number(r.legacy_available),
    }));
  } catch {
    return null;
  }
}

/**
 * Money that was captured and could not be attributed to anything.
 *
 * This is the case with no owner: the payment succeeded, and nothing in the
 * app knows what it bought. Before the payments table existed such a capture
 * left no trace at all outside Razorpay's own dashboard, so it could only be
 * found by someone going looking. Now it surfaces here.
 */
async function readUnmatchedPayments(admin: AdminClient): Promise<UnmatchedPayment[] | null> {
  try {
    const [captured, settlements] = await Promise.all([
      admin
        .from("payments")
        .select("id, razorpay_payment_id, amount_paise, captured_at")
        .eq("status", "captured")
        .is("target_appointment_id", null)
        .is("target_package_purchase_id", null)
        .is("target_home_visit_purchase_id", null)
        .order("captured_at", { ascending: false })
        .limit(ROW_LIMIT),
      // A pay-later settlement is a fourth thing a payment can be for, and
      // `target_pay_later_payment_id` is the newest column on this table --
      // so it is a **second, isolated** read rather than a fourth `.is()`
      // above. Added to that query, a database without the column answers
      // 42703, this function returns null, and the whole check reads as
      // "unknown" on a clinic where nothing is wrong. Read separately, an
      // unmigrated database simply has no settlements to exclude, which is
      // exactly right: it cannot have taken one.
      // Paged: a fixed 500 meant the 501st settlement read as an unmatched
      // capture.
      readAllRows<{ id: string }>(() =>
        admin
          .from("payments")
          .select("id")
          .eq("status", "captured")
          .not("target_pay_later_payment_id", "is", null)
          .order("id", { ascending: true })
      ),
    ]);
    if (captured.error) return null;
    const settled = new Set(settlements.rows.map((p) => p.id));
    return (captured.data ?? [])
      .filter((p) => !settled.has(p.id))
      .map((p) => ({
        id: p.id,
        razorpayPaymentId: p.razorpay_payment_id,
        amountPaise: p.amount_paise ?? 0,
        capturedAt: p.captured_at,
      }));
  } catch {
    return null;
  }
}

/**
 * Payments the gateway captured that the app never recorded -- the second
 * payment on an order that was already paid (see duplicatePayments.ts for why
 * the order-keyed capture cannot record it). Read from the webhook events,
 * which are kept for ever, over the most recent two hundred captures: a
 * duplicate older than that is long since a refund conversation, and a page
 * load must stay bounded. Null when it could not be read.
 */
async function readDuplicatePayments(admin: AdminClient): Promise<DuplicatePayment[] | null> {
  try {
    const { data: events, error } = await admin
      .from("payment_webhook_events")
      .select("razorpay_payment_id, razorpay_order_id, received_at, amount:payload->payload->payment->entity->>amount")
      .eq("event_type", "payment.captured")
      // Only an event that was applied or deliberately set aside: one still
      // waiting on a retry has no payments row yet for a reason that is not
      // a second payment.
      .not("processed_at", "is", null)
      .is("processing_error", null)
      .not("razorpay_payment_id", "is", null)
      .order("received_at", { ascending: false })
      .limit(200);
    if (error) return null;
    const rows = (events ?? []) as unknown as {
      razorpay_payment_id: string | null;
      razorpay_order_id: string | null;
      received_at: string;
      amount: string | number | null;
    }[];
    const ids = [...new Set(rows.map((r) => r.razorpay_payment_id).filter((id): id is string => !!id))];
    if (ids.length === 0) return [];

    const [recorded, refunds] = await Promise.all([
      readAllRowsByIds<{ razorpay_payment_id: string }>(ids, (chunk) =>
        admin.from("payments").select("razorpay_payment_id").in("razorpay_payment_id", chunk).order("razorpay_payment_id", { ascending: true })
      ),
      readAllRowsByIds<{ razorpay_payment_id: string; amount_paise: number; status: string; razorpay_refund_id: string }>(ids, (chunk) =>
        admin
          .from("razorpay_refunds")
          .select("razorpay_refund_id, razorpay_payment_id, amount_paise, status")
          .in("razorpay_payment_id", chunk)
          .order("razorpay_refund_id", { ascending: true })
      ),
    ]);
    if (recorded.error) return null;
    const recordedIds = new Set(recorded.rows.map((r) => r.razorpay_payment_id));
    // A refund mirror that cannot be read leaves the finding standing: a
    // person looks at the payment rather than being told it is resolved.
    const refundRows = refunds.error ? [] : refunds.rows;
    return findSurplusCaptures(
      rows.map((r) => ({
        paymentId: r.razorpay_payment_id,
        orderId: r.razorpay_order_id,
        amountPaise: r.amount === null || r.amount === undefined || Number.isNaN(Number(r.amount)) ? null : Number(r.amount),
        receivedAt: r.received_at,
      })),
      recordedIds,
      refundRows.map((r) => ({ paymentId: r.razorpay_payment_id, amountPaise: r.amount_paise, status: r.status }))
    ).slice(0, ROW_LIMIT);
  } catch {
    return null;
  }
}

/**
 * Delivered sessions with nothing behind them: not paid for, not covered by
 * a package, and not collected in cash.
 *
 * This is the check that makes "every billable session is traceable" a fact
 * rather than an aspiration. A row here is either a data problem or a
 * session someone delivered outside the platform's payment flow, and an
 * admin needs to know which.
 */
async function readSessionsWithoutBacking(
  admin: AdminClient
): Promise<SessionWithoutBacking[] | null> {
  try {
    // Narrowed in the query to rows with no programme and no cash behind
    // them, and read in full (paged). It used to take the newest 200
    // completed-unpaid rows and filter afterwards, so a clinic with 200
    // legitimate pay-later or programme sessions on top was told it was
    // healthy whatever sat underneath.
    const { rows: data, error, truncated } = await readAllRows<{
      id: string;
      session_code: string | null;
      patient_id: string;
      slot_time: string | null;
      payment_terms: string | null;
      package_purchase_id: string | null;
      home_visit_purchase_id: string | null;
      cash_collected_at: string | null;
    }>(() =>
      admin
        .from("appointments")
        .select("id, session_code, patient_id, slot_time, payment_terms, package_purchase_id, home_visit_purchase_id, cash_collected_at")
        .eq("status", "completed")
        .neq("payment_status", "paid")
        .is("package_purchase_id", null)
        .is("home_visit_purchase_id", null)
        .is("cash_collected_at", null)
        .order("slot_time", { ascending: false })
        .order("id", { ascending: true })
    );
    if (error || truncated) return null;
    return data
      .filter(
        (a) =>
          !a.package_purchase_id &&
          !a.home_visit_purchase_id &&
          !a.cash_collected_at &&
          // A delivered session on pay-later terms is backed -- the debt is
          // recorded and has its own screen and its own System Health check.
          // Filtered here rather than in the query above so a database
          // without the column still lists every other row: this function
          // answers null on a failed select, which would read as "unknown"
          // across the whole check.
          a.payment_terms !== "pay_later"
      )
      .slice(0, ROW_LIMIT)
      .map((a) => ({
        id: a.id,
        sessionCode: a.session_code,
        patientId: a.patient_id,
        slotTime: a.slot_time,
      }));
  } catch {
    return null;
  }
}

async function readEntitlementCount(admin: AdminClient): Promise<number | null> {
  try {
    const { count, error } = await admin
      .from("session_entitlements")
      .select("id", { count: "exact", head: true });
    if (error) return null;
    return count ?? 0;
  } catch {
    return null;
  }
}

/** True when nothing needs a person's attention. Drives the inbox badge. */
export function accountingProblemCount(health: AccountingHealth): number {
  return (
    health.balanceMismatches.length +
    health.unmatchedPayments.length +
    health.duplicatePayments.length +
    health.sessionsWithoutBacking.length +
    health.pricingMismatches.length
  );
}

/**
 * Bookings priced abroad (pricing_country set), checked against their own
 * recorded Indian price and markup, and against the patient's account
 * country. Live and recent bookings only -- the last 180 days of slots -- so
 * the read stays bounded on a page load. Null when it could not be read,
 * including a database without the pricing columns.
 */
async function readPricingMismatches(admin: AdminClient): Promise<PricingMismatch[] | null> {
  try {
    const since = new Date(Date.now() - 180 * 86_400_000).toISOString();
    const { rows, error, truncated } = await readAllRows<PricedBookingRow>(() =>
      admin
        .from("appointments")
        .select(
          "id, patient_id, session_code, slot_time, list_price_paise, home_list_price_paise, pricing_country, pricing_markup_percent"
        )
        .not("pricing_country", "is", null)
        .neq("status", "cancelled")
        .gte("slot_time", since)
        .order("id", { ascending: true })
    );
    if (error || truncated) return null;
    if (rows.length === 0) return [];
    const patientIds = [...new Set(rows.map((r) => r.patient_id))];
    const people = await readAllRowsByIds<{ id: string; phone: string | null }>(patientIds, (chunk) =>
      admin.from("profiles").select("id, phone").in("id", chunk).order("id", { ascending: true })
    );
    if (people.error) return null;
    const accountCountry = new Map(people.rows.map((p) => [p.id, countryFromStoredPhone(p.phone)]));
    return pricingFindings(rows, accountCountry).slice(0, ROW_LIMIT);
  } catch {
    return null;
  }
}
