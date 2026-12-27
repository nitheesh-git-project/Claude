import { describe, expect, it } from "vitest";
import { refundJobs, type RefundSession, type ReportedRefund } from "./refundQueue";

const session = (over: Partial<RefundSession>): RefundSession => ({
  appointmentId: "a1",
  sessionCode: "SS0001",
  patientId: "p1",
  slotTime: null,
  refundStatus: "manual_pending",
  amountPaise: 50_000,
  reason: null,
  ...over,
});
const refund = (over: Partial<ReportedRefund>): ReportedRefund => ({
  refundId: "rfnd_1",
  status: "processed",
  source: "razorpay",
  applied: "applied",
  appointmentId: null,
  reviewedAt: null,
  ...over,
});

describe("refundJobs", () => {
  it("lists cash to hand back, and nothing for a refund that is done", () => {
    expect(refundJobs([session({}), session({ appointmentId: "a2", refundStatus: "processed" })], [refund({})])).toEqual([
      { kind: "hand_back", session: session({}) },
    ]);
  });

  it("lists a failed refund once, though the session and Razorpay both say so", () => {
    const failed = session({ refundStatus: "failed" });
    const reported = refund({ status: "failed", source: "app", appointmentId: "a1" });
    expect(refundJobs([failed], [reported])).toEqual([{ kind: "failed", session: failed, refund: reported }]);
  });

  it("drops a failed refund once somebody has dealt with it, or it was sent again", () => {
    const reported = refund({ status: "failed", source: "app", appointmentId: "a1" });
    expect(refundJobs([session({ refundStatus: "failed" })], [{ ...reported, reviewedAt: "2026-12-01" }])).toEqual([]);
    expect(refundJobs([], [reported])).toEqual([]);
  });

  it("keeps a failed refund Razorpay never took on", () => {
    expect(refundJobs([session({ refundStatus: "failed" })], [])).toHaveLength(1);
  });

  it("asks a person to match a refund made on Razorpay for a programme", () => {
    expect(refundJobs([], [refund({ applied: "needs_review" })])).toEqual([
      { kind: "look", refund: refund({ applied: "needs_review" }) },
    ]);
    expect(refundJobs([], [refund({ applied: "needs_review", reviewedAt: "2026-12-01" })])).toEqual([]);
  });
});
