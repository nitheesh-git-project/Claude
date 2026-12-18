import { googleRequest, type GoogleCredentials } from "@/lib/googleApi";
import { BASE_DURATION_MINUTES } from "@/lib/pricing";
import { openMeetSpaceAccess } from "@/lib/googleMeetSpace";
import { isValidTimeZone } from "@/lib/timeZone";

const DEFAULT_TIMEZONE = "Asia/Kolkata";

// Any real IANA zone, judged by the runtime's own timezone database
// (isValidTimeZone). The old pattern accepted one "Region/City" segment, so
// valid zones like America/Argentina/Buenos_Aires silently became
// Asia/Kolkata -- a session created an hour or more away from the time the
// patient chose. Free text ("IST", "GMT+5:30") is still refused and falls
// back to the clinic's zone.
function normalizeTimezone(timezone: string | null | undefined): string {
  return timezone && isValidTimeZone(timezone) ? timezone : DEFAULT_TIMEZONE;
}

/**
 * Privileged server-only credentials for the dedicated Calendar. Bypasses no
 * security itself, but the refresh token gives full read/write access to
 * calendar events on the one authorized Gmail account's dedicated calendar
 * -- never import this from a Client Component or expose it to the browser.
 * Mirrors createAdminClient()'s "fresh instance per call" shape.
 */
function calendarCredentials(): GoogleCredentials {
  return {
    kind: "oauth",
    clientId: process.env.GOOGLE_CALENDAR_CLIENT_ID ?? "",
    clientSecret: process.env.GOOGLE_CALENDAR_CLIENT_SECRET ?? "",
    refreshToken: process.env.GOOGLE_CALENDAR_REFRESH_TOKEN ?? "",
  };
}

const CALENDAR_API = "https://www.googleapis.com/calendar/v3";

function eventsUrl(calendarId: string, eventId?: string): string {
  const base = `${CALENDAR_API}/calendars/${encodeURIComponent(calendarId)}/events`;
  return eventId ? `${base}/${encodeURIComponent(eventId)}` : base;
}

/** The two fields of a Calendar event this module reads back. */
type CalendarEvent = { id?: string | null; hangoutLink?: string | null };

function logCalendarError(action: string, appointmentId: string, err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  // invalid_grant means the refresh token itself is dead (revoked, or the
  // authorizing account's password changed) -- no automatic recovery is
  // possible short of re-running scripts/get-google-refresh-token.mjs.
  // Logged as a distinctly greppable line so it doesn't blend into
  // generic per-appointment API failure noise.
  if (message.includes("invalid_grant")) {
    console.error(
      `[googleCalendar] invalid_grant -- refresh token is dead, re-run scripts/get-google-refresh-token.mjs (appointment ${appointmentId})`
    );
  } else {
    console.error(`[googleCalendar] ${action} failed for appointment ${appointmentId}:`, err);
  }
  return message;
}

type SessionEventInput = {
  appointmentId: string;
  patientEmail: string;
  therapistEmail: string;
  slotTime: string;
  durationMinutes?: number | null;
  timezone?: string | null;
};

type CalendarEventInput = SessionEventInput & {
  // Physical address for a home visit. Rendered by Google Maps inside the
  // event, on both the patient's and the therapist's copy.
  location?: string | null;
  // Free-text shown under the event -- access notes for a home visit
  // ("2nd floor, ring twice"), which are the difference between the
  // therapist finding the door and phoning support.
  description?: string | null;
  // Whether to attach a Meet conference. False for home visits: there is
  // nothing to join, the therapist is coming to the address.
  withMeet: boolean;
  // Whether to follow the event's creation by switching its Meet space to
  // OPEN access, so neither party has to knock. Defaults to true; the admin
  // switch that turns it off lives in googleCalendarSync, alongside the
  // google_meet_enabled read, so this module stays free of database reads.
  // Meaningless without withMeet.
  openAccess?: boolean;
  summary?: string;
};

export type CreatedCalendarEvent = {
  eventId: string;
  meetLink: string | null;
  // null when no Meet space was involved (a home visit, or open access
  // switched off) -- deliberately three-valued rather than a boolean, since
  // "we never tried" and "we tried and the waiting room is still on" need
  // different words on the admin's screen.
  meetAccessOpen: boolean | null;
  meetAccessError: string | null;
};

/**
 * Creates a Calendar event inviting the patient and therapist, optionally
 * with an auto-generated Meet link. Never throws -- a Calendar-API failure
 * must never block a booking/payment/reassignment from completing (same
 * graceful-degradation philosophy as Razorpay elsewhere in this codebase).
 *
 * `withMeet: false` is what home visits use. The event still matters, and
 * arguably matters more: Calendar's `sendUpdates: "all"` invite email is the
 * ONLY outbound message this platform sends to a patient (there is no email,
 * SMS or WhatsApp integration anywhere in the codebase), so skipping the
 * event for home visits would mean someone books a therapist to come to
 * their house and receives no confirmation of any kind.
 *
 * Returns the created event's id, plus a Meet link only when one was
 * requested and issued.
 */
/**
 * Each guest sees the clinic and themselves, never the other guest.
 *
 * The invite Google emails is the event itself, guest list included, so a
 * patient opening it saw their therapist's personal address -- and a QA
 * walk saw both test accounts listed as guests on the patient's own
 * calendar. Nobody on a session needs the other person's email: they meet
 * on the Meet link, and they message through the app. Sent on the insert
 * and on every patch, so an event made before this is corrected the next
 * time it is touched. Nor can a guest forward the invite to others: the
 * link opens the session itself.
 */
export const SESSION_GUEST_PRIVACY = {
  guestsCanSeeOtherGuests: false,
  guestsCanInviteOthers: false,
} as const;

export async function createSessionCalendarEvent(
  input: CalendarEventInput
): Promise<CreatedCalendarEvent | { error: string }> {
  const {
    appointmentId,
    patientEmail,
    therapistEmail,
    slotTime,
    durationMinutes,
    timezone,
    location,
    description,
    withMeet,
    openAccess = true,
    summary,
  } = input;
  const calendarId = process.env.GOOGLE_CALENDAR_ID;
  if (!calendarId) {
    return { error: "GOOGLE_CALENDAR_ID is not configured" };
  }
  try {
    const auth = calendarCredentials();
    const tz = normalizeTimezone(timezone);
    const start = new Date(slotTime);
    const end = new Date(start.getTime() + (durationMinutes ?? BASE_DURATION_MINUTES) * 60_000);

    const event = await googleRequest<CalendarEvent>(auth, {
      url: eventsUrl(calendarId),
      method: "POST",
      params: {
        // Only meaningful when a conference is actually requested; harmless
        // otherwise, but kept conditional so a home-visit insert doesn't
        // advertise conference support it isn't using.
        conferenceDataVersion: withMeet ? 1 : 0,
        sendUpdates: "all",
      },
      data: {
        summary: summary ?? "Physiotherapy Session",
        start: { dateTime: start.toISOString(), timeZone: tz },
        end: { dateTime: end.toISOString(), timeZone: tz },
        attendees: [{ email: patientEmail }, { email: therapistEmail }],
        ...SESSION_GUEST_PRIVACY,
        ...(location ? { location } : {}),
        ...(description ? { description } : {}),
        ...(withMeet
          ? {
              conferenceData: {
                // Stable, not random -- makes conference-data creation
                // idempotent against an accidental duplicate call for the
                // same appointment.
                createRequest: {
                  requestId: appointmentId,
                  conferenceSolutionKey: { type: "hangoutsMeet" },
                },
              },
            }
          : {}),
      },
    });

    const eventId = event?.id;
    if (!eventId) {
      return { error: "Calendar API did not return an event id" };
    }
    if (withMeet) {
      const meetLink = event?.hangoutLink;
      if (!meetLink) {
        return { error: "Calendar API did not return an event id / Meet link" };
      }
      // Deliberately after the event exists and never able to undo it: the
      // session is bookable and joinable at this point, and the only thing
      // riding on this call is whether somebody has to be admitted. A
      // failure is recorded and reported, never raised -- see
      // googleMeetSpace.ts.
      if (!openAccess) {
        return { eventId, meetLink, meetAccessOpen: null, meetAccessError: null };
      }
      const access = await openMeetSpaceAccess(auth, meetLink);
      if (access !== true) {
        console.error(
          `[googleCalendar] open access failed for appointment ${appointmentId}: ${access.error}`
        );
        return { eventId, meetLink, meetAccessOpen: false, meetAccessError: access.error };
      }
      return { eventId, meetLink, meetAccessOpen: true, meetAccessError: null };
    }
    return { eventId, meetLink: null, meetAccessOpen: null, meetAccessError: null };
  } catch (err) {
    return { error: logCalendarError("create", appointmentId, err) };
  }
}

/**
 * The original online-session entry point, preserved verbatim in behaviour
 * so no existing caller had to change: a Meet event, and a `meetLink` that
 * is always a string when the call succeeds.
 */
export async function createSessionMeetEvent(
  input: SessionEventInput
): Promise<(CreatedCalendarEvent & { meetLink: string }) | { error: string }> {
  const result = await createSessionCalendarEvent({ ...input, withMeet: true });
  if ("error" in result) return result;
  if (!result.meetLink) {
    return { error: "Calendar API did not return an event id / Meet link" };
  }
  return { ...result, meetLink: result.meetLink };
}

/**
 * Switches an already-created session's Meet space to OPEN access, for the
 * rows whose original attempt failed -- the admin's manual Fix button and
 * the automatic sweep behind it. Separate from event creation on purpose:
 * the event and the link are fine, so re-creating them (the shape the Meet
 * *sync* retry has) would orphan a calendar event to fix a waiting room.
 *
 * Idempotent by nature -- setting an already-OPEN space to OPEN changes
 * nothing -- so a duplicate call is harmless.
 */
export async function openMeetAccessForLink(
  appointmentId: string,
  meetLink: string
): Promise<true | { error: string }> {
  try {
    const result = await openMeetSpaceAccess(calendarCredentials(), meetLink);
    if (result !== true) {
      console.error(
        `[googleCalendar] open access failed for appointment ${appointmentId}: ${result.error}`
      );
    }
    return result;
  } catch (err) {
    return { error: logCalendarError("open access", appointmentId, err) };
  }
}

type SessionEventUpdateInput = {
  appointmentId: string;
  eventId: string;
  patientEmail: string;
  therapistEmail: string;
  slotTime: string;
  durationMinutes?: number | null;
  timezone?: string | null;
  // Home visits only. Passing it patches the event's address; omitting it
  // leaves whatever is there alone, which is what every online caller
  // wants. Both matter: an admin correcting a wrong flat number has to
  // reach the invite the therapist is actually navigating by, or they drive
  // to the old house.
  location?: string | null;
  description?: string | null;
  // Reassignment only: replace the event's Meet conference with a new one,
  // so the removed therapist's link stops working. See updateSessionMeetEvent.
  newConference?: boolean;
};

/**
 * Patches an existing event's time and attendees in place -- deliberately
 * omits conferenceData so the Meet link never regenerates on a reschedule
 * or reassignment (PATCH semantics: an omitted field is left unchanged).
 *
 * Except `newConference`, which a change of therapist sets: the Meet space is
 * usually OPEN (no knock), so taking the old therapist off the attendee list
 * does nothing while they still hold the link. A new createRequest replaces
 * the conference, and the new link is returned for the caller to store.
 * Never throws.
 */
export async function updateSessionMeetEvent(
  input: SessionEventUpdateInput
): Promise<true | { meetLink: string } | { error: string }> {
  const {
    appointmentId,
    eventId,
    patientEmail,
    therapistEmail,
    slotTime,
    durationMinutes,
    timezone,
    location,
    description,
    newConference = false,
  } = input;
  const calendarId = process.env.GOOGLE_CALENDAR_ID;
  if (!calendarId) {
    return { error: "GOOGLE_CALENDAR_ID is not configured" };
  }
  try {
    const tz = normalizeTimezone(timezone);
    const start = new Date(slotTime);
    const end = new Date(start.getTime() + (durationMinutes ?? BASE_DURATION_MINUTES) * 60_000);

    const event = await googleRequest<CalendarEvent>(calendarCredentials(), {
      url: eventsUrl(calendarId, eventId),
      method: "PATCH",
      params: { sendUpdates: "all", conferenceDataVersion: newConference ? 1 : undefined },
      data: {
        start: { dateTime: start.toISOString(), timeZone: tz },
        end: { dateTime: end.toISOString(), timeZone: tz },
        attendees: [{ email: patientEmail }, { email: therapistEmail }],
        ...SESSION_GUEST_PRIVACY,
        // Only sent when the caller supplied one -- PATCH leaves an omitted
        // field untouched, so online sessions are unaffected.
        ...(location !== undefined && location !== null ? { location } : {}),
        ...(description !== undefined && description !== null ? { description } : {}),
        ...(newConference
          ? {
              conferenceData: {
                // Random, unlike creation: a fixed id would hand back the
                // existing conference instead of a new one.
                createRequest: {
                  requestId: `${appointmentId}-${crypto.randomUUID()}`,
                  conferenceSolutionKey: { type: "hangoutsMeet" },
                },
              },
            }
          : {}),
      },
    });
    if (newConference) {
      const meetLink = event?.hangoutLink;
      if (!meetLink) return { error: "Calendar API did not return a new Meet link" };
      return { meetLink };
    }
    return true;
  } catch (err) {
    return { error: logCalendarError("update", appointmentId, err) };
  }
}

/**
 * Deletes a session's Calendar event -- Google emails all current attendees
 * the cancellation automatically. A 404/410 (event already gone, e.g.
 * manually removed by a human) is treated as success, not a failure. Never
 * throws; returns false only on a genuine, unexpected API error.
 */
export async function deleteSessionMeetEvent(appointmentId: string, eventId: string): Promise<boolean> {
  const calendarId = process.env.GOOGLE_CALENDAR_ID;
  if (!calendarId) {
    logCalendarError("delete", appointmentId, new Error("GOOGLE_CALENDAR_ID is not configured"));
    return false;
  }
  try {
    await googleRequest(calendarCredentials(), {
      url: eventsUrl(calendarId, eventId),
      method: "DELETE",
      params: { sendUpdates: "all" },
    });
    return true;
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (status === 404 || status === 410) {
      return true;
    }
    logCalendarError("delete", appointmentId, err);
    return false;
  }
}
