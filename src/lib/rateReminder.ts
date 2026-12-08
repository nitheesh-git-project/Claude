// Which finished session Home asks someone to rate (owner's decision, Dec
// 2026): patient and therapist both. A completed session the person has not
// rated keeps a card on their Home until they do -- there is no dismiss,
// because a rating is how the clinic hears how a session went, and a nudge
// that can be swiped away is a nudge that mostly is.
//
// One session at a time, the most recent first: the one freshest in mind,
// and the card stays one card however long the backlog is (the count says
// how many more). A no-show is never asked about -- the feedback routes
// refuse it -- and nothing that is not `completed` is either.
//
// Dependency-free, so it is unit-tested.

export type RatableSession = {
  id: string;
  slot_time: string | null;
  status: string | null;
  no_show: boolean | null;
  /** This person's own rating of the session: `patient_rating` for the
   *  patient, `therapist_rating` for the therapist. */
  rating: number | null;
};

export type RateReminder<T extends RatableSession> = {
  session: T;
  /** Other completed sessions still waiting for this person's rating. */
  more: number;
};

export function sessionToRate<T extends RatableSession>(rows: readonly T[]): RateReminder<T> | null {
  const waiting = rows
    .filter((r) => r.status === "completed" && !r.no_show && r.rating === null && r.slot_time)
    .sort((a, b) => Date.parse(b.slot_time!) - Date.parse(a.slot_time!));
  if (waiting.length === 0) return null;
  return { session: waiting[0], more: waiting.length - 1 };
}
