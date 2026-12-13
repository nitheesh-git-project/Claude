import { describe, expect, it } from "vitest";
import { refundNextSteps, type RefundAttentionRow } from "./refundAttention";

const row: RefundAttentionRow = {
  status: "processed",
  source: "razorpay",
  applied: "applied",
  against: "session",
  patientId: "p1",
  sessionCode: "SS0001",
};

describe("refundNextSteps", () => {
  it("has nothing to say about a refund that needs no one", () => {
    expect(refundNextSteps(row)).toBeNull();
  });

  it("a refund the bank failed: pay them back another way, then mark it", () => {
    const next = refundNextSteps({ ...row, status: "failed", source: "app" })!;
    expect(next.steps[0]).toMatch(/card or bank account/);
    expect(next.steps.at(-1)).toMatch(/mark it dealt with/);
    expect(next.link?.href).toContain("view=session%3ASS0001");
  });

  it("a website refund on a programme: cancel what it paid back", () => {
    const next = refundNextSteps({ ...row, applied: "needs_review", against: "programme", sessionCode: null })!;
    expect(next.steps[1]).toMatch(/Cancel the sessions the refund paid back/);
    expect(next.link).toEqual({ label: "Open the patient", href: "/admin/dashboard/patients/p1" });
  });

  it("a refund on a payment with no booking: look it up on Razorpay", () => {
    const next = refundNextSteps({ ...row, applied: "needs_review", against: null, patientId: null, sessionCode: null })!;
    expect(next.steps[0]).toMatch(/Razorpay dashboard/);
    expect(next.link).toBeNull();
  });
});
