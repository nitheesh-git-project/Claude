import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The one way a therapist is reserved for a session.
 *
 * Six paths used to do this for themselves -- admin assignment, referral
 * assignment, the booking editor, auto-assignment on payment (twice, once
 * per payment path), package booking and home-visit booking -- and every one
 * of them was a read, a write, and at best a re-read with a hand-rolled
 * revert. That sequence cannot hold the property it exists for: two requests
 * both pass the check before either write lands, and the clinic owes two
 * patients the same hour. The revert made it worse on the admin path, since
 * it rewrote `therapist_id` with no compare-and-set and so could stamp over
 * a third admin's assignment.
 *
 * `claim_therapist_slot` in schema.sql does all of it inside one transaction
 * under a row lock on the therapist, so there is no window and nothing to
 * revert. This is the thin wrapper; the rules live in the function, and
 * `scripts/therapist-slot-sql-checks.sql` is what proves them.
 *
 * It never throws. A booking must not fail because a reservation helper
 * raised, so a transport error resolves as `unavailable` and each caller
 * decides what that means for it -- which is the same three-way split the
 * admin guard and the rate limiter already use, for the same reason: a check
 * that could not be run is not a check that came back negative.
 */
export type ClaimSlotOutcome =
  | {
      ok: true;
      previousTherapistId: string | null;
      previousStatus: string | null;
      previousSlotTime: string | null;
      /** False when nothing was written: the therapist was already on the
       *  session and nothing else moved (a double-clicked Assign). Callers
       *  skip the invite, the email and the notices on false. */
      changed: boolean;
      /** True when the person on the session is different from before. */
      therapistChanged: boolean;
    }
  | {
      ok: false;
      reason:
        | "conflict"
        | "reassigned"
        | "moved"
        | "not_open"
        | "no_appointment"
        | "no_therapist"
        | "bad_request"
        | "unavailable";
      currentTherapistId?: string | null;
      /** For `not_open`: the status that closed it. */
      status?: string | null;
    };

export type ClaimSlotInput = {
  appointmentId: string;
  therapistId: string;
  /**
   * What the caller believes is on the row right now. Pass
   * `expectUnassigned: true` for "I read this as having nobody on it", or
   * `expectedTherapistId` for "I read this as being on that person". They
   * are separate because `null` would otherwise have to mean both "nobody"
   * and "don't care", and those are different assertions -- conflating them
   * is how a stale read silently overwrites a live assignment.
   */
  expectedTherapistId?: string | null;
  expectUnassigned?: boolean;
  /** Travel padding for a home visit; 0 for an online session. */
  bufferMinutes?: number;
  /** Move the session to `confirmed` in the same statement. */
  confirm?: boolean;
  /** The referral being converted, so its own held slot is not a clash. */
  excludeReferralId?: string | null;
  /**
   * A reschedule: the time the session is moving TO, tested and written
   * inside the same lock. Omitted, the session keeps the slot it has and
   * that is what the overlap test judges. Passing the new time is what lets
   * a reschedule be atomic at all -- the alternative is writing it first
   * and re-checking afterwards, which is the sequence this replaces.
   */
  newSlotTime?: string | null;
  newDurationMinutes?: number | null;
  newCategoryId?: string | null;
  /**
   * The time the roster was checked for. If the session has been moved since
   * (a patient rescheduling while an admin had the drawer open) the claim is
   * refused with `moved`, never written onto a time nobody checked.
   */
  expectedSlotTime?: string | null;
  /** Who made the change, written to the reassignment log in the same
   *  transaction. Null for the automatic assigner. */
  changedBy?: string | null;
  /** Where the change came from, for the log. */
  source?: "admin" | "auto" | "programme" | "patient";
};

export async function claimTherapistSlot(
  admin: SupabaseClient,
  input: ClaimSlotInput
): Promise<ClaimSlotOutcome> {
  const { data, error } = await admin.rpc("claim_therapist_slot", {
    p_appointment_id: input.appointmentId,
    p_therapist_id: input.therapistId,
    p_expected_therapist_id: input.expectedTherapistId ?? null,
    p_expect_unassigned: input.expectUnassigned ?? false,
    p_buffer_minutes: input.bufferMinutes ?? 0,
    p_confirm: input.confirm ?? false,
    p_exclude_referral_id: input.excludeReferralId ?? null,
    p_new_slot_time: input.newSlotTime ?? null,
    p_new_duration_minutes: input.newDurationMinutes ?? null,
    p_new_category_id: input.newCategoryId ?? null,
    p_expected_slot_time: input.expectedSlotTime ?? null,
    p_changed_by: input.changedBy ?? null,
    p_source: input.source ?? "admin",
  });

  if (error) {
    // Includes the case where the migration has not been applied yet
    // (PGRST202 / 42883). Reported rather than swallowed, because the
    // callers refuse the assignment on it -- silently falling back to the
    // old unlocked path would reinstate the double-booking this replaced.
    console.error("claim_therapist_slot failed", error.message);
    return { ok: false, reason: "unavailable" };
  }

  const result = data as {
    ok?: boolean;
    reason?: string;
    current_therapist_id?: string | null;
    status?: string | null;
    changed?: boolean;
    therapist_changed?: boolean;
    previous_therapist_id?: string | null;
    previous_status?: string | null;
    previous_slot_time?: string | null;
  } | null;

  if (!result) return { ok: false, reason: "unavailable" };

  if (result.ok) {
    return {
      ok: true,
      previousTherapistId: result.previous_therapist_id ?? null,
      previousStatus: result.previous_status ?? null,
      previousSlotTime: result.previous_slot_time ?? null,
      changed: result.changed !== false,
      therapistChanged: result.therapist_changed === true,
    };
  }

  const reason = result.reason;
  if (
    reason === "conflict" ||
    reason === "reassigned" ||
    reason === "moved" ||
    reason === "not_open" ||
    reason === "no_appointment" ||
    reason === "no_therapist" ||
    reason === "bad_request"
  ) {
    return {
      ok: false,
      reason,
      currentTherapistId: result.current_therapist_id ?? null,
      status: result.status ?? null,
    };
  }
  return { ok: false, reason: "unavailable" };
}

/**
 * What to tell somebody, per refusal. One mapping rather than a sentence per
 * caller, so two screens cannot describe the same race two ways -- and the
 * two that read alike to a developer ("conflict" and "reassigned") send an
 * admin to genuinely different places, so they must not share wording.
 */
export function describeClaimFailure(
  outcome: Extract<ClaimSlotOutcome, { ok: false }>
): { status: number; error: string } {
  switch (outcome.reason) {
    case "conflict":
      return {
        status: 409,
        error:
          "That therapist already has another session overlapping this time. Pick a different therapist or move the slot.",
      };
    case "reassigned":
      return {
        status: 409,
        error:
          "Someone else changed who is on this session a moment ago. Refresh to see who has it before reassigning.",
      };
    case "moved":
      return {
        status: 409,
        error:
          "This session was moved to a different time a moment ago, so that therapist was not checked for it. Refresh and assign again.",
      };
    case "not_open":
      return {
        status: 409,
        error:
          outcome.status === "completed"
            ? "This session is already completed and keeps the therapist who ran it."
            : "This session is cancelled and can't be assigned.",
      };
    case "no_appointment":
      return { status: 404, error: "That session no longer exists." };
    case "no_therapist":
      return { status: 404, error: "That therapist no longer exists." };
    case "bad_request":
      return { status: 400, error: "Missing the session or the therapist." };
    case "unavailable":
      return {
        status: 503,
        error: "We couldn't reserve that slot just now. Nothing has been changed - please try again.",
      };
  }
}

/**
 * The same reservation, for a referral that holds a slot before any
 * appointment exists for it.
 *
 * A hospital referral reserves a therapist and an hour while the patient is
 * still registering, so the hold lives on `patient_referrals`. See
 * `claim_therapist_referral_slot` in schema.sql for why this replaced a
 * deterministic tiebreak rather than keeping one: the tiebreak only existed
 * because two concurrent writes were never serialised.
 */
export type ClaimReferralOutcome =
  | { ok: true; previousStatus: string | null }
  | {
      ok: false;
      reason:
        | "conflict"
        | "already_moved"
        | "no_referral"
        | "no_therapist"
        | "bad_request"
        | "unavailable";
      currentStatus?: string | null;
    };

export async function claimReferralSlot(
  admin: SupabaseClient,
  input: {
    referralId: string;
    therapistId: string;
    slotTime: string;
    inviteToken: string;
    bufferMinutes?: number;
    durationMinutes?: number;
    expectedStatuses?: string[];
  }
): Promise<ClaimReferralOutcome> {
  const { data, error } = await admin.rpc("claim_therapist_referral_slot", {
    p_referral_id: input.referralId,
    p_therapist_id: input.therapistId,
    p_slot_time: input.slotTime,
    p_invite_token: input.inviteToken,
    p_buffer_minutes: input.bufferMinutes ?? 0,
    p_duration_minutes: input.durationMinutes ?? 60,
    p_expected_statuses: input.expectedStatuses ?? ["pending_review", "therapist_assigned"],
  });

  if (error) {
    console.error("claim_therapist_referral_slot failed", error.message);
    return { ok: false, reason: "unavailable" };
  }

  const result = data as {
    ok?: boolean;
    reason?: string;
    current_status?: string | null;
    previous_status?: string | null;
  } | null;

  if (!result) return { ok: false, reason: "unavailable" };
  if (result.ok) return { ok: true, previousStatus: result.previous_status ?? null };

  const reason = result.reason;
  if (
    reason === "conflict" ||
    reason === "already_moved" ||
    reason === "no_referral" ||
    reason === "no_therapist" ||
    reason === "bad_request"
  ) {
    return { ok: false, reason, currentStatus: result.current_status ?? null };
  }
  return { ok: false, reason: "unavailable" };
}

export function describeReferralClaimFailure(
  outcome: Extract<ClaimReferralOutcome, { ok: false }>
): { status: number; error: string } {
  switch (outcome.reason) {
    case "conflict":
      return {
        status: 409,
        error:
          "That therapist already has another session or referral overlapping this time. Pick a different therapist or slot.",
      };
    case "already_moved":
      return {
        status: 409,
        error:
          "This referral has already moved on - someone else sent an invite or declined it. Refresh to see where it stands.",
      };
    case "no_referral":
      return { status: 404, error: "That referral no longer exists." };
    case "no_therapist":
      return { status: 404, error: "That therapist no longer exists." };
    case "bad_request":
      return { status: 400, error: "Missing the referral, the therapist or the slot." };
    case "unavailable":
      return {
        status: 503,
        error:
          "We couldn't reserve that slot just now. Nothing has been changed - please try again.",
      };
  }
}
