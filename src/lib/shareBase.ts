// What a therapist's percentage is taken of.
//
// A session priced for another country is charged the rupee equal of a local
// price: the Indian list price raised by that country's markup, converted and
// rounded up (countryPricing.ts). The share used to be a percentage of the
// whole charge, so a Rs 499 session sold in the US for Rs 1,059 paid the
// therapist 60% of Rs 1,059. The owner's decision: the share is worked out on
// the rupee list price, and the markup -- which covers exchange and gateway
// costs -- stays with the clinic.
//
// The amount paid is scaled by home / list, so a discount (taken off the
// raised figure) comes off the base in the same proportion. A rupee booking,
// or any row priced before `home_list_price_paise` existed, has no ratio and
// its base is the amount paid -- exactly what it was before.
//
// Who pays for a discount (owner's decision, Dec 2026). A **marketing**
// discount -- the first-session offer, a promo code, an invite's welcome or
// reward -- is the clinic buying a patient, so it comes out of the clinic's
// share alone: the therapist's percentage is taken as if the discount had
// not been given. A free first session therefore still pays the therapist
// their share of the list price, where it used to pay them nothing for a
// full session. **Goodwill** is different and stays shared in proportion
// (money.md, "Goodwill is borne by the therapist in proportion"), so it is
// not on the list below.
//
// Dependency-free: read by the Money split (adminMetrics.moneyLineFor) and
// the payout maths (therapistPayouts.sessionTherapistCutPaise) alike, so the
// two can never disagree about a session.

export type ShareBaseFacts = {
  list_price_paise?: number | null;
  home_list_price_paise?: number | null;
  /** The discount recorded on the session, and what gave it. Optional: a
   *  row loaded without them pays on what was paid, as every row did before. */
  discount_paise?: number | null;
  discount_source?: string | null;
};

/** Discounts the clinic funds alone (see above). Goodwill is not one. */
export const CLINIC_FUNDED_DISCOUNT_SOURCES: ReadonlySet<string> = new Set([
  "first_session",
  "promo_code",
  "invite_welcome",
  "invite_reward",
]);

/**
 * The part of a recorded discount the therapist's share is taken as if it
 * had been paid: the whole discount for a marketing discount, nothing for
 * goodwill or an unknown source. Capped so the base never passes the list
 * price.
 */
export function clinicFundedDiscountPaise(feePaise: number, a: ShareBaseFacts): number {
  const off = a.discount_paise ?? 0;
  if (!(off > 0) || !a.discount_source || !CLINIC_FUNDED_DISCOUNT_SOURCES.has(a.discount_source)) return 0;
  const fee = Math.max(0, feePaise);
  const list = a.list_price_paise ?? null;
  return list !== null && list > 0 ? Math.max(0, Math.min(off, list - fee)) : off;
}

/** The rupee list price's part of `feePaise` -- the country markup taken out. */
function homePart(feePaise: number, a: ShareBaseFacts): number {
  const fee = Math.max(0, feePaise);
  const list = a.list_price_paise ?? null;
  const home = a.home_list_price_paise ?? null;
  if (list === null || home === null || list <= 0 || home < 0 || home >= list) return fee;
  return Math.round((fee * home) / list);
}

/** The amount the therapist's percentage applies to. */
export function shareBasePaise(feePaise: number, a: ShareBaseFacts): number {
  return homePart(Math.max(0, feePaise) + clinicFundedDiscountPaise(feePaise, a), a);
}

/** The markup a session carried: what the clinic keeps above the base. Of
 *  what was paid only -- a discount the clinic funds is not markup. */
export function markupPaise(feePaise: number, a: ShareBaseFacts): number {
  return Math.max(0, Math.max(0, feePaise) - homePart(feePaise, a));
}
