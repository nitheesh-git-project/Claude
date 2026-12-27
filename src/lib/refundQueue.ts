// Every refund that needs a person, once each, for Money -> Payments &
// refunds -> Refunds, its badge and Home's one row about it.
//
// There used to be four lists on four screens: cash to hand back (Pay
// therapists), money for a trusted patient (Patients owe), refunds the bank
// refused (Sessions) and refunds Razorpay reported (here). One refund could
// stand on two of them. No React, no database.

/** A session whose refund is waiting on somebody. */
export type RefundSession = {
  appointmentId: string;
  sessionCode: string | null;
  patientId: string;
  slotTime: string | null;
  refundStatus: string;
  amountPaise: number;
  reason: string | null;
};

/** What Razorpay reported about one refund. */
export type ReportedRefund = {
  refundId: string;
  status: string;
  source: string;
  applied: string;
  appointmentId: string | null;
  reviewedAt: string | null;
};

export type RefundJob<R extends ReportedRefund = ReportedRefund> =
  /** No card payment to reverse: somebody hands or sends it back. */
  | { kind: "hand_back"; session: RefundSession }
  /** The bank refused it. `refund` is Razorpay's row for it, when there is one. */
  | { kind: "failed"; session: RefundSession; refund: R | null }
  /** Only Razorpay's row knows of it: it needs matching up. */
  | { kind: "look"; refund: R };

const failedHere = (r: ReportedRefund) => r.status === "failed" && r.source === "app";

export function refundJobs<R extends ReportedRefund>(sessions: readonly RefundSession[], refunds: readonly R[]): RefundJob<R>[] {
  const jobs: RefundJob<R>[] = [];
  const bySession = new Map<string, R[]>();
  for (const r of refunds) {
    if (!r.appointmentId || !failedHere(r)) continue;
    bySession.set(r.appointmentId, [...(bySession.get(r.appointmentId) ?? []), r]);
  }

  const failedSessions = new Set<string>();
  for (const session of sessions) {
    if (session.refundStatus === "manual_pending") jobs.push({ kind: "hand_back", session });
    if (session.refundStatus !== "failed") continue;
    failedSessions.add(session.appointmentId);
    const reported = bySession.get(session.appointmentId) ?? [];
    // Paid back another way and marked dealt with. The session itself still
    // says "failed", because the bank's answer has not changed.
    if (reported.length > 0 && reported.every((r) => r.reviewedAt)) continue;
    jobs.push({ kind: "failed", session, refund: reported.find((r) => !r.reviewedAt) ?? null });
  }

  for (const refund of refunds) {
    if (refund.reviewedAt) continue;
    if (failedHere(refund)) {
      // Already listed by its session above, or sent again since and gone through.
      if (refund.appointmentId) continue;
      jobs.push({ kind: "look", refund });
    } else if (refund.applied === "needs_review") {
      jobs.push({ kind: "look", refund });
    }
  }
  return jobs;
}
