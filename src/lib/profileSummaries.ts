import { formatClinicDate } from "./formatDateTime";

/** What each closed row of the patient's profile says before it is opened, so
 *  most visits ("is my number right?") end without opening anything. */

type Status = { status: "pending" | "declined"; notes?: string | null };

export function personalSummary(
  p: { date_of_birth: string | null; gender: string | null; phone: string | null },
  fieldStatus: Record<string, Status>
): string {
  const states = Object.values(fieldStatus);
  if (states.some((s) => s.status === "pending")) return "The clinic is checking your change";
  if (states.some((s) => s.status === "declined" && s.notes)) return "The clinic wrote back about your change";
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
