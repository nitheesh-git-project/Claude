// Pure date/slot helpers for the /book wizard's Step 1 picker. Kept
// dependency-free (same convention as therapistAvailability.ts) so the
// lead-time and calendar math is unit-testable without rendering.
//
// Every timestamp here is built the same way Step 1 has always built it --
// `new Date("YYYY-MM-DDTHH:00")`, i.e. parsed in the *browser's* local
// timezone, which is the timezone Step 1 shows the patient. This file
// deliberately does not re-implement or "fix" that: the booking validation
// in BookingWizard.goToStep2 compares against the same value, so the picker
// and the validator can never disagree about whether a slot is far enough
// out.

import { AVAILABILITY_HOURS, DAY_ORDER, DAY_LABELS_SHORT } from "@/lib/therapistAvailability";

// Minimum lead time between "now" and the start of a bookable slot. Was
// previously an inline `12 * 60 * 60 * 1000` in two separate places in
// BookingWizard (the validator and the time dropdown's filter); pulled out
// here so the picker and the validator can't drift apart.
export const BOOKING_LEAD_TIME_HOURS = 12;
export const BOOKING_LEAD_TIME_MS = BOOKING_LEAD_TIME_HOURS * 60 * 60 * 1000;

// Home visits need a longer runway than an online session -- a therapist has
// to physically reach the address, not just be free -- so every function
// below takes an optional lead time and defaults to the online one.
//
// Deliberately a parameter rather than a second copy of this module. The
// whole reason these helpers exist is that the picker and the validator were
// once separate inline expressions that drifted; forking the file for a
// second lead time would recreate exactly that bug one level up. Callers
// pass site_settings.home_visit_lead_time_hours through
// leadTimeMsFromHours().
export function leadTimeMsFromHours(hours: number): number {
  return Math.max(0, hours) * 60 * 60 * 1000;
}

// How far ahead the picker is willing to look for an eligible date. Only
// bounds the "find the earliest bookable date" scan so a pathological
// availability list can't spin forever -- with the standard 6AM-11PM hours
// the answer is always today or tomorrow.
const MAX_LOOKAHEAD_DAYS = 120;

export function toDateKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Local midnight for a YYYY-MM-DD key. Note the lack of a "Z" -- this is
// intentionally local-time, matching slotStartMs below.
export function fromDateKey(dateKey: string): Date {
  const [year, month, day] = dateKey.split("-").map(Number);
  return new Date(year, month - 1, day);
}

// Start of one slot, in local time -- byte-for-byte the same expression
// Step 1's original validator used.
export function slotStartMs(dateKey: string, hour: number): number {
  return new Date(`${dateKey}T${String(hour).padStart(2, "0")}:00`).getTime();
}

/**
 * Whether a slot (by its start instant) is one a therapist can take --
 * openHours.ts. Optional everywhere below: absent or null means "not
 * checked", and every hour that clears the lead time is offered, which is how
 * the pickers behaved before the roster was consulted.
 */
export type SlotOpenCheck = ((slotStartMs: number) => boolean) | null | undefined;

export function isSlotBookable(
  dateKey: string,
  hour: number,
  nowMs: number,
  leadTimeMs: number = BOOKING_LEAD_TIME_MS,
  isOpen?: SlotOpenCheck
): boolean {
  const start = slotStartMs(dateKey, hour);
  return start >= nowMs + leadTimeMs && (!isOpen || isOpen(start));
}

// The hours on `dateKey` that clear the lead-time rule. Returned in the
// same ascending order as AVAILABILITY_HOURS, so `[0]` is always the
// earliest bookable hour of that day.
export function bookableHoursForDate(
  dateKey: string,
  nowMs: number,
  leadTimeMs: number = BOOKING_LEAD_TIME_MS,
  isOpen?: SlotOpenCheck
): number[] {
  return AVAILABILITY_HOURS.filter((hour) => isSlotBookable(dateKey, hour, nowMs, leadTimeMs, isOpen));
}

// A date is offerable exactly when at least one of its slots clears the
// lead time -- "today" typically drops off entirely, and the boundary day
// is partially available rather than all-or-nothing.
export function isDateBookable(
  dateKey: string,
  nowMs: number,
  leadTimeMs: number = BOOKING_LEAD_TIME_MS,
  isOpen?: SlotOpenCheck
): boolean {
  return AVAILABILITY_HOURS.some((hour) => isSlotBookable(dateKey, hour, nowMs, leadTimeMs, isOpen));
}

// First date (scanning forward from today) with any bookable slot. Returns
// null only if nothing qualifies within MAX_LOOKAHEAD_DAYS, which the
// caller must treat as "no availability" rather than assuming a date.
export function earliestBookableDateKey(
  nowMs: number,
  leadTimeMs: number = BOOKING_LEAD_TIME_MS,
  isOpen?: SlotOpenCheck
): string | null {
  const cursor = new Date(nowMs);
  for (let i = 0; i < MAX_LOOKAHEAD_DAYS; i++) {
    const key = toDateKey(cursor);
    if (isDateBookable(key, nowMs, leadTimeMs, isOpen)) return key;
    cursor.setDate(cursor.getDate() + 1);
    cursor.setHours(0, 0, 0, 0);
  }
  return null;
}

// Picking a plain **date** rather than a bookable slot.
//
// The month grid below was written for one job -- offer the days a session
// could start on -- so every cell it draws is judged by the lead-time rule,
// and a day in the past is never offerable. That is correct for booking and
// wrong for every other date in the app: a report's "from" filter, the day a
// cost was incurred, a leave range, a medical document's own date. Those were
// native `<input type="date">` boxes, which is the one piece of UI here
// nobody designed.
//
// Passing `bounds` says "this grid is picking a date, not a slot": the lead
// time is not applied at all, and a day is selectable exactly when it sits
// inside the bounds. Date keys are `YYYY-MM-DD`, so a string comparison is
// already the right ordering -- no parsing, and no timezone to get wrong.
//
// A separate argument rather than a second calendar, for the reason the
// `compact` mode is a mode: two month grids is how the two grow different
// ideas of which days exist.
export type DateBounds = {
  /** Earliest selectable day, inclusive. Omitted means no floor -- which is
   *  what a report filter over past data needs. */
  minDateKey?: string | null;
  /** Latest selectable day, inclusive. */
  maxDateKey?: string | null;
};

export function isDateWithinBounds(dateKey: string, bounds: DateBounds): boolean {
  if (bounds.minDateKey && dateKey < bounds.minDateKey) return false;
  if (bounds.maxDateKey && dateKey > bounds.maxDateKey) return false;
  return true;
}

export type CalendarCell = {
  dateKey: string;
  dayOfMonth: number;
  bookable: boolean;
  isToday: boolean;
};

export type CalendarMonth = {
  year: number;
  // 0-indexed, matching Date#getMonth().
  month: number;
  label: string;
  // Leading nulls pad the first week so the 1st lands under its real
  // weekday column; trailing nulls pad the last week to a full 7.
  cells: (CalendarCell | null)[];
};

// Weekday column headers, Monday-first -- reusing the roster's existing
// DAY_ORDER/DAY_LABELS_SHORT rather than declaring a second, subtly
// different week convention in the same app.
export const WEEKDAY_HEADERS = DAY_ORDER.map((d) => DAY_LABELS_SHORT[d]);

function weekdayColumn(date: Date): number {
  return DAY_ORDER.indexOf(date.getDay());
}

// One month's grid, with each cell pre-resolved to bookable/not so the
// calendar component stays presentational.
export function buildCalendarMonth(
  year: number,
  month: number,
  nowMs: number,
  leadTimeMs: number = BOOKING_LEAD_TIME_MS,
  bounds?: DateBounds,
  isOpen?: SlotOpenCheck
): CalendarMonth {
  const first = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayKey = toDateKey(new Date(nowMs));

  const cells: (CalendarCell | null)[] = Array(weekdayColumn(first)).fill(null);
  for (let day = 1; day <= daysInMonth; day++) {
    const dateKey = toDateKey(new Date(year, month, day));
    cells.push({
      dateKey,
      dayOfMonth: day,
      bookable: bounds
        ? isDateWithinBounds(dateKey, bounds)
        : isDateBookable(dateKey, nowMs, leadTimeMs, isOpen),
      isToday: dateKey === todayKey,
    });
  }
  while (cells.length % 7 !== 0) cells.push(null);

  return {
    year,
    month,
    // No `timeZone` here, deliberately, unlike everywhere else that renders
    // a date (see formatDateTime.ts). `first` is `new Date(y, m, 1)` -- a
    // wall-clock date with no instant behind it, the same expression the
    // slot validator uses. Pinning it to IST would format that local
    // midnight in another zone and print the previous month's name for any
    // viewer east of India.
    label: first.toLocaleDateString(undefined, { month: "long", year: "numeric" }),
    cells,
  };
}

// Locale-aware long form for the confirmation line under the calendar --
// never a bare numeric format, which is ambiguous across regions.
export function formatDateKeyLong(dateKey: string): string {
  // Wall-clock again -- fromDateKey builds local midnight. See the note on
  // `label` above for why this one must not be pinned.
  return fromDateKey(dateKey).toLocaleDateString(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

// The short form a date **field** prints on its own button: "12 Sept 2026".
//
// Lives here rather than in formatDateTime.ts for the reason `formatDateKeyLong`
// above does, and it is the whole reason that file's sweep exempts this one: a
// date key is a wall-clock date with no instant behind it, so pinning it to the
// clinic's zone would format a local midnight elsewhere and print the previous
// day for any viewer east of India.
export function formatDateKeyMedium(dateKey: string): string {
  return fromDateKey(dateKey).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

// True when `month` (of `year`) contains no bookable date at all, used to
// stop the calendar's "previous month" arrow from walking back into fully
// unbookable history.
export function isMonthEntirelyUnbookable(
  year: number,
  month: number,
  nowMs: number,
  leadTimeMs: number = BOOKING_LEAD_TIME_MS,
  bounds?: DateBounds,
  isOpen?: SlotOpenCheck
): boolean {
  return !buildCalendarMonth(year, month, nowMs, leadTimeMs, bounds, isOpen).cells.some(
    (c) => c?.bookable
  );
}

// Every slot in this app starts on the hour: AVAILABILITY_HOURS is whole
// hours, and every picker builds its time from that list. Two admin screens
// used to offer a raw <input type="time"> / datetime-local instead, so a
// booking at 6:52 was reachable through the UI; they now share the picker,
// and this is the same rule stated where a request cannot get round it.
//
// **It is checked in the booking's own timezone, not the server's.** India is
// UTC+05:30, so 6 PM IST is 12:30 UTC -- reading the minute off the instant
// (or off a server that happens to run in UTC) would fail every correct
// booking in the clinic and pass an incorrect one 30 minutes out. The wizard
// builds slots in the *patient's* local time and records which timezone that
// was, so the answer to "is this a whole hour" is only meaningful against
// that same zone.
export const CLINIC_TIMEZONE = "Asia/Kolkata";

/**
 * The minute-past-the-hour an instant falls on, in `timeZone`. Null when the
 * instant or the zone is unusable, which the caller treats as a refusal
 * rather than as zero.
 */
export function slotMinuteInZone(iso: string, timeZone?: string | null): number | null {
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return null;
  const zone = timeZone?.trim() || CLINIC_TIMEZONE;
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      minute: "numeric",
      hour12: false,
    }).formatToParts(new Date(ms));
    const minute = parts.find((p) => p.type === "minute")?.value;
    return minute === undefined ? null : Number(minute);
  } catch {
    // An unknown IANA zone: fall back to the clinic's rather than accepting
    // anything, so a bad timezone string cannot be a way past this check.
    if (zone === CLINIC_TIMEZONE) return null;
    return slotMinuteInZone(iso, CLINIC_TIMEZONE);
  }
}

/** Whether an instant is exactly on the hour in the booking's own timezone. */
export function isWholeHourSlot(iso: string, timeZone?: string | null): boolean {
  const ms = new Date(iso).getTime();
  // Whole minutes first: this catches stray seconds and milliseconds, which
  // the zone-aware minute below cannot see.
  if (!Number.isFinite(ms) || ms % 60_000 !== 0) return false;
  return slotMinuteInZone(iso, timeZone) === 0;
}

/** The refusal every route gives for a slot that is not on the hour, so the
 *  message a patient or an admin reads is the same wherever it comes from. */
export const NOT_WHOLE_HOUR_ERROR =
  "Sessions start on the hour. Pick a time like 6:00 or 7:00.";

const NAIVE_SLOT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

function zoneOffsetMs(utcMs: number, zone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(utcMs));
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second")) - utcMs;
}

/**
 * The instant a booking request means, as an ISO string -- or null when it
 * names none.
 *
 * A time with a zone (`...Z`, `...+05:30`) is taken as it is. A wall time
 * without one (`2026-10-07T18:00`) is read **in the booking's own timezone**,
 * falling back to the clinic's -- never in the server's. `new Date()` on a
 * zone-less string uses the host's zone, so on a UTC server "18:00" became
 * 18:00 UTC, which is 23:30 in India: every programme slot a patient tapped
 * was refused as "not on the hour", and the e2e suite never saw it because it
 * runs the app with TZ=Asia/Kolkata.
 */
export function resolveSlotInstant(
  slotDateTime: string | null | undefined,
  timeZone?: string | null
): string | null {
  if (!slotDateTime || typeof slotDateTime !== "string") return null;
  const value = slotDateTime.trim();
  const naive = NAIVE_SLOT.exec(value);
  if (!naive) {
    const ms = new Date(value).getTime();
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }
  const [, y, mo, d, h, mi, s] = naive;
  const wallMs = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s ?? 0));
  if (!Number.isFinite(wallMs)) return null;
  let zone = timeZone?.trim() || CLINIC_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
  } catch {
    zone = CLINIC_TIMEZONE;
  }
  // Two passes settle a wall time near a DST change; India has none, but a
  // patient booking from abroad might.
  let utc = wallMs - zoneOffsetMs(wallMs, zone);
  utc = wallMs - zoneOffsetMs(utc, zone);
  return new Date(utc).toISOString();
}

// ---------------------------------------------------------------------------
// Picking a slot in a zone that is not the browser's.
//
// The month grid and the hour list above work in *local* wall-clock time,
// which is right for the patient's own wizard (it records the zone it used).
// Staff pickers are different: an admin choosing "3 PM" for a session means
// 3 PM in the clinic's zone (or the booking's own), whatever their laptop is
// set to. Built in local time, a UTC browser turned "10:00" into 15:30 IST,
// and every route refused it as "Sessions start on the hour".
//
// Rather than teach every grid helper a zone, a staff picker hands them a
// *shifted clock*: an instant whose local-time getters read the target
// zone's wall clock. Every local-time comparison above (lead time, which day
// is "today") then answers in that zone, and only the two conversions in and
// out of an instant -- below -- need to know the zone at all.
// ---------------------------------------------------------------------------

function usableZone(timeZone?: string | null): string {
  const zone = timeZone?.trim() || CLINIC_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return zone;
  } catch {
    return CLINIC_TIMEZONE;
  }
}

function localOffsetMs(ms: number): number {
  return -new Date(ms).getTimezoneOffset() * 60_000;
}

/** An instant whose local getters read `timeZone`'s wall clock at `ms`. */
export function wallClockMs(ms: number, timeZone?: string | null): number {
  const zone = usableZone(timeZone);
  return ms + zoneOffsetMs(ms, zone) - localOffsetMs(ms);
}

/**
 * How far a zone's wall clock is ahead of the browser's, in whole minutes.
 *
 * `wallClockMs(now) - now` is that offset *plus* the sub-second part of `now`
 * that the zone conversion drops, so it came out as -239 ms on a browser
 * already in the clinic's zone. The admin pickers subtract it to turn a
 * wall-clock grid slot back into a real instant and look that instant up in
 * the open hours -- an exact match on the millisecond -- so every lookup
 * missed by a few hundred milliseconds, no hour was ever open, and every
 * date on Book a session greyed out in every timezone. Offsets are whole
 * minutes, so the noise rounds away.
 */
export function wallClockShiftMs(nowMs: number, timeZone?: string | null): number {
  // `|| 0`: a zero offset must be 0, not -0.
  return Math.round((wallClockMs(nowMs, timeZone) - nowMs) / 60_000) * 60_000 || 0;
}

/** The instant for `hour`:00 on `dateKey` in `timeZone`, or null. */
export function zonedSlotMs(dateKey: string, hour: number | null, timeZone?: string | null): number | null {
  if (!dateKey || hour === null) return null;
  const iso = resolveSlotInstant(`${dateKey}T${String(hour).padStart(2, "0")}:00`, usableZone(timeZone));
  return iso ? Date.parse(iso) : null;
}

/** A stored instant as `{dateKey, hour}` on `timeZone`'s wall clock. */
export function zonedSlotParts(
  iso: string | null,
  timeZone?: string | null
): { dateKey: string; hour: number | null } {
  if (!iso) return { dateKey: "", hour: null };
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return { dateKey: "", hour: null };
  const wall = new Date(wallClockMs(ms, timeZone));
  return { dateKey: toDateKey(wall), hour: wall.getHours() };
}

/** "India time (IST)" for the clinic's zone, else the zone's own name. */
export function zoneLabel(timeZone?: string | null): string {
  const zone = usableZone(timeZone);
  return zone === CLINIC_TIMEZONE ? "India time (IST)" : zone.replace(/_/g, " ");
}

/**
 * "Same again" (owner-approved UX change, Dec 2026): the first slot on the
 * same weekday at the same hour as the patient's last session that clears
 * the lead time, in the browser's local zone like everything else here.
 * Null when that hour is not one the clinic offers, or when the last slot is
 * not a real instant. The roster check happens afterwards, in the wizard: a
 * closed hour is cleared there and the patient picks another.
 */
export function sameAgainSlot(
  lastSlotMs: number,
  nowMs: number,
  leadTimeMs: number = BOOKING_LEAD_TIME_MS
): { dateKey: string; hour: number } | null {
  if (!Number.isFinite(lastSlotMs)) return null;
  const last = new Date(lastSlotMs);
  const hour = last.getHours();
  if (last.getMinutes() !== 0 || !AVAILABILITY_HOURS.includes(hour)) return null;
  // Whole weeks after the last session that reach the lead time, then a
  // step at a time (a clock change can move the local hour by one).
  const weeks = Math.max(1, Math.floor((nowMs + leadTimeMs - lastSlotMs) / (7 * 86_400_000)));
  const cursor = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 7 * weeks);
  for (let i = 0; i < 3; i++) {
    const key = toDateKey(cursor);
    if (isSlotBookable(key, hour, nowMs, leadTimeMs)) return { dateKey: key, hour };
    cursor.setDate(cursor.getDate() + 7);
  }
  return null;
}
