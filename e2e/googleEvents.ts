// Reads a session's Google Calendar event back, with the same credentials the
// app uses, so a spec can assert who is on the invite rather than trust that
// the update call was made. Used only where the environment has Google
// credentials; callers skip without them.
import { google } from "googleapis";

export const hasGoogleCredentials = Boolean(
  process.env.GOOGLE_CALENDAR_CLIENT_ID &&
    process.env.GOOGLE_CALENDAR_CLIENT_SECRET &&
    process.env.GOOGLE_CALENDAR_REFRESH_TOKEN
);

function calendar() {
  const auth = new google.auth.OAuth2(process.env.GOOGLE_CALENDAR_CLIENT_ID, process.env.GOOGLE_CALENDAR_CLIENT_SECRET);
  auth.setCredentials({ refresh_token: process.env.GOOGLE_CALENDAR_REFRESH_TOKEN });
  return google.calendar({ version: "v3", auth });
}

export async function getEvent(eventId: string) {
  const res = await calendar().events.get({ calendarId: process.env.GOOGLE_CALENDAR_ID || "primary", eventId });
  return res.data;
}

export async function getEventAttendees(eventId: string): Promise<string[]> {
  const e = await getEvent(eventId);
  return (e.attendees ?? []).map((a) => (a.email ?? "").toLowerCase());
}
