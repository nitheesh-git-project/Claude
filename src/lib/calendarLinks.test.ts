import { describe, expect, it } from "vitest";
import {
  appleCalendarPath,
  calendarTargetFor,
  googleCalendarUrl,
  outlookCalendarUrl,
  parseSessionCalendarQuery,
  sessionCalendarDetails,
  SESSION_CALENDAR_TITLE,
} from "./calendarLinks";

const event = {
  start: "2026-12-10T12:30:00.000Z",
  durationMinutes: 60,
  title: SESSION_CALENDAR_TITLE,
  details: sessionCalendarDetails("24 hours", 15),
};

describe("Add to calendar opens a calendar, not a download", () => {
  it("Google: the event template with UTC start/end, title and words", () => {
    const url = new URL(googleCalendarUrl(event)!);
    expect(url.origin + url.pathname).toBe("https://calendar.google.com/calendar/render");
    expect(url.searchParams.get("action")).toBe("TEMPLATE");
    expect(url.searchParams.get("dates")).toBe("20261210T123000Z/20261210T133000Z");
    expect(url.searchParams.get("text")).toBe("Physiotherapy video session (time requested)");
    expect(url.searchParams.get("details")).toContain("within 24 hours");
  });

  it("Outlook: the compose page with ISO start and end", () => {
    const url = new URL(outlookCalendarUrl(event)!);
    expect(url.hostname).toBe("outlook.live.com");
    expect(url.searchParams.get("startdt")).toBe("2026-12-10T12:30:00.000Z");
    expect(url.searchParams.get("enddt")).toBe("2026-12-10T13:30:00.000Z");
  });

  it("Apple: the app's own address, carrying numbers only", () => {
    const path = appleCalendarPath({ start: event.start, durationMinutes: 60, uid: "abc@moverestore", confirmHours: 24, joinMinutes: 15 })!;
    expect(path.startsWith("/api/calendar/session?")).toBe(true);
    const q = new URLSearchParams(path.split("?")[1]);
    expect(q.get("start")).toBe("2026-12-10T12:30:00.000Z");
    expect(q.get("minutes")).toBe("60");
    expect([...q.keys()].sort()).toEqual(["confirm", "join", "minutes", "start", "uid"]);
  });

  it("an unreadable start or no length is no link at all", () => {
    expect(googleCalendarUrl({ ...event, start: "not a date" })).toBeNull();
    expect(outlookCalendarUrl({ ...event, durationMinutes: 0 })).toBeNull();
    expect(appleCalendarPath({ start: "x", durationMinutes: 60, uid: "a", confirmHours: 24, joinMinutes: 15 })).toBeNull();
  });
});

describe("which calendar one tap opens", () => {
  it("iPhone, iPad and Mac open Apple's Calendar", () => {
    expect(calendarTargetFor("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)")).toBe("apple");
    expect(calendarTargetFor("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)).toBe("apple");
    expect(calendarTargetFor("Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)")).toBe("apple");
  });

  it("Android, Windows and Linux open Google Calendar", () => {
    expect(calendarTargetFor("Mozilla/5.0 (Linux; Android 15; Pixel 9)")).toBe("google");
    expect(calendarTargetFor("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("google");
    expect(calendarTargetFor("Mozilla/5.0 (X11; Linux x86_64)")).toBe("google");
  });
});

describe("the .ics route accepts numbers a session can be, and nothing else", () => {
  it("reads a good link", () => {
    const q = parseSessionCalendarQuery(new URLSearchParams({ start: "2026-12-10T12:30:00Z", minutes: "60", uid: "a b<c>@x", confirm: "12", join: "10" }));
    expect(q).toEqual({ startMs: Date.parse("2026-12-10T12:30:00Z"), durationMinutes: 60, uid: "abc@x", confirmHours: 12, joinMinutes: 10 });
  });

  it("refuses a missing start or an impossible length", () => {
    expect(parseSessionCalendarQuery(new URLSearchParams({ minutes: "60" }))).toBeNull();
    expect(parseSessionCalendarQuery(new URLSearchParams({ start: "2026-12-10T12:30:00Z", minutes: "0" }))).toBeNull();
    expect(parseSessionCalendarQuery(new URLSearchParams({ start: "2026-12-10T12:30:00Z", minutes: "9999" }))).toBeNull();
  });

  it("falls back to the defaults for out-of-range words", () => {
    const q = parseSessionCalendarQuery(new URLSearchParams({ start: "2026-12-10T12:30:00Z", minutes: "45", confirm: "-3", join: "abc" }))!;
    expect(q.confirmHours).toBe(24);
    expect(q.joinMinutes).toBe(15);
  });
});
