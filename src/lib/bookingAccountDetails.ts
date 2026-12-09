// The rules for the details a booking-wizard account may be corrected to
// (/api/patient/booking-account). Dependency-free so the wording and the
// limits are unit-tested; the phone check is passed in, since its module
// carries the country table.

export type BookingAccountDetails = { fullName: string; email: string; phone: string };

export type BookingAccountCheck =
  | { ok: true; value: BookingAccountDetails }
  | { ok: false; error: string; field: "fullName" | "email" | "phone" };

export const MAX_NAME_LENGTH = 100;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateBookingAccountDetails(
  input: BookingAccountDetails,
  isValidPhone: (value: string) => boolean
): BookingAccountCheck {
  const fullName = input.fullName.trim().replace(/\s+/g, " ");
  const email = input.email.trim().toLowerCase();
  const phone = input.phone.trim();
  if (!fullName) return { ok: false, error: "Please enter your full name.", field: "fullName" };
  if (fullName.length > MAX_NAME_LENGTH) {
    return { ok: false, error: `Please keep your name under ${MAX_NAME_LENGTH} characters.`, field: "fullName" };
  }
  if (!email || email.length > 254 || !EMAIL_PATTERN.test(email)) {
    return { ok: false, error: "Please enter a valid email address.", field: "email" };
  }
  if (phone && !isValidPhone(phone)) {
    return { ok: false, error: "Please enter a valid phone number, or leave it for later.", field: "phone" };
  }
  return { ok: true, value: { fullName, email, phone } };
}
