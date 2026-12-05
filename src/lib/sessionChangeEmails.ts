// The emails sent when a session changes after it was booked, beyond the
// patient's own booking emails (bookingEmails.ts):
//
// - to the patient when their session moves to a new time (their own move,
//   or the new time they chose because nobody could be confirmed in time);
// - to the physiotherapist who was on a session that was moved or
//   cancelled, so nobody turns up to a session that no longer exists;
// - to the clinic's inbox when a patient takes the refund or a new time
//   because no physiotherapist was confirmed in time -- the clinic missed
//   its side and should know about it the moment it happens.
//
// The same rule as every email here: no condition, concern or notes, and
// no patient name in a staff email -- the session reference finds it on a
// signed-in screen. Pure, every typed value escaped, unit-tested.

import { escapeHtml, layout, type Email, type EmailBrand } from "@/lib/legalEmails";
import type { SessionMode } from "@/lib/bookingEmails";

const MODE_TEXT: Record<SessionMode, string> = { online: "video session", home_visit: "home visit" };

function button(url: string, label: string): string {
  return `<a href="${escapeHtml(url)}" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:10px">${escapeHtml(label)}</a>`;
}

/** Why the session moved, as the patient is told it. */
export type MoveReason = "patient" | "no_therapist";

export type SessionMovedFacts = {
  name: string;
  /** Both already formatted in the clinic's zone. */
  oldWhen: string;
  newWhen: string;
  mode: SessionMode;
  reason: MoveReason;
  dashboardUrl: string;
};

export function sessionMovedEmail(brand: EmailBrand, f: SessionMovedFacts): Email {
  const subject = `Moved: your ${MODE_TEXT[f.mode]} is now ${f.newWhen}`;
  const why =
    f.reason === "no_therapist"
      ? "We're sorry we couldn't confirm a physiotherapist in time for your original booking."
      : null;
  const next = "We'll email you again as soon as your physiotherapist is confirmed for the new time.";
  const text =
    `Hello ${f.name},\n\n` +
    (why ? `${why}\n\n` : "") +
    `Your ${MODE_TEXT[f.mode]} on ${f.oldWhen} has moved to ${f.newWhen}.\n\n${next}\n\n` +
    `Your dashboard: ${f.dashboardUrl}\n\n${brand.siteName}`;
  const html = layout(
    brand,
    "Your session has moved",
    [
      `Hello ${escapeHtml(f.name)},`,
      ...(why ? [escapeHtml(why)] : []),
      `Your ${MODE_TEXT[f.mode]} on ${escapeHtml(f.oldWhen)} has moved to <strong>${escapeHtml(f.newWhen)}</strong>.`,
      escapeHtml(next),
      button(f.dashboardUrl, "Open your dashboard"),
    ],
    "You are receiving this because you booked a session. Your health details are never sent by email; they stay on your dashboard."
  );
  return { subject, text, html };
}

export type TherapistReleasedFacts = {
  name: string;
  sessionRef: string;
  when: string;
  mode: SessionMode;
  change: "moved" | "cancelled" | "reassigned";
  dashboardUrl: string;
};

/** To the physiotherapist who was on it: you are no longer on this session. */
export function therapistSessionReleasedEmail(brand: EmailBrand, f: TherapistReleasedFacts): Email {
  const verb =
    f.change === "moved"
      ? "was moved to a new time by the patient"
      : f.change === "reassigned"
        ? "has been given to another physiotherapist by the clinic"
        : "has been cancelled";
  const subject = `${f.change === "moved" ? "Moved" : f.change === "reassigned" ? "Reassigned" : "Cancelled"}: session ${f.sessionRef} on ${f.when}`;
  const after =
    f.change === "moved"
      ? "You're no longer on it. The clinic confirms who takes the new time, and you'll hear if it's you."
      : f.change === "reassigned"
        ? "You're no longer on it and its calendar invite has been withdrawn. The time is free again on your schedule."
        : "Nothing further is needed from you. The time is free again on your schedule.";
  const text =
    `Hello ${f.name},\n\nSession ${f.sessionRef} (${MODE_TEXT[f.mode]}) on ${f.when} ${verb}.\n\n${after}\n\n` +
    `Your schedule: ${f.dashboardUrl}\n\n${brand.siteName}`;
  const html = layout(
    brand,
    f.change === "moved"
      ? "A session of yours has moved"
      : f.change === "reassigned"
        ? "A session of yours has been reassigned"
        : "A session of yours is cancelled",
    [
      `Hello ${escapeHtml(f.name)},`,
      `Session <strong>${escapeHtml(f.sessionRef)}</strong> (${MODE_TEXT[f.mode]}) on <strong>${escapeHtml(f.when)}</strong> ${verb}.`,
      escapeHtml(after),
      button(f.dashboardUrl, "Open your schedule"),
    ],
    "Sent to the physiotherapist assigned to this session. Patient details stay on the signed-in dashboard."
  );
  return { subject, text, html };
}

export type ClinicAlertFacts = {
  sessionRef: string;
  when: string;
  mode: SessionMode;
  action: "refunded" | "moved";
  /** The new time, for a move. */
  newWhen: string | null;
  adminUrl: string;
};

/** To the clinic's inbox: a patient took the way out because nobody was confirmed in time. */
export function clinicNoTherapistAlertEmail(brand: EmailBrand, f: ClinicAlertFacts): Email {
  const did =
    f.action === "refunded"
      ? "cancelled it and was refunded in full"
      : `moved it to ${f.newWhen ?? "a new time"}, which now needs a physiotherapist`;
  const subject = `No physiotherapist in time: ${f.sessionRef} ${f.action === "refunded" ? "refunded" : "moved"}`;
  const text =
    `Session ${f.sessionRef} (${MODE_TEXT[f.mode]}) on ${f.when} had no physiotherapist confirmed close to its start, ` +
    `so the patient was offered a refund or a new time. They ${did}.\n\n` +
    `Open it in the admin dashboard: ${f.adminUrl}\n\n${brand.siteName}`;
  const html = layout(
    brand,
    "A session had no physiotherapist in time",
    [
      `Session <strong>${escapeHtml(f.sessionRef)}</strong> (${MODE_TEXT[f.mode]}) on <strong>${escapeHtml(f.when)}</strong> had no physiotherapist confirmed close to its start, so the patient was offered a refund or a new time.`,
      `They ${escapeHtml(did)}.`,
      button(f.adminUrl, "Open in admin"),
    ],
    "Sent to the clinic's contact address set in Settings."
  );
  return { subject, text, html };
}

export type TherapistChangedPatientFacts = {
  name: string;
  /** The new physiotherapist's name; the patient is told who is coming. */
  therapistName: string;
  when: string;
  mode: SessionMode;
  dashboardUrl: string;
};

/** To the patient: your confirmed session now has a different physiotherapist. */
export function therapistChangedPatientEmail(brand: EmailBrand, f: TherapistChangedPatientFacts): Email {
  const subject = `Your ${MODE_TEXT[f.mode]} on ${f.when} has a new physiotherapist`;
  const text =
    `Hello ${f.name},\n\nYour ${MODE_TEXT[f.mode]} on ${f.when} is still on, but ${f.therapistName} will now take it. ` +
    `The time and the ${f.mode === "home_visit" ? "address" : "video link"} have not changed; ` +
    `an updated calendar invite is on its way.\n\n` +
    `If you would rather have a different physiotherapist or time, reply to this email or use your dashboard.\n\n` +
    `Your dashboard: ${f.dashboardUrl}\n\n${brand.siteName}`;
  const html = layout(
    brand,
    "Your physiotherapist has changed",
    [
      `Hello ${escapeHtml(f.name)},`,
      `Your ${MODE_TEXT[f.mode]} on <strong>${escapeHtml(f.when)}</strong> is still on, but <strong>${escapeHtml(f.therapistName)}</strong> will now take it.`,
      `The time and the ${f.mode === "home_visit" ? "address" : "video link"} have not changed; an updated calendar invite is on its way.`,
      "If you would rather have a different physiotherapist or time, reply to this email or use your dashboard.",
      button(f.dashboardUrl, "Open your dashboard"),
    ],
    "You are receiving this because you booked a session. Your health details are never sent by email; they stay on your dashboard."
  );
  return { subject, text, html };
}

export type TherapistAssignedFacts = {
  name: string;
  sessionRef: string;
  when: string;
  mode: SessionMode;
  /** True when it was taken over from a colleague. */
  takenOver: boolean;
  dashboardUrl: string;
};

/** To the physiotherapist now on the session. No patient name, as everywhere. */
export function therapistAssignedEmail(brand: EmailBrand, f: TherapistAssignedFacts): Email {
  const subject = `${f.takenOver ? "Reassigned to you" : "Assigned to you"}: session ${f.sessionRef} on ${f.when}`;
  const lead = f.takenOver
    ? `Session ${f.sessionRef} (${MODE_TEXT[f.mode]}) on ${f.when} has been given to you by the clinic.`
    : `Session ${f.sessionRef} (${MODE_TEXT[f.mode]}) on ${f.when} has been assigned to you.`;
  const text = `Hello ${f.name},\n\n${lead}\n\nA calendar invite carries the time${f.mode === "home_visit" ? " and the address" : " and the video link"}. Your schedule: ${f.dashboardUrl}\n\n${brand.siteName}`;
  const html = layout(
    brand,
    f.takenOver ? "A session has been reassigned to you" : "A session has been assigned to you",
    [
      `Hello ${escapeHtml(f.name)},`,
      escapeHtml(lead),
      `A calendar invite carries the time${f.mode === "home_visit" ? " and the address" : " and the video link"}.`,
      button(f.dashboardUrl, "Open your schedule"),
    ],
    "Sent to the physiotherapist assigned to this session. Patient details stay on the signed-in dashboard."
  );
  return { subject, text, html };
}

export type NewTimeRequestFacts = {
  name: string;
  /** The time it has now, formatted in the clinic's zone. */
  when: string;
  mode: SessionMode;
  /** True when the clinic asked (admin button); false when the sweep escalated. */
  askedByClinic: boolean;
  dashboardUrl: string;
};

/**
 * To the patient: the physiotherapist on your session can no longer take it.
 * Offers a new time (their own dashboard, past the usual cut-off) or a refund
 * (reply, or cancel from the dashboard). No clinical detail, as everywhere.
 */
export function sessionNeedsNewTimeEmail(brand: EmailBrand, f: NewTimeRequestFacts): Email {
  const subject = `Please pick a new time for your ${MODE_TEXT[f.mode]} on ${f.when}`;
  const lead = f.askedByClinic
    ? `We need to change your ${MODE_TEXT[f.mode]} on ${f.when}: the physiotherapist booked for it is no longer able to take it.`
    : `Your ${MODE_TEXT[f.mode]} on ${f.when} still needs a physiotherapist, and we have not been able to confirm one yet.`;
  const text =
    `Hello ${f.name},\n\n${lead}\n\n` +
    `You can choose a new time that suits you from your dashboard - this move does not count against your one free change. ` +
    `If no time works, you can cancel from the same place and be refunded in full, or reply to this email and we will help.\n\n` +
    `Your dashboard: ${f.dashboardUrl}\n\n${brand.siteName}`;
  const html = layout(
    brand,
    "Please pick a new time",
    [
      `Hello ${escapeHtml(f.name)},`,
      escapeHtml(lead),
      "You can choose a new time that suits you from your dashboard - this move does not count against your one free change. If no time works, you can cancel from the same place and be refunded in full, or reply to this email and we will help.",
      button(f.dashboardUrl, "Choose a new time"),
    ],
    "You are receiving this because you booked a session. Your health details are never sent by email; they stay on your dashboard."
  );
  return { subject, text, html };
}

export type AutoAssignDigestFacts = {
  /** The clinic day the digest covers, already formatted. */
  dayLabel: string;
  rows: { sessionRef: string; when: string; therapistName: string }[];
  adminUrl: string;
};

/** To the clinic: what the machine assigned yesterday, so nothing happens unseen. */
export function autoAssignDigestEmail(brand: EmailBrand, f: AutoAssignDigestFacts): Email {
  const n = f.rows.length;
  const subject = `${n} session${n === 1 ? "" : "s"} assigned automatically on ${f.dayLabel}`;
  const lines = f.rows.map((r) => `${r.sessionRef} - ${r.when} - ${r.therapistName}`);
  const text =
    `These sessions were given a physiotherapist automatically on ${f.dayLabel} (exactly one therapist was free):\n\n` +
    `${lines.join("\n")}\n\nChange any of them from Sessions: ${f.adminUrl}\n\n${brand.siteName}`;
  const html = layout(
    brand,
    "Assigned automatically",
    [
      `These sessions were given a physiotherapist automatically on <strong>${escapeHtml(f.dayLabel)}</strong> (exactly one therapist was free):`,
      `<ul>${f.rows
        .map(
          (r) =>
            `<li>${escapeHtml(r.sessionRef)} - ${escapeHtml(r.when)} - <strong>${escapeHtml(r.therapistName)}</strong></li>`
        )
        .join("")}</ul>`,
      button(f.adminUrl, "Open Sessions"),
    ],
    "A patient can ask for a different physiotherapist from their dashboard; those requests show on the session in Sessions."
  );
  return { subject, text, html };
}

export type DifferentTherapistRequestFacts = {
  sessionRef: string;
  when: string;
  mode: SessionMode;
  adminUrl: string;
};

/** To the clinic: a patient asked for someone else. No name; the ref finds it. */
export function differentTherapistRequestEmail(brand: EmailBrand, f: DifferentTherapistRequestFacts): Email {
  const subject = `A patient asked for a different physiotherapist: session ${f.sessionRef}`;
  const text =
    `A patient asked for a different physiotherapist on session ${f.sessionRef} (${MODE_TEXT[f.mode]}, ${f.when}).\n\n` +
    `Open it in Sessions and use Change therapist: ${f.adminUrl}\n\n${brand.siteName}`;
  const html = layout(
    brand,
    "A different physiotherapist was requested",
    [
      `A patient asked for a different physiotherapist on session <strong>${escapeHtml(f.sessionRef)}</strong> (${MODE_TEXT[f.mode]}, ${escapeHtml(f.when)}).`,
      button(f.adminUrl, "Open Sessions"),
    ],
    "Nothing has been changed; the session keeps its therapist until you change it."
  );
  return { subject, text, html };
}
