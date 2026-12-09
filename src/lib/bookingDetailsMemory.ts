// What a signed-out visitor typed on the booking wizard's Step 2, kept for
// this tab so a refresh does not wipe it.
//
// sessionStorage, not localStorage: it is one booking in one tab, and a
// shared or borrowed device should not offer a stranger's name and email to
// the next visitor tomorrow. The password is never kept anywhere -- it is
// the one field whose loss costs a few keystrokes and whose keeping costs
// an account.
//
// Every access is guarded: storage can be unavailable (private modes, a
// full quota), and a booking must never fail because a convenience did.

export type RememberedBookingDetails = {
  fullName: string;
  email: string;
  phone: string;
  referralCode: string;
};

export const BOOKING_DETAILS_KEY = "mr_booking_details_v1";

function store(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

/** Reads what was remembered; null when nothing (or nothing usable) was. */
export function parseBookingDetails(raw: string | null): RememberedBookingDetails | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    const details = {
      fullName: text(v.fullName, 100),
      email: text(v.email, 254),
      phone: text(v.phone, 32),
      referralCode: text(v.referralCode, 64),
    };
    return details.fullName || details.email || details.phone || details.referralCode ? details : null;
  } catch {
    return null;
  }
}

export function readBookingDetails(): RememberedBookingDetails | null {
  try {
    return parseBookingDetails(store()?.getItem(BOOKING_DETAILS_KEY) ?? null);
  } catch {
    return null;
  }
}

export function rememberBookingDetails(details: RememberedBookingDetails): void {
  try {
    const s = store();
    if (!s) return;
    if (!details.fullName && !details.email && !details.phone && !details.referralCode) {
      s.removeItem(BOOKING_DETAILS_KEY);
      return;
    }
    s.setItem(BOOKING_DETAILS_KEY, JSON.stringify(details));
  } catch {
    // Storage full or blocked: the form still works, it just won't survive a refresh.
  }
}

export function forgetBookingDetails(): void {
  try {
    store()?.removeItem(BOOKING_DETAILS_KEY);
  } catch {
    // Nothing to do.
  }
}
