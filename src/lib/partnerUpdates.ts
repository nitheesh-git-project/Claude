// What a partner hospital is told, by email, about its referrals: each
// status change as it happens, and a short statement once a month
// (owner-approved UX change, Dec 2026). Pure, so the wording and the "is this
// worth an email" rule are tested without sending anything; the sweep that
// sends is partnerUpdatesServer.ts.
//
// Like every email here: no condition, concern, note or health detail. The
// hospital already knows the patient's name (it wrote it); nothing else
// about them goes in.
import { escapeHtml, layout, type Email, type EmailBrand } from "@/lib/legalEmails";

export type PartnerUpdateStatus = "therapist_assigned" | "invite_sent" | "converted" | "declined";

/** The news a change of status is, or null when it is not worth an email:
 *  the hospital's own withdrawal, a referral back in review, an unknown one. */
export function partnerUpdateFor(previous: string | null, current: string): PartnerUpdateStatus | null {
  if (previous === current) return null;
  if (current === "therapist_assigned" || current === "invite_sent" || current === "converted" || current === "declined") {
    return current;
  }
  return null;
}

const LINES: Record<PartnerUpdateStatus, (name: string) => { subject: string; lead: string }> = {
  therapist_assigned: (name) => ({
    subject: `${name} has been taken on`,
    lead: `The clinic has taken ${name} on and a physiotherapist is assigned. They will be in touch with ${name} next.`,
  }),
  invite_sent: (name) => ({
    subject: `${name} has been sent a registration link`,
    lead: `The clinic has sent ${name} a link to register. Once they do, their sessions appear on your dashboard.`,
  }),
  converted: (name) => ({
    subject: `${name} has registered`,
    lead: `${name} has registered with the clinic. Your share of their sessions shows on your Earnings page as each one is delivered.`,
  }),
  declined: (name) => ({
    subject: `The clinic could not take ${name} on`,
    lead: `The clinic was not able to take ${name} on. Your dashboard has the reason and who to contact.`,
  }),
};

export function partnerUpdateEmail(
  brand: EmailBrand,
  f: { patientName: string; status: PartnerUpdateStatus; dashboardUrl: string }
): Email {
  const name = f.patientName.trim() || "your patient";
  const { subject, lead } = LINES[f.status](name);
  const text = `Hello,\n\n${lead}\n\nYour referrals: ${f.dashboardUrl}\n\n${brand.siteName}`;
  const html = layout(
    brand,
    "Update on your referral",
    [
      escapeHtml(lead),
      `<a href="${escapeHtml(f.dashboardUrl)}" style="display:inline-block;background:#1d4ed8;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:10px">See your referrals</a>`,
    ],
    PARTNER_FOOTNOTE
  );
  return { subject, text, html };
}

const PARTNER_FOOTNOTE = "You are receiving this because your organisation refers patients to us. Patients' health details are never sent by email.";

/** "2026-11" for the month before the one `nowMs` falls in (clinic zone is
 *  close enough to UTC at a month's turn for a statement sent days later). */
export function previousMonthKey(nowMs: number): string {
  const d = new Date(nowMs);
  const y = d.getUTCMonth() === 0 ? d.getUTCFullYear() - 1 : d.getUTCFullYear();
  const m = d.getUTCMonth() === 0 ? 12 : d.getUTCMonth();
  return `${y}-${String(m).padStart(2, "0")}`;
}

/** The month's bounds as ISO timestamps, [from, to). */
export function monthBounds(key: string): { from: string; to: string } {
  const [y, m] = key.split("-").map(Number);
  return { from: new Date(Date.UTC(y, m - 1, 1)).toISOString(), to: new Date(Date.UTC(y, m, 1)).toISOString() };
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

/**
 * The monthly statement: counts, not money. The share itself is worked out
 * in one place (hospitalEarnings.ts, on the Earnings page), and an email that
 * recomputed it could disagree with the screen; this points there instead.
 */
export function partnerStatementEmail(
  brand: EmailBrand,
  f: { month: string; referralsSent: number; takenOn: number; sessionsDelivered: number; earningsUrl: string }
): Email {
  const label = monthLabel(f.month);
  const lines = [
    `Referrals you sent: ${f.referralsSent}`,
    `Taken on by the clinic: ${f.takenOn}`,
    `Sessions delivered to patients you referred: ${f.sessionsDelivered}`,
  ];
  const subject = `Your ${label} statement`;
  const text = `Hello,\n\nYour ${label} with us:\n\n${lines.map((l) => `- ${l}`).join("\n")}\n\nYour share for the month, session by session: ${f.earningsUrl}\n\n${brand.siteName}`;
  const html = layout(
    brand,
    `Your ${label} statement`,
    [
      ...lines.map((l) => escapeHtml(l)),
      `<a href="${escapeHtml(f.earningsUrl)}" style="display:inline-block;background:#1d4ed8;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:10px">See your share</a>`,
    ],
    PARTNER_FOOTNOTE
  );
  return { subject, text, html };
}

/** A statement is only worth sending for a month something happened in. */
export function statementWorthSending(f: { referralsSent: number; takenOn: number; sessionsDelivered: number }): boolean {
  return f.referralsSent + f.takenOn + f.sessionsDelivered > 0;
}
