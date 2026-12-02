// What the admin's "Onboard a hospital" form sends, checked before an auth
// account is created (/api/admin/onboard-hospital).
//
// The route used to test only that each field was truthy and that
// Number(share) landed in 0-100. So an empty share became 0% (Number("") is
// 0), `true` became 1%, an object was stored as the organisation's name, and
// a malformed email reached GoTrue and came back as a 500. Every one of those
// is the caller's mistake and deserves a 400 that says which field.
//
// The form posts FormData, so the share arrives as a string ("15") as often
// as a number; both are accepted, nothing else is.
//
// Dependency-free, unit-tested.

import { MAX_NAME_LENGTH, MAX_ORGANIZATION_LENGTH } from "@/lib/profileChangeValidation";

/** RFC 5321's practical limit, the same one the sign-in forms use. */
export const MAX_EMAIL_LENGTH = 254;

export type HospitalOnboardingInput = {
  email: string;
  organizationName: string;
  fullName: string;
  revenueSharePercent: number;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function text(raw: unknown, label: string, max: number): string | { error: string } {
  if (typeof raw !== "string" || raw.trim().length < 2) return { error: `Enter the ${label}.` };
  const value = raw.trim();
  if (value.length > max) return { error: `The ${label} is too long (${max} characters at most).` };
  return value;
}

function share(raw: unknown): number | { error: string } {
  const error = { error: "Revenue share must be a number between 0 and 100." };
  let value: number;
  if (typeof raw === "number") value = raw;
  else if (typeof raw === "string" && /^\s*\d+(\.\d+)?\s*$/.test(raw)) value = Number(raw);
  else return error;
  if (!Number.isFinite(value) || value < 0 || value > 100) return error;
  return value;
}

export function parseHospitalOnboarding(body: {
  email?: unknown;
  organizationName?: unknown;
  fullName?: unknown;
  revenueSharePercent?: unknown;
}): HospitalOnboardingInput | { error: string } {
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!email || email.length > MAX_EMAIL_LENGTH || !EMAIL_RE.test(email)) {
    return { error: "Enter a valid email address for the hospital's login." };
  }
  const organizationName = text(body.organizationName, "organisation name", MAX_ORGANIZATION_LENGTH);
  if (typeof organizationName !== "string") return organizationName;
  const fullName = text(body.fullName, "contact person's name", MAX_NAME_LENGTH);
  if (typeof fullName !== "string") return fullName;
  const revenueSharePercent = share(body.revenueSharePercent);
  if (typeof revenueSharePercent !== "number") return revenueSharePercent;
  return { email, organizationName, fullName, revenueSharePercent };
}

/** A GoTrue refusal that is about the address, not about us: 4xx, not 500. */
export function onboardingCreateErrorStatus(message: string | undefined): number {
  const m = (message ?? "").toLowerCase();
  if (m.includes("already") && (m.includes("registered") || m.includes("exists"))) return 409;
  if (m.includes("email") && (m.includes("invalid") || m.includes("validate"))) return 400;
  return 500;
}
