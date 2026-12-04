import { escapeHtml, layout, type Email, type EmailBrand } from "@/lib/legalEmails";

// Emails the app sends to the clinic itself, as opposed to a patient. One for
// now: the reminder that Health Profile reviews have waited too long. It names
// counts and where to look, never a patient -- the address it goes to is a
// shared inbox, and a patient's name does not belong there.

export function healthProfileReviewReminderEmail(
  brand: EmailBrand,
  f: { changes: number; accessRequests: number; waitDays: number }
): Email {
  const parts: string[] = [];
  if (f.changes > 0) parts.push(`${f.changes} health profile ${f.changes === 1 ? "change" : "changes"}`);
  if (f.accessRequests > 0) {
    parts.push(`${f.accessRequests} therapist access ${f.accessRequests === 1 ? "request" : "requests"}`);
  }
  const what = parts.join(" and ");
  const days = `${f.waitDays} ${f.waitDays === 1 ? "day" : "days"}`;
  const subject = `Health Profile reviews waiting more than ${days}`;
  const line1 = `${what} ${f.changes + f.accessRequests === 1 ? "has" : "have"} waited longer than ${days} for a decision.`;
  const line2 = "Open the admin dashboard, then Today, then Health Profile reviews. The oldest is at the top.";
  const line3 = `You get one email for each batch that crosses the limit. The limit is set on Settings, then Clinical Questions.`;
  return {
    subject,
    text: `${line1}\n\n${line2}\n\n${line3}\n\n${brand.siteName}`,
    html: layout(brand, escapeHtml(subject), [escapeHtml(line1), escapeHtml(line2), escapeHtml(line3)], `Sent to the clinic's contact address by ${escapeHtml(brand.siteName)}.`),
  };
}
