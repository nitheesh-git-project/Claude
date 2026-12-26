/**
 * The first line of a patient's Home. Their first name, as a person would say
 * it, and "back" only for somebody who has booked before: a patient seconds
 * after signing up is not back.
 */
export function patientGreeting(fullName: string | null | undefined, beenBefore: boolean): string {
  const hello = beenBefore ? "Welcome back" : "Welcome";
  const parts = (fullName ?? "").replace(/^(mr|mrs|ms|miss|dr)\.?\s+/i, "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return hello;
  // "S. Meera" and "K R Anil" lead with initials: an initial is not a name.
  const name = parts.find((p) => p.replace(/\./g, "").length > 1) ?? parts.join(" ");
  return `${hello}, ${name}`;
}
