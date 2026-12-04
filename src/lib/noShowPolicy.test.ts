import { describe, expect, it } from "vitest";
import {
  disputeReasonProblem,
  disputeState,
  excuseKindFor,
  excuseReasonProblem,
  isExcuseOutcome,
  noShowPolicyLines,
  noShowPolicyShort,
  scaledNoShowSharePercent,
} from "./noShowPolicy";

describe("scaledNoShowSharePercent", () => {
  it("leaves the rate alone at 100", () => expect(scaledNoShowSharePercent(60, 100)).toBe(60));
  it("halves it at 50", () => expect(scaledNoShowSharePercent(60, 50)).toBe(30));
  it("pays nothing at 0", () => expect(scaledNoShowSharePercent(60, 0)).toBe(0));
  it("rounds to two places", () => expect(scaledNoShowSharePercent(33.33, 33)).toBe(11));
  it("cannot scale a therapist with no stored rate", () => expect(scaledNoShowSharePercent(null, 50)).toBeNull());
  it("clamps an out-of-range policy", () => {
    expect(scaledNoShowSharePercent(60, 250)).toBe(60);
    expect(scaledNoShowSharePercent(60, -5)).toBe(0);
  });
});

describe("excuseKindFor", () => {
  const base = {
    package_purchase_id: null,
    home_visit_purchase_id: null,
    payment_terms: null,
    payment_status: null,
    amount_paid_paise: null,
    amount_due_paise: null,
  };
  it("returns a package credit before anything else", () =>
    expect(excuseKindFor({ ...base, package_purchase_id: "p", payment_status: "paid", amount_paid_paise: 100 })).toEqual({ kind: "package", purchaseId: "p" }));
  it("returns a home-visit credit", () =>
    expect(excuseKindFor({ ...base, home_visit_purchase_id: "h" })).toEqual({ kind: "home_visit", purchaseId: "h" }));
  it("treats pay later as owed, not paid", () =>
    expect(excuseKindFor({ ...base, payment_terms: "pay_later", amount_due_paise: 120000 })).toEqual({ kind: "pay_later", amountDuePaise: 120000 }));
  it("refunds a pay-later session once it has been settled", () =>
    expect(excuseKindFor({ ...base, payment_terms: "pay_later", payment_status: "paid", amount_paid_paise: 120000, amount_due_paise: 120000 })).toEqual({ kind: "paid", amountPaidPaise: 120000 }));
  it("refunds a direct payment", () =>
    expect(excuseKindFor({ ...base, payment_status: "paid", amount_paid_paise: 90000 })).toEqual({ kind: "paid", amountPaidPaise: 90000 }));
  it("owes nothing when nothing was paid", () => expect(excuseKindFor(base)).toEqual({ kind: "unpaid" }));
});

describe("disputeState", () => {
  const H = 3_600_000;
  const open = { noShow: true, excused: false, disputed: false, completedAtMs: 1_000 * H, nowMs: 1_010 * H, windowHours: 48 };
  it("is open inside the window", () => expect(disputeState(open)).toEqual({ open: true, closesAtMs: 1_048 * H }));
  it("closes at the boundary", () => expect(disputeState({ ...open, nowMs: 1_048 * H })).toEqual({ open: false, reason: "closed" }));
  it("is off at 0 hours", () => expect(disputeState({ ...open, windowHours: 0 })).toEqual({ open: false, reason: "off" }));
  it("is once only", () => expect(disputeState({ ...open, disputed: true })).toEqual({ open: false, reason: "already_disputed" }));
  it("is moot once excused", () => expect(disputeState({ ...open, excused: true })).toEqual({ open: false, reason: "excused" }));
  it("is not a thing for a normal session", () => expect(disputeState({ ...open, noShow: false })).toEqual({ open: false, reason: "not_a_no_show" }));
  it("is never open when the time is unknown", () => expect(disputeState({ ...open, completedAtMs: null })).toEqual({ open: false, reason: "unknown_time" }));
});

describe("text", () => {
  it("validates reasons", () => {
    expect(excuseReasonProblem("ok")).not.toBeNull();
    expect(excuseReasonProblem("Hospital emergency")).toBeNull();
    expect(excuseReasonProblem("x".repeat(501))).not.toBeNull();
    expect(disputeReasonProblem(undefined)).not.toBeNull();
    expect(disputeReasonProblem("I was in the room")).toBeNull();
  });
  it("knows its outcomes", () => {
    expect(isExcuseOutcome("refunded")).toBe(true);
    expect(isExcuseOutcome("cash")).toBe(false);
  });
  it("states the dispute window in the policy copy", () => {
    expect(noShowPolicyShort(48)).toContain("48 hours");
    expect(noShowPolicyShort(0)).not.toContain("dispute");
    expect(noShowPolicyLines({ therapistSharePercent: 100, disputeHours: 1 }).join(" ")).toContain("1 hour ");
  });
});
