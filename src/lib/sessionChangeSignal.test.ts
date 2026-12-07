import { describe, expect, it } from "vitest";
import {
  FINISHED_SESSIONS_TTL_MS,
  parseFinishedSessions,
  showsFinishedAsOpen,
  withFinishedSession,
} from "@/lib/sessionChangeSignal";

const NOW = Date.parse("2026-12-05T10:00:00Z");

describe("a finished session, told to the dashboards on this device", () => {
  it("flags a page still showing it as open", () => {
    const finished = withFinishedSession({}, "appt-1", NOW);
    expect(showsFinishedAsOpen(["appt-1", "appt-2"], finished)).toBe(true);
    expect(showsFinishedAsOpen(["appt-2"], finished)).toBe(false);
  });

  it("forgets after a working day and ignores junk", () => {
    const raw = JSON.stringify({ old: NOW - FINISHED_SESSIONS_TTL_MS - 1, fresh: NOW - 1000, bad: "x" });
    expect(parseFinishedSessions(raw, NOW)).toEqual({ fresh: NOW - 1000 });
    expect(parseFinishedSessions("nope", NOW)).toEqual({});
    expect(parseFinishedSessions("[1,2]", NOW)).toEqual({});
  });

  it("keeps the newest fifty", () => {
    let s = {};
    for (let i = 0; i < 60; i++) s = withFinishedSession(s, `a${i}`, NOW + i);
    expect(Object.keys(s)).toHaveLength(50);
    expect("a59" in s).toBe(true);
    expect("a0" in s).toBe(false);
  });
});
