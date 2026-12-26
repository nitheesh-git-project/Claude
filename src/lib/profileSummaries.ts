import { formatClinicDate } from "./formatDateTime";

/** What each closed row of a patient's or therapist's profile says before it is opened, so
 *  most visits ("is my number right?") end without opening anything. */

type Status = { status: "pending" | "declined"; notes?: string | null };

/** Where a change stands with the clinic, which matters more than what is on
 *  file; null when there is nothing to say. */
function reviewLine(fieldStatus: Record<string, Status>): string | null {
  const states = Object.values(fieldStatus);
  if (states.some((s) => s.status === "pending")) return "The clinic is checking your change";
  if (states.some((s) => s.status === "declined" && s.notes)) return "The clinic wrote back about your change";
  return null;
}

export function personalSummary(
  p: { date_of_birth: string | null; gender: string | null; phone: string | null },
  fieldStatus: Record<string, Status>
): string {
  const waiting = reviewLine(fieldStatus);
  if (waiting) return waiting;
  const known = [p.date_of_birth ? formatClinicDate(p.date_of_birth) : null, p.gender, p.phone].filter(Boolean);
  return known.length > 0 ? known.join(" · ") : "Add your date of birth and phone number";
}

export function emergencySummary(p: {
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  preferred_language: string | null;
}): string {
  const who = p.emergency_contact_name || p.emergency_contact_phone;
  return [who ?? "No emergency contact yet", p.preferred_language].filter(Boolean).join(" · ");
}

/** `null` is a list that could not be read, which is not an empty one. */
export function addressesSummary(addresses: { label: string | null; is_default: boolean }[] | null): string {
  if (addresses === null) return "Didn't load just now";
  if (addresses.length === 0) return "None saved yet";
  if (addresses.length === 1) return addresses[0].label || "1 saved";
  return `${addresses.length} saved`;
}

/** The therapist's bio and languages: what patients read on Our Team. */
export function publicProfileSummary(
  p: { bio: string | null; languages: string | null },
  bioStatus: "pending" | "declined" | null
): string {
  if (bioStatus === "pending") return "The clinic is checking your bio";
  if (bioStatus === "declined") return "Your last bio wasn't approved";
  return [p.bio?.trim() ? "Bio added" : "No bio yet", p.languages?.trim()].filter(Boolean).join(" · ");
}

/** The therapist's qualifications. `fieldStatus` also carries the bio, which
 *  has a row of its own, so only this row's fields are read. */
export function credentialsSummary(
  p: { credentials: string | null; years_experience: number | null; phone: string | null },
  fieldStatus: Record<string, Status>
): string {
  const waiting = reviewLine(Object.fromEntries(Object.entries(fieldStatus).filter(([field]) => field !== "bio")));
  if (waiting) return waiting;
  const years = p.years_experience;
  const known = [p.credentials?.trim(), years === null ? null : `${years} ${years === 1 ? "year" : "years"}`, p.phone].filter(Boolean);
  return known.length > 0 ? known.join(" · ") : "Add your qualifications";
}

/** A partner hospital's own details: who we ring, and on what number. */
export function organisationSummary(p: { full_name: string | null; phone: string | null }, fieldStatus: Record<string, Status>): string {
  const waiting = reviewLine(fieldStatus);
  if (waiting) return waiting;
  const known = [p.full_name?.trim(), p.phone].filter(Boolean);
  return known.length > 0 ? known.join(" · ") : "Add a contact name and phone number";
}
