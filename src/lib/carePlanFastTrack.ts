// Fast-tracking a therapist's recommendation that needs no decision
// (owner-approved UX change, Dec 2026; supabase/schema.sql,
// fast_track_care_plan).
//
// With review on, every recommendation waits in Programmes ->
// Recommendations, and the patient waits with it straight after a session.
// A therapist cannot set a price -- the programme carries it -- so a review
// catches two things a rule can check as well as a person can:
//
//   - the programme changed since it was written (describeOfferDrift, the
//     same check a manual approval runs), and
//   - the patient still has sessions or visits unused, the commonest reason
//     a recommendation is turned down.
//
// When the owner switches fast-tracking on and neither applies, the
// recommendation publishes at submission, recorded on care_plan_reviews as
// an automatic approval with FAST_TRACK_REASON. Everything else waits for a
// person exactly as before -- including every case where something could not
// be read: an unknown is not a pass.
//
// Dependency-free, unit-tested.

/** Written on the review row, so the record says which rule approved it. */
export const FAST_TRACK_REASON =
  "Approved automatically: the programme was unchanged on the price list and the patient had no unused sessions.";

export type FastTrackInput = {
  /** care_plan_fast_track_enabled; null when it could not be read. */
  enabled: boolean | null;
  /** Written by the patient's therapist (an admin's own publishes directly). */
  authoredByTherapist: boolean;
  /** Whether the version was readable at all. */
  versionReadable: boolean;
  /** describeOfferDrift's sentence, or null when the offer is unchanged. */
  drift: string | null;
  /** Unused sessions + visits on the patient's active purchases; null when unreadable. */
  unusedSessions: number | null;
};

export type FastTrackVerdict =
  | { publish: true }
  | { publish: false; why: "off" | "not_therapist" | "unreadable" | "drift" | "unused" };

export function fastTrackVerdict(input: FastTrackInput): FastTrackVerdict {
  if (input.enabled !== true) return { publish: false, why: "off" };
  if (!input.authoredByTherapist) return { publish: false, why: "not_therapist" };
  if (!input.versionReadable || input.unusedSessions === null) return { publish: false, why: "unreadable" };
  if (input.drift) return { publish: false, why: "drift" };
  if (input.unusedSessions > 0) return { publish: false, why: "unused" };
  return { publish: true };
}
