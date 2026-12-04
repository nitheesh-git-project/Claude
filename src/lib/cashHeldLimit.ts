// How much cash a therapist may hold before the clinic chases it (QA Booking M6).
//
// A cash home visit leaves the therapist holding the clinic's money until it
// is remitted (therapistCashLedger.ts). The Cash Ledger already showed what
// each therapist holds and how old it is; nothing said how much was too much,
// and the therapist's own dashboard did not show it at all. This is the
// threshold and the words around it. The limit is the clinic's to set
// (site_settings.therapist_cash_limit_paise, in paise; empty means no limit),
// and the figures it is compared with are integer paise throughout.
//
// Dependency-free so the rule can be tested without a database.

import { formatRupees } from "@/lib/formatMoney";

export type CashLimitState = "no_limit" | "ok" | "near" | "over";

/** A usable limit in paise, or null for "no limit". Zero, negatives and
 *  non-integers are not a limit; an unreadable value is no limit rather than
 *  a limit of nothing. */
export function normaliseCashLimitPaise(raw: unknown): number | null {
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 1 ? raw : null;
}

/** Share of the limit at which a therapist is warned before reaching it. */
export const CASH_NEAR_LIMIT_SHARE = 0.8;

export function cashLimitState(heldPaise: number, limitPaise: number | null): CashLimitState {
  if (limitPaise === null) return "no_limit";
  const held = Math.max(0, heldPaise);
  if (held >= limitPaise) return "over";
  if (held >= limitPaise * CASH_NEAR_LIMIT_SHARE) return "near";
  return "ok";
}

function inr(paise: number): string {
  return `₹${formatRupees(paise)}`;
}

/** The therapist's own prompt, or null when there is nothing to say. */
export function therapistRemittancePrompt(heldPaise: number, limitPaise: number | null): string | null {
  const state = cashLimitState(heldPaise, limitPaise);
  if (state === "over" && limitPaise !== null) {
    return `You're holding ${inr(heldPaise)} of the clinic's cash, over the ${inr(limitPaise)} limit. Hand it over as soon as you can - the clinic marks it received once it has it.`;
  }
  if (state === "near" && limitPaise !== null) {
    return `You're holding ${inr(heldPaise)} of the clinic's cash, close to the ${inr(limitPaise)} limit. Plan to hand it over soon.`;
  }
  return null;
}

/** The admin Cash Ledger's flag beside a therapist's holding. */
export function adminCashLimitFlag(heldPaise: number, limitPaise: number | null): { label: string; tone: "warn" | "bad" } | null {
  const state = cashLimitState(heldPaise, limitPaise);
  if (state === "over") return { label: "Over the cash limit", tone: "bad" };
  if (state === "near") return { label: "Near the cash limit", tone: "warn" };
  return null;
}

/** The sentence the Settings row saves under. */
export function cashLimitSettingMessage(limitPaise: number | null): string {
  return limitPaise === null
    ? "Therapists have no limit on the cash they may hold."
    : `A therapist holding ${inr(limitPaise)} or more of the clinic's cash is now flagged for remittance.`;
}
