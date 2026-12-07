import { describe, expect, it } from "vitest";
import { bookingCopy, effectiveBookingLocale, hindiOffered, isBookingLocale } from "./bookingCopy";
import { requestedTimeNotice } from "./clinicPromises";
import { holdLine } from "./bookingHold";
import { stepOneBlocker } from "./bookingStepOne";

const en = bookingCopy("en");
const hi = bookingCopy("hi");

describe("booking wizard copy", () => {
  it("English is the words the wizard always used", () => {
    expect(en.stepOf(2)).toBe("Step 2 of 3");
    expect(en.requestNotice(4)).toBe(requestedTimeNotice(4));
    expect(en.hold(545)).toBe(holdLine(545));
    expect(en.payNow("₹1,200")).toBe("Pay ₹1,200 Now");
    expect(en.leadTime(1)).toBe("(at least 1 hour from now)");
  });

  it("Hindi has every entry, and every function answers", () => {
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(hi[key], key).not.toBeUndefined();
    }
    expect(hi.stepOf(3)).toBe("चरण 3 / 3");
    expect(hi.requestNotice(4)).toContain("4 घंटे");
    expect(hi.hold(545)).toContain("9:05");
    expect(hi.hold(0)).toContain("ख़त्म");
    expect(hi.nextSteps(4, 15)).toHaveLength(3);
    expect(hi.payNow("₹1,200")).toContain("₹1,200");
  });

  it("each language's switch points at the other", () => {
    expect(en.switchToLang).toBe("hi");
    expect(hi.switchToLang).toBe("en");
  });

  it("Hindi blocks Continue exactly when English does, for the same reason", () => {
    const cases = [
      { serviceChosen: false, dateKey: "2026-12-10", hour: 10 as const, language: "Hindi", languageCount: 2 },
      { serviceChosen: true, dateKey: "", hour: 10 as const, language: "Hindi", languageCount: 2 },
      { serviceChosen: true, dateKey: "2026-12-10", hour: "" as const, language: "Hindi", languageCount: 2 },
      { serviceChosen: true, dateKey: "2026-12-10", hour: 10 as const, language: "", languageCount: 2 },
      { serviceChosen: true, dateKey: "2026-12-10", hour: 10 as const, language: "", languageCount: 1 },
    ];
    const reasons = new Set<string>();
    for (const c of cases) {
      expect(hi.blocker(c) === null).toBe(stepOneBlocker(c) === null);
      const said = hi.blocker(c);
      if (said) reasons.add(said);
    }
    expect(reasons.size).toBe(4);
  });

  it("only en and hi are locales", () => {
    expect(isBookingLocale("hi")).toBe(true);
    expect(isBookingLocale("ta")).toBe(false);
    expect(isBookingLocale(null)).toBe(false);
  });

  it("legal text is flagged as English only in Hindi", () => {
    expect(en.legalInEnglish).toBeNull();
    expect(hi.legalInEnglish).toBeTruthy();
  });
});

describe("Hindi is offered only in India, and only while the clinic allows it", () => {
  it("a visitor in India sees the switch while it is on", () => {
    expect(hindiOffered({ enabled: true, country: "IN", countryKnown: true })).toBe(true);
    expect(hindiOffered({ enabled: true, country: "in", countryKnown: true })).toBe(true);
  });

  it("anywhere else, or with the switch off, there is no Hindi", () => {
    expect(hindiOffered({ enabled: true, country: "US", countryKnown: true })).toBe(false);
    expect(hindiOffered({ enabled: true, country: "AE", countryKnown: true })).toBe(false);
    expect(hindiOffered({ enabled: false, country: "IN", countryKnown: true })).toBe(false);
    expect(hindiOffered({ enabled: true, country: null, countryKnown: true })).toBe(false);
  });

  it("nothing is offered before the country is known, so the switch never flashes", () => {
    expect(hindiOffered({ enabled: true, country: "IN", countryKnown: false })).toBe(false);
  });

  it("a remembered Hindi choice reads English once Hindi is not offered", () => {
    expect(effectiveBookingLocale("hi", true)).toBe("hi");
    expect(effectiveBookingLocale("hi", false)).toBe("en");
    expect(effectiveBookingLocale("en", true)).toBe("en");
  });
});
