import { NextRequest, NextResponse } from "next/server";
import { buildIcs } from "@/lib/icsEvent";
import { hoursPhrase } from "@/lib/clinicPromises";
import {
  parseSessionCalendarQuery,
  SESSION_CALENDAR_TITLE,
  sessionCalendarDetails,
} from "@/lib/calendarLinks";

// One session as a calendar event, answered inline as text/calendar so an
// iPhone, iPad or Mac opens it in Calendar's "Add event" sheet rather than
// saving a file (calendarLinks.ts). Public and stateless: it reads no
// database and knows no patient -- only numbers arrive, and the title and
// words are written here, so the address cannot be made to say anything the
// clinic did not.
export async function GET(request: NextRequest) {
  const query = parseSessionCalendarQuery(request.nextUrl.searchParams);
  if (!query) {
    return NextResponse.json({ error: "That calendar link is not for a session." }, { status: 400 });
  }
  const ics = buildIcs({
    uid: query.uid,
    start: query.startMs,
    durationMinutes: query.durationMinutes,
    title: SESSION_CALENDAR_TITLE,
    description: sessionCalendarDetails(hoursPhrase(query.confirmHours), query.joinMinutes),
  });
  if (!ics) {
    return NextResponse.json({ error: "That calendar link is not for a session." }, { status: 400 });
  }
  return new Response(ics, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="physiotherapy-session.ics"',
      "Cache-Control": "private, max-age=0, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
