// The warning an admin reads before a new patient can have two discounts
// at once: the First session offer, and a promo code (owner's decision, Dec
// 2026). Dependency-free so the wording, and its worked example, are tested.
//
// Shown whenever an admin's change leaves both running for new patients --
// turning the offer on while codes are open to new patients, opening codes
// to new patients while the offer runs, or changing how the two meet. The
// example is worked on a real category price so the admin sees a figure
// they recognise, not an invented one.

import { formatRupees } from "@/lib/formatMoney";
import {
  applyFirstSessionOffer,
  combineFirstSessionAndPromo,
  type FirstSessionOffer,
  type FirstSessionPromoStacking,
} from "@/lib/discounts";

/** A promo code an admin might plausibly run, for the worked example --
 *  never the offer's own percentage, or the two read as the same thing. */
function examplePromoPercent(offer: FirstSessionOffer): number {
  return offer.type === "percent" && offer.value === 10 ? 20 : 10;
}

function rupees(paise: number): string {
  return `₹${formatRupees(paise)}`;
}

/**
 * The sentence for the confirm pop-up. `samplePricePaise` is a real
 * category price; with none, the example is left out rather than invented.
 */
export function firstTimerPromoWarning(args: {
  stacking: FirstSessionPromoStacking;
  offer: FirstSessionOffer;
  samplePricePaise: number | null;
}): string {
  const { stacking, offer, samplePricePaise } = args;
  const head =
    "The First session offer and promo codes will both be open to new patients, so a new patient's first session can get more off than either one alone.";
  const rule =
    stacking === "combine"
      ? 'You chose "Both add up": a new patient who types a code gets the offer AND the code, together, capped at the session price - a first session can become free.'
      : 'You chose "Bigger one only": a new patient who types a code gets whichever of the two takes more off, never both.';

  let example = "";
  if (samplePricePaise && samplePricePaise > 0 && offer.value > 0) {
    const list = samplePricePaise;
    const offerOutcome = applyFirstSessionOffer(list, { ...offer, enabled: true });
    const percent = examplePromoPercent(offer);
    const promoOff = Math.floor((list * percent) / 100);
    const promoOutcome = {
      listPricePaise: list,
      discountPaise: promoOff,
      payablePaise: list - promoOff,
      source: "promo_code" as const,
    };
    if (offerOutcome.discountPaise > 0 && promoOff > 0) {
      const pays =
        stacking === "combine"
          ? combineFirstSessionAndPromo(list, offerOutcome, promoOutcome).payablePaise
          : Math.min(offerOutcome.payablePaise, promoOutcome.payablePaise);
      example = ` For example, a ${rupees(list)} session with a ${percent}% code: the patient pays ${
        pays === 0 ? "nothing" : rupees(pays)
      }.`;
    }
  }
  return `${head} ${rule}${example} You can change this on Prices & areas → Offers & codes. Continue?`;
}
