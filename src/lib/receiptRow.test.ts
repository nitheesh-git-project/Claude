import { describe, expect, it } from "vitest";
import { receiptRow } from "./receiptRow";
import type { BookingReceipt } from "./receipts";

const paid: BookingReceipt = {
  kind: "booking",
  id: "a",
  appointmentId: "a",
  packagePurchaseId: null,
  stage: "payment_confirmed",
  isPackageCovered: false,
  title: "Back pain",
  slotTime: null,
  slotTimezone: null,
  amountPaise: 150_000,
  listPricePaise: null,
  discountPaise: 0,
  discountLabel: null,
  transactionId: null,
  date: "2026-12-17T05:00:00Z",
  refund: null,
};
const refund = { label: "₹500 refunded", tone: "good" } as BookingReceipt["refund"];

describe("receiptRow", () => {
  it("calls a payment that worked Paid, before and after the session", () => {
    expect(receiptRow(paid)).toEqual({ status: "Paid", tone: "good", amount: "₹1,500", refund: null });
    expect(receiptRow({ ...paid, stage: "service_completed" }).status).toBe("Paid");
  });

  it("keeps a part refund on the row beside Paid", () => {
    const row = receiptRow({ ...paid, stage: "service_completed", refund });
    expect(row.status).toBe("Paid");
    expect(row.refund?.label).toBe("₹500 refunded");
  });

  it("says a cancelled session's refund once, as its status", () => {
    const row = receiptRow({ ...paid, stage: "refunded", refund });
    expect(row.status).toBe("₹500 refunded");
    expect(row.refund).toBeNull();
    expect(receiptRow({ ...paid, stage: "cancelled" }).status).toBe("Cancelled");
  });

  it("never prints a bare zero", () => {
    expect(receiptRow({ ...paid, amountPaise: 0, discountPaise: 150_000 })).toMatchObject({ status: "Nothing to pay", amount: "Free" });
    expect(receiptRow({ ...paid, amountPaise: 0, isPackageCovered: true })).toMatchObject({
      status: "Covered by your programme",
      amount: null,
    });
  });

  it("says a failed attempt did not go through", () => {
    const row = receiptRow({
      kind: "payment_failed",
      id: "f",
      appointmentId: null,
      packagePurchaseId: null,
      title: "Payment attempt",
      amountPaise: null,
      errorCode: null,
      errorReason: null,
      errorDescription: null,
      date: paid.date,
      transactionId: null,
      orderId: null,
    });
    expect(row).toMatchObject({ status: "Didn't go through", tone: "bad", amount: null });
  });
});
