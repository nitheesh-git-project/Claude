// Care recipients: who a session is actually FOR when it is booked on
// someone else's behalf (QA-Session-Scenarios M6-M14).
//
// Dependency-free: the identity rule, the scope filter and the wording are
// all testable without a database. The database half is
// careRecipientServer.ts.
//
// The vocabulary, because it is easy to muddle:
//   booker / account holder  the signed-in patient. Pays, owns the video link.
//   care recipient           the person being treated. Null for "me".
//   scope                    which person's clinical record a read or a
//                            conflict check is about: the booker's own
//                            (null) or one recipient (an id).

export type CareRecipientLite = {
  id: string;
  full_name: string;
  relationship: string;
  age_years: number | null;
};

/** The key two answers share when they mean the same person. Case and runs of
 *  spaces do not make a second person; it mirrors the unique index on
 *  (account_id, lower(full_name), lower(relationship)). */
export function careRecipientKey(name: string, relationship: string): string {
  const norm = (v: string) => v.replace(/\s+/g, " ").trim().toLowerCase();
  return `${norm(name)}|${norm(relationship)}`;
}

/** Whether two bookings are for the same person. `null` is the booker. */
export function sameCareRecipient(a: string | null | undefined, b: string | null | undefined): boolean {
  return (a ?? null) === (b ?? null);
}

/**
 * The sessions that can clash with a new booking for `recipientId`: only the
 * same person's. `recipientId` is the id the new booking will carry, `null`
 * for the booker themselves, or `undefined` for a family member who has no
 * record yet and so has no earlier sessions at all.
 */
export function sessionsForSameRecipient<T extends { care_recipient_id?: string | null }>(
  existing: readonly T[],
  recipientId: string | null | undefined
): T[] {
  if (recipientId === undefined) return [];
  return existing.filter((a) => sameCareRecipient(a.care_recipient_id, recipientId));
}

/** The clinician-facing sentence for a recipient session's card. */
export function recipientBanner(input: {
  recipientName: string;
  relationship?: string | null;
  age?: number | null;
  bookerName?: string | null;
  someoneWithThem?: boolean | null;
}): string {
  const who = input.recipientName.trim() || "the person named on the booking";
  const detail = [
    typeof input.age === "number" ? `age ${input.age}` : null,
    input.relationship?.trim() ? input.relationship.trim() : null,
  ]
    .filter(Boolean)
    .join(", ");
  const booker = input.bookerName?.trim() || "the account holder";
  const company =
    input.someoneWithThem === true
      ? " Someone will be with them on the call."
      : input.someoneWithThem === false
        ? " Nobody will be with them on the call."
        : "";
  return `Patient is ${who}${detail ? ` (${detail})` : ""}, booked by ${booker}.${company}`;
}

/** The "Who is this for" summary a confirmation page or email repeats back. */
export function whoIsThisForSummary(input: {
  recipientName?: string | null;
  relationship?: string | null;
  age?: number | null;
  someoneWithThem?: boolean | null;
}): string | null {
  const name = input.recipientName?.trim();
  if (!name) return null;
  const detail = [
    typeof input.age === "number" ? `age ${input.age}` : null,
    input.relationship?.trim() || null,
  ]
    .filter(Boolean)
    .join(", ");
  const company =
    input.someoneWithThem === true
      ? "someone will be with them on the call"
      : input.someoneWithThem === false
        ? "nobody will be with them on the call"
        : null;
  return `This session is for ${name}${detail ? ` (${detail})` : ""}${company ? `; ${company}` : ""}.`;
}

/**
 * Narrows a query on a clinical table to one person's record: the recipient's
 * rows, or -- for the account holder -- only the rows with no recipient. A
 * clinical read that forgets this mixes two people's findings, which is the
 * defect it exists to prevent, so it is one call rather than two spellings.
 */
export function withRecipientScope<Q>(query: Q, careRecipientId: string | null | undefined): Q {
  // Typed loosely on purpose: a Supabase query builder's own generic type is
  // deep enough that constraining it here overflows the compiler.
  const q = query as unknown as {
    eq: (column: string, value: string) => unknown;
    is: (column: string, value: null) => unknown;
  };
  return (careRecipientId ? q.eq("care_recipient_id", careRecipientId) : q.is("care_recipient_id", null)) as Q;
}
