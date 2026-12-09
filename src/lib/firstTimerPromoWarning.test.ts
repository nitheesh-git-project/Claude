import { describe, it, expect } from "vitest";
import { firstTimerPromoWarning } from "./firstTimerPromoWarning";

const offer = { enabled: true, type: "fixed" as const, value: 49900 };

describe("the warning before a new patient can stack two discounts", () => {
  it("explains 'bigger one only' with a worked figure", () => {
    const text = firstTimerPromoWarning({ stacking: "largest", offer, samplePricePaise: 149900 });
    expect(text).toContain("Bigger one only");
    expect(text).toContain("never both");
    // The offer (pay ₹499) beats 10% off ₹1,499 (pay ₹1,349.10).
    expect(text).toContain("the patient pays ₹499");
  });

  it("explains 'both add up', and that a session can become free", () => {
    const text = firstTimerPromoWarning({ stacking: "combine", offer, samplePricePaise: 149900 });
    expect(text).toContain("Both add up");
    expect(text).toContain("can become free");
    // ₹1,000 off from the offer plus ₹149.90 off from the code.
    expect(text).toContain("the patient pays ₹349.10");
  });

  it("never uses the offer's own percentage for the example code", () => {
    const text = firstTimerPromoWarning({
      stacking: "combine",
      offer: { enabled: true, type: "percent", value: 10 },
      samplePricePaise: 49900,
    });
    // ₹49.90 (offer) + ₹99.80 (a 20% code) off ₹499.
    expect(text).toContain("with a 20% code: the patient pays ₹349.30");
  });

  it("leaves the example out rather than inventing a price", () => {
    const text = firstTimerPromoWarning({ stacking: "largest", offer, samplePricePaise: null });
    expect(text).not.toContain("For example");
    expect(text.endsWith("Continue?")).toBe(true);
  });
});
