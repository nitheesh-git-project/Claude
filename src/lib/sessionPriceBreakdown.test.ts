import { describe, it, expect } from "vitest";
import { describePriceBreakdown } from "./sessionPriceBreakdown";

describe("what a session's price is made of", () => {
  it("names the offer and what it took off", () => {
    const b = describePriceBreakdown({
      payment_status: "paid",
      amount_paid_paise: 44_910,
      list_price_paise: 49_900,
      discount_paise: 4_990,
      discount_source: "first_session",
    });
    expect(b.free).toBe(false);
    expect(b.line).toBe("List ₹499 · First session offer −₹49.90");
    expect(b.sourceLabel).toBe("First session offer");
  });

  it("calls a session a discount paid for in full free, once it is confirmed", () => {
    const row = { amount_paid_paise: 0, list_price_paise: 49_900, discount_paise: 49_900, discount_source: "promo_code" };
    expect(describePriceBreakdown({ ...row, payment_status: "paid" }).free).toBe(true);
    expect(describePriceBreakdown({ ...row, payment_status: "paid" }).line).toBe("List ₹499 · Promo code −₹499");
    // Not yet confirmed: not free yet.
    expect(describePriceBreakdown({ ...row, payment_status: "unpaid" }).free).toBe(false);
  });

  it("says nothing when there is no discount, and names an unknown source plainly", () => {
    expect(describePriceBreakdown({ payment_status: "paid", amount_paid_paise: 49_900 }).line).toBeNull();
    expect(describePriceBreakdown({ list_price_paise: 49_900, discount_paise: 0 }).line).toBeNull();
    expect(
      describePriceBreakdown({ list_price_paise: 49_900, discount_paise: 100, discount_source: "mystery" }).line
    ).toBe("List ₹499 · Discount −₹1");
  });
});
