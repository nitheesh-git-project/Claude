/**
 * What a browser says when a request never reached the server.
 *
 * Every engine words it differently and none of them says anything a patient
 * can act on: Safari "Load failed", Chrome "Failed to fetch", Firefox
 * "NetworkError when attempting to fetch resource.", React Native-style
 * "Network request failed". A sign-in box that prints that text is
 * reporting a symptom as though it were a diagnosis -- the person has
 * typed a correct password and is told something broke.
 *
 * Dependency-free so the wording is unit-tested; the live listener lives in
 * `networkStatus.ts` and `components/system/OfflineBanner.tsx`.
 */

export const OFFLINE_MESSAGE =
  "No internet connection. Please connect to the internet and try again.";

/**
 * The internet works (our own pages answer) but this request got nowhere:
 * the database's address is down, or this network blocks it. Never said as
 * "no internet": the person can see that it is not true. The fix named here
 * is the one a person can try.
 */
export const UNREACHABLE_MESSAGE =
  "We couldn't connect to our server, though your internet is working. Please try again. If it keeps happening, switch between Wi-Fi and mobile data.";

/** A sign-in request the service itself failed to answer. */
export const SERVICE_DOWN_MESSAGE =
  "Sign-in isn't working just now. This is a problem on our side. Please try again in a few minutes.";

const PATTERNS = [
  /^load failed$/i,
  /failed to fetch/i,
  /networkerror when attempting to fetch/i,
  /network request failed/i,
  /the internet connection appears to be offline/i,
  /the network connection was lost/i,
  /network connection (was )?lost/i,
  /err_internet_disconnected/i,
  /err_network_changed/i,
];

/** True when the text is a browser's own "the request never got out". */
export function isNetworkFailureMessage(message: unknown): boolean {
  if (typeof message !== "string") return false;
  const text = message.trim();
  return text.length > 0 && PATTERNS.some((p) => p.test(text));
}

/**
 * The text to show for a caught error: ours when it is a connectivity
 * failure, otherwise whatever the error said (or the fallback).
 */
export function friendlyErrorMessage(error: unknown, fallback: string): string {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
  if (isNetworkFailureMessage(message)) return OFFLINE_MESSAGE;
  return message || fallback;
}

/**
 * The text a sign-in or registration box shows for a Supabase Auth error. Its
 * own refusals ("Invalid login credentials") are kept; a server failure reads
 * as "HTTP 504" or "{}" there, which tells nobody anything.
 */
export function signInErrorMessage(error: { message: string; status?: number }): string {
  if (typeof error.status === "number" && error.status >= 500) return SERVICE_DOWN_MESSAGE;
  return friendlyErrorMessage(error.message, SERVICE_DOWN_MESSAGE);
}
