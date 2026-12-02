import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import {
  computePatientBalance,
  isOpenPayLaterSession,
  upcomingPayLaterSessions,
  type UpcomingPayLaterSession,
  type PayLaterAppointment,
  type PayLaterPaymentRow,
} from "@/lib/patientBalances";
import type { ReceiptSettlement } from "@/lib/receipts";
import { RECEIVED_SETTLEMENT_OR, isReceivedSettlement, type SettlementRow } from "@/lib/payLaterSettlement";
import { readAllRows } from "@/lib/supabase/readAllRows";

type AdminClient = ReturnType<typeof createAdminClient>;

// The fetches and the one RPC behind settling what a trusted patient owes.
//
// The judgements live next door in `payLaterSettlement.ts`, dependency-free,
// and the allocation itself lives in `allocate_pay_later_payment()` in
// `schema.sql` -- this module is the wiring between them and nothing more.

/**
 * What this patient owes right now, worked out server-side.
 *
 * Re-derived here rather than trusted from the request for the same reason
 * `confirm-pay-later` re-derives eligibility: the browser sends an amount, and
 * an amount that can be posted is an amount that can be posted wrong. Reads
 * the same `computePatientBalance` the admin's own screen reads, so the figure
 * the patient is shown and the figure the clinic chases cannot differ.
 *
 * Both reads are **isolated and migration-tolerant**: `payment_terms`,
 * `amount_due_paise` and `pay_later_outcome` are recent columns and
 * `pay_later_payments` is newer still, so on a database missing either the
 * answer is zero owed -- which is exactly right, since a database with no such
 * column has no such debt.
 */
export async function readPatientOwed(
  admin: AdminClient,
  patientId: string
): Promise<{ owedPaise: number; owedCount: number; unallocatedPaise: number } | null> {
  try {
    // Paged: a patient with a long history passed PostgREST's 1,000-row cap
    // and every session past it silently stopped counting as owed.
    const [sessions, payments] = await Promise.all([
      readAllRows<Record<string, unknown>>(() =>
        admin
          .from("appointments")
          .select(
            "id, patient_id, status, slot_time, payment_status, payment_terms, amount_due_paise, pay_later_outcome"
          )
          .eq("patient_id", patientId)
          .eq("status", "completed")
          .order("id", { ascending: true })
      ),
      readAllRows<Record<string, unknown>>(() =>
        admin
          .from("pay_later_payments")
          .select("id, patient_id, status, unallocated_paise")
          .eq("patient_id", patientId)
          .eq("status", "confirmed")
          .order("id", { ascending: true })
      ),
    ]);
    if (sessions.error || sessions.truncated) return null;
    // A missing pay_later_payments table (42P01) is a database with no
    // payments to count. Any other failure is not a pool of zero.
    const paymentsCode = (payments.error as { code?: string } | null)?.code;
    if ((payments.error && paymentsCode !== "42P01") || payments.truncated) return null;
    const balance = computePatientBalance(
      patientId,
      sessions.rows as unknown as PayLaterAppointment[],
      payments.rows as unknown as PayLaterPaymentRow[]
    );
    return {
      owedPaise: balance.owedPaise,
      owedCount: balance.owedCount,
      unallocatedPaise: balance.unallocatedPaise,
    };
  } catch {
    return null;
  }
}

/** Whether one of this patient's payments is already waiting to be checked. */
export async function hasPendingSettlement(
  admin: AdminClient,
  patientId: string
): Promise<boolean | null> {
  try {
    const { count, error } = await admin
      .from("pay_later_payments")
      .select("id", { count: "exact", head: true })
      .eq("patient_id", patientId)
      .eq("status", "pending");
    if (error) return null;
    return (count ?? 0) > 0;
  } catch {
    return null;
  }
}

/**
 * Close whichever delivered sessions this patient's pool now covers.
 *
 * The authority is the database function, which takes a real row lock on the
 * patient before it reads anything -- two admins confirming two payments at
 * once is exactly what races here, and supabase-js cannot express the
 * transaction that settles it.
 *
 * Called at **two** moments: a payment being confirmed, and a session being
 * completed. That is what picks up a remainder left by an earlier payment
 * without anything having to remember it, and it is why the function reads the
 * whole pool rather than one payment -- called twice, the second call finds
 * nothing left to cover and changes nothing.
 *
 * It never throws. Completing a session must not fail because allocation did:
 * the debt, the revenue and the therapist's pay all appear at completion and
 * matter more than which payment is recorded against the session, and the next
 * call picks up whatever this one missed.
 */
export async function allocatePayLaterPayments(
  admin: AdminClient,
  patientId: string
): Promise<{ settledCount: number; settledPaise: number } | null> {
  try {
    const { data, error } = await admin.rpc("allocate_pay_later_payment", {
      p_patient_id: patientId,
    });
    if (error) {
      console.error("Pay-later allocation failed", patientId, error);
      return null;
    }
    const row = data as { settled_count?: number; settled_paise?: number } | null;
    return {
      settledCount: row?.settled_count ?? 0,
      settledPaise: row?.settled_paise ?? 0,
    };
  } catch (e) {
    console.error("Pay-later allocation threw", patientId, e);
    return null;
  }
}

/**
 * Every payment waiting for somebody to check it.
 *
 * Its own isolated read, so a database without the table costs this panel and
 * nothing else on the screen it sits on.
 */
export async function readPendingSettlementRows(
  admin: AdminClient,
  limit = 200
): Promise<SettlementRow[] | null> {
  try {
    const { data, error } = await admin
      .from("pay_later_payments")
      .select("id, patient_id, amount_paise, method, status, note, reference, declared_at, unallocated_paise")
      .eq("status", "pending")
      .order("declared_at", { ascending: true })
      .limit(limit);
    if (error) return null;
    return (data ?? []) as SettlementRow[];
  } catch {
    return null;
  }
}

/**
 * The reconciliation figures behind the System Health check.
 *
 * `sum(confirmed) = sum(settled session amounts) + unallocated`. Returns null
 * rather than zeroes when it cannot be asked, so "nothing is wrong" and "we
 * could not check" stay distinguishable -- the check reads the second as
 * *Not set up* rather than as healthy.
 */
export async function readSettlementReconciliation(
  admin: AdminClient
): Promise<{ confirmedPaise: number; settledPaise: number; unallocatedPaise: number; forgivenPaise: number } | null> {
  try {
    // Both sides are paged.
    //
    // These were two bare `.select()` calls, and both sum money. PostgREST
    // caps a response at 1,000 rows and reports nothing (readAllRows.ts has
    // the detail), so the first clinic to pass a thousand confirmed
    // pay-later payments -- or a thousand sessions settled against them --
    // started comparing two truncated totals. The check this feeds asserts
    // `confirmed = settled + unallocated`, so one side hitting the cap
    // before the other turns a balanced ledger into a reported discrepancy,
    // and both hitting it reports healthy on figures that are simply wrong.
    const [payments, settled] = await Promise.all([
      readAllRows<{ amount_paise: number | null; unallocated_paise: number | null }>(() =>
        admin
          .from("pay_later_payments")
          .select("amount_paise, unallocated_paise")
          .eq("status", "confirmed")
          // An online row abandoned at the sheet is `confirmed` with no
          // money behind it; counting it made the ledger read unbalanced.
          .or(RECEIVED_SETTLEMENT_OR)
      ),
      readAllRows<{ amount_paid_paise: number | null; pay_later_forgiven_paise?: number | null }>(() =>
        admin
          .from("appointments")
          .select("amount_paid_paise, pay_later_forgiven_paise")
          .not("pay_later_payment_id", "is", null)
      ).then(async (withForgiven) => {
        // An older database has no forgiven column: read without it, and
        // nothing was forgiven there.
        if (!withForgiven.error) return withForgiven;
        return readAllRows<{ amount_paid_paise: number | null; pay_later_forgiven_paise?: number | null }>(() =>
          admin.from("appointments").select("amount_paid_paise").not("pay_later_payment_id", "is", null)
        );
      }),
    ]);
    if (payments.error || settled.error) return null;
    // A walk that stopped at its bound has a partial total, and this
    // function's whole contract is that "nothing is wrong" and "we could
    // not check" stay apart. A truncated read is the second, so it answers
    // null and System Health reads *Not set up* rather than publishing a
    // reconciliation gap the clinic does not have.
    if (payments.truncated || settled.truncated) return null;
    let confirmedPaise = 0;
    let unallocatedPaise = 0;
    for (const p of payments.rows) {
      confirmedPaise += Math.max(0, p.amount_paise ?? 0);
      unallocatedPaise += Math.max(0, p.unallocated_paise ?? 0);
    }
    let settledPaise = 0;
    let forgivenPaise = 0;
    for (const a of settled.rows) {
      settledPaise += Math.max(0, a.amount_paid_paise ?? 0);
      forgivenPaise += Math.max(0, a.pay_later_forgiven_paise ?? 0);
    }
    return { confirmedPaise, settledPaise, unallocatedPaise, forgivenPaise };
  } catch {
    return null;
  }
}

/**
 * Confirmed payments still holding money that has not covered a session.
 *
 * The admin's own balance screen has to net these off exactly as the
 * patient's widget does, or the two disagree about what is owed -- an admin
 * chases ₹4,800 while the patient's screen reads ₹3,600, and the patient is
 * right. Its own isolated read, and `[]` on a failure, which reads as "no
 * money held" -- the figure the screen showed before the pool existed.
 */
export async function readUnallocatedSettlements(
  admin: AdminClient,
  limit = 500
): Promise<PayLaterPoolRow[]> {
  try {
    const { data, error } = await admin
      .from("pay_later_payments")
      .select("id, patient_id, status, unallocated_paise")
      .eq("status", "confirmed")
      .gt("unallocated_paise", 0)
      .limit(limit);
    if (error) return [];
    return (data ?? []) as PayLaterPoolRow[];
  } catch {
    return [];
  }
}

/** Money received and not yet applied to a session, as the balance maths
 *  needs it. */
export type PayLaterPoolRow = {
  id: string;
  patient_id: string;
  status: string;
  unallocated_paise: number | null;
};

/** A refund the clinic owes a trusted patient and has not handed over yet. */
export type PayLaterRefundRow = {
  id: string;
  patient_id: string;
  session_code: string | null;
  slot_time: string | null;
  refund_amount_paise: number | null;
  refund_reason: string | null;
  refunded_at: string | null;
};

/**
 * Refunds on sessions a trusted patient had already settled, waiting for
 * somebody to hand the money over.
 *
 * These carry no gateway payment on the appointment -- the money arrived as
 * one settlement covering several sessions -- so nothing reverses itself and
 * a person has to move it. Its own isolated read for the usual reason, and it
 * answers `[]` rather than null on a failure: an absent queue costs a panel,
 * where a null would have to be told apart from "none waiting" by every
 * caller for no gain. The reconciliation is where an unaskable question is
 * kept distinct from an answer of zero.
 */
export async function readPayLaterManualRefunds(
  admin: AdminClient,
  limit = 200
): Promise<PayLaterRefundRow[]> {
  try {
    const { data, error } = await admin
      .from("appointments")
      .select(
        "id, patient_id, session_code, slot_time, refund_amount_paise, refund_reason, refunded_at"
      )
      .eq("payment_terms", "pay_later")
      .eq("refund_status", "manual_pending")
      .order("refunded_at", { ascending: true })
      .limit(limit);
    if (error) return [];
    return (data ?? []) as PayLaterRefundRow[];
  } catch {
    return [];
  }
}

/** A session the clinic has decided to stop chasing. */
export type PayLaterWrittenOffRow = {
  id: string;
  patient_id: string;
  session_code: string | null;
  slot_time: string | null;
  amount_due_paise: number | null;
};

/**
 * Sessions already written off.
 *
 * Listed because the decision is reversible and a reversal has to be
 * reachable: `isOpenPayLaterSession` drops these rows from every balance, so
 * without their own list a write-off made by mistake would be undoable only
 * in the database -- which would make the undo a claim rather than a control.
 * Newest first, unlike the two queues beside it: this is a record of what was
 * decided rather than work waiting, and the one somebody comes back to is the
 * one they just made.
 */
export async function readPayLaterWriteOffs(
  admin: AdminClient,
  limit = 100
): Promise<PayLaterWrittenOffRow[]> {
  try {
    const { data, error } = await admin
      .from("appointments")
      .select("id, patient_id, session_code, slot_time, amount_due_paise")
      .eq("pay_later_outcome", "written_off")
      .order("slot_time", { ascending: false })
      .limit(limit);
    if (error) return [];
    return (data ?? []) as PayLaterWrittenOffRow[];
  } catch {
    return [];
  }
}

/**
 * Written-off sessions against the bad debt recorded for them.
 *
 * The check the revert inside `/api/admin/write-off-pay-later-session` is
 * meant to make impossible -- which is exactly why it is worth having. A
 * session written off with no cost row behind it overstates profit by exactly
 * the amount forgiven and says so on no screen; the one way it can happen is
 * a database whose fallback insert dropped the link.
 *
 * Null when it cannot be asked, never zero. On a database without
 * `source_appointment_id` there is nothing to compare against, and reading
 * that as "the books agree" is the mistake this codebase corrects most often.
 */
export async function readWriteOffReconciliation(
  admin: AdminClient
): Promise<{ writtenOffPaise: number; badDebtPaise: number; sessions: number } | null> {
  try {
    const [sessions, costs] = await Promise.all([
      admin
        .from("appointments")
        .select("amount_due_paise")
        .eq("pay_later_outcome", "written_off"),
      admin
        .from("business_expenses")
        .select("amount_paise")
        .not("source_appointment_id", "is", null),
    ]);
    if (sessions.error || costs.error) return null;
    let writtenOffPaise = 0;
    for (const a of sessions.data ?? []) writtenOffPaise += Math.max(0, a.amount_due_paise ?? 0);
    let badDebtPaise = 0;
    for (const c of costs.data ?? []) badDebtPaise += Math.max(0, c.amount_paise ?? 0);
    return { writtenOffPaise, badDebtPaise, sessions: (sessions.data ?? []).length };
  } catch {
    return null;
  }
}

/**
 * Everything the patient's own screens need about what they owe.
 *
 * One call, its own reads, and it **never throws**: absent, the widget is
 * simply not there. The two states it keeps distinct are the whole point --
 * a payment the clinic is checking and a payment the clinic turned down read
 * identically as "still owed" unless the screen says which.
 */
export async function loadPatientPayLater(
  admin: AdminClient,
  patientId: string
): Promise<{
  owedPaise: number;
  owedCount: number;
  unallocatedPaise: number;
  sessions: PayLaterOwedSession[];
  pendingDeclaration: { id: string; amount_paise: number; method: string; declared_at: string | null } | null;
  lastRejection: { amount_paise: number; rejection_reason: string | null; confirmed_at: string | null } | null;
  settlements: ReceiptSettlement[];
  /** appointment id -> the confirmed payment that closed it, so a receipt
   *  lists the session inside its payment rather than a second time. */
  settledBy: Record<string, string>;
  /** Booked on terms and not yet delivered. Shown, never owed. */
  upcoming: UpcomingPayLaterSession[];
} | null> {
  try {
    const [sessionsRes, paymentsRes, approvalRes] = await Promise.all([
      admin
        .from("appointments")
        .select(
          "id, patient_id, concern, status, slot_time, timezone, payment_status, payment_terms, amount_due_paise, pay_later_outcome, pay_later_payment_id"
        )
        .eq("patient_id", patientId)
        .eq("payment_terms", "pay_later")
        .order("slot_time", { ascending: true }),
      admin
        .from("pay_later_payments")
        .select(
          "id, patient_id, amount_paise, method, status, reference, unallocated_paise, declared_at, confirmed_at, rejection_reason, razorpay_payment_id"
        )
        .eq("patient_id", patientId)
        .order("declared_at", { ascending: false }),
      // Isolated: `pay_later_approval` is newer than `payment_terms`, and a
      // database without it costs only the "waiting for approval" wording.
      admin
        .from("appointments")
        .select("id, pay_later_approval")
        .eq("patient_id", patientId)
        .eq("payment_terms", "pay_later")
        .in("status", ["requested", "confirmed"]),
    ]);
    if (sessionsRes.error) return null;
    const approvalById = new Map(
      (approvalRes.error ? [] : approvalRes.data ?? []).map((r) => [
        r.id as string,
        (r.pay_later_approval as string | null) ?? null,
      ])
    );

    const rows = (sessionsRes.data ?? []) as (PayLaterAppointment & PayLaterOwedSession)[];
    const payments = (paymentsRes.data ?? []) as {
      id: string;
      patient_id: string;
      amount_paise: number;
      method: string;
      status: string;
      reference: string | null;
      unallocated_paise: number | null;
      declared_at: string | null;
      confirmed_at: string | null;
      rejection_reason: string | null;
      razorpay_payment_id: string | null;
    }[];

    const balance = computePatientBalance(patientId, rows, payments as PayLaterPaymentRow[]);
    const pending = payments.find((p) => p.status === "pending") ?? null;
    const rejected = payments.find((p) => p.status === "rejected") ?? null;

    return {
      owedPaise: balance.owedPaise,
      owedCount: balance.owedCount,
      unallocatedPaise: balance.unallocatedPaise,
      sessions: rows.filter((a) => isOpenPayLaterSession(a)),
      upcoming: upcomingPayLaterSessions(
        rows.map((a) => ({ ...a, pay_later_approval: approvalById.get(a.id) ?? null }))
      ),
      pendingDeclaration: pending
        ? {
            id: pending.id,
            amount_paise: pending.amount_paise,
            method: pending.method,
            declared_at: pending.declared_at,
          }
        : null,
      // The most recent one only, and only while nothing is waiting: a
      // rejection the patient has already answered by declaring again is
      // history, not something asking for them.
      lastRejection:
        rejected && !pending
          ? {
              amount_paise: rejected.amount_paise,
              rejection_reason: rejected.rejection_reason,
              confirmed_at: rejected.confirmed_at,
            }
          : null,
      // Received money only: a Pay-now sheet closed without paying leaves a
      // `confirmed` online row with no gateway payment, and it printed as a
      // "Payment received" receipt the patient never paid.
      settlements: payments
        .filter(isReceivedSettlement)
        .map((p) => ({
          id: p.id,
          amount_paise: p.amount_paise,
          method: p.method,
          reference: p.reference,
          confirmed_at: p.confirmed_at,
          declared_at: p.declared_at,
        })),
      settledBy: Object.fromEntries(
        rows
          .map((a) => [a.id, (a as { pay_later_payment_id?: string | null }).pay_later_payment_id ?? null] as const)
          .filter((e): e is readonly [string, string] => !!e[1])
      ),
    };
  } catch {
    return null;
  }
}

export type PayLaterOwedSession = {
  id: string;
  concern: string | null;
  slot_time: string | null;
  timezone: string | null;
  amount_due_paise: number | null;
};

/** A confirmed pay-later payment as the admin's receipts log and Money in
 *  need it: whose it is, and the receipt fields. */
export type AdminSettlementRow = ReceiptSettlement & { patient_id: string };

/**
 * Every confirmed pay-later payment, and which session each one closed.
 *
 * The admin's "Money in - from patients" and receipts log were built from
 * sessions marked paid, so a payment confirmed before its session was
 * delivered -- money in the clinic's hands, applied to nothing yet -- showed
 * nowhere: Money in stayed at zero and there was no receipt. The money
 * arrived the day it was confirmed, so that is when it is counted, and a
 * session it later closes is listed inside that payment rather than counted
 * a second time.
 *
 * Its own isolated read, walked to the end (these figures are sums). Null
 * when it could not be read or was cut short, which the screen states
 * rather than showing zero.
 */
export async function readSettlementsForMoneyIn(
  admin: AdminClient
): Promise<{ settlements: AdminSettlementRow[]; settledBy: Record<string, string> } | null> {
  try {
    const [payments, settled] = await Promise.all([
      readAllRows<{
        id: string;
        patient_id: string;
        amount_paise: number;
        method: string;
        reference: string | null;
        confirmed_at: string | null;
        declared_at: string | null;
      }>(() =>
        admin
          .from("pay_later_payments")
          .select("id, patient_id, amount_paise, method, reference, confirmed_at, declared_at")
          .eq("status", "confirmed")
          // Not an online row abandoned at the sheet -- no money arrived.
          .or(RECEIVED_SETTLEMENT_OR)
          .order("id", { ascending: true })
      ),
      readAllRows<{ id: string; pay_later_payment_id: string | null }>(() =>
        admin
          .from("appointments")
          .select("id, pay_later_payment_id")
          .not("pay_later_payment_id", "is", null)
          .order("id", { ascending: true })
      ),
    ]);
    if (payments.error || settled.error || payments.truncated || settled.truncated) return null;
    return {
      settlements: payments.rows,
      settledBy: Object.fromEntries(
        settled.rows.filter((a) => !!a.pay_later_payment_id).map((a) => [a.id, a.pay_later_payment_id as string])
      ),
    };
  } catch {
    return null;
  }
}
