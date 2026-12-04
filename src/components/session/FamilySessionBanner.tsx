import { recipientBanner } from "@/lib/careRecipient";

/**
 * The first thing a clinician sees on a session booked for someone other than
 * the account holder (QA-Session-Scenarios M7): who the patient actually is,
 * and who booked. Without it the card names the account holder as the
 * patient and the real patient survives only as a line of notes.
 */
export default function FamilySessionBanner({
  recipientName,
  relationship,
  age,
  bookerName,
  someoneWithThem,
}: {
  recipientName: string;
  relationship?: string | null;
  age?: number | null;
  bookerName?: string | null;
  someoneWithThem?: boolean | null;
}) {
  return (
    <p
      data-testid="family-session-banner"
      className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-950"
    >
      <i className="fa-solid fa-people-roof mr-2" aria-hidden="true" />
      {recipientBanner({ recipientName, relationship, age, bookerName, someoneWithThem })}
    </p>
  );
}
