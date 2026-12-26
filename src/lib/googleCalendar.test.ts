import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearGoogleTokenCache, setGoogleRetryDelayForTests } from "@/lib/googleApi";
import {
  createSessionCalendarEvent,
  deleteSessionMeetEvent,
  openMeetAccessForLink,
  updateSessionMeetEvent,
} from "@/lib/googleCalendar";

// The Calendar and Meet calls as Google receives them. These pin the exact
// requests the old googleapis client sent, so swapping the client changed
// nothing a patient or therapist sees: same event, same invite emails, same
// Meet link, same open waiting room.

type Call = { url: URL; method: string; body: unknown };
let calls: Call[];
let answers: Array<(call: Call) => Response>;

function json(status: number, body: unknown): Response {
  return new Response(body === null ? null : JSON.stringify(body), { status });
}

beforeEach(() => {
  calls = [];
  answers = [];
  clearGoogleTokenCache();
  setGoogleRetryDelayForTests(0);
  vi.stubEnv("GOOGLE_CALENDAR_ID", "clinic@group.calendar.google.com");
  vi.stubEnv("GOOGLE_CALENDAR_CLIENT_ID", "cid");
  vi.stubEnv("GOOGLE_CALENDAR_CLIENT_SECRET", "secret");
  vi.stubEnv("GOOGLE_CALENDAR_REFRESH_TOKEN", "rt");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      if (url === "https://oauth2.googleapis.com/token") return json(200, { access_token: "tok", expires_in: 3600 });
      const call: Call = { url: new URL(url), method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(call);
      const answer = answers.shift();
      if (!answer) throw new Error(`unexpected call ${call.method} ${url}`);
      return answer(call);
    })
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const EVENTS = "/calendar/v3/calendars/clinic%40group.calendar.google.com/events";
const BASE = {
  appointmentId: "appt-1",
  patientEmail: "patient@example.com",
  therapistEmail: "therapist@example.com",
  slotTime: "2026-12-20T09:00:00.000Z",
  durationMinutes: 45,
  timezone: "Asia/Kolkata",
};

describe("createSessionCalendarEvent", () => {
  it("creates a Meet event with invites, private guests, then opens the waiting room", async () => {
    answers.push(
      () => json(200, { id: "evt1", hangoutLink: "https://meet.google.com/abc-defg-hij" }),
      () => json(200, { name: "spaces/XYZ" }),
      () => json(200, { name: "spaces/XYZ" })
    );
    const result = await createSessionCalendarEvent({ ...BASE, withMeet: true });
    expect(result).toEqual({
      eventId: "evt1",
      meetLink: "https://meet.google.com/abc-defg-hij",
      meetAccessOpen: true,
      meetAccessError: null,
    });

    const [insert, getSpace, patchSpace] = calls;
    expect(insert.method).toBe("POST");
    expect(insert.url.host).toBe("www.googleapis.com");
    expect(insert.url.pathname).toBe(EVENTS);
    expect(Object.fromEntries(insert.url.searchParams)).toEqual({ conferenceDataVersion: "1", sendUpdates: "all" });
    expect(insert.body).toEqual({
      summary: "Physiotherapy Session",
      start: { dateTime: "2026-12-20T09:00:00.000Z", timeZone: "Asia/Kolkata" },
      end: { dateTime: "2026-12-20T09:45:00.000Z", timeZone: "Asia/Kolkata" },
      attendees: [{ email: "patient@example.com" }, { email: "therapist@example.com" }],
      guestsCanSeeOtherGuests: false,
      guestsCanInviteOthers: false,
      conferenceData: {
        createRequest: { requestId: "appt-1", conferenceSolutionKey: { type: "hangoutsMeet" } },
      },
    });

    expect(getSpace.method).toBe("GET");
    expect(getSpace.url.toString()).toBe("https://meet.googleapis.com/v2/spaces/abc-defg-hij");
    expect(patchSpace.method).toBe("PATCH");
    expect(patchSpace.url.toString()).toBe("https://meet.googleapis.com/v2/spaces/XYZ?updateMask=config.accessType");
    expect(patchSpace.body).toEqual({ config: { accessType: "OPEN" } });
  });

  it("makes a home visit an invite with the address and no Meet", async () => {
    answers.push(() => json(200, { id: "evt2" }));
    const result = await createSessionCalendarEvent({
      ...BASE,
      withMeet: false,
      location: "12 MG Road, Bengaluru",
      description: "2nd floor, ring twice",
      summary: "Home visit",
    });
    expect(result).toEqual({ eventId: "evt2", meetLink: null, meetAccessOpen: null, meetAccessError: null });
    expect(calls).toHaveLength(1);
    expect(calls[0].url.searchParams.get("conferenceDataVersion")).toBe("0");
    expect(calls[0].body).toMatchObject({ summary: "Home visit", location: "12 MG Road, Bengaluru", description: "2nd floor, ring twice" });
    expect(calls[0].body).not.toHaveProperty("conferenceData");
  });

  it("keeps the event when only the waiting-room change is refused", async () => {
    answers.push(
      () => json(200, { id: "evt1", hangoutLink: "https://meet.google.com/abc-defg-hij" }),
      () => json(403, { error: { code: 403, message: "Request had insufficient authentication scopes." } })
    );
    const result = await createSessionCalendarEvent({ ...BASE, withMeet: true });
    expect(result).toMatchObject({ eventId: "evt1", meetAccessOpen: false });
    expect((result as { meetAccessError: string }).meetAccessError).toMatch(/^Meet refused the access change \(403\)/);
  });

  it("skips the waiting-room change when open access is off", async () => {
    answers.push(() => json(200, { id: "evt1", hangoutLink: "https://meet.google.com/abc-defg-hij" }));
    const result = await createSessionCalendarEvent({ ...BASE, withMeet: true, openAccess: false });
    expect(result).toMatchObject({ meetAccessOpen: null, meetAccessError: null });
    expect(calls).toHaveLength(1);
  });

  it("returns Google's words, never throws, and names a dead token in the log", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json(400, { error: "invalid_grant", error_description: "Token has been expired or revoked." }))
    );
    const result = await createSessionCalendarEvent({ ...BASE, withMeet: true });
    expect(result).toEqual({ error: "invalid_grant: Token has been expired or revoked." });
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("invalid_grant -- refresh token is dead"));
  });

  it("refuses without a calendar id, before calling Google", async () => {
    vi.stubEnv("GOOGLE_CALENDAR_ID", "");
    await expect(createSessionCalendarEvent({ ...BASE, withMeet: true })).resolves.toEqual({
      error: "GOOGLE_CALENDAR_ID is not configured",
    });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("updateSessionMeetEvent", () => {
  it("patches time and guests in place, leaving the Meet link alone", async () => {
    answers.push(() => json(200, { id: "evt1" }));
    await expect(updateSessionMeetEvent({ ...BASE, eventId: "evt1" })).resolves.toBe(true);
    const [patch] = calls;
    expect(patch.method).toBe("PATCH");
    expect(patch.url.pathname).toBe(`${EVENTS}/evt1`);
    expect(Object.fromEntries(patch.url.searchParams)).toEqual({ sendUpdates: "all" });
    expect(patch.body).not.toHaveProperty("conferenceData");
    expect(patch.body).toMatchObject({ guestsCanSeeOtherGuests: false, guestsCanInviteOthers: false });
  });

  it("asks for a fresh conference on a change of therapist and returns the new link", async () => {
    answers.push(() => json(200, { id: "evt1", hangoutLink: "https://meet.google.com/new-link-abc" }));
    await expect(updateSessionMeetEvent({ ...BASE, eventId: "evt1", newConference: true })).resolves.toEqual({
      meetLink: "https://meet.google.com/new-link-abc",
    });
    const [patch] = calls;
    expect(patch.url.searchParams.get("conferenceDataVersion")).toBe("1");
    const requestId = (patch.body as { conferenceData: { createRequest: { requestId: string } } }).conferenceData.createRequest.requestId;
    expect(requestId).toMatch(/^appt-1-[0-9a-f-]{36}$/);
  });
});

describe("deleteSessionMeetEvent", () => {
  it("deletes with cancellation emails to the guests", async () => {
    answers.push(() => json(204, null));
    await expect(deleteSessionMeetEvent("appt-1", "evt1")).resolves.toBe(true);
    expect(calls[0].method).toBe("DELETE");
    expect(calls[0].url.pathname).toBe(`${EVENTS}/evt1`);
    expect(calls[0].url.searchParams.get("sendUpdates")).toBe("all");
  });

  it.each([404, 410])("treats an event already gone (%i) as deleted", async (status) => {
    answers.push(() => json(status, { error: { code: status, message: "Not Found" } }));
    await expect(deleteSessionMeetEvent("appt-1", "evt1")).resolves.toBe(true);
  });

  it("retries a server error three times, then reports a failure", async () => {
    for (let i = 0; i < 4; i++) answers.push(() => json(500, { error: { code: 500, message: "Backend Error" } }));
    await expect(deleteSessionMeetEvent("appt-1", "evt1")).resolves.toBe(false);
    expect(calls).toHaveLength(4);
  });

  it("reports a refusal straight away", async () => {
    answers.push(() => json(403, { error: { code: 403, message: "Forbidden" } }));
    await expect(deleteSessionMeetEvent("appt-1", "evt1")).resolves.toBe(false);
    expect(calls).toHaveLength(1);
  });
});

describe("openMeetAccessForLink", () => {
  it("opens the waiting room of an existing session's space", async () => {
    answers.push(
      () => json(200, { name: "spaces/XYZ" }),
      () => json(200, { name: "spaces/XYZ" })
    );
    await expect(openMeetAccessForLink("appt-1", "https://meet.google.com/abc-defg-hij")).resolves.toBe(true);
  });
});
