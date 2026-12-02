import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { describeOfferDrift } from "@/lib/carePlanReview";
import { readCarePlanSettings } from "@/lib/carePlanAuthoring";
import {
  applyLedgerSessionBalances,
  applyLedgerVisitBalances,
  readLedgerAuthoritative,
} from "@/lib/ledgerBalances";
import { FAST_TRACK_REASON, fastTrackVerdict, type FastTrackVerdict } from "@/lib/carePlanFastTrack";

type AdminClient = ReturnType<typeof createAdminClient>;

/**
 * `care_plan_fast_track_enabled`, in its own read (the migration-dependent
 * column rule). Null when it could not be read, which the verdict treats as
 * off: fast-tracking skips a person, so the safe answer to "I could not
 * tell" is the queue.
 */
export async function readCarePlanFastTrackEnabled(admin: AdminClient): Promise<boolean | null> {
  try {
    const { data, error } = await admin
      .from("site_settings")
      .select("care_plan_fast_track_enabled")
      .maybeSingle();
    if (error) return null;
    return data?.care_plan_fast_track_enabled === true;
  } catch {
    return null;
  }
}

/**
 * Sessions and visits a patient has paid for and not used, through the same
 * ledger helpers the review queue's "already has N unused" line reads, so
 * the rule and the line a person would have read cannot disagree. Null when
 * any read failed.
 */
export async function readUnusedSessionsForPatient(admin: AdminClient, patientId: string): Promise<number | null> {
  try {
    const [{ data: sessions, error: sessionsError }, { data: visits, error: visitsError }, authoritative] =
      await Promise.all([
        admin
          .from("patient_package_purchases")
          .select("id, patient_id, session_count, sessions_used, status, payment_status")
          .eq("patient_id", patientId)
          .eq("payment_status", "paid")
          .eq("status", "active"),
        admin
          .from("home_visit_package_purchases")
          .select("id, patient_id, visit_count, visits_used, status, payment_status")
          .eq("patient_id", patientId)
          .eq("status", "active"),
        readLedgerAuthoritative(admin),
      ]);
    if (sessionsError || visitsError) return null;
    const [sessionRows, visitRows] = await Promise.all([
      applyLedgerSessionBalances(admin, sessions ?? [], { authoritative }),
      applyLedgerVisitBalances(admin, visits ?? [], { authoritative }),
    ]);
    let unused = 0;
    for (const p of sessionRows) unused += Math.max(0, (p.session_count ?? 0) - (p.sessions_used ?? 0));
    for (const p of visitRows) unused += Math.max(0, (p.visit_count ?? 0) - (p.visits_used ?? 0));
    return unused;
  } catch {
    return null;
  }
}

/**
 * Publishes a therapist's just-submitted recommendation when nothing about
 * it needs a person (carePlanFastTrack.ts), or leaves it in the queue.
 * Never throws and never fails the submission: the worst outcome is the
 * queue, which is where the recommendation already is.
 */
export async function tryFastTrackCarePlan(
  admin: AdminClient,
  input: { carePlanId: string; versionId: string; patientId: string }
): Promise<FastTrackVerdict> {
  try {
    const [enabled, unusedSessions, versionRead] = await Promise.all([
      readCarePlanFastTrackEnabled(admin),
      readUnusedSessionsForPatient(admin, input.patientId),
      admin.from("care_plan_versions").select("id").eq("id", input.versionId).maybeSingle(),
    ]);
    const versionReadable = !versionRead.error && !!versionRead.data;
    // The drift check only once everything cheaper has passed.
    const pre = fastTrackVerdict({ enabled, authoredByTherapist: true, versionReadable, drift: null, unusedSessions });
    if (!pre.publish) return pre;
    const drift = await describeOfferDrift(admin, input.versionId);
    const verdict = fastTrackVerdict({ enabled, authoredByTherapist: true, versionReadable, drift, unusedSessions });
    if (!verdict.publish) return verdict;

    const { expiryDays } = await readCarePlanSettings(admin);
    const { data: outcome, error } = await admin.rpc("fast_track_care_plan", {
      p_care_plan_id: input.carePlanId,
      p_expiry_days: expiryDays,
      p_reason: FAST_TRACK_REASON,
    });
    if (error || outcome !== "approved") {
      if (error) console.error("care plan fast-track: left in the queue", input.carePlanId, error.message);
      return { publish: false, why: "unreadable" };
    }
    return verdict;
  } catch {
    return { publish: false, why: "unreadable" };
  }
}
