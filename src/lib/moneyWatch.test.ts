import { describe, expect, it } from "vitest";
import {
  ageBadge,
  balanceWatch,
  captureModeVerdict,
  findStaleAuthorizations,
  isBalanceFailure,
  resolveStuckRefund,
  resolveStuckRefundAlertMinutes,
  stuckRefundQueue,
  type AuthorizationEvent,
  type RefundAttemptRow,
} from "./moneyWatch";

const NOW = Date.parse("2026-12-05T12:00:00Z");
const minutesAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();

const auth = (id: string | null, minutes: number, over: Partial<AuthorizationEvent> = {}): AuthorizationEvent => ({
  paymentId: id,
  orderId: "order_1",
  amountPaise: 49900,
  receivedAt: minutesAgo(minutes),
  ...over,
});

describe("findStaleAuthorizations (K2)", () => {
  const none = new Set<string>();

  it("leaves an authorization inside the hour alone, and flags it a minute past", () => {
    expect(findStaleAuthorizations([auth("pay_1", 59)], none, none, NOW)).toEqual([]);
    expect(findStaleAuthorizations([auth("pay_1", 60)], none, none, NOW)).toHaveLength(1);
    expect(findStaleAuthorizations([auth("pay_1", 61)], none, none, NOW)).toHaveLength(1);
  });

  it("drops a payment that was captured or settled since", () => {
    expect(findStaleAuthorizations([auth("pay_1", 120)], new Set(["pay_1"]), none, NOW)).toEqual([]);
    expect(findStaleAuthorizations([auth("pay_1", 120)], none, new Set(["pay_1"]), NOW)).toEqual([]);
  });

  it("names the payment, the order and the age, oldest first", () => {
    const found = findStaleAuthorizations([auth("pay_new", 90), auth("pay_old", 300)], none, none, NOW);
    expect(found.map((f) => f.razorpayPaymentId)).toEqual(["pay_old", "pay_new"]);
    expect(found[0]).toMatchObject({ razorpayOrderId: "order_1", amountPaise: 49900, ageMinutes: 300 });
  });

  it("counts one payment once and ignores events with no payment id", () => {
    expect(findStaleAuthorizations([auth("pay_1", 100), auth("pay_1", 200), auth(null, 200)], none, none, NOW)).toHaveLength(1);
  });

  it("honours a different limit", () => {
    expect(findStaleAuthorizations([auth("pay_1", 20)], none, none, NOW, 15)).toHaveLength(1);
  });
});

describe("captureModeVerdict (K1)", () => {
  const stale = (minutes: number) => findStaleAuthorizations([auth("pay_1", minutes)], new Set(), new Set(), NOW);

  it("is ok when nothing waits and payments are arriving", () => {
    expect(captureModeVerdict({ stale: [], latestCaptureAt: minutesAgo(5), recentActivity: true }).status).toBe("ok");
  });

  it("is unknown, not ok, when there is nothing to judge by", () => {
    expect(captureModeVerdict({ stale: [], latestCaptureAt: null, recentActivity: false }).status).toBe("unknown");
  });

  it("suspects manual capture when authorizations wait and nothing has been captured since", () => {
    const v = captureModeVerdict({ stale: stale(300), latestCaptureAt: minutesAgo(1000), recentActivity: true });
    expect(v.status).toBe("manual_suspected");
    expect(v.waiting).toBe(1);
    expect(v.detail).toMatch(/manual capture/);
  });

  it("suspects manual capture when nothing was ever captured", () => {
    expect(captureModeVerdict({ stale: stale(300), latestCaptureAt: null, recentActivity: true }).status).toBe("manual_suspected");
  });

  it("says only some are waiting when captures kept arriving", () => {
    expect(captureModeVerdict({ stale: stale(300), latestCaptureAt: minutesAgo(10), recentActivity: true }).status).toBe("some_waiting");
  });
});

const attempt = (over: Partial<RefundAttemptRow>): RefundAttemptRow => ({
  id: "a1",
  purpose: "appointment",
  subjectId: "appt_1",
  razorpayPaymentId: "pay_1",
  amountPaise: 49900,
  status: "processing",
  createdAt: minutesAgo(30),
  ...over,
});

describe("stuckRefundQueue (K3, K4)", () => {
  it("leaves a refund still in flight out", () => {
    expect(stuckRefundQueue([attempt({ createdAt: minutesAgo(9) })], NOW, 60)).toEqual([]);
  });

  it("lists a stale one with its age, and marks it over the limit only past it", () => {
    const [under] = stuckRefundQueue([attempt({ createdAt: minutesAgo(59) })], NOW, 60);
    expect(under).toMatchObject({ ageMinutes: 59, overLimit: false });
    const [at] = stuckRefundQueue([attempt({ createdAt: minutesAgo(60) })], NOW, 60);
    expect(at.overLimit).toBe(true);
    const [over] = stuckRefundQueue([attempt({ createdAt: minutesAgo(61) })], NOW, 60);
    expect(over.overLimit).toBe(true);
  });

  it("never lists a resolved attempt, and puts the oldest first", () => {
    const rows = [
      attempt({ id: "done", status: "succeeded", createdAt: minutesAgo(500) }),
      attempt({ id: "newer", createdAt: minutesAgo(30) }),
      attempt({ id: "older", createdAt: minutesAgo(300) }),
    ];
    expect(stuckRefundQueue(rows, NOW, 60).map((r) => r.id)).toEqual(["older", "newer"]);
  });
});

describe("ageBadge", () => {
  it("reads in the unit a person acts on", () => {
    expect(ageBadge(12)).toBe("12 min");
    expect(ageBadge(60)).toBe("1 h");
    expect(ageBadge(185)).toBe("3 h 5 min");
    expect(ageBadge(60 * 24)).toBe("1 day");
    expect(ageBadge(60 * 24 * 3 + 50)).toBe("3 days");
  });
});

describe("resolveStuckRefund", () => {
  it("records a refund the gateway did make", () => {
    expect(
      resolveStuckRefund({ gatewayRefunds: [{ id: "rfnd_1", amountPaise: 49900, status: "processed" }], attemptAmountPaise: 49900 })
    ).toEqual({ action: "record", gatewayRefundId: "rfnd_1" });
  });

  it("releases one the gateway never saw, or only saw fail", () => {
    expect(resolveStuckRefund({ gatewayRefunds: [], attemptAmountPaise: 49900 })).toEqual({ action: "release" });
    expect(
      resolveStuckRefund({ gatewayRefunds: [{ id: "rfnd_1", amountPaise: 49900, status: "failed" }], attemptAmountPaise: 49900 })
    ).toEqual({ action: "release" });
  });

  it("does not match a refund of another amount", () => {
    expect(resolveStuckRefund({ gatewayRefunds: [{ id: "rfnd_1", amountPaise: 100 }], attemptAmountPaise: 49900 })).toEqual({
      action: "release",
    });
  });

  it("does nothing when the gateway could not be asked", () => {
    expect(resolveStuckRefund({ gatewayRefunds: null, attemptAmountPaise: 49900 })).toEqual({ action: "unknown" });
  });
});

describe("isBalanceFailure (K6)", () => {
  it("recognises the gateway's own wording", () => {
    expect(isBalanceFailure("Your account does not have enough balance to carry out the refund operation.")).toBe(true);
    expect(isBalanceFailure("Insufficient balance in account")).toBe(true);
    expect(isBalanceFailure("insufficient funds")).toBe(true);
  });
  it("does not mistake another refusal", () => {
    expect(isBalanceFailure("The payment has been fully refunded already")).toBe(false);
    expect(isBalanceFailure("Refund amount exceeds the payment")).toBe(false);
    expect(isBalanceFailure(null)).toBe(false);
  });
});

describe("balanceWatch (K5)", () => {
  const failed = (id: string, minutes: number, detail: string, amountPaise = 10000): RefundAttemptRow =>
    attempt({ id, status: "failed", amountPaise, failureDetail: detail, createdAt: minutesAgo(minutes + 1), resolvedAt: minutesAgo(minutes) });
  const succeeded = (id: string, minutes: number): RefundAttemptRow =>
    attempt({ id, status: "succeeded", createdAt: minutesAgo(minutes + 1), resolvedAt: minutesAgo(minutes) });

  it("is fine with no refusals", () => {
    expect(balanceWatch([succeeded("s", 10)]).short).toBe(false);
  });

  it("warns on a refusal for balance and adds up what is needed", () => {
    const w = balanceWatch([failed("f1", 50, "not have enough balance", 10000), failed("f2", 20, "insufficient balance", 25000)]);
    expect(w.short).toBe(true);
    expect(w.neededPaise).toBe(35000);
    expect(w.waiting.map((x) => x.attemptId)).toEqual(["f2", "f1"]);
  });

  it("clears once a later refund went through", () => {
    expect(balanceWatch([failed("f1", 50, "not have enough balance"), succeeded("s", 10)]).short).toBe(false);
  });

  it("stays on when the success was before the refusal", () => {
    expect(balanceWatch([succeeded("s", 100), failed("f1", 10, "not have enough balance")]).short).toBe(true);
  });

  it("ignores a refusal for another reason", () => {
    expect(balanceWatch([failed("f1", 10, "payment already refunded")]).short).toBe(false);
  });
});

describe("resolveStuckRefundAlertMinutes", () => {
  it("uses the clinic's figure when usable, the default otherwise", () => {
    expect(resolveStuckRefundAlertMinutes(30)).toBe(30);
    expect(resolveStuckRefundAlertMinutes(null)).toBe(60);
    expect(resolveStuckRefundAlertMinutes(0)).toBe(60);
    expect(resolveStuckRefundAlertMinutes(4)).toBe(60);
    expect(resolveStuckRefundAlertMinutes(100000)).toBe(60);
    expect(resolveStuckRefundAlertMinutes(12.5)).toBe(60);
  });
});
