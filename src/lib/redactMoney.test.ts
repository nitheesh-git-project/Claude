import { describe, expect, it } from "vitest";
import {
  ALL_MONEY_FIELDS,
  SESSION_MONEY_FIELDS,
  moneyFor,
  redactAllMoney,
  redactMoney,
} from "@/lib/redactMoney";

const row = {
  id: "a1",
  status: "completed",
  payment_status: "paid",
  refund_status: null,
  amount_paid_paise: 150000,
  refund_amount_paise: 50000,
  razorpay_payment_id: "pay_123",
  discount_paise: 20000,
  discount_reason: "Goodwill after a late start",
  therapist_payout_amount_paise: 90000,
  therapist_share_percent_at_completion: 60,
};

describe("redactMoney (Sessions screens)", () => {
  it("nulls the books' side and keeps what managing a session needs", () => {
    const out = redactMoney(row);
    expect(out.discount_paise).toBeNull();
    expect(out.discount_reason).toBeNull();
    expect(out.therapist_payout_amount_paise).toBeNull();
    expect(out.therapist_share_percent_at_completion).toBeNull();
    // The cancel dialog says what goes back to the patient.
    expect(out.amount_paid_paise).toBe(150000);
    expect(out.refund_amount_paise).toBe(50000);
    expect(out.razorpay_payment_id).toBe("pay_123");
    expect(out.payment_status).toBe("paid");
  });

  it("adds no field the row did not have, and leaves the original alone", () => {
    expect(Object.keys(redactMoney(row)).sort()).toEqual(Object.keys(row).sort());
    expect(row.discount_paise).toBe(20000);
  });
});

describe("redactAllMoney (Delivery)", () => {
  it("nulls every amount and keeps statuses", () => {
    const out = redactAllMoney(row);
    expect(out.amount_paid_paise).toBeNull();
    expect(out.refund_amount_paise).toBeNull();
    expect(out.razorpay_payment_id).toBeNull();
    expect(out.therapist_payout_amount_paise).toBeNull();
    expect(out.status).toBe("completed");
    expect(out.payment_status).toBe("paid");
  });

  it("covers every Sessions field too", () => {
    for (const f of SESSION_MONEY_FIELDS) expect(ALL_MONEY_FIELDS).toContain(f);
  });

  it("names no status field as money", () => {
    for (const f of ALL_MONEY_FIELDS) expect(f).not.toMatch(/_status$/);
  });
});

describe("moneyFor", () => {
  it("passes rows through for a viewer with Money access", () => {
    expect(moneyFor([row], true, "all")[0].amount_paid_paise).toBe(150000);
  });

  it("redacts at the level asked for a viewer without it", () => {
    expect(moneyFor([row], false)[0].discount_paise).toBeNull();
    expect(moneyFor([row], false)[0].amount_paid_paise).toBe(150000);
    expect(moneyFor([row], false, "all")[0].amount_paid_paise).toBeNull();
  });
});
