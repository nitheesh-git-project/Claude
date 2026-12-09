// What a session's price is made of, in one short line, for the screens that
// show a single session's money: the admin's Session Details and the
// patient's own receipts.
//
// Why it exists: a session bought with the first-session offer showed only
// the figure collected -- Rs 449.10, or Rs 0 for a free first session -- with
// nothing saying an offer had been applied. An admin reading "Rs 0 - Paid"
// beside a Rs 499 service, or a patient told "Payment Confirmed" for a
// session they paid nothing for, could only conclude the numbers were wrong.
// The figures were right; the screen did not say why.
//
// Dependency-free, so the wording is unit-tested rather than discovered.

import { formatRupees } from "@/lib/formatMoney";
import { DISCOUNT_SOURCE_LABELS, type DiscountSource } from "@/lib/discounts";

export type PriceBreakdownRow = {
  payment_status?: string | null;
  amount_paid_paise?: number | null;
  list_price_paise?: number | null;
  discount_paise?: number | null;
  discount_source?: string | null;
};

export type PriceBreakdown = {
  /** Paid in full by a discount: nothing was collected and nothing is owed. */
  free: boolean;
  /** "List ₹499 · First session offer −₹49.90", or null when there was no
   *  discount to explain. */
  line: string | null;
  /** The discount's name alone ("First session offer"), or null. */
  sourceLabel: string | null;
};

function labelFor(source: string | null | undefined): string {
  if (source && source in DISCOUNT_SOURCE_LABELS) {
    return DISCOUNT_SOURCE_LABELS[source as DiscountSource];
  }
  return "Discount";
}

export function describePriceBreakdown(a: PriceBreakdownRow): PriceBreakdown {
  const off = a.discount_paise ?? 0;
  const list = a.list_price_paise ?? 0;
  if (!(off > 0) || !(list > 0)) return { free: false, line: null, sourceLabel: null };
  const sourceLabel = labelFor(a.discount_source);
  const free = a.payment_status === "paid" && (a.amount_paid_paise ?? null) === 0;
  return {
    free,
    line: `List ₹${formatRupees(list)} · ${sourceLabel} −₹${formatRupees(Math.min(off, list))}`,
    sourceLabel,
  };
}
