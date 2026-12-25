import type { HospitalSessionLine } from "@/lib/hospitalEarnings";

/**
 * What a referring hospital has earned, been paid and is still owed.
 *
 * Dependency-free. The hospital's Earnings screen, the admin's Pay hospitals
 * screen, the request route and the route that records a payment all read
 * `hospitalBalance`, so the figure a hospital asks for is the figure the Pay
 * button records.
 *
 * What is left on a session is its share today less everything already paid on
 * it. A refund after a payment makes that negative, and it comes off the next
 * payment; a session reopened and completed again is not paid twice.
 */

/** What one payment put on one session (hospital_payout_lines). */
export type HospitalPaidLine = { appointment_id: string; amount_paise: number };

export type HospitalPaymentLine = { appointment_id: string; amount_paise: number };

export type HospitalSessionPay = "paid" | "due" | "none";

export type HospitalBalance = {
  /** The hospital's share of every delivered session, net of refunds. */
  earnedPaise: number;
  /** Everything paid so far. */
  paidPaise: number;
  /** What to pay now. Never negative. */
  toPayPaise: number;
  /** Paid more than earned, after a refund: comes off the next payment. */
  overpaidPaise: number;
  /** Refunds on sessions already paid for, inside `toPayPaise` already. */
  takenBackPaise: number;
  /** The rows a payment made now would write; their sum is `toPayPaise` when
   *  that is above zero. */
  paymentLines: HospitalPaymentLine[];
  /** Where each earning session stands. */
  payBySession: Map<string, HospitalSessionPay>;
};

export function hospitalBalance(
  sessions: Pick<HospitalSessionLine, "id" | "partnerCutPaise">[],
  paidLines: HospitalPaidLine[]
): HospitalBalance {
  const paidBySession = new Map<string, number>();
  for (const l of paidLines) {
    paidBySession.set(l.appointment_id, (paidBySession.get(l.appointment_id) ?? 0) + l.amount_paise);
  }

  const paymentLines: HospitalPaymentLine[] = [];
  const payBySession = new Map<string, HospitalSessionPay>();
  let earnedPaise = 0;
  let paidPaise = 0;
  let takenBackPaise = 0;

  const seen = new Set<string>();
  const add = (id: string, cut: number) => {
    const paid = paidBySession.get(id) ?? 0;
    earnedPaise += cut;
    paidPaise += paid;
    const rest = cut - paid;
    if (rest !== 0) paymentLines.push({ appointment_id: id, amount_paise: rest });
    if (rest < 0) takenBackPaise -= rest;
    payBySession.set(id, rest > 0 ? "due" : paid > 0 ? "paid" : "none");
  };
  for (const s of sessions) {
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    add(s.id, s.partnerCutPaise);
  }
  // Paid for, and no longer earning: a session an admin reopened.
  for (const id of paidBySession.keys()) if (!seen.has(id)) add(id, 0);

  const rest = earnedPaise - paidPaise;
  return {
    earnedPaise,
    paidPaise,
    toPayPaise: Math.max(0, rest),
    overpaidPaise: Math.max(0, -rest),
    takenBackPaise,
    paymentLines,
    payBySession,
  };
}
