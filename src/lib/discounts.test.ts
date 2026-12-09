import { describe, it, expect } from "vitest";
import {
  combineFirstSessionAndPromo,
  parseFirstSessionPromoStacking,
  decideGoodwillOnPrepaid,
  applyFirstSessionOffer,
  applyGoodwillDiscount,
  resolveDiscount,
  describeDiscount,
  MINIMUM_CHARGE_PAISE,
  isFirstSessionEligible,
  sumDiscountsGiven,
  applyConfiguredAmountOff,
  isGatewayPayable,
  DISCOUNT_SOURCES,
  DISCOUNT_PRECEDENCE,
  type FirstSessionOffer,
  type DiscountSource,
  type DiscountOutcome,
} from "@/lib/discounts";

const LIST = 120000; // ₹1,200
const on = (o: Partial<FirstSessionOffer> = {}): FirstSessionOffer => ({
  enabled: true,
  type: "fixed",
  value: 49900,
  ...o,
});

describe("applyFirstSessionOffer", () => {
  it("prices a first session at the advertised figure", () => {
    const out = applyFirstSessionOffer(LIST, on());
    expect(out.payablePaise).toBe(49900);
    expect(out.discountPaise).toBe(70100);
    expect(out.source).toBe("first_session");
  });

  it("takes a percentage off", () => {
    const out = applyFirstSessionOffer(LIST, on({ type: "percent", value: 25 }));
    expect(out.payablePaise).toBe(90000);
    expect(out.discountPaise).toBe(30000);
  });

  it("rounds a percentage in the patient's favour", () => {
    // 33% of ₹999 leaves 669.33; the patient pays 669, not 670. An offer
    // that quietly charges a rupee more than advertised is worse than one
    // that charges a rupee less.
    const out = applyFirstSessionOffer(99900, on({ type: "percent", value: 33 }));
    expect(out.payablePaise).toBe(66933);
  });

  it("does nothing when the offer is off", () => {
    expect(applyFirstSessionOffer(LIST, on({ enabled: false })).discountPaise).toBe(0);
    expect(applyFirstSessionOffer(LIST, on({ enabled: false })).source).toBeNull();
  });

  it("never raises the bill", () => {
    // A "discount" priced above the list price is a misconfiguration, not a
    // surcharge -- it costs the offer, never the patient.
    const out = applyFirstSessionOffer(50000, on({ value: 90000 }));
    expect(out.payablePaise).toBe(50000);
    expect(out.discountPaise).toBe(0);
    expect(out.source).toBeNull();
  });

  it("makes 100% off a free session rather than a one-rupee one", () => {
    // Razorpay refuses a zero-amount order, which is why this used to floor
    // at ₹1. Checkout now answers a zero payable without a gateway, so the
    // offer can mean what it says.
    const out = applyFirstSessionOffer(LIST, on({ type: "percent", value: 100 }));
    expect(out.payablePaise).toBe(0);
    expect(out.discountPaise).toBe(LIST);
    expect(isGatewayPayable(out.payablePaise)).toBe(false);
  });

  it("survives a misconfigured setting rather than failing the booking", () => {
    for (const bad of [0, -1, NaN, Infinity]) {
      expect(applyFirstSessionOffer(LIST, on({ value: bad })).discountPaise).toBe(0);
    }
    expect(applyFirstSessionOffer(0, on()).discountPaise).toBe(0);
    expect(applyFirstSessionOffer(NaN, on()).discountPaise).toBe(0);
  });
});

describe("applyGoodwillDiscount", () => {
  it("takes the admin's amount off", () => {
    const out = applyGoodwillDiscount(LIST, 20000);
    expect(out.payablePaise).toBe(100000);
    expect(out.source).toBe("goodwill");
  });

  it("refuses an amount at or above the session price rather than flooring it", () => {
    // The one place the two discounts differ, deliberately. A configured
    // offer is floored so a misconfiguration cannot break checkout; a
    // goodwill amount is a number a person typed with the price on screen
    // beside it, so more than the price is a typo (2400 for 240) and
    // quietly charging ₹1 is far worse than saying no.
    expect(applyGoodwillDiscount(LIST, 500000).source).toBeNull();
    expect(applyGoodwillDiscount(LIST, LIST).source).toBeNull();
    expect(applyGoodwillDiscount(LIST, LIST - 1).source).toBe("goodwill");
  });

  it("still floors when the amount leaves less than the minimum charge", () => {
    // Here the admin did ask for nearly-all-off, so they get it.
    expect(applyGoodwillDiscount(LIST, LIST - 50).payablePaise).toBe(MINIMUM_CHARGE_PAISE);
  });

  it("ignores nonsense", () => {
    for (const bad of [0, -100, NaN]) {
      expect(applyGoodwillDiscount(LIST, bad).source).toBeNull();
    }
  });
});

describe("resolveDiscount", () => {
  it("does not stack", () => {
    // A bill nobody can explain is a bill somebody disputes. One discount.
    const out = resolveDiscount({
      listPricePaise: LIST,
      offer: on({ value: 100000 }),
      offerEligible: true,
      goodwillPaise: 20000,
    });
    expect(out.discountPaise).toBe(20000);
    expect(out.payablePaise).toBe(100000);
  });

  it("gives the patient the better of the two when both apply", () => {
    // The clinic has already agreed to both prices; charging the higher one
    // because an admin tried to help would be a perverse outcome.
    const out = resolveDiscount({
      listPricePaise: LIST,
      offer: on({ value: 49900 }),
      offerEligible: true,
      goodwillPaise: 10000,
    });
    expect(out.source).toBe("first_session");
    expect(out.payablePaise).toBe(49900);
  });

  it("ignores the offer for a patient who is not eligible", () => {
    const out = resolveDiscount({
      listPricePaise: LIST,
      offer: on(),
      offerEligible: false,
      goodwillPaise: null,
    });
    expect(out.discountPaise).toBe(0);
    expect(out.payablePaise).toBe(LIST);
  });

  it("still honours goodwill for a returning patient", () => {
    const out = resolveDiscount({
      listPricePaise: LIST,
      offer: on(),
      offerEligible: false,
      goodwillPaise: 30000,
    });
    expect(out.source).toBe("goodwill");
    expect(out.payablePaise).toBe(90000);
  });

  it("charges the list price when nothing applies", () => {
    const out = resolveDiscount({
      listPricePaise: LIST,
      offer: on({ enabled: false }),
      offerEligible: true,
      goodwillPaise: null,
    });
    expect(out.payablePaise).toBe(LIST);
    expect(out.source).toBeNull();
  });
});

describe("describeDiscount", () => {
  it("names the reason and the amount", () => {
    expect(describeDiscount("first_session", 70100)).toContain("First session offer");
    expect(describeDiscount("first_session", 70100)).toContain("₹701");
  });

  it("says nothing when there is nothing to say", () => {
    expect(describeDiscount(null, 0)).toBeNull();
    expect(describeDiscount("goodwill", 0)).toBeNull();
  });
});

describe("isFirstSessionEligible", () => {
  it("offers only to a patient who has never paid for a session", () => {
    expect(isFirstSessionEligible({ count: 0, failed: false })).toBe(true);
    expect(isFirstSessionEligible({ count: 1, failed: false })).toBe(false);
    expect(isFirstSessionEligible({ count: 9, failed: false })).toBe(false);
  });

  it("fails closed", () => {
    // Charging list price to somebody owed an offer is a complaint.
    // Discounting for everyone forever because a query failed is a hole in
    // the revenue nobody notices for a month.
    expect(isFirstSessionEligible({ count: null, failed: true })).toBe(false);
    expect(isFirstSessionEligible({ count: null, failed: false })).toBe(false);
  });
});

describe("sumDiscountsGiven", () => {
  it("totals what was given away, split by which rule gave it", () => {
    const out = sumDiscountsGiven([
      { discount_paise: 70100, discount_source: "first_session" },
      { discount_paise: 70100, discount_source: "first_session" },
      { discount_paise: 20000, discount_source: "goodwill" },
      { discount_paise: 0, discount_source: null },
    ]);
    expect(out.totalPaise).toBe(160200);
    expect(out.bySource.first_session).toBe(140200);
    expect(out.bySource.goodwill).toBe(20000);
    expect(out.count).toBe(3);
  });

  it("ignores rows with no discount or an unrecognised source", () => {
    // A source this build does not know about is not silently folded into
    // a total an admin reads as complete.
    const out = sumDiscountsGiven([
      { discount_paise: 5000, discount_source: "mystery_promo" },
      { discount_paise: null, discount_source: "goodwill" },
      {},
    ]);
    expect(out.totalPaise).toBe(0);
    expect(out.count).toBe(0);
  });
});

describe("applyConfiguredAmountOff", () => {
  it("takes the amount off and records the source given", () => {
    const out = applyConfiguredAmountOff(LIST, 20000, "promo_code");
    expect(out.payablePaise).toBe(100000);
    expect(out.source).toBe("promo_code");
  });

  it("floors at zero rather than refusing, unlike a goodwill adjustment", () => {
    // The distinction is who produced the figure. A campaign amount that has
    // drifted past a cheap category is configuration; an amount typed with
    // the price on screen beside it is a typo.
    const configured = applyConfiguredAmountOff(LIST, 500000, "invite_welcome");
    expect(configured.payablePaise).toBe(0);
    expect(configured.source).toBe("invite_welcome");
    expect(applyGoodwillDiscount(LIST, 500000).source).toBeNull();
  });

  it("never lets a goodwill adjustment reach the gateway minimum from below", () => {
    // Goodwill is still floored at the gateway minimum rather than at zero:
    // it is a person taking something off one bill, not the clinic
    // advertising a free session.
    expect(isGatewayPayable(applyGoodwillDiscount(LIST, 119990).payablePaise)).toBe(true);
  });
});

describe("resolveDiscount with candidates", () => {
  const candidate = (paise: number, source: DiscountSource): DiscountOutcome => ({
    listPricePaise: LIST,
    discountPaise: paise,
    payablePaise: LIST - paise,
    source,
  });

  it("takes the largest discount on offer", () => {
    const out = resolveDiscount({
      listPricePaise: LIST,
      offer: on({ type: "percent", value: 10 }), // ₹120 off
      offerEligible: true,
      goodwillPaise: null,
      candidates: [candidate(40000, "promo_code")],
    });
    expect(out.source).toBe("promo_code");
    expect(out.discountPaise).toBe(40000);
  });

  it("gives a tie to the more deliberate decision", () => {
    // Goodwill beats a code, and a code beats a campaign that runs itself.
    const withGoodwill = resolveDiscount({
      listPricePaise: LIST,
      offer: on({ enabled: false }),
      offerEligible: false,
      goodwillPaise: 20000,
      candidates: [candidate(20000, "promo_code")],
    });
    expect(withGoodwill.source).toBe("goodwill");

    const withCode = resolveDiscount({
      listPricePaise: LIST,
      offer: on({ value: LIST - 20000 }), // ₹200 off, same as the code
      offerEligible: true,
      goodwillPaise: null,
      candidates: [candidate(20000, "promo_code")],
    });
    expect(withCode.source).toBe("promo_code");
  });

  it("still resolves to nothing when no rule applies", () => {
    const out = resolveDiscount({
      listPricePaise: LIST,
      offer: on({ enabled: false }),
      offerEligible: false,
      goodwillPaise: null,
      candidates: [],
    });
    expect(out.source).toBeNull();
    expect(out.payablePaise).toBe(LIST);
  });

  it("never stacks -- one source, one figure", () => {
    const out = resolveDiscount({
      listPricePaise: LIST,
      offer: on({ value: 100000 }), // ₹200 off
      offerEligible: true,
      goodwillPaise: 10000,
      candidates: [candidate(30000, "promo_code"), candidate(15000, "invite_welcome")],
    });
    expect(out.discountPaise).toBe(30000);
    expect(out.payablePaise).toBe(LIST - 30000);
  });
});

describe("sumDiscountsGiven across every source", () => {
  it("splits what discounting cost by which rule did it", () => {
    const totals = sumDiscountsGiven([
      { discount_paise: 20000, discount_source: "promo_code" },
      { discount_paise: 30000, discount_source: "invite_welcome" },
      { discount_paise: 20000, discount_source: "invite_reward" },
      { discount_paise: 10000, discount_source: "goodwill" },
    ]);
    expect(totals.totalPaise).toBe(80000);
    expect(totals.bySource.promo_code).toBe(20000);
    expect(totals.bySource.invite_welcome).toBe(30000);
    expect(totals.bySource.invite_reward).toBe(20000);
    expect(totals.count).toBe(4);
  });

  it("skips a source this build does not know", () => {
    // A row written by a future discount belongs missing from the breakdown
    // rather than silently miscounted into an existing line.
    const totals = sumDiscountsGiven([
      { discount_paise: 5000, discount_source: "some_future_rule" },
      { discount_paise: 20000, discount_source: "promo_code" },
    ]);
    expect(totals.totalPaise).toBe(20000);
    expect(totals.count).toBe(1);
  });
});

describe("describeDiscount", () => {
  it("names every source it can be given", () => {
    for (const source of DISCOUNT_SOURCES) {
      expect(describeDiscount(source, 20000)).toContain("₹200 off");
    }
  });
});

/**
 * Precedence on an exact tie.
 *
 * "The largest discount applies, and a tie goes to the most deliberate
 * decision" -- and the second half used to be carried by the order a caller
 * passed its candidates in, so a caller that listed them differently changed
 * which rule a patient's money came off, silently.
 */
describe("discount precedence on a tie", () => {
  const LIST = 120000;
  const OFFER_OFF: FirstSessionOffer = { enabled: false, type: "fixed", value: 0 };

  function candidate(source: DiscountSource, discountPaise: number): DiscountOutcome {
    return {
      listPricePaise: LIST,
      discountPaise,
      payablePaise: LIST - discountPaise,
      source,
    };
  }

  it("prefers goodwill over a promo code of the same size", () => {
    const out = resolveDiscount({
      listPricePaise: LIST,
      offer: OFFER_OFF,
      offerEligible: false,
      goodwillPaise: 20000,
      candidates: [candidate("promo_code", 20000)],
    });
    expect(out.source).toBe("goodwill");
  });

  it("prefers a promo code over an invite half of the same size", () => {
    const out = resolveDiscount({
      listPricePaise: LIST,
      offer: OFFER_OFF,
      offerEligible: false,
      goodwillPaise: null,
      candidates: [candidate("invite_welcome", 15000), candidate("promo_code", 15000)],
    });
    expect(out.source).toBe("promo_code");
  });

  it("prefers an earned reward over a welcome of the same size", () => {
    const out = resolveDiscount({
      listPricePaise: LIST,
      offer: OFFER_OFF,
      offerEligible: false,
      goodwillPaise: null,
      candidates: [candidate("invite_welcome", 10000), candidate("invite_reward", 10000)],
    });
    expect(out.source).toBe("invite_reward");
  });

  it("does not depend on the order the caller listed them in", () => {
    // The whole point. Both orders must give the same answer.
    const args = {
      listPricePaise: LIST,
      offer: OFFER_OFF,
      offerEligible: false,
      goodwillPaise: null,
    };
    const a = resolveDiscount({
      ...args,
      candidates: [candidate("invite_welcome", 15000), candidate("promo_code", 15000)],
    });
    const b = resolveDiscount({
      ...args,
      candidates: [candidate("promo_code", 15000), candidate("invite_welcome", 15000)],
    });
    expect(a.source).toBe(b.source);
    expect(a.source).toBe("promo_code");
  });

  it("still lets a larger discount beat a more deliberate smaller one", () => {
    // Precedence breaks ties; it does not outrank the amount. The clinic
    // agreed to every one of these prices, so charging a higher one because
    // an admin tried to help would be perverse.
    const out = resolveDiscount({
      listPricePaise: LIST,
      offer: OFFER_OFF,
      offerEligible: false,
      goodwillPaise: 5000,
      candidates: [candidate("promo_code", 30000)],
    });
    expect(out.source).toBe("promo_code");
    expect(out.discountPaise).toBe(30000);
  });

  it("gives every source a precedence, so none can tie ambiguously", () => {
    const ranks = DISCOUNT_SOURCES.map((s) => DISCOUNT_PRECEDENCE[s]);
    expect(ranks.every((r) => typeof r === "number")).toBe(true);
    expect(new Set(ranks).size).toBe(DISCOUNT_SOURCES.length);
  });
});

describe("decideGoodwillOnPrepaid", () => {
  it("accepts the first goodwill and a larger second one", () => {
    expect(decideGoodwillOnPrepaid({ currentSource: null, currentDiscountPaise: 0, newDiscountPaise: 10_000 })).toEqual({ ok: true });
    expect(decideGoodwillOnPrepaid({ currentSource: "goodwill", currentDiscountPaise: 10_000, newDiscountPaise: 10_001 })).toEqual({ ok: true });
  });

  it("refuses a second goodwill that is smaller or the same, naming what is already off", () => {
    expect(decideGoodwillOnPrepaid({ currentSource: "goodwill", currentDiscountPaise: 20_000, newDiscountPaise: 5_000 })).toEqual({
      ok: false,
      currentDiscountPaise: 20_000,
    });
    expect(decideGoodwillOnPrepaid({ currentSource: "goodwill", currentDiscountPaise: 20_000, newDiscountPaise: 20_000 })).toEqual({
      ok: false,
      currentDiscountPaise: 20_000,
    });
  });

  it("leaves a discount from an offer or a code alone: checkout takes the best", () => {
    for (const source of ["first_session_offer", "promo_code", "invite_welcome", null]) {
      expect(decideGoodwillOnPrepaid({ currentSource: source, currentDiscountPaise: 50_000, newDiscountPaise: 1_000 }), String(source)).toEqual({ ok: true });
    }
  });
});

describe("a new patient's promo code meeting the First session offer", () => {
  const offerOutcome = { listPricePaise: 149900, discountPaise: 100000, payablePaise: 49900, source: "first_session" as const };
  const promo = (off: number) => ({ listPricePaise: 149900, discountPaise: off, payablePaise: 149900 - off, source: "promo_code" as const });

  it("adds the two together and records it as the code", () => {
    const got = combineFirstSessionAndPromo(149900, offerOutcome, promo(14990));
    expect(got).toEqual({ listPricePaise: 149900, discountPaise: 114990, payablePaise: 34910, source: "promo_code" });
  });

  it("caps at the session price, and gives away a remainder too small to charge", () => {
    expect(combineFirstSessionAndPromo(149900, offerOutcome, promo(60000)).payablePaise).toBe(0);
    expect(combineFirstSessionAndPromo(149900, offerOutcome, promo(49850)).payablePaise).toBe(0);
  });

  it("is just the one discount when the other takes nothing off", () => {
    expect(combineFirstSessionAndPromo(149900, offerOutcome, promo(0))).toBe(offerOutcome);
    const none = { listPricePaise: 149900, discountPaise: 0, payablePaise: 149900, source: null };
    expect(combineFirstSessionAndPromo(149900, none, promo(5000)).discountPaise).toBe(5000);
  });

  it("reads anything unknown as the safe default", () => {
    expect(parseFirstSessionPromoStacking("combine")).toBe("combine");
    expect(parseFirstSessionPromoStacking("both")).toBe("largest");
    expect(parseFirstSessionPromoStacking(null)).toBe("largest");
  });
});
