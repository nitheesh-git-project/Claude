// Sending someone back to the page they were trying to open, once they have
// signed in.
//
// A patient who taps a link to one appointment (in an email, a reminder, a
// bookmark) while signed out used to land on the sign-in page and then on
// the dashboard's front page, and had to find the appointment again. The
// proxy now puts the page they asked for in `?next=` on the way to sign-in,
// and the sign-in card goes there instead of the front page.
//
// `next` arrives in a URL anyone can write, so it is an open-redirect hole
// unless it is checked. The rule is narrow on purpose: **a door only ever
// returns into its own dashboard.** The patient door returns only under
// /patient/dashboard, never to another site, another role's dashboard, or
// a public page. Anything else is ignored and the card goes to the
// dashboard's front page as before. Dependency-free so the check is tested.

export type SignInDoor = "patient" | "therapist" | "hospital" | "admin";

export const DOOR_DASHBOARD: Record<SignInDoor, string> = {
  patient: "/patient/dashboard",
  therapist: "/therapist/dashboard",
  hospital: "/hospital/dashboard",
  admin: "/admin/dashboard",
};

export const DOOR_LOGIN: Record<SignInDoor, string> = {
  patient: "/patient/login",
  therapist: "/therapist/login",
  hospital: "/hospital/login",
  admin: "/admin/login",
};

/** Longer than any real dashboard address; a longer `next` is not one. */
const MAX_NEXT_LENGTH = 512;
const PROBE_ORIGIN = "https://return-to.invalid";

/** Which door a dashboard path belongs to, or null for any other path. */
export function doorForPath(pathname: string): SignInDoor | null {
  for (const door of Object.keys(DOOR_DASHBOARD) as SignInDoor[]) {
    const root = DOOR_DASHBOARD[door];
    if (pathname === root || pathname.startsWith(`${root}/`)) return door;
  }
  return null;
}

/**
 * The sign-in address for a signed-out request to `pathname` + `search`.
 * The dashboard's own front page needs no `next` -- that is where the card
 * goes anyway -- so the plain address is kept for it.
 */
export function signInRedirect(door: SignInDoor, pathname: string, search: string): string {
  const login = DOOR_LOGIN[door];
  const target = `${pathname}${search}`;
  if (target === DOOR_DASHBOARD[door] || target.length > MAX_NEXT_LENGTH) return login;
  return `${login}?next=${encodeURIComponent(target)}`;
}

/**
 * `next` if it is a page inside this door's own dashboard, else null. The
 * value is resolved as a URL first, so `..` segments, a second slash, a
 * backslash or an encoded scheme are judged by where they actually lead,
 * not by how they are spelled.
 */
export function safeReturnPath(door: SignInDoor, next: unknown): string | null {
  if (typeof next !== "string" || next.length === 0 || next.length > MAX_NEXT_LENGTH) return null;
  if (!next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return null;
  if (/[\u0000-\u001f\u007f]/.test(next)) return null;
  let url: URL;
  try {
    url = new URL(next, PROBE_ORIGIN);
  } catch {
    return null;
  }
  if (url.origin !== PROBE_ORIGIN) return null;
  if (doorForPath(url.pathname) !== door) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}
