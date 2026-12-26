import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { hospitalSessionLine, type HospitalSessionInput, type HospitalSessionLine } from "@/lib/hospitalEarnings";
import { hospitalBalance, type HospitalBalance, type HospitalPaidLine } from "@/lib/hospitalPayouts";
import { mergeSessionCodes } from "@/lib/sessionCode";
import { readAllRows, readAllRowsByIds } from "@/lib/supabase/readAllRows";

type Admin = ReturnType<typeof createAdminClient>;

type SessionBaseRow = Omit<
  HospitalSessionInput,
  "payment_terms" | "amount_due_paise" | "hospital_share_percent_at_completion" | "hospital_id_at_completion" | "session_code"
>;
type SessionTermsRow = { id: string } & Pick<
  HospitalSessionInput,
  "payment_terms" | "amount_due_paise" | "hospital_share_percent_at_completion" | "hospital_id_at_completion"
>;

export type ReferredSessionsRead = {
  rows: HospitalSessionInput[];
  /** Which read failed. A figure built on a failed one is not a figure. */
  baseFailed: boolean;
  termsFailed: boolean;
  truncated: boolean;
};

/**
 * The delivered sessions of the patients a hospital referred: what its share is
 * worked out from, on its own Earnings screen and in both payout routes.
 *
 * Completed only, and never `meet_link`: a hospital has no business seeing a
 * patient's upcoming session or the way into it.
 */
export async function readReferredSessions(admin: Admin, patientIds: string[]): Promise<ReferredSessionsRead> {
  if (patientIds.length === 0) return { rows: [], baseFailed: false, termsFailed: false, truncated: false };
  const [base, codes, terms] = await Promise.all([
    readAllRowsByIds<SessionBaseRow>(patientIds, (chunk) =>
      admin
        .from("appointments")
        .select(
          "id, slot_time, timezone, status, payment_status, amount_paid_paise, patient_id, refund_status, refund_amount_paise"
        )
        .in("patient_id", chunk)
        .eq("status", "completed")
        .order("slot_time", { ascending: false })
        .order("id", { ascending: true })
    ),
    // session_code is migration-dependent -- isolated so an unknown-column
    // error costs the codes alone.
    readAllRowsByIds<{ id: string; session_code: string | null }>(patientIds, (chunk) =>
      admin
        .from("appointments")
        .select("id, session_code")
        .in("patient_id", chunk)
        .eq("status", "completed")
        .order("id", { ascending: true })
    ),
    // Pay-later terms and the rate frozen at completion. Isolated for the same
    // reason; without the frozen rate a renegotiated percentage would rewrite
    // every commission already earned.
    readAllRowsByIds<SessionTermsRow>(patientIds, (chunk) =>
      admin
        .from("appointments")
        .select(
          "id, payment_terms, amount_due_paise, hospital_share_percent_at_completion, hospital_id_at_completion"
        )
        .in("patient_id", chunk)
        .eq("status", "completed")
        .order("id", { ascending: true })
    ),
  ]);
  const termsById = new Map(terms.rows.map((r) => [r.id, r]));
  return {
    rows: mergeSessionCodes(base.rows, codes.error ? null : codes.rows).map((row) => ({
      ...row,
      ...(termsById.get(row.id) ?? {}),
    })),
    baseFailed: !!base.error,
    termsFailed: !!terms.error,
    truncated: base.truncated || terms.truncated,
  };
}

/** What has been paid to one hospital, session by session. Null when it could
 *  not be read, or not all of it: "nothing paid yet" would pay it all again. */
export async function readHospitalPaidLines(admin: Admin, hospitalId: string): Promise<HospitalPaidLine[] | null> {
  const paid = await readAllRows<HospitalPaidLine>(() =>
    admin
      .from("hospital_payout_lines")
      .select("appointment_id, amount_paise")
      .eq("hospital_id", hospitalId)
      .order("batch_id", { ascending: true })
      .order("appointment_id", { ascending: true })
  );
  return paid.error || paid.truncated ? null : paid.rows;
}

export type HospitalPayoutRecords = {
  batches: { id: string; hospital_id: string; amount_paise: number; method: string | null; note: string | null; created_at: string }[];
  lines: (HospitalPaidLine & { hospital_id: string })[];
  openRequests: { id: string; hospital_id: string; requested_amount_paise: number; requested_at: string }[];
};

/** Every hospital's payments and open requests, for the back office. Null when
 *  any of it could not be read whole. */
export async function readHospitalPayoutRecords(admin: Admin): Promise<HospitalPayoutRecords | null> {
  const [batches, lines, requests] = await Promise.all([
    readAllRows<HospitalPayoutRecords["batches"][number]>(() =>
      admin
        .from("hospital_payout_batches")
        .select("id, hospital_id, amount_paise, method, note, created_at")
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
    ),
    readAllRows<HospitalPayoutRecords["lines"][number]>(() =>
      admin
        .from("hospital_payout_lines")
        .select("hospital_id, appointment_id, amount_paise")
        .order("batch_id", { ascending: true })
        .order("appointment_id", { ascending: true })
    ),
    readAllRows<HospitalPayoutRecords["openRequests"][number]>(() =>
      admin
        .from("hospital_payout_requests")
        .select("id, hospital_id, requested_amount_paise, requested_at")
        .eq("status", "pending")
        .order("requested_at", { ascending: true })
        .order("id", { ascending: true })
    ),
  ]);
  const failed = [batches, lines, requests].find((r) => r.error || r.truncated);
  if (failed) {
    console.error("Could not read hospital payouts", failed.error ?? "too many rows");
    return null;
  }
  return { batches: batches.rows, lines: lines.rows, openRequests: requests.rows };
}

/**
 * One hospital's balance, read whole or not at all: null means a read failed
 * and no money may be asked for or recorded on it.
 */
export async function readHospitalBalance(
  admin: Admin,
  hospitalId: string,
  liveSharePercent: number
): Promise<{ balance: HospitalBalance; sessions: HospitalSessionLine[] } | null> {
  const patients = await readAllRows<{ id: string }>(() =>
    admin.from("profiles").select("id").eq("referred_by_hospital_id", hospitalId).order("id", { ascending: true })
  );
  if (patients.error || patients.truncated) return null;
  const [read, paid] = await Promise.all([
    readReferredSessions(admin, patients.rows.map((p) => p.id)),
    readHospitalPaidLines(admin, hospitalId),
  ]);
  if (read.baseFailed || read.termsFailed || read.truncated || !paid) return null;
  const sessions = read.rows.flatMap((r) => {
    const line = hospitalSessionLine(r, hospitalId, liveSharePercent);
    return line ? [line] : [];
  });
  return { balance: hospitalBalance(sessions, paid), sessions };
}
