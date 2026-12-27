import { formatClinicDateShort } from "@/lib/formatDateTime";

// Dependency-free package math -- pricing/savings and expiry state -- kept
// separate from rendering so it can be reasoned about (and reused by the
// admin catalog form's live preview, the public package card, and the
// Purchases table) the same way pricing.ts/therapistEarnings.ts are, per
// AGENTS.md's "business math lives in dependency-free src/lib/ modules"
// convention.

// A package's advertised "was ₹X" price and the saving derived from it.
// compareAtPaise is nullable on the catalog row -- when the admin leaves it
// blank, the strike-through is computed from the category's real
// per-session price instead, so the saving can never contradict what the
// category actually charges. Returns null savings (not zero) when there is
// nothing to compare against, so callers can omit the strike-through
// entirely rather than render "Save ₹0".
export type PackageSavings = {
  perSessionPaise: number;
  compareAtPaise: number | null;
  savingsPaise: number | null;
  savingsPercent: number | null;
};

export function computePackageSavings({
  sessionCount,
  pricePaise,
  compareAtPaise,
  categoryPricePaise,
}: {
  sessionCount: number;
  pricePaise: number;
  compareAtPaise?: number | null;
  categoryPricePaise?: number | null;
}): PackageSavings {
  const perSessionPaise = sessionCount > 0 ? Math.round(pricePaise / sessionCount) : pricePaise;

  const effectiveCompareAt =
    typeof compareAtPaise === "number"
      ? compareAtPaise
      : typeof categoryPricePaise === "number"
        ? categoryPricePaise * sessionCount
        : null;

  if (effectiveCompareAt === null || effectiveCompareAt <= pricePaise) {
    return { perSessionPaise, compareAtPaise: null, savingsPaise: null, savingsPercent: null };
  }

  const savingsPaise = effectiveCompareAt - pricePaise;
  return {
    perSessionPaise,
    compareAtPaise: effectiveCompareAt,
    savingsPaise,
    savingsPercent: Math.round((savingsPaise / effectiveCompareAt) * 100),
  };
}

// Purchase lifecycle relative to its own expiry -- distinct from the
// stored `status` column (which also covers 'refunded'/'cancelled', set
// only by explicit admin action). This is purely a time comparison, used
// to decide whether new scheduling should be allowed and whether the
// "expiring soon" admin filter / patient reminder should fire. reminderDays
// is site_settings.package_expiry_reminder_days (parseAdminSettings()).
export type PackageExpiryState = "no_expiry" | "active" | "expiring_soon" | "expired";

export function computePackageExpiryState(
  expiresAt: string | null,
  nowMs: number,
  reminderDays: number
): PackageExpiryState {
  if (!expiresAt) return "no_expiry";
  const expiryMs = new Date(expiresAt).getTime();
  if (Number.isNaN(expiryMs)) return "no_expiry";
  if (expiryMs <= nowMs) return "expired";
  const daysLeft = (expiryMs - nowMs) / 86_400_000;
  return daysLeft <= reminderDays ? "expiring_soon" : "active";
}

// Whole days remaining until expiry, floored (never negative) -- what the
// patient widget's countdown and the admin "expiring in N days" filter
// both render. Returns null when there's no expiry to count down to.
export function daysUntilExpiry(expiresAt: string | null, nowMs: number): number | null {
  if (!expiresAt) return null;
  const expiryMs = new Date(expiresAt).getTime();
  if (Number.isNaN(expiryMs)) return null;
  return Math.max(0, Math.floor((expiryMs - nowMs) / 86_400_000));
}

// The three counts every package surface renders, reconciled against the
// total by construction so "completed + scheduled + pending = total" can
// never drift -- see the counter-semantics comment in schema.sql next to
// patient_package_purchases for what each of these actually counts.
// completedCount/scheduledCount normally come straight off
// package_purchase_summary; this just derives the one the view doesn't
// store (pending) using the same formula the view uses, so a caller who
// only has the raw purchase row (not the view) can still compute it
// consistently.
export type PackageCounts = {
  total: number;
  completed: number;
  scheduled: number;
  pending: number;
};

// Shared between the admin, patient, and therapist package detail modals
// so a timeline event reads identically everywhere it's shown.
export const PACKAGE_EVENT_LABELS: Record<string, string> = {
  purchased: "Purchased",
  session_scheduled: "Session scheduled",
  session_cancelled: "Session cancelled",
  session_completed: "Session completed",
  session_restored: "Session restored",
  therapist_locked: "Therapist locked",
  therapist_reassigned: "Programme reassigned",
  expiry_extended: "Expiry extended",
  refunded: "Refunded",
  expired: "Expired",
};

export function computePackageCounts({
  sessionCount,
  sessionsUsed,
  completedCount,
  scheduledCount,
}: {
  sessionCount: number;
  sessionsUsed: number;
  completedCount: number;
  scheduledCount: number;
}): PackageCounts {
  return {
    total: sessionCount,
    completed: completedCount,
    scheduled: scheduledCount,
    pending: Math.max(sessionCount - sessionsUsed, 0),
  };
}

// What a patient is told about a programme's expiry: nothing, until it is
// close. The clinic keeps a validity on every programme (Settings ->
// package_default_validity_days / home_visit_default_validity_days) so unused
// credits cannot sit for ever, but a "Valid 90 days" tag on the card and an
// "N days left" countdown under it read as a clock the patient is racing from
// the day they pay - the owner's call was to show it only near the end. So
// this says something only when `computePackageExpiryState` is
// `expiring_soon` (inside package_expiry_reminder_days) AND there is still
// something to book; a programme fully booked, expired, or comfortably in
// date says nothing. The date is the clinic's (formatDateTime.ts), never a
// count of days.
export function patientExpiryNotice(
  expiresAt: string | null,
  pending: number,
  nowMs: number,
  reminderDays: number,
  noun: "session" | "visit" = "session"
): string | null {
  if (pending <= 0) return null;
  if (computePackageExpiryState(expiresAt, nowMs, reminderDays) !== "expiring_soon") return null;
  return `${pending} ${noun}${pending === 1 ? "" : "s"} left - book by ${formatClinicDateShort(expiresAt)}`;
}

/**
 * What is left of a programme, in the few words its card leads with. Only an
 * active one offers sessions; a programme that ended says how, never that
 * something is still to book.
 */
export function programmeHeadline(
  status: string,
  counts: Pick<PackageCounts, "pending" | "scheduled">,
  noun: "session" | "visit" = "session"
): string {
  if (status === "expired") return "This programme has expired";
  if (status === "refunded") return "This programme was refunded";
  if (status === "cancelled") return "This programme was cancelled";
  if (status === "active" && counts.pending > 0) {
    return `${counts.pending} ${noun}${counts.pending === 1 ? "" : "s"} left to book`;
  }
  if (counts.scheduled > 0) return `Every ${noun} is booked`;
  return `All ${noun}s used`;
}

/** Programmes in the order a patient needs them: the one with the most left
 *  to book first (Home's pick too), then the rest, ended ones last. */
export function byLeftToBook<T extends { status: string }>(rows: T[], left: (row: T) => number): T[] {
  const rank = (row: T) => (row.status === "active" ? left(row) : -1);
  return [...rows].sort((a, b) => rank(b) - rank(a));
}
