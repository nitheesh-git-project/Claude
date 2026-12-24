import type { PatientReceipt } from "./receipts";
import { formatInr } from "./formatMoney";

export type ReceiptRowTone = "good" | "warn" | "bad" | "neutral";

/** What one line of the patient's receipts says: how it ended, what it cost,
 *  and anything that came back. */
export type ReceiptRow = {
  status: string;
  tone: ReceiptRowTone;
  /** Null when there is no figure to give (a session the programme covers). */
  amount: string | null;
  /** The refund, when the status is not already saying it. */
  refund: { label: string; tone: ReceiptRowTone } | null;
};

/**
 * One receipt in plain words. A patient asks "did my money go through, and
 * did any come back?", so a payment that worked is **Paid** whether or not the
 * session has happened yet, and a refund is on the row whatever the stage --
 * said once: a cancelled session's own status is the refund, and a part refund
 * on a session that went ahead sits beside **Paid**.
 */
export function receiptRow(r: PatientReceipt): ReceiptRow {
  if (r.kind === "payment_failed") {
    return {
      status: "Didn't go through",
      tone: "bad",
      amount: r.amountPaise === null ? null : formatInr(r.amountPaise),
      refund: null,
    };
  }
  if (r.kind === "settlement") {
    return { status: "Paid", tone: "good", amount: formatInr(r.amountPaise), refund: null };
  }

  const free = !r.isPackageCovered && r.amountPaise === 0 && r.discountPaise > 0;
  const amount = r.isPackageCovered ? null : free ? "Free" : formatInr(r.amountPaise);
  const cancelled = r.stage === "cancelled" || r.stage === "refunded" || r.stage === "refund_failed";

  if (cancelled) {
    // "Cancelled" alone hides where the money is, so the refund leads.
    if (r.refund) return { status: r.refund.label, tone: r.refund.tone, amount, refund: null };
    return { status: "Cancelled", tone: "neutral", amount, refund: null };
  }
  return {
    status: r.isPackageCovered ? "Covered by your programme" : free ? "Nothing to pay" : "Paid",
    tone: "good",
    amount,
    refund: r.refund ? { label: r.refund.label, tone: r.refund.tone } : null,
  };
}
