export const REFERRAL_STATUS_LABELS: Record<string, string> = {
  pending_review: "Needs an answer",
  therapist_assigned: "Therapist assigned",
  // The status is written when the clinic assigns a therapist and the sign-up
  // link is made. The app sends nothing: a person sends that link, from their
  // own WhatsApp. "Registration link sent" told the hospital something had
  // reached the patient when nobody knew that it had. What is true on both
  // screens is whose move it is.
  invite_sent: "Waiting for patient to sign up",
  converted: "Registered",
  declined: "Declined",
  // The partner took it back -- kept apart from `declined`, which is the
  // clinic's decision and carries the clinic's reason.
  withdrawn: "Withdrawn",
};

/** The partner's word for a status: the same as the filter chips on their
 *  Referrals screen. The clinic says "Needs an answer"; a partner sees "Waiting
 *  on the clinic", and the badge used to disagree with the chip beside it. */
const PARTNER_LABELS: Record<string, string> = {
  pending_review: "Waiting on the clinic",
  therapist_assigned: "Therapist assigned",
};

export function partnerReferralStatusLabel(status: string): string {
  return PARTNER_LABELS[status] ?? formatReferralStatus(status);
}

/** One colour per status, on the badge and in Home's updates (StatusPill's and
 *  the feed's tone names): waiting amber, moving blue, registered green,
 *  declined red, withdrawn grey. Every badge used to be the same green, so a
 *  declined patient looked like one doing well. */
export function referralStatusTone(status: string): "warn" | "info" | "good" | "bad" | "neutral" {
  switch (status) {
    case "pending_review":
      return "warn";
    case "therapist_assigned":
    case "invite_sent":
      return "info";
    case "converted":
      return "good";
    case "declined":
      return "bad";
    default:
      return "neutral";
  }
}

export function formatReferralStatus(status: string) {
  return REFERRAL_STATUS_LABELS[status] ?? status;
}

/**
 * The referral lifecycle, named once.
 *
 * `patient_referrals.status` is CHECKed to exactly five values, and the
 * hospital's own dashboard was filtering for `"pending"` and `"accepted"` --
 * neither of which the column can ever hold. So "Referrals with the clinic"
 * and "Accepted" read **0 for every partner, permanently**, on the screen a
 * partner opens to see what happened to the patients they sent. It looked
 * like a clinic that never actioned anything.
 *
 * That is what a state machine spread across screens costs. The five values
 * live in one place with the labels, and the groupings below are what a
 * screen should ask rather than comparing strings itself -- a status added
 * tomorrow is then a compile error in one file instead of a silent zero in
 * three.
 */
export const REFERRAL_STATUSES = [
  "pending_review",
  "therapist_assigned",
  "invite_sent",
  "converted",
  "declined",
  "withdrawn",
] as const;

export type ReferralStatus = (typeof REFERRAL_STATUSES)[number];

/** Still waiting on somebody at the clinic. */
export function isReferralWithClinic(status: string): boolean {
  return status === "pending_review" || status === "therapist_assigned";
}

/**
 * The clinic took this patient on -- a therapist was assigned, a link went
 * out, or they registered. Deliberately includes `therapist_assigned`: from
 * the partner's side, the moment a clinician is on it is the moment it was
 * accepted, and waiting for the patient to register is not the partner's
 * business.
 */
export function isReferralAccepted(status: string): boolean {
  return (
    status === "therapist_assigned" ||
    status === "invite_sent" ||
    status === "converted"
  );
}

/** Nothing further will happen without a new referral. */
export function isReferralClosed(status: string): boolean {
  return status === "converted" || status === "declined" || status === "withdrawn";
}

/** The partner can still withdraw it -- nobody has been sent a link. */
export function isReferralWithdrawable(status: string): boolean {
  return status === "pending_review" || status === "therapist_assigned";
}
