"use client";

import {
  appleCalendarPath,
  calendarTargetFor,
  googleCalendarUrl,
  outlookCalendarUrl,
  SESSION_CALENDAR_TITLE,
  sessionCalendarDetails,
} from "@/lib/calendarLinks";
import { hoursPhrase } from "@/lib/clinicPromises";

/**
 * "Add to calendar" on the booking confirmation. One tap opens the calendar
 * this device already uses with the session filled in -- Apple's Calendar on
 * an iPhone, iPad or Mac, Google Calendar (the app, on Android) everywhere
 * else -- instead of downloading a file (calendarLinks.ts). The other
 * calendars are one tap away underneath, for the patient whose calendar is
 * not the one their phone suggests. The title says the time is a request,
 * because until the clinic confirms it, it is.
 */
export default function AddToCalendarLink({
  uid,
  startIso,
  durationMinutes,
  confirmHours,
  joinMinutes,
}: {
  uid: string;
  startIso: string;
  durationMinutes: number;
  confirmHours: number;
  joinMinutes: number;
}) {
  const event = {
    start: startIso,
    durationMinutes,
    title: SESSION_CALENDAR_TITLE,
    details: sessionCalendarDetails(hoursPhrase(confirmHours), joinMinutes),
  };
  const google = googleCalendarUrl(event);
  const outlook = outlookCalendarUrl(event);
  const apple = appleCalendarPath({ start: startIso, durationMinutes, uid, confirmHours, joinMinutes });
  if (!google || !outlook || !apple) return null;

  // Decided on the tap, not at render: the page is the same HTML for every
  // device, so nothing changes under the patient after it loads.
  function openBest(e: React.MouseEvent<HTMLAnchorElement>) {
    const target = calendarTargetFor(navigator.userAgent, navigator.maxTouchPoints ?? 0);
    if (target === "apple") {
      e.preventDefault();
      window.location.href = apple!;
    }
    // Google: the link's own href, in a new tab (Android hands it to the
    // Calendar app).
  }

  const minor =
    "font-semibold text-teal-800 underline underline-offset-2 hover:text-teal-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded";
  return (
    <div className="flex w-full flex-col items-stretch gap-2 sm:w-auto sm:items-center" data-testid="add-to-calendar-group">
      <a
        href={google}
        target="_blank"
        rel="noopener noreferrer"
        onClick={openBest}
        data-testid="add-to-calendar"
        className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-teal-300 bg-white px-5 py-3 text-base font-bold text-teal-800 transition hover:bg-teal-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 sm:w-auto"
      >
        <i className="fa-solid fa-calendar-plus" aria-hidden="true" />
        Add to calendar
      </a>
      <p className="text-center text-sm text-slate-600">
        Or add to{" "}
        <a href={google} target="_blank" rel="noopener noreferrer" className={minor} data-testid="add-to-calendar-google">
          Google
        </a>
        {" · "}
        <a href={apple} className={minor} data-testid="add-to-calendar-apple">
          Apple
        </a>
        {" · "}
        <a href={outlook} target="_blank" rel="noopener noreferrer" className={minor} data-testid="add-to-calendar-outlook">
          Outlook
        </a>
      </p>
    </div>
  );
}
