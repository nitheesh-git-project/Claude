// One answer to "what time does this say", for the whole app.
//
// `toLocaleString()` with no `timeZone` formats in whatever zone the
// *runtime* is in. On the server that is the host's, which is UTC -- so a
// session booked for 6 PM IST rendered as "12:30 PM" on the patient's own
// Overview, and the same call inside a client component rendered it in the
// browser's zone instead, which is a different wrong answer and a hydration
// mismatch between them. Ninety-one call sites were formatting this way.
//
// Every figure here is pinned to **`Asia/Kolkata`** and `en-IN`. This clinic
// operates in one country, its admins are there, and the alternative -- each
// viewer's own zone -- means two people reading the same screen disagree
// about when a session is, with nothing on screen to say why. That is the
// same reasoning the old `formatIST` was written with; this module is that
// decision applied everywhere rather than on one surface, and that helper is
// folded in below as `formatClinicDateTimeWithZone`.
//
// **A session slot is the one exception.** It is formatted in the zone the
// patient booked it in (`appointments.patient_timezone`), by
// `formatSlotTime` -- the booking's own record of what the patient was
// looking at when they chose it. Use that for a slot; use these for
// everything else a row is stamped with.

export const CLINIC_DISPLAY_TIMEZONE = "Asia/Kolkata";
const LOCALE = "en-IN";

function formatter(options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat(LOCALE, { ...options, timeZone: CLINIC_DISPLAY_TIMEZONE });
}

const DATE = formatter({ day: "numeric", month: "short", year: "numeric" });
const DATE_SHORT = formatter({ day: "numeric", month: "short" });
const TIME = formatter({ hour: "numeric", minute: "2-digit", hour12: true });
const DATE_TIME = formatter({
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

/** An unreadable or missing date renders as a dash rather than
 *  "Invalid Date", which is a developer's string on a patient's screen. */
function safe(value: string | number | Date | null | undefined, f: Intl.DateTimeFormat) {
  if (value === null || value === undefined || value === "") return "-";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return f.format(date);
}

/** `12 Sep 2026` */
export function formatClinicDate(value: string | number | Date | null | undefined) {
  return safe(value, DATE);
}

/** `12 Sep` -- for a strip where the year is obvious from context. */
export function formatClinicDateShort(value: string | number | Date | null | undefined) {
  return safe(value, DATE_SHORT);
}

/** `6:00 pm` */
export function formatClinicTime(value: string | number | Date | null | undefined) {
  return safe(value, TIME);
}

const WEEKDAY = formatter({ weekday: "short" });
const DAY = formatter({ day: "numeric" });
const MONTH = formatter({ month: "short" });

/** `{ weekday: "Thu", day: "9", month: "Oct" }` -- the stacked date block a
 *  compact row shows. Dashes for a missing or unreadable date, like the
 *  rest of these. */
export function clinicDayParts(value: string | number | Date | null | undefined) {
  return { weekday: safe(value, WEEKDAY), day: safe(value, DAY), month: safe(value, MONTH) };
}

const MONTH_YEAR = formatter({ month: "short", year: "numeric" });

/** `Sep 2026` -- a month as one bar of a year-long chart. */
export function formatClinicMonthYear(value: string | number | Date | null | undefined) {
  return safe(value, MONTH_YEAR);
}

/** `12 Sep 2026, 6:00 pm` */
const DATE_LONG = formatter({ weekday: "long", day: "numeric", month: "long", year: "numeric" });

/** "Tuesday, 10 November 2026": a date written out, for a page that is
 *  dated like a diary (the notebook). */
export function formatClinicDateLong(value: string | number | Date | null | undefined) {
  if (value === null || value === undefined || value === "") return "-";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  // Assembled from parts: the locale's own long form puts the comma before
  // the year ("Tuesday 10 November, 2026"), which is not how a date is
  // written at the top of a page.
  const parts = Object.fromEntries(DATE_LONG.formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.weekday}, ${parts.day} ${parts.month} ${parts.year}`;
}

/** "Thursday, 10 December": today written out without the year, under a
 *  clock (the stats page door). */
export function formatClinicWeekdayDate(value: string | number | Date | null | undefined) {
  if (value === null || value === undefined || value === "") return "-";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  const parts = Object.fromEntries(DATE_LONG.formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.weekday}, ${parts.day} ${parts.month}`;
}

/** "Sat 2 Jan 2027", for a day that stands on its own in a list or a chart. */
export function formatClinicDayDate(value: string | number | Date | null | undefined) {
  const { weekday, day, month } = clinicDayParts(value);
  // The date alone ends in the year: "2 Jan 2027".
  return day === "-" ? "-" : `${weekday} ${day} ${month} ${formatClinicDate(value).slice(-4)}`;
}

export function formatClinicDateTime(value: string | number | Date | null | undefined) {
  return safe(value, DATE_TIME);
}

/** `12 Sep 2026, 6:00 pm IST` -- the same instant with its zone named out loud.
 *
 *  Reserved for the stamps a person reads as a fact about an *account* rather
 *  than about their own care: when it was created, and when a credential was
 *  issued. Two reasons the zone is spelled out only here. These figures get
 *  quoted back down a phone line ("you created it at ten past four") by an
 *  admin in India to somebody who may not be, where every other figure in the
 *  app is read on the screen it is printed on. And this is what
 *  `src/lib/formatIST.ts` did before it was folded in -- it was a second
 *  formatter over the same locale and the same zone, written for exactly this
 *  surface, so deleting it without keeping the suffix would have quietly
 *  dropped information from five screens. */
export function formatClinicDateTimeWithZone(value: string | number | Date | null | undefined) {
  const rendered = formatClinicDateTime(value);
  // A dash means there was nothing to read; "- IST" would attach a zone to an
  // absence.
  return rendered === "-" ? rendered : `${rendered} IST`;
}

/**
 * An instant in a *named* zone with its short zone name: "28 Nov 2026,
 * 10:00 am UTC". Only for the one place a time is shown in somebody else's
 * zone -- the booking wizard, whose picker draws the visitor's own hours --
 * so every other figure keeps to the clinic's. The zone is always explicit
 * (never the runtime's), and an unknown zone returns "" rather than throwing.
 */
export function formatDateTimeInZone(value: string | number | Date | null | undefined, timeZone: string): string {
  if (value === null || value === undefined || !timeZone) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(LOCALE, {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone,
      timeZoneName: "short",
    }).format(date);
  } catch {
    return "";
  }
}

