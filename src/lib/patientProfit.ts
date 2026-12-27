// What one patient's sessions left the clinic, for their page's
// "What you kept" card.
//
// The split itself is `moneyLineFor` -- the same arithmetic as Money -> This
// month -- so a patient's page and the books cannot give two answers. The
// card used to do its own sums: the whole amount paid, less a therapist's cut
// on every session, so a session refunded in full still showed a profit and a
// cancelled one still paid the therapist.
import { moneyLineFor, type MetricsAppointment, type MoneyLine, type MoneyRates } from "@/lib/adminMetrics";

export type PatientProfit = {
  /** Sessions that are over and whose split is known, oldest first. */
  sessions: MoneyLine[];
  /** What the patient paid for those sessions, after refunds. */
  paidPaise: number;
  /** The therapists' share, and a referring partner's where there is one. */
  payoutPaise: number;
  keptPaise: number;
  /** Money in for sessions still to come: not earned yet, so not in the sums. */
  upcomingPaise: number;
  /** Sessions left out because a share is not set. */
  unsplitCount: number;
};

export function patientProfit(appointments: MetricsAppointment[], rates: MoneyRates): PatientProfit {
  const result: PatientProfit = {
    sessions: [],
    paidPaise: 0,
    payoutPaise: 0,
    keptPaise: 0,
    upcomingPaise: 0,
    unsplitCount: 0,
  };
  for (const a of appointments) {
    const line = moneyLineFor(a, rates);
    if (!line) continue;
    const over = a.status === "completed" || a.status === "cancelled";
    if (!over) {
      result.upcomingPaise += line.netPaise;
      continue;
    }
    // Paid and given back in full, with nobody paid for it: nothing happened.
    if (line.netPaise === 0 && line.therapistCutPaise === 0) continue;
    if (line.excluded) {
      result.unsplitCount += 1;
      continue;
    }
    result.sessions.push(line);
    result.paidPaise += line.netPaise;
    result.payoutPaise += line.therapistCutPaise + line.hospitalCutPaise;
    result.keptPaise += line.clinicSharePaise;
  }
  result.sessions.sort((a, b) => a.slotMs - b.slotMs);
  return result;
}
