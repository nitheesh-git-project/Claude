import { describe, expect, it } from "vitest";
import { adminCashLimitFlag, cashLimitSettingMessage, cashLimitState, normaliseCashLimitPaise, therapistRemittancePrompt } from "./cashHeldLimit";

describe("normaliseCashLimitPaise", () => {
  it("keeps a whole number of paise from one up and drops the rest", () => {
    expect(normaliseCashLimitPaise(500_000)).toBe(500_000);
    expect(normaliseCashLimitPaise(1)).toBe(1);
    for (const bad of [0, -5, 1.5, NaN, null, undefined, "5000"]) expect(normaliseCashLimitPaise(bad)).toBeNull();
  });
});

describe("cashLimitState", () => {
  it("has no state without a limit", () => {
    expect(cashLimitState(10_000_000, null)).toBe("no_limit");
  });

  it("steps ok, near at 80 per cent, then over at the limit itself", () => {
    expect(cashLimitState(0, 500_000)).toBe("ok");
    expect(cashLimitState(399_999, 500_000)).toBe("ok");
    expect(cashLimitState(400_000, 500_000)).toBe("near");
    expect(cashLimitState(499_999, 500_000)).toBe("near");
    expect(cashLimitState(500_000, 500_000)).toBe("over");
    expect(cashLimitState(900_000, 500_000)).toBe("over");
  });

  it("reads a negative holding as nothing held", () => {
    expect(cashLimitState(-100, 500_000)).toBe("ok");
  });
});

describe("what each side is told", () => {
  it("prompts the therapist only near or over", () => {
    expect(therapistRemittancePrompt(100_000, 500_000)).toBeNull();
    expect(therapistRemittancePrompt(450_000, null)).toBeNull();
    expect(therapistRemittancePrompt(450_000, 500_000)).toMatch(/close to the ₹5,000 limit/);
    expect(therapistRemittancePrompt(520_000, 500_000)).toMatch(/holding ₹5,200 .* over the ₹5,000 limit/);
  });

  it("flags the admin ledger the same way", () => {
    expect(adminCashLimitFlag(100, 500_000)).toBeNull();
    expect(adminCashLimitFlag(450_000, 500_000)).toEqual({ label: "Near the cash limit", tone: "warn" });
    expect(adminCashLimitFlag(500_000, 500_000)).toEqual({ label: "Over the cash limit", tone: "bad" });
  });

  it("says what a saved limit means", () => {
    expect(cashLimitSettingMessage(null)).toMatch(/no limit/);
    expect(cashLimitSettingMessage(500_000)).toMatch(/₹5,000 or more/);
  });
});
