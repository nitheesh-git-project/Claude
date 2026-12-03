import type { SupabaseClient } from "@supabase/supabase-js";

// Taking back a health-profile change that is still waiting for the clinic.
//
// Why this exists: one pending submission per patient is the rule, and until
// an admin reviews it nobody can send another. A person who made a mistake in
// what they sent, or a therapist who sent a change that is no longer wanted,
// had no way out except waiting for a review -- and a patient could not take
// back a change at all through the app.
//
// What it does NOT do is touch anything an admin has already decided: the
// delete is conditional on status = 'pending', so a request an admin approved
// or declined a moment earlier is refused (409) and the record of what was
// decided stays intact. That conditional delete is also what makes the race
// with an admin's Approve safe -- exactly one of the two wins, and the other
// finds no pending row and says so.
//
// Only the person who sent it may take it back. A patient cannot withdraw
// their therapist's change, and a therapist cannot withdraw the patient's.

export type WithdrawOutcome =
  | { ok: true }
  | { ok: false; reason: "nothing_pending" | "not_yours" | "already_reviewed" }
  | { ok: false; reason: "unreadable"; error: unknown }
  | { ok: false; reason: "profile_not_restored"; error: unknown };

export const WITHDRAW_MESSAGES: Record<"nothing_pending" | "not_yours" | "already_reviewed", { error: string; status: number }> = {
  nothing_pending: { error: "There is no change waiting to be reviewed.", status: 409 },
  not_yours: { error: "That change was sent by someone else, so you can't withdraw it.", status: 403 },
  already_reviewed: {
    error: "The clinic has already reviewed that change, so it can't be withdrawn.",
    status: 409,
  },
};

export async function withdrawPendingChange(
  admin: SupabaseClient,
  patientId: string,
  actorId: string
): Promise<WithdrawOutcome> {
  const { data: pending, error: readError } = await admin
    .from("condition_change_requests")
    .select("id, submitted_by")
    .eq("patient_id", patientId)
    .eq("status", "pending")
    .maybeSingle();
  if (readError) return { ok: false, reason: "unreadable", error: readError };
  if (!pending) return { ok: false, reason: "nothing_pending" };
  if (pending.submitted_by !== actorId) return { ok: false, reason: "not_yours" };

  const { data: removed, error: deleteError } = await admin
    .from("condition_change_requests")
    .delete()
    .eq("id", pending.id)
    .eq("status", "pending")
    .select("id");
  if (deleteError) return { ok: false, reason: "unreadable", error: deleteError };
  // Zero rows: an admin decided it between the read and the delete.
  if (!removed || removed.length === 0) return { ok: false, reason: "already_reviewed" };

  // A change can only be queued against a record that already has answers, so
  // the live record underneath is 'active'. Only a profile still sitting on
  // pending_review is moved; anything else is left alone.
  const { error: restoreError } = await admin
    .from("patient_condition_profiles")
    .update({ status: "active" })
    .eq("patient_id", patientId)
    .eq("status", "pending_review");
  if (restoreError) return { ok: false, reason: "profile_not_restored", error: restoreError };
  return { ok: true };
}

const PENDING_GENERIC = "Your last change to your health profile is still being checked by the clinic.";

/** What a patient is told when a change is already waiting: who sent it, and
 *  what to do. A read that fails falls back to the generic sentence -- this
 *  only words a 409 that is already decided, it never decides one. */
export async function pendingBlockedMessage(admin: SupabaseClient, patientId: string): Promise<string> {
  const { data } = await admin
    .from("condition_change_requests")
    .select("submitted_by_role")
    .eq("patient_id", patientId)
    .eq("status", "pending")
    .maybeSingle();
  if (data?.submitted_by_role === "therapist") {
    return "Your therapist sent in a change that the clinic is still checking. You can edit again once it has been reviewed.";
  }
  if (data?.submitted_by_role === "patient") {
    return "Your change is with the clinic. You can't edit until it is reviewed. Withdraw it to make a different change.";
  }
  return PENDING_GENERIC;
}
