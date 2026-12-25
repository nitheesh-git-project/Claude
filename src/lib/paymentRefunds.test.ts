import { describe, expect, it } from "vitest";
import { everyRefund, refundsByPayment, refundsFor, withRefunds, type MirrorRefundRow, type SessionRefundRow } from "./paymentRefunds";

const mirrorRow = (over: Partial<MirrorRefundRow> = {}): MirrorRefundRow => ({
  razorpay_refund_id: "rfnd_A",
  razorpay_payment_id: "pay_1",
  amount_paise: 10000,
  status: "processed",
  source: "razorpay",
  at: "2026-11-11T16:50:46Z",
  ...over,
});

const sessionRow = (over: Partial<SessionRefundRow> = {}): SessionRefundRow => ({
  razorpay_payment_id: "pay_1",
  refund_status: "processed",
  refund_amount_paise: 10000,
  refunded_at: "2026-11-11T16:50:46Z",
  refund_id: "rfnd_A",
  ...over,
});

describe("refundsByPayment", () => {
  it("does not count a refund twice when the mirror applied it to the session", () => {
    const r = refundsFor(refundsByPayment([mirrorRow()], [sessionRow()]), "pay_1");
    expect(r.refundedPaise).toBe(10000);
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]).toMatchObject({ refundId: "rfnd_A", status: "processed", madeOn: "razorpay" });
  });

  it("adds up several partial refunds on one payment", () => {
    const r = refundsFor(
      refundsByPayment(
        [mirrorRow(), mirrorRow({ razorpay_refund_id: "rfnd_B", amount_paise: 5000, source: "app", at: "2026-11-12T00:00:00Z" })],
        [sessionRow({ refund_amount_paise: 15000, refund_id: "rfnd_B" })]
      ),
      "pay_1"
    );
    expect(r.refundedPaise).toBe(15000);
    expect(r.lines.map((l) => l.refundId)).toEqual(["rfnd_A", "rfnd_B"]);
  });

  it("keeps a refund made before the mirror existed, from the session's own columns", () => {
    const r = refundsFor(refundsByPayment([], [sessionRow({ refund_id: "rfnd_OLD" })]), "pay_1");
    expect(r.refundedPaise).toBe(10000);
    expect(r.lines[0]).toMatchObject({ refundId: "rfnd_OLD", madeOn: null });
  });

  it("covers a programme payment that has no session at all", () => {
    const r = refundsFor(refundsByPayment([mirrorRow({ razorpay_payment_id: "pay_pkg" })], []), "pay_pkg");
    expect(r.refundedPaise).toBe(10000);
  });

  it("separates in-progress and failed refunds from money that went back", () => {
    const r = refundsFor(
      refundsByPayment(
        [mirrorRow({ status: "created" }), mirrorRow({ razorpay_refund_id: "rfnd_F", status: "failed" })],
        []
      ),
      "pay_1"
    );
    expect(r.refundedPaise).toBe(0);
    expect(r.inProgressPaise).toBe(10000);
    expect(r.failed).toBe(true);
  });

  it("answers nothing for a payment with no refunds", () => {
    expect(refundsFor(refundsByPayment([], []), "pay_x")).toEqual({
      refundedPaise: 0,
      inProgressPaise: 0,
      failed: false,
      lines: [],
    });
    expect(refundsFor(new Map(), null).refundedPaise).toBe(0);
  });
});

describe("withRefunds", () => {
  const payment = { status: "captured", amount_paise: 10000, captured_amount_paise: 10000, refunded_paise: 0, razorpay_payment_id: "pay_1" };
  const map = (paise: number, status = "processed") => refundsByPayment([mirrorRow({ amount_paise: paise, status })], []);

  it("reads a payment whose money all went back as refunded", () => {
    expect(withRefunds(payment, map(10000))).toMatchObject({ status: "refunded", refunded_paise: 10000 });
  });

  it("reads some of it back as part refunded", () => {
    expect(withRefunds(payment, map(3000))).toMatchObject({ status: "partially_refunded", refunded_paise: 3000 });
  });

  it("leaves a payment alone when nothing has gone back yet", () => {
    expect(withRefunds(payment, map(10000, "pending"))).toBe(payment);
    expect(withRefunds(payment, map(10000, "failed"))).toBe(payment);
    expect(withRefunds({ ...payment, razorpay_payment_id: "pay_2" }, map(10000)).status).toBe("captured");
  });

  it("never turns a payment that was not captured into a refund", () => {
    expect(withRefunds({ ...payment, status: "failed" }, map(10000)).status).toBe("failed");
  });
});

describe("everyRefund", () => {
  const listed = {
    razorpay_refund_id: "rfnd_1",
    amount_paise: 50000,
    status: "processed",
    appointment_id: "a1",
    patient_id: "p1",
    first_seen_at: "2026-12-01T10:00:00Z",
    processed_at: "2026-12-01T10:00:00Z",
    failed_at: null,
    gateway_created_at: null,
  };
  const session = (over: Record<string, unknown> = {}) => ({
    id: "a2",
    patient_id: "p2",
    razorpay_payment_id: "pay_2" as string | null,
    refund_id: null as string | null,
    refund_status: "processed",
    refund_amount_paise: 100000,
    amount_paid_paise: 100000,
    refunded_at: null as string | null,
    cancelled_at: "2026-12-03T09:00:00Z" as string | null,
    ...over,
  });

  it("adds the ones only a session remembers, dated by the nearest day known", () => {
    const all = everyRefund([listed], [session() as never]);
    expect(all).toHaveLength(2);
    expect(all[1]).toMatchObject({ amount_paise: 100000, appointment_id: "a2", patient_id: "p2", processed_at: "2026-12-03T09:00:00Z", byHand: false });
  });

  it("never counts one twice: covered by the session or by the refund's own id", () => {
    expect(everyRefund([listed], [session({ id: "a1" }) as never])).toHaveLength(1);
    expect(everyRefund([{ ...listed, appointment_id: null as string | null }], [session({ refund_id: "rfnd_1" }) as never])).toHaveLength(1);
  });

  it("leaves out a refund that has not gone back, and marks one made by hand", () => {
    expect(everyRefund([], [session({ refund_status: "failed", refund_amount_paise: null }) as never])).toEqual([]);
    expect(everyRefund([], [session({ razorpay_payment_id: null }) as never])[0].byHand).toBe(true);
  });
});
