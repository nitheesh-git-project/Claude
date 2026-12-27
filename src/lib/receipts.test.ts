import { describe, expect, it } from "vitest";
import { buildPatientReceipts, type PatientReceiptAppointment } from "@/lib/receipts";

const visit = {
  id: "v1",
  status: "cancelled",
  payment_status: "paid",
  paid_at: "2026-12-24T06:00:00Z",
  slot_time: "2027-02-05T04:30:00Z",
  amount_paid_paise: 200_000,
  refund_status: null,
  refund_amount_paise: null,
  package_purchase_id: null,
} as unknown as PatientReceiptAppointment;

const receiptFor = (row: Partial<PatientReceiptAppointment>) =>
  buildPatientReceipts([{ ...visit, ...row }], [], [], new Map())[0];

describe("a refunded booking's receipt", () => {
  it("never shows less paid than went back: a home visit's travel is refunded with it", () => {
    expect(receiptFor({ refund_status: "processed", refund_amount_paise: 249_900 }).amountPaise).toBe(249_900);
  });

  it("keeps what was paid when only part of it went back, or nothing did", () => {
    expect(receiptFor({ refund_status: "processed", refund_amount_paise: 50_000 }).amountPaise).toBe(200_000);
    expect(receiptFor({ refund_status: "failed", refund_amount_paise: null }).amountPaise).toBe(200_000);
  });
});
