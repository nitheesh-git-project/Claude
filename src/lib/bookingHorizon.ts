// How far ahead a patient may book or move a session (owner's decision, Dec
// 2026): `booking_horizon_days` in site_settings, default 15, read through
// adminSettings.bookingHorizonDays.
//
// Booking used to have no forward limit at all -- a patient could book, or
// move a session to, any day up to 2099. The window is counted in the
// clinic's calendar days: on 3 December with a 15-day window the last day a
// patient can choose is 18 December, whatever hour it is now and wherever the
// patient is. The pickers grey later days out (useOpenSlots) and the routes
// refuse them, with the same answer, so the two cannot drift apart.
//
// It binds the patient's own booking, move and home-visit time request. The
// admin's bookings and sessions booked against a programme credit are not
// bound by it: a programme has its own expiry, and five sessions spread to
// respect its minimum gap normally run past two weeks.
//
// Dependency-free apart from the clinic's calendar day; unit-tested.

import { clinicDateKey } from "@/lib/clinicWeek";

export const DEFAULT_BOOKING_HORIZON_DAYS = 15;

/** `YYYY-MM-DD` plus `days`, on the calendar (no zone, no DST). */
function addDays(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** The last clinic day a patient may choose, as `YYYY-MM-DD`. */
export function lastBookableDateKey(nowMs: number, horizonDays: number): string {
  const days = Number.isInteger(horizonDays) && horizonDays >= 1 ? horizonDays : DEFAULT_BOOKING_HORIZON_DAYS;
  return addDays(clinicDateKey(nowMs), days);
}

/** Whether a slot falls after the last day a patient may choose. */
export function beyondBookingHorizon(slotMs: number, nowMs: number, horizonDays: number): boolean {
  return clinicDateKey(slotMs) > lastBookableDateKey(nowMs, horizonDays);
}

/** What a patient is told when they pick a day past the window. */
export function bookingHorizonError(horizonDays: number): string {
  return `You can book up to ${horizonDays} days ahead. Please pick an earlier date.`;
}
