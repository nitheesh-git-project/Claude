import { describe, expect, it } from "vitest";
import { isCashAtTheDoor, paymentAllowsTherapistCompletion } from "./completionPaymentRule";

describe("paymentAllowsTherapistCompletion", () => {
  it("lets a paid session close", () => {
    expect(paymentAllowsTherapistCompletion({ payment_status: "paid" })).toBe(true);
  });

  it("lets a session drawn from a package credit close", () => {
    expect(paymentAllowsTherapistCompletion({ payment_status: "unpaid", package_purchase_id: "p" })).toBe(true);
  });

  it("lets a prepaid home-visit programme's visit close", () => {
    expect(paymentAllowsTherapistCompletion({ payment_status: "unpaid", home_visit_purchase_id: "h", payment_method: null })).toBe(true);
  });

  it("lets a pay-later session close", () => {
    expect(paymentAllowsTherapistCompletion({ payment_status: "unpaid", payment_terms: "pay_later" })).toBe(true);
  });

  it("refuses a cash home visit until the cash is recorded", () => {
    const visit = { payment_status: "unpaid", payment_method: "cash", home_visit_purchase_id: "h" };
    expect(isCashAtTheDoor(visit)).toBe(true);
    expect(paymentAllowsTherapistCompletion(visit)).toBe(false);
    expect(paymentAllowsTherapistCompletion({ ...visit, cash_collected_at: "2026-01-01T00:00:00Z" })).toBe(true);
    expect(paymentAllowsTherapistCompletion({ ...visit, payment_status: "paid" })).toBe(true);
  });

  it("refuses an unpaid single session with nothing behind it", () => {
    expect(paymentAllowsTherapistCompletion({ payment_status: "unpaid" })).toBe(false);
  });
});
