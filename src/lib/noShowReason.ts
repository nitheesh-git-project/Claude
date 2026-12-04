// What a therapist must say when they mark a patient as a no-show.
//
// A no-show forfeits the patient's session (a paid one stays paid, a
// programme credit is used, a pay-later one is owed) and leaves the
// therapist's share payable, so it is never a one-tap guess: the therapist
// gives a short reason in their own words -- that they waited and tried to
// reach the patient -- and it is stored on the row and written to the log.
// Dependency-free so the rule is tested without a request.

export const NO_SHOW_REASON_MIN = 5;
export const NO_SHOW_REASON_MAX = 300;

/** The question the therapist is asked, in the words the route enforces. */
export const NO_SHOW_REASON_PROMPT =
  "Mark this session as a no-show? The patient didn't attend, so the session still counts: a paid one stays paid, a programme session is used, and your share follows the clinic's no-show policy. Say briefly what happened - for example, that you waited and tried to call.";

export function noShowReasonProblem(raw: unknown): string | null {
  if (typeof raw !== "string") return "Say briefly why this is a no-show.";
  const text = raw.trim();
  if (text.length < NO_SHOW_REASON_MIN) return `Please give a few words (at least ${NO_SHOW_REASON_MIN} characters).`;
  if (text.length > NO_SHOW_REASON_MAX) return `Please keep it to ${NO_SHOW_REASON_MAX} characters.`;
  return null;
}
