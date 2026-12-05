import { describe, expect, it } from "vitest";
import { findSurplusCaptures, type CaptureEventRow } from "./duplicatePayments";

const ev = (paymentId: string | null, over: Partial<CaptureEventRow> = {}): CaptureEventRow => ({
  paymentId,
  orderId: "order_1",
  amountPaise: 199900,
  receivedAt: "2026-12-05T10:00:00Z",
  ...over,
});

describe("findSurplusCaptures", () => {
  it("is empty when every captured payment has a payments row", () => {
    expect(findSurplusCaptures([ev("pay_1")], new Set(["pay_1"]), [])).toEqual([]);
  });

  it("flags a captured payment the app never recorded", () => {
    const found = findSurplusCaptures([ev("pay_1"), ev("pay_2")], new Set(["pay_1"]), []);
    expect(found).toEqual([
      { razorpayPaymentId: "pay_2", razorpayOrderId: "order_1", amountPaise: 199900, receivedAt: "2026-12-05T10:00:00Z" },
    ]);
  });

  it("reports one payment once however many events carried it", () => {
    const found = findSurplusCaptures(
      [ev("pay_2", { receivedAt: "2026-12-05T10:00:00Z" }), ev("pay_2", { receivedAt: "2026-12-05T11:00:00Z" })],
      new Set(),
      []
    );
    expect(found).toHaveLength(1);
    expect(found[0].receivedAt).toBe("2026-12-05T11:00:00Z");
  });

  it("lists the newest first", () => {
    const found = findSurplusCaptures(
      [ev("pay_a", { receivedAt: "2026-12-01T00:00:00Z" }), ev("pay_b", { receivedAt: "2026-12-04T00:00:00Z" })],
      new Set(),
      []
    );
    expect(found.map((f) => f.razorpayPaymentId)).toEqual(["pay_b", "pay_a"]);
  });

  it("clears once the payment has been refunded in full", () => {
    const refunds = [{ paymentId: "pay_2", amountPaise: 199900, status: "processed" }];
    expect(findSurplusCaptures([ev("pay_2")], new Set(), refunds)).toEqual([]);
  });

  it("does not clear on a partial, pending or failed refund", () => {
    for (const refund of [
      { paymentId: "pay_2", amountPaise: 100, status: "processed" },
      { paymentId: "pay_2", amountPaise: 199900, status: "pending" },
      { paymentId: "pay_2", amountPaise: 199900, status: "failed" },
    ]) {
      expect(findSurplusCaptures([ev("pay_2")], new Set(), [refund])).toHaveLength(1);
    }
  });

  it("adds partial refunds up", () => {
    const refunds = [
      { paymentId: "pay_2", amountPaise: 100000, status: "processed" },
      { paymentId: "pay_2", amountPaise: 99900, status: "processed" },
    ];
    expect(findSurplusCaptures([ev("pay_2")], new Set(), refunds)).toEqual([]);
  });

  it("never clears a payment whose amount the event did not carry", () => {
    const refunds = [{ paymentId: "pay_2", amountPaise: 199900, status: "processed" }];
    expect(findSurplusCaptures([ev("pay_2", { amountPaise: null })], new Set(), refunds)).toHaveLength(1);
  });

  it("ignores events with no payment id", () => {
    expect(findSurplusCaptures([ev(null)], new Set(), [])).toEqual([]);
  });
});
