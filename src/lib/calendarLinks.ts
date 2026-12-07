// "Add to calendar" that opens a calendar instead of downloading a file.
//
// The booking confirmation used to hand over a .ics as a data URL with a
// `download` attribute. On a phone that is a file in Downloads, which is not
// what anybody tapping "Add to calendar" wanted. Each platform has a way in
// that opens its own calendar with the event filled in:
//   - iPhone, iPad and Mac: a real URL answering `text/calendar` inline
//     (/api/calendar/session) - Safari hands it straight to Calendar's
//     "Add event" sheet; nothing is saved to Files;
//   - Android and everything else: Google Calendar's event template link,
//     which Android opens in the Calendar app and a laptop opens in the web
//     calendar;
//   - Outlook (work and home accounts) has its own compose link.
// The clinic's own calendar invite still arrives once the time is confirmed
// (calendarInviteOutcome.ts); this is for the patient who wants it in their
// calendar now.
//
// Dependency-free, so the links are unit-tested.

import { icsUtc } from "./icsEvent";

export type CalendarEvent = {
  start: string | number | Date;
  durationMinutes: number;
  title: string;
  details: string;
};

export type CalendarTarget = "apple" | "google";

function eventWindow(event: CalendarEvent): { startMs: number; endMs: number } | null {
  const raw = event.start;
  const startMs = raw instanceof Date ? raw.getTime() : typeof raw === "number" ? raw : new Date(raw).getTime();
  if (!Number.isFinite(startMs) || !(event.durationMinutes > 0)) return null;
  return { startMs, endMs: startMs + event.durationMinutes * 60_000 };
}

/** Google Calendar's "create event" page, filled in. Null when the start
 *  cannot be read. */
export function googleCalendarUrl(event: CalendarEvent): string | null {
  const w = eventWindow(event);
  if (!w) return null;
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title,
    dates: `${icsUtc(w.startMs)}/${icsUtc(w.endMs)}`,
    details: event.details,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/** Outlook on the web's compose page, filled in. */
export function outlookCalendarUrl(event: CalendarEvent): string | null {
  const w = eventWindow(event);
  if (!w) return null;
  const params = new URLSearchParams({
    path: "/calendar/action/compose",
    rru: "addevent",
    subject: event.title,
    startdt: new Date(w.startMs).toISOString(),
    enddt: new Date(w.endMs).toISOString(),
    body: event.details,
  });
  return `https://outlook.live.com/calendar/0/action/compose?${params.toString()}`;
}

/** The app's own .ics address for one session, answered inline so Apple's
 *  Calendar opens it. Only numbers travel: the title and the words are the
 *  server's (route.ts), so the link cannot be made to say anything else. */
export function appleCalendarPath(input: {
  start: string | number | Date;
  durationMinutes: number;
  uid: string;
  confirmHours: number;
  joinMinutes: number;
}): string | null {
  const w = eventWindow({ start: input.start, durationMinutes: input.durationMinutes, title: "", details: "" });
  if (!w) return null;
  const params = new URLSearchParams({
    start: new Date(w.startMs).toISOString(),
    minutes: String(Math.round(input.durationMinutes)),
    uid: input.uid,
    confirm: String(Math.round(input.confirmHours)),
    join: String(Math.round(input.joinMinutes)),
  });
  return `/api/calendar/session?${params.toString()}`;
}

/** Which calendar "Add to calendar" opens on this device: Apple's on an
 *  iPhone, iPad (which reports itself as a Mac with touch) or Mac; Google's
 *  everywhere else. */
export function calendarTargetFor(userAgent: string, maxTouchPoints = 0): CalendarTarget {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return "apple";
  if (/Macintosh|Mac OS X/i.test(userAgent) && !/Android/i.test(userAgent)) return "apple";
  if (/Mac/i.test(userAgent) && maxTouchPoints > 1) return "apple";
  return "google";
}

/** The session's text in a calendar, in the clinic's words. The time is a
 *  request until the clinic confirms it, and the title says so. */
export const SESSION_CALENDAR_TITLE = "Physiotherapy video session (time requested)";

export function sessionCalendarDetails(confirmHoursPhrase: string, joinMinutes: number): string {
  return `Your clinic confirms this time within ${confirmHoursPhrase}. Your video link appears on your Home page ${joinMinutes} minutes before; tap Join your video call.`;
}

/** The numbers the .ics route accepts, clamped to what a session can be, or
 *  null when the request is not one. */
export function parseSessionCalendarQuery(params: URLSearchParams): {
  startMs: number;
  durationMinutes: number;
  uid: string;
  confirmHours: number;
  joinMinutes: number;
} | null {
  const startMs = new Date(params.get("start") ?? "").getTime();
  const minutes = Number(params.get("minutes"));
  if (!Number.isFinite(startMs) || !Number.isInteger(minutes) || minutes < 5 || minutes > 480) return null;
  const uid = (params.get("uid") ?? "").replace(/[^A-Za-z0-9@._-]/g, "").slice(0, 120) || `${startMs}@moverestore`;
  const confirm = Number(params.get("confirm"));
  const join = Number(params.get("join"));
  return {
    startMs,
    durationMinutes: minutes,
    uid,
    confirmHours: Number.isInteger(confirm) && confirm > 0 && confirm <= 168 ? confirm : 24,
    joinMinutes: Number.isInteger(join) && join >= 0 && join <= 240 ? join : 15,
  };
}
