import { formatRupees } from "@/lib/formatMoney";
// Acquisition discounting: what a patient is charged when the clinic is
// buying a first appointment, and what an admin can take off one booking by
// hand.
//
// Dependency-free and unit-tested, per the business-maths rule -- this
// decides what somebody is charged, and it should be reasonable about
// without a checkout rendered around it.
//
// Two rules shape everything here, and neither is negotiable:
//
// 1. **A discount is a rule an admin configured, never a number a browser
//    sent.** The same reason a therapist picks a package and not a price:
//    an amount that can be posted is an amount that can be posted wrong.
//    Every caller resolves the discount server-side from settings plus the
//    patient's own history.
//
// 2. **Travel is never discounted.** A home visit's travel fee is a
//    pass-through reimbursement paid to the therapist in full
//    (see homeVisitPricing.ts). Taking a discount out of it means the
//    therapist funds their own transport to subsidise the clinic's
//    marketing. Discounts apply to the service line only, and every caller
//    adds travel back afterwards.

/** Where a discount came from. Recorded on what was bought, so the books
 *  can tell "we sold cheap" from "we discounted", which is the question
 *  that decides whether an offer continues. */
export const DISCOUNT_SOURCES = [
  "first_session",
  "goodwill",
  "promo_code",
  "invite_reward",
  "invite_welcome",
] as const;
export type DiscountSource = (typeof DISCOUNT_SOURCES)[number];

/**
 * Which discount wins an exact tie, lowest number first.
 *
 * The rule is "the largest discount applies, and a tie goes to the most
 * deliberate decision". The second half used to be carried by the *order the
 * caller passed its candidates in* -- so a caller that listed them
 * differently, or a new caller that had not read the comment, silently
 * changed which rule a patient's money came off, and nothing failed. That is
 * the kind of ordering that holds right up until somebody adds a discount.
 *
 * Declared here instead, and applied inside `resolveDiscount`, so the
 * precedence is a property of the rules rather than of the call site:
 *
 *   1. goodwill        an admin looked at this patient and typed a figure
 *   2. promo_code      the patient typed a code somebody set up
 *   3. invite_reward   earned by sending a friend who then paid
 *   4. invite_welcome  earned by being sent
 *   5. first_session   a standing campaign that runs itself
 *
 * Reward above welcome because the reward was earned by doing something, and
 * both above the standing offer for the same reason the whole list is
 * ordered: the more deliberate the decision behind a discount, the less
 * comfortable it is to override.
 */
export const DISCOUNT_PRECEDENCE: Record<DiscountSource, number> = {
  goodwill: 1,
  promo_code: 2,
  invite_reward: 3,
  invite_welcome: 4,
  first_session: 5,
};

export const DISCOUNT_SOURCE_LABELS: Record<DiscountSource, string> = {
  first_session: "First session offer",
  goodwill: "Goodwill adjustment",
  promo_code: "Promo code",
  // The two halves of an invite are recorded separately, deliberately. They
  // cost the same money and answer different questions: "what did thanking
  // the inviter cost" is the number that decides whether the reward is the
  // right size, and "what did welcoming their friend cost" sits beside the
  // first-session offer as a second way of buying the same first booking.
  // One combined figure could answer neither.
  invite_reward: "Invite reward",
  invite_welcome: "Invite welcome",
};

export type FirstSessionOfferType = "fixed" | "percent";

export type FirstSessionOffer = {
  enabled: boolean;
  /** `fixed` sets the price outright ("first session ₹499"), which is what
   *  a clinic actually advertises. `percent` adapts across categories that
   *  are priced differently. */
  type: FirstSessionOfferType;
  /** Paise when `fixed`, whole percent 1-100 when `percent`. */
  value: number;
};

/**
 * The least a **gateway order** may be for.
 *
 * Razorpay refuses a zero-amount order, so nothing below this may be sent to
 * it. That is the whole of what this constant means now, and it used to mean
 * more: every configured discount was floored here, so a 100%-off campaign
 * charged one rupee.
 *
 * That floor was the quote-versus-charge bug in miniature. A clinic that
 * advertises a free first session and takes ₹1 has told the patient one
 * figure and charged another, which is the one thing a payment screen must
 * never do. So a discount that reaches the price now resolves to **zero**,
 * and checkout answers a zero by not going to a gateway at all -- see
 * `/api/appointments/confirm-free`. `isGatewayPayable` is the test callers
 * use to choose between the two paths.
 */
/** The longest reason an admin may give for a goodwill adjustment. The route
 *  enforced only a minimum, so a 20,000-character reason was stored in the
 *  audit trail. The form and the route read this one number. */
export const GOODWILL_REASON_MAX_LENGTH = 500;

export const MINIMUM_CHARGE_PAISE = 100;

/** Whether an amount can be sent to Razorpay, as opposed to being free. */
export function isGatewayPayable(payablePaise: number): boolean {
  return payablePaise >= MINIMUM_CHARGE_PAISE;
}

/** What a discount worked out to, and what it leaves to pay. */
export type DiscountOutcome = {
  listPricePaise: number;
  discountPaise: number;
  payablePaise: number;
  source: DiscountSource | null;
};

/**
 * The first-session offer, applied to one service line.
 *
 * Returns a zero discount rather than throwing on nonsense input: this sits
 * in front of a payment, and a misconfigured setting must cost the offer,
 * never the booking.
 */
export function applyFirstSessionOffer(
  listPricePaise: number,
  offer: FirstSessionOffer
): DiscountOutcome {
  const none: DiscountOutcome = {
    listPricePaise,
    discountPaise: 0,
    payablePaise: listPricePaise,
    source: null,
  };
  if (!offer.enabled) return none;
  if (!Number.isFinite(listPricePaise) || listPricePaise <= 0) return none;
  if (!Number.isFinite(offer.value) || offer.value <= 0) return none;

  let payable: number;
  if (offer.type === "percent") {
    const percent = Math.min(100, offer.value);
    // Rounded so the patient is never charged a fraction of a paise, and
    // rounded DOWN so the rounding favours the patient rather than the
    // clinic -- an offer that quietly charges a rupee more than advertised
    // is worse than one that charges a rupee less.
    payable = Math.floor(listPricePaise * (1 - percent / 100));
  } else {
    payable = Math.floor(offer.value);
  }

  // An offer priced above the list price is a misconfiguration, not a
  // surcharge. It costs the offer rather than raising the bill.
  if (payable >= listPricePaise) return none;

  // Floored at zero, not at the gateway minimum. "First session free" is a
  // real offer a clinic runs, and charging ₹1 for it would quote one figure
  // and take another.
  payable = Math.max(0, payable);

  return {
    listPricePaise,
    discountPaise: listPricePaise - payable,
    payablePaise: payable,
    source: "first_session",
  };
}

/**
 * A flat amount off, from a rule an admin configured.
 *
 * Shared by the promo code's `amount_off` kind and by both halves of an
 * invite, because those three are the same act: a figure the clinic set in
 * advance, taken off one service line.
 *
 * **Floored at zero, not refused**, which is the opposite of
 * `applyGoodwillDiscount` below and deliberately so. This amount came out of
 * a settings row or a campaign somebody set up weeks ago, so a value larger
 * than the price is a configuration that has drifted past a cheap category
 * rather than a typo made with the price on screen -- and the right answer
 * to that is to give the session away, not to fail the patient's checkout
 * and not to charge them a token rupee they were never quoted.
 */
export function applyConfiguredAmountOff(
  listPricePaise: number,
  amountOffPaise: number,
  source: DiscountSource
): DiscountOutcome {
  const none: DiscountOutcome = {
    listPricePaise,
    discountPaise: 0,
    payablePaise: listPricePaise,
    source: null,
  };
  if (!Number.isFinite(listPricePaise) || listPricePaise <= 0) return none;
  if (!Number.isFinite(amountOffPaise) || amountOffPaise <= 0) return none;

  const payable = Math.max(0, listPricePaise - Math.floor(amountOffPaise));
  if (payable >= listPricePaise) return none;

  return {
    listPricePaise,
    discountPaise: listPricePaise - payable,
    payablePaise: payable,
    source,
  };
}

/**
 * A second goodwill on a booking that is paid for at checkout.
 *
 * Goodwill replaces whatever discount the booking holds, so a second one
 * smaller than the first quietly took money back from the patient who had
 * already been promised the larger figure -- and two admins acting together
 * could leave the lower one standing. On pay-later terms this was already
 * refused (decideGoodwillOnPayLater); a prepaid booking now follows the same
 * rule: a second goodwill has to take off MORE than the goodwill already
 * there, and an equal one changes nothing. A booking whose discount came from
 * something else (an offer, a code) is not touched: checkout takes the best of
 * them at order time, so a goodwill below it does no harm.
 */
export function decideGoodwillOnPrepaid(args: {
  currentSource: string | null;
  currentDiscountPaise: number | null;
  newDiscountPaise: number;
}): { ok: true } | { ok: false; currentDiscountPaise: number } {
  const current = args.currentDiscountPaise;
  if (args.currentSource === "goodwill" && current !== null && Number.isFinite(current) && args.newDiscountPaise <= current) {
    return { ok: false, currentDiscountPaise: current };
  }
  return { ok: true };
}

/**
 * An admin's own adjustment on one booking.
 *
 * Deliberately separate from the offer above rather than another `type` on
 * it: this is a decision about one patient, taken by a person who has to
 * say why, and it is not a campaign that runs itself.
 */
export function applyGoodwillDiscount(
  listPricePaise: number,
  goodwillPaise: number
): DiscountOutcome {
  const none: DiscountOutcome = {
    listPricePaise,
    discountPaise: 0,
    payablePaise: listPricePaise,
    source: null,
  };
  if (!Number.isFinite(goodwillPaise) || goodwillPaise <= 0) return none;
  if (!Number.isFinite(listPricePaise) || listPricePaise <= 0) return none;

  // An amount at or above the session price is **refused**, not floored.
  //
  // This is the one place the two discounts behave differently, and
  // deliberately. The standing offer is a configuration value, so a
  // misconfigured 100%-off is floored to the minimum charge rather than
  // breaking checkout. A goodwill amount is a number a person typed into a
  // box with the session's price on screen beside it - so an amount larger
  // than the price is a typo (2400 for 240), and quietly charging ₹1
  // because of it is far worse than saying no.
  if (Math.floor(goodwillPaise) >= listPricePaise) return none;

  // Still floored at the gateway minimum rather than at zero, unlike every
  // configured rule above. A goodwill adjustment is a person deciding to
  // take something off one bill, not the clinic advertising a free session
  // -- and one that reached zero would be an amount at or above the price,
  // which is refused two lines up as a typo.
  const payable = Math.max(MINIMUM_CHARGE_PAISE, listPricePaise - Math.floor(goodwillPaise));
  if (payable >= listPricePaise) return none;

  return {
    listPricePaise,
    discountPaise: listPricePaise - payable,
    payablePaise: payable,
    source: "goodwill",
  };
}

/**
 * The one discount that applies, when more than one could.
 *
 * **They do not stack.** Two reasons, and the second is the real one. A
 * stack can reach zero, which Razorpay refuses -- but more importantly, a
 * bill nobody can explain is a bill somebody will dispute, and "₹1,200 less
 * 60% less ₹300" is not a sentence a patient should have to parse on a
 * payment screen.
 *
 * Goodwill wins over the standing offer, always. An admin looked at this
 * patient and decided; a campaign did not. If the offer happens to be
 * larger, the patient pays the lower of the two -- the clinic has already
 * agreed to both prices, and charging the higher one because an admin tried
 * to help would be a perverse outcome.
 */
export function resolveDiscount({
  listPricePaise,
  offer,
  offerEligible,
  goodwillPaise,
  candidates = [],
}: {
  listPricePaise: number;
  offer: FirstSessionOffer;
  /** Whether this patient qualifies. Decided by the caller from the
   *  database, never from anything the browser sent. */
  offerEligible: boolean;
  goodwillPaise: number | null;
  /** Already-resolved outcomes from the discounts this module cannot work
   *  out on its own -- a claimed promo code, an invite reward, an invite
   *  welcome. They arrive resolved rather than as raw amounts because each
   *  one has its own eligibility rules (a redemption cap, a code window, a
   *  reward that has already been spent) which belong in their own modules,
   *  and only the arithmetic belongs here. Order matters on a tie: earlier
   *  candidates win, so callers list them most-deliberate first. */
  candidates?: DiscountOutcome[];
}): DiscountOutcome {
  const nothing: DiscountOutcome = {
    listPricePaise,
    discountPaise: 0,
    payablePaise: listPricePaise,
    source: null,
  };
  const goodwill = applyGoodwillDiscount(listPricePaise, goodwillPaise ?? 0);
  const firstSession = offerEligible ? applyFirstSessionOffer(listPricePaise, offer) : nothing;

  const ordered = [goodwill, ...candidates, firstSession].filter((c) => c.source !== null);
  if (ordered.length === 0) return nothing;

  // Largest discount wins; an exact tie goes to the more deliberate rule,
  // read from DISCOUNT_PRECEDENCE rather than from the order the caller
  // happened to pass these in. That ordering was the tie-break until now,
  // which meant a caller listing its candidates differently silently changed
  // which rule a patient's money came off -- with nothing failing to say so.
  let best = ordered[0];
  for (const candidate of ordered.slice(1)) {
    if (candidate.discountPaise > best.discountPaise) {
      best = candidate;
      continue;
    }
    if (candidate.discountPaise === best.discountPaise) {
      const candidateRank = DISCOUNT_PRECEDENCE[candidate.source as DiscountSource];
      const bestRank = DISCOUNT_PRECEDENCE[best.source as DiscountSource];
      if (candidateRank < bestRank) best = candidate;
    }
  }
  return best;
}

/**
 * How a new patient's promo code meets the First session offer, an admin's
 * choice (owner's decision, Dec 2026; `site_settings.first_session_promo_stacking`).
 *
 *   largest  -- the bigger of the two applies on its own. The rule every
 *               other pair of discounts follows (`resolveDiscount`), and the
 *               default.
 *   combine  -- both come off: the offer's discount plus the code's, each
 *               worked out on the list price, capped at the price itself.
 */
export type FirstSessionPromoStacking = "largest" | "combine";

export const FIRST_SESSION_PROMO_STACKING_DEFAULT: FirstSessionPromoStacking = "largest";

export function parseFirstSessionPromoStacking(value: unknown): FirstSessionPromoStacking {
  return value === "combine" ? "combine" : "largest";
}

/**
 * The First session offer and a promo code added together.
 *
 * Only these two ever combine. A goodwill adjustment is an admin's own
 * figure for this booking and an invite half is a promise with its own
 * ledger; both still compete as `resolveDiscount` says. Recorded as
 * `promo_code` -- the code is what made the two combine, and both are
 * clinic-funded marketing, so the therapist's share reads the same either
 * way (shareBase.ts).
 *
 * A remainder too small to send to a gateway is given away rather than
 * charged: a quote of 40 paise would otherwise be refused by Razorpay at the
 * last step, and the patient was told the session was almost free.
 */
export function combineFirstSessionAndPromo(
  listPricePaise: number,
  firstSession: DiscountOutcome,
  promo: DiscountOutcome
): DiscountOutcome {
  const price = Math.max(0, Math.floor(listPricePaise));
  const offerOff = firstSession.source === "first_session" ? Math.max(0, firstSession.discountPaise) : 0;
  const promoOff = promo.source === "promo_code" ? Math.max(0, promo.discountPaise) : 0;
  if (offerOff === 0 || promoOff === 0) {
    return offerOff >= promoOff && offerOff > 0 ? firstSession : promo;
  }
  let payable = Math.max(0, price - offerOff - promoOff);
  if (payable > 0 && !isGatewayPayable(payable)) payable = 0;
  return {
    listPricePaise: price,
    discountPaise: price - payable,
    payablePaise: payable,
    source: "promo_code",
  };
}

/** How a combined discount reads on the payment screen. */
export function describeCombinedDiscount(discountPaise: number): string {
  return `First session offer + promo code - ₹${formatRupees(discountPaise)} off`;
}

/** How the discount reads to the patient on a receipt or a payment screen. */
export function describeDiscount(
  source: DiscountSource | null,
  discountPaise: number
): string | null {
  if (!source || discountPaise <= 0) return null;
  const rupees = `₹${formatRupees(discountPaise)}`;
  return `${DISCOUNT_SOURCE_LABELS[source]} - ${rupees} off`;
}

/**
 * Whether this patient qualifies for the first-session offer.
 *
 * The test is "have they ever **committed** to paying for a session", asked
 * of the database. Nothing about it can be sent from a browser, and it
 * cannot be claimed twice -- a patient is only new once.
 *
 * "Committed" rather than "paid", and that word is load-bearing. It was
 * `payment_status = 'paid'` until pay later existed, and a session on terms
 * sits at `unpaid` for its whole life by design -- so that test read every
 * trusted patient as brand new on **every** booking they ever made, and
 * handed out the standing offer again each time. A confirmed booking on
 * terms is not an abandoned checkout: the price and the discount are frozen
 * on it and can never be taken back, which is exactly the reasoning
 * `claim_promo_code` already counts one by. See
 * `countPriorCommittedSessions` in `src/lib/priorSessionsServer.ts` for the
 * one query all three readers of this question share.
 *
 * Deliberately counts appointments rather than purchases: a programme can
 * only be bought after a session that was itself paid for, so an
 * appointment is the earlier and simpler fact. The booking being decided
 * right now is still unconfirmed at this point and so does not count
 * itself.
 *
 * Fails **closed** -- an unreadable answer means no discount. Charging list
 * price to somebody who was owed an offer is a complaint; discounting for
 * everyone forever because a query failed is a hole in the revenue nobody
 * notices for a month.
 */
export type PriorSessionLookup = { count: number | null; failed: boolean };

export function isFirstSessionEligible(prior: PriorSessionLookup): boolean {
  if (prior.failed) return false;
  return (prior.count ?? 1) === 0;
}

/**
 * What discounting cost over a set of bookings.
 *
 * Deliberately **not** part of `moneyByBucketFor`, and deliberately not a
 * deduction from operating profit. A discount means less money was
 * collected, so it is already inside gross revenue as a smaller number --
 * subtracting it again would count it twice and understate the clinic's
 * profit by exactly the amount it gave away.
 *
 * It is reported instead as its own figure, because it answers a question
 * no revenue line can: **what did buying these patients cost?** That is the
 * number that decides whether an offer continues, and without it a clinic
 * can only see that revenue is lower, never why.
 */
export function sumDiscountsGiven(
  rows: { discount_paise?: number | null; discount_source?: string | null }[]
): { totalPaise: number; bySource: Record<DiscountSource, number>; count: number } {
  const bySource = Object.fromEntries(
    DISCOUNT_SOURCES.map((source) => [source, 0])
  ) as Record<DiscountSource, number>;
  let totalPaise = 0;
  let count = 0;
  for (const row of rows) {
    const paise = row.discount_paise ?? 0;
    if (paise <= 0) continue;
    const source = row.discount_source;
    // An unknown source is skipped rather than lumped in: a row written by a
    // future discount this build does not know about should be missing from
    // the breakdown, not silently miscounted into an existing line.
    if (!isDiscountSource(source)) continue;
    bySource[source] += paise;
    totalPaise += paise;
    count += 1;
  }
  return { totalPaise, bySource, count };
}

/** Whether a stored `discount_source` is one this build knows about. */
export function isDiscountSource(value: string | null | undefined): value is DiscountSource {
  return !!value && (DISCOUNT_SOURCES as readonly string[]).includes(value);
}
