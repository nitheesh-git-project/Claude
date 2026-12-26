import { describe, expect, it } from "vitest";
import { hospitalBalance } from "@/lib/hospitalPayouts";

const s = (id: string, partnerCutPaise: number) => ({ id, partnerCutPaise });
const p = (appointment_id: string, amount_paise: number) => ({ appointment_id, amount_paise });
const sum = (rows: { amount_paise: number }[]) => rows.reduce((t, r) => t + r.amount_paise, 0);

describe("hospitalBalance", () => {
  it("owes the share of every delivered session until it is paid", () => {
    const b = hospitalBalance([s("a", 20_000), s("b", 15_000)], []);
    expect(b).toMatchObject({ earnedPaise: 35_000, paidPaise: 0, toPayPaise: 35_000, overpaidPaise: 0 });
    expect(sum(b.paymentLines)).toBe(35_000);
    expect(b.payBySession.get("a")).toBe("due");
  });

  it("owes only what is new after a payment", () => {
    const b = hospitalBalance([s("a", 20_000), s("b", 15_000)], [p("a", 20_000)]);
    expect(b.toPayPaise).toBe(15_000);
    expect(b.paymentLines).toEqual([p("b", 15_000)]);
    expect(b.payBySession.get("a")).toBe("paid");
  });

  it("takes a refund made after the payment off the next one", () => {
    const b = hospitalBalance([s("a", 15_000), s("b", 15_000)], [p("a", 20_000)]);
    expect(b.toPayPaise).toBe(10_000);
    expect(b.takenBackPaise).toBe(5_000);
    expect(sum(b.paymentLines)).toBe(10_000);
    expect(b.payBySession.get("a")).toBe("paid");
    // The payment that settles it leaves nothing on either session.
    const after = hospitalBalance([s("a", 15_000), s("b", 15_000)], [p("a", 20_000), ...b.paymentLines]);
    expect(after).toMatchObject({ toPayPaise: 0, overpaidPaise: 0, paymentLines: [] });
  });

  it("never asks a hospital for money: an overpayment waits", () => {
    const b = hospitalBalance([s("a", 0)], [p("a", 20_000)]);
    expect(b).toMatchObject({ toPayPaise: 0, overpaidPaise: 20_000 });
  });

  it("does not pay a session twice when it is reopened and completed again", () => {
    expect(hospitalBalance([], [p("a", 20_000)]).overpaidPaise).toBe(20_000);
    expect(hospitalBalance([s("a", 20_000)], [p("a", 20_000)])).toMatchObject({ toPayPaise: 0, overpaidPaise: 0 });
  });

  it("writes no line for a session that earned nothing", () => {
    const b = hospitalBalance([s("a", 0)], []);
    expect(b.paymentLines).toEqual([]);
    expect(b.payBySession.get("a")).toBe("none");
  });

  it("counts a session once however many times it is read", () => {
    expect(hospitalBalance([s("a", 100), s("a", 100)], []).earnedPaise).toBe(100);
  });
});
