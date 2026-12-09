import { describe, it, expect } from "vitest";
import { markupPaise, shareBasePaise } from "./shareBase";

describe("what the therapist's share is taken of", () => {
  it("is the rupee list price for a session sold abroad", () => {
    // Rs 499 raised +100%, sold as $10.99 = Rs 1,059.79.
    const a = { list_price_paise: 105_979, home_list_price_paise: 49_900 };
    expect(shareBasePaise(105_979, a)).toBe(49_900);
    expect(Math.round((shareBasePaise(105_979, a) * 60) / 100)).toBe(29_940);
    expect(markupPaise(105_979, a)).toBe(56_079);
  });

  it("takes a discount off the base in the same proportion", () => {
    const a = { list_price_paise: 100_000, home_list_price_paise: 50_000 };
    expect(shareBasePaise(80_000, a)).toBe(40_000);
  });

  it("is the whole amount for a rupee booking or a row priced before the column", () => {
    expect(shareBasePaise(49_900, { list_price_paise: 49_900, home_list_price_paise: 49_900 })).toBe(49_900);
    expect(shareBasePaise(49_900, { list_price_paise: 49_900, home_list_price_paise: null })).toBe(49_900);
    expect(shareBasePaise(49_900, {})).toBe(49_900);
    expect(markupPaise(49_900, {})).toBe(0);
  });

  it("never raises the base above the fee", () => {
    expect(shareBasePaise(49_900, { list_price_paise: 40_000, home_list_price_paise: 49_900 })).toBe(49_900);
    expect(shareBasePaise(-5, { list_price_paise: 100, home_list_price_paise: 50 })).toBe(0);
  });

  it("takes a marketing discount as if it had been paid: the clinic funds it", () => {
    // A 10% first-session offer on Rs 499: paid Rs 449.10, base Rs 499.
    const offer = { list_price_paise: 49_900, discount_paise: 4_990, discount_source: "first_session" };
    expect(shareBasePaise(44_910, offer)).toBe(49_900);
    // A free first session still pays the therapist their share of the list.
    const free = { list_price_paise: 49_900, discount_paise: 49_900, discount_source: "first_session" };
    expect(shareBasePaise(0, free)).toBe(49_900);
    expect(Math.round((shareBasePaise(0, free) * 60) / 100)).toBe(29_940);
    for (const source of ["promo_code", "invite_welcome", "invite_reward"]) {
      expect(shareBasePaise(39_900, { list_price_paise: 49_900, discount_paise: 10_000, discount_source: source })).toBe(49_900);
    }
    // Not markup: the clinic kept nothing extra.
    expect(markupPaise(44_910, offer)).toBe(0);
  });

  it("keeps goodwill shared in proportion, and ignores an unknown or missing source", () => {
    const goodwill = { list_price_paise: 49_900, discount_paise: 10_000, discount_source: "goodwill" };
    expect(shareBasePaise(39_900, goodwill)).toBe(39_900);
    expect(shareBasePaise(39_900, { list_price_paise: 49_900, discount_paise: 10_000, discount_source: "something" })).toBe(39_900);
    expect(shareBasePaise(39_900, { list_price_paise: 49_900, discount_paise: 10_000 })).toBe(39_900);
  });

  it("never lifts the base past the list price, and keeps the country rule", () => {
    // A recorded discount larger than the gap to list (a partly refunded fee).
    expect(shareBasePaise(45_000, { list_price_paise: 49_900, discount_paise: 10_000, discount_source: "promo_code" })).toBe(49_900);
    // Sold abroad with an offer: the offer is added back, then the markup taken out.
    const abroad = { list_price_paise: 105_979, home_list_price_paise: 49_900, discount_paise: 10_598, discount_source: "first_session" };
    expect(shareBasePaise(95_381, abroad)).toBe(49_900);
  });
});
