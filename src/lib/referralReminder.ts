// A hospital referral whose registration link nobody has used yet
// (owner-approved UX change, Dec 2026).
//
// Once the clinic accepts them and has a link (`invite_sent`) the next move is the
// patient's, and nothing said how long it had been: the partner read
// one unchanging status indefinitely and the clinic had no list of links
// that went nowhere. `patient_referrals.invite_sent_at` (stamped by trigger)
// is the moment; this module turns it into the two readings the screens
// need -- the partner's sentence and the clinic's follow-up queue -- so the
// hospital card, the admin card, the admin filter and the Needs-you count
// are one rule.
//
// The app sends no email: the clinic copies the link and sends it by hand.
// So the follow-up belongs to the clinic (its Copy link button), and the
// partner is told it has been flagged rather than offered a button that
// could send nothing.
//
// Dependency-free, unit-tested.

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days after the link was sent before the clinic is asked to follow up. */
export const DEFAULT_REFERRAL_REMINDER_DAYS = 3;

/** The threshold from a future setting, falling back to the default. A
 *  constant is the fallback, never the answer: callers pass it in. */
export function referralReminderDays(raw?: unknown): number {
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 1 && raw <= 30
    ? raw
    : DEFAULT_REFERRAL_REMINDER_DAYS;
}

export type ReferralLinkAge =
  /** Not waiting on the patient: no link out, or already registered. */
  | { kind: "none" }
  /** Sent before invite_sent_at existed: honest about not knowing. */
  | { kind: "unknown" }
  | { kind: "known"; days: number };

/** How long a sent link has been waiting, in whole days. */
export function referralLinkAge(
  status: string,
  inviteSentAt: string | null | undefined,
  nowMs: number
): ReferralLinkAge {
  if (status !== "invite_sent") return { kind: "none" };
  const sentMs = inviteSentAt ? Date.parse(inviteSentAt) : NaN;
  if (!Number.isFinite(sentMs)) return { kind: "unknown" };
  return { kind: "known", days: Math.max(0, Math.floor((nowMs - sentMs) / DAY_MS)) };
}

/**
 * Does the clinic need to follow this one up? A link at least `reminderDays`
 * old, or one whose age nobody recorded (sent before the stamp existed --
 * every one of those is older than this feature, so asking is the safe
 * reading).
 */
export function referralLinkNeedsFollowUp(age: ReferralLinkAge, reminderDays: number): boolean {
  if (age.kind === "unknown") return true;
  return age.kind === "known" && age.days >= reminderDays;
}

function daysAgo(days: number): string {
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}

/** The partner's line on a referral whose link is out. Null when none. */
export function hospitalReferralLinkNote(age: ReferralLinkAge, reminderDays: number): string | null {
  if (age.kind === "none") return null;
  if (age.kind === "unknown") {
    return "The patient hasn't signed up yet. The clinic will follow up with them.";
  }
  const when = `Accepted ${daysAgo(age.days)}.`;
  return referralLinkNeedsFollowUp(age, reminderDays)
    ? `${when} The patient hasn't signed up yet, so the clinic will follow up with them.`
    : `${when} The clinic sends them a link to sign up and pay.`;
}

/** The clinic's line on the same referral. Null when there is nothing to say. */
export function adminReferralLinkNote(age: ReferralLinkAge, reminderDays: number): string | null {
  if (age.kind === "none") return null;
  if (age.kind === "unknown") return "Not signed up yet. Send their link again?";
  if (!referralLinkNeedsFollowUp(age, reminderDays)) return `Link made ${daysAgo(age.days)}. Send it to them if you haven't yet.`;
  return `Link made ${daysAgo(age.days)} and not used. Send it again?`;
}

/**
 * What the clinic sends with the link, by WhatsApp or pasted anywhere. No
 * health detail: a message can be forwarded or read on a shared phone.
 */
export function referralInviteMessage(input: { firstName: string; hospitalName: string | null; link: string }): string {
  const name = input.firstName.trim();
  const from = input.hospitalName?.trim();
  return `Hello${name ? ` ${name}` : ""}, ${from ? `${from} referred you to us` : "you were referred to us"} for physiotherapy. Your session is ready: open this link to sign up and confirm it. ${input.link}`;
}
