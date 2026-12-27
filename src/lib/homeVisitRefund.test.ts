import { describe, expect, it } from "vitest";
import { visitRefundsOnCancel } from "@/lib/homeVisitRefund";

const single = {
  visit_count: 1,
  payment_mode: "prepaid",
  payment_status: "paid",
  amount_paid_paise: 200_000,
  status: "active",
};

describe("visitRefundsOnCancel", () => {
  it("refunds a visit bought on its own", () => {
    expect(visitRefundsOnCancel(single, 0)).toBe(true);
  });

  it("still refunds it when the purchase ran past its validity", () => {
    expect(visitRefundsOnCancel({ ...single, status: "expired" }, 0)).toBe(true);
  });

  it("keeps a visit from a pack on the pack", () => {
    expect(visitRefundsOnCancel({ ...single, visit_count: 6 }, 0)).toBe(false);
  });

  it("sends nothing for cash, unpaid or free visits", () => {
    expect(visitRefundsOnCancel({ ...single, payment_mode: "cash_on_visit" }, 0)).toBe(false);
    expect(visitRefundsOnCancel({ ...single, payment_status: "unpaid" }, 0)).toBe(false);
    expect(visitRefundsOnCancel({ ...single, amount_paid_paise: 0 }, 0)).toBe(false);
  });

  it("never refunds twice, nor a visit that was delivered and given back", () => {
    expect(visitRefundsOnCancel({ ...single, status: "refunded" }, 0)).toBe(false);
    expect(visitRefundsOnCancel(single, 1)).toBe(false);
    expect(visitRefundsOnCancel(null, 0)).toBe(false);
  });
});
