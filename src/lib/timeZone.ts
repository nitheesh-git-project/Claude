/**
 * Whether a string names a real IANA timezone, by asking the runtime's own
 * timezone database -- no bundled list, no pattern to keep up to date.
 *
 * Abbreviations and offsets ("IST", "GMT+5:30") are refused: they are not
 * zone names, and Google Calendar rejects them outright.
 */
export function isValidTimeZone(value: string): boolean {
  if (!/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)+$/.test(value) && value !== "UTC") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/**
 * The zone a request named, when it names a real one, else `fallback`. For
 * the routes that store a booking's timezone: every reader already falls
 * back to the clinic's zone on an unknown name, so a bad one was harmless to
 * read -- but it was still stored, up to any length, as the booking's zone.
 */
export function requestTimeZoneOr(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const value = raw.trim();
  return value && value.length <= 64 && isValidTimeZone(value) ? value : fallback;
}
