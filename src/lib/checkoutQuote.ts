// What one booking actually costs, resolved once.
//
// Three places need this answer and they must not be able to disagree: the
// **quote** the patient reads on the payment screen, the **order** that is
// minted from it, and the **free confirmation** that stands in for an order
// when a discount has taken the price to nothing. Before this module the
// wizard printed the category price on a button while create-order silently
// resolved a first-session offer behind it -- so a patient owed ₹499 read
// "Pay ₹1,200 Now" and watched a different figure appear in the Razorpay
// sheet. Quoting one number and charging another is the one thing a payment
// screen must never do.
//
// Two modes, and the difference is only whether anything is claimed:
//
//   * `claim: false` -- a read. Used by the quote route while the patient is
//     still deciding. Being a moment stale costs nothing, because nothing
//     has been promised yet.
//   * `claim: true` -- the authority. A promo code is claimed under the row
//     lock in `claim_promo_code()`, an invite half is attached under
//     `claim_invite_half()`, and whichever candidate loses is released so it
//     does not count against its own cap for nothing.

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  applyFirstSessionOffer,
  combineFirstSessionAndPromo,
  describeCombinedDiscount,
  describeDiscount,
  isFirstSessionEligible,
  resolveDiscount,
  type DiscountOutcome,
  type DiscountSource,
  type FirstSessionOffer,
  type PriorSessionLookup,
} from "@/lib/discounts";
import { applyInviteDiscount } from "@/lib/inviteRewards";
import { claimPromoCode, previewPromoCode, releasePromoCode } from "@/lib/promoCodesServer";
import { FIRST_TIMER_PROMO_REFUSAL } from "@/lib/promoCodes";
import { claimInviteHalf, readInviteHalves } from "@/lib/inviteRewardsServer";
import { readFirstTimerPromoRules, readPromoCodesEnabled } from "@/lib/acquisitionSettings";
import { readAppointmentServicePrice } from "@/lib/appointmentPriceServer";
import { countPriorCommittedSessions } from "@/lib/priorSessionsServer";
import { priceForCountry, type CountryPricing } from "@/lib/countryPricing";

type AdminClient = SupabaseClient;

export type QuotedAppointment = {
  id: string;
  /** Null for a visitor who has not signed up yet -- see the "unidentified"
   *  note on `resolveCheckoutQuote`. */
  patient_id: string | null;
  category_id: string | null;
  visit_mode: string | null;
  travel_fee_paise: number | null;
};

export type CheckoutQuote = {
  /** The service line before anything came off. */
  listPricePaise: number;
  /** The Indian list price before country pricing raised it. Equal to
   *  `listPricePaise` for a rupee booking; the therapist's share is worked
   *  out on this (shareBase.ts), never on the markup. */
  homeListPricePaise: number;
  discountPaise: number;
  /** The service line after the discount. */
  payablePaise: number;
  /** Never discounted -- a pass-through paid to the therapist in full. */
  travelFeePaise: number;
  /** What the patient is actually asked for. */
  totalPaise: number;
  source: DiscountSource | null;
  /** How the discount reads on the screen, or null when there is none. */
  label: string | null;
  /** Set when a code the patient supplied could not be applied. The caller
   *  decides what that means: the quote route shows it beside the field, and
   *  the order route refuses the whole checkout rather than quietly charging
   *  list price for a booking that was quoted lower. */
  promoError: string | null;
  /** Whether this patient is offered the promo code field: the clinic is
   *  running campaigns, and -- for a patient who has never paid for a
   *  session -- an admin lets new patients use them too. */
  promoCodesEnabled: boolean;
  /** Whether this patient has never committed to a session -- the test the
   *  First session offer and a friend's invite code both use. */
  newPatient: boolean;
  /** The country row the list price was made with, or null for rupees. The
   *  screen formats every figure above with it, so what it prints is what
   *  this quote charged. */
  pricing: CountryPricing | null;
};

/**
 * **Unidentified quotes.** `patient_id` may be null, because the booking
 * wizard shows a price to a visitor who has not signed up yet - the account,
 * the booking and the payment are all created by one tap further down the
 * screen. That is exactly the patient a first-session offer exists for, so
 * quoting them list price and then charging the offer would be the same
 * quote-versus-charge bug in the one place it matters most.
 *
 * Such a quote answers for a **new** patient, which is what they are about
 * to be: the first-session offer applies, and the three things that need an
 * identity - a goodwill adjustment, an invite half, a promo code's
 * per-patient cap - are simply not part of it. It is never authoritative.
 * The wizard re-quotes against the real appointment once the account exists,
 * and `create-order` resolves everything again under a row lock before a
 * rupee moves.
 *
 * `claim: true` requires an identified patient: nothing may be claimed on
 * behalf of an account that does not exist yet.
 */
export async function resolveCheckoutQuote(
  admin: AdminClient,
  args: {
    appointment: QuotedAppointment;
    promoCode?: string | null;
    /** True at the moment of payment, false while the patient is deciding. */
    claim: boolean;
    /** The visitor's country row (countryPricingServer.pricingForRequest),
     *  resolved by the caller from the request -- never from the body. */
    pricing?: CountryPricing | null;
  }
): Promise<CheckoutQuote> {
  const { appointment } = args;
  const patientId = appointment.patient_id;
  const typedCode = (args.promoCode ?? "").trim();
  // Claiming needs an account to claim against. A caller asking for one
  // without a patient is a bug, not a request to invent an identity.
  const claim = args.claim && Boolean(patientId);

  // Outside India the list price is the local price's rupee equal: raised by
  // the country's markup, converted, rounded up to .99 and converted back --
  // so Razorpay (rupees only) takes exactly what the patient was shown. A
  // home visit is delivered in India and stays in rupees wherever the
  // patient is browsing from. Discounts below then work on the figure being
  // charged, exactly as they do for rupees.
  const pricing = appointment.visit_mode === "home_visit" ? null : args.pricing ?? null;
  const basePricePaise = await readAppointmentServicePrice(admin, appointment.category_id);
  const listPricePaise = pricing ? priceForCountry(basePricePaise, pricing).chargePaise : basePricePaise;

  // A home-visit referral appointment carries its own travel fee on top of
  // the session price. Charged to the patient, added back after the
  // discount, and never reduced by it -- discounting travel makes the
  // therapist fund their own transport to subsidise the clinic's marketing.
  const travelFeePaise =
    appointment.visit_mode === "home_visit" ? Math.max(0, appointment.travel_fee_paise ?? 0) : 0;

  // A visitor with no account has never had a session here, so the offer
  // they are being shown is the one they will actually get.
  const priorPaid: PriorSessionLookup = patientId
    ? await countPriorCommittedSessions(admin, patientId)
    : { count: 0, failed: false };
  const [offer, goodwillPaise, promoSwitchOn, halves, firstTimerPromo] = await Promise.all([
    readFirstSessionOffer(admin),
    patientId ? readGoodwillOnAppointment(admin, appointment.id) : Promise.resolve(null),
    readPromoCodesEnabled(admin),
    patientId
      ? readInviteHalves(admin, patientId)
      : Promise.resolve({ welcomePaise: 0, rewardPaise: 0 }),
    readFirstTimerPromoRules(admin),
  ]);
  const offerEligible = isFirstSessionEligible(priorPaid);
  // A new patient is offered a code only when an admin lets them have one
  // (Money -> Your costs, "New patients can use promo codes"). Refused here as
  // well as hidden on screen: a hidden field is not a rule.
  const promoCodesEnabled = promoSwitchOn && (!offerEligible || firstTimerPromo.firstTimersEnabled);

  // An unspent invite half is honoured whether or not invites are still
  // switched on. The switch stops new claims; it does not withdraw a promise
  // the clinic already made to somebody who has already sent a friend.
  //
  // Reward before welcome, so a tie goes to the older promise.
  const candidates: DiscountOutcome[] = [];
  if (halves.rewardPaise > 0) {
    candidates.push(applyInviteDiscount(listPricePaise, halves.rewardPaise, "reward"));
  }
  if (halves.welcomePaise > 0) {
    candidates.push(applyInviteDiscount(listPricePaise, halves.welcomePaise, "welcome"));
  }

  let promoError: string | null = null;
  let promoClaimed = false;
  if (typedCode) {
    if (!promoCodesEnabled) {
      promoError = promoSwitchOn ? FIRST_TIMER_PROMO_REFUSAL : "That code isn't recognised.";
    } else if (claim && patientId) {
      const claimResult = await claimPromoCode(admin, {
        code: typedCode,
        patientId,
        appointmentId: appointment.id,
        listPricePaise,
        patientHasPaidBefore: (priorPaid.count ?? 1) > 0,
      });
      if (claimResult.ok) {
        promoClaimed = true;
        candidates.unshift(claimResult.outcome);
      } else {
        promoError = claimResult.message;
      }
    } else {
      const preview = await previewPromoCode(admin, {
        code: typedCode,
        patientId,
        appointmentId: appointment.id,
        listPricePaise,
      });
      if (preview.ok) {
        candidates.unshift(preview.outcome);
      } else {
        promoError = preview.message;
      }
    }
  }

  const resolveWith = (list: DiscountOutcome[]) =>
    resolveDiscount({
      listPricePaise,
      offer,
      offerEligible,
      goodwillPaise,
      candidates: list,
    });

  // The bigger of a new patient's promo code and the First session offer,
  // or both added together when an admin chose "Both add up". Re-applied
  // after any invite half falls away below, so it always describes the
  // candidates that are actually left.
  const combineWithOffer = (resolved: DiscountOutcome): DiscountOutcome => {
    if (firstTimerPromo.stacking !== "combine" || !offerEligible) return resolved;
    if (resolved.source !== "promo_code" && resolved.source !== "first_session") return resolved;
    const promo = candidates.find((candidate) => candidate.source === "promo_code");
    if (!promo) return resolved;
    return combineFirstSessionAndPromo(listPricePaise, applyFirstSessionOffer(listPricePaise, offer), promo);
  };
  let discount = combineWithOffer(resolveWith(candidates));
  const combined = () =>
    discount.source === "promo_code" &&
    firstTimerPromo.stacking === "combine" &&
    offerEligible &&
    applyFirstSessionOffer(listPricePaise, offer).discountPaise > 0;

  if (claim && patientId) {
    // Claim whichever invite half won, and fall back if another open
    // checkout is holding it. The loop terminates because each pass removes
    // one candidate.
    while (discount.source === "invite_reward" || discount.source === "invite_welcome") {
      const half = discount.source === "invite_reward" ? "reward" : "welcome";
      const claimed = await claimInviteHalf(admin, patientId, appointment.id, half);
      if (claimed !== null) break;
      const dropped = discount.source;
      const remaining = candidates.filter((candidate) => candidate.source !== dropped);
      candidates.length = 0;
      candidates.push(...remaining);
      discount = combineWithOffer(resolveWith(candidates));
    }

    // A code that was claimed but lost to a larger discount is given back,
    // so it does not go on counting against its own cap. So is a claim an
    // earlier attempt at this booking left behind when this checkout carries
    // no code (or a refused one): the row says which code its price used,
    // and a retry without one must not leave the old code named on a
    // booking it took nothing off.
    if (!promoClaimed || discount.source !== "promo_code") {
      await releasePromoCode(admin, appointment.id, patientId);
    }
  }

  return {
    listPricePaise,
    homeListPricePaise: basePricePaise,
    discountPaise: discount.discountPaise,
    payablePaise: discount.payablePaise,
    travelFeePaise,
    totalPaise: discount.payablePaise + travelFeePaise,
    source: discount.source,
    label: combined()
      ? describeCombinedDiscount(discount.discountPaise)
      : describeDiscount(discount.source, discount.discountPaise),
    promoError,
    promoCodesEnabled,
    newPatient: offerEligible,
    pricing,
  };
}

/**
 * The standing offer, read in its own call.
 *
 * Migration-dependent columns, and failing to read them must cost the offer
 * rather than the booking -- so an error here returns a disabled offer and
 * the patient pays list price, which is the safe direction.
 */
async function readFirstSessionOffer(admin: AdminClient): Promise<FirstSessionOffer> {
  const off: FirstSessionOffer = { enabled: false, type: "fixed", value: 0 };
  try {
    const { data, error } = await admin
      .from("site_settings")
      .select("first_session_offer_enabled, first_session_offer_type, first_session_offer_value")
      .maybeSingle();
    if (error || !data) return off;
    return {
      enabled: data.first_session_offer_enabled === true,
      type: data.first_session_offer_type === "percent" ? "percent" : "fixed",
      value: typeof data.first_session_offer_value === "number" ? data.first_session_offer_value : 0,
    };
  } catch {
    return off;
  }
}

/** Any adjustment an admin already wrote onto this booking. */
async function readGoodwillOnAppointment(
  admin: AdminClient,
  appointmentId: string
): Promise<number | null> {
  try {
    const { data } = await admin
      .from("appointments")
      .select("discount_paise, discount_source")
      .eq("id", appointmentId)
      .maybeSingle();
    const row = data as { discount_paise?: number | null; discount_source?: string | null } | null;
    if (!row || row.discount_source !== "goodwill") return null;
    return row.discount_paise ?? null;
  } catch {
    return null;
  }
}
