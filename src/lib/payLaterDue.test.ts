import { describe, expect, it } from "vitest";
import { decideGoodwillOnPayLater, payLaterDuePaise, rupeesInputValue } from "./payLaterDue";

describe("payLaterDuePaise", () => {
  it("rounds a total with paise down to the rupee", () => {
    expect(payLaterDuePaise(105_918)).toBe(105_900);
    expect(payLaterDuePaise(105_999)).toBe(105_900);
  });
  it("leaves whole rupees alone", () => {
    expect(payLaterDuePaise(105_900)).toBe(105_900);
  });
  it("never rounds a small total to nothing, and refuses nonsense", () => {
    expect(payLaterDuePaise(50)).toBe(50);
    expect(payLaterDuePaise(0)).toBe(0);
    expect(payLaterDuePaise(Number.NaN)).toBe(0);
  });
});

describe("rupeesInputValue", () => {
  it("keeps paise instead of rounding them away", () => {
    expect(rupeesInputValue(105_918)).toBe("1059.18");
    expect(rupeesInputValue(18)).toBe("0.18");
  });
  it("prints whole rupees without decimals", () => {
    expect(rupeesInputValue(105_900)).toBe("1059");
  });
});

describe("decideGoodwillOnPayLater", () => {
  it("lowers what is owed when goodwill beats the discount already on it", () => {
    // ₹499 list, ₹100 promo -> owes ₹399; ₹150 goodwill -> ₹349.
    expect(decideGoodwillOnPayLater({ goodwillPayablePaise: 34900, currentDuePaise: 39900 })).toEqual({
      ok: true,
      amountDuePaise: 34900,
    });
  });
  it("refuses goodwill smaller than the discount already given, rather than mis-recording it", () => {
    // ₹100 promo already off; ₹50 goodwill would leave facts saying ₹50.
    expect(decideGoodwillOnPayLater({ goodwillPayablePaise: 44900, currentDuePaise: 39900 })).toEqual({
      ok: false,
      currentDuePaise: 39900,
    });
  });
  it("refuses an equal amount -- it would change nothing", () => {
    expect(decideGoodwillOnPayLater({ goodwillPayablePaise: 39900, currentDuePaise: 39900 }).ok).toBe(false);
  });
  it("rounds the new due down to the rupee before comparing", () => {
    expect(decideGoodwillOnPayLater({ goodwillPayablePaise: 39950, currentDuePaise: 39950 })).toEqual({
      ok: true,
      amountDuePaise: 39900,
    });
  });
  it("accepts when no due was stamped", () => {
    expect(decideGoodwillOnPayLater({ goodwillPayablePaise: 39900, currentDuePaise: null })).toEqual({
      ok: true,
      amountDuePaise: 39900,
    });
  });
});
