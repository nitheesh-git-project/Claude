import { describe, it, expect } from "vitest";
import {
  homeVisitTimeRequestBlock,
  normaliseRequestNote,
  readHomeVisitTimeRequest,
  timeRequestAwaitsClinic,
  validateRequestedSlots,
  validateTimeRequestReply,
} from "./homeVisitTimeRequest";

const NOW = Date.parse("2026-12-02T06:00:00Z");
const inHours = (h: number) => new Date(NOW + h * 3_600_000).toISOString();

describe("who may ask for a new time", () => {
  const base = { status: "confirmed", visitMode: "home_visit", slotTime: inHours(30), nowMs: NOW };
  it("allows an upcoming home visit, requested or confirmed", () => {
    expect(homeVisitTimeRequestBlock(base)).toBeNull();
    expect(homeVisitTimeRequestBlock({ ...base, status: "requested" })).toBeNull();
  });
  it("allows it inside the video cut-off too: the clinic decides, not a clock", () => {
    expect(homeVisitTimeRequestBlock({ ...base, slotTime: inHours(2) })).toBeNull();
  });
  it("refuses a video session, which the patient moves themselves", () => {
    expect(homeVisitTimeRequestBlock({ ...base, visitMode: "online" })).toMatch(/home visit/);
  });
  it("refuses a visit that is over, cancelled, a no-show or has no time", () => {
    expect(homeVisitTimeRequestBlock({ ...base, status: "completed" })).not.toBeNull();
    expect(homeVisitTimeRequestBlock({ ...base, status: "cancelled" })).not.toBeNull();
    expect(homeVisitTimeRequestBlock({ ...base, noShow: true })).not.toBeNull();
    expect(homeVisitTimeRequestBlock({ ...base, slotTime: inHours(-1) })).not.toBeNull();
    expect(homeVisitTimeRequestBlock({ ...base, slotTime: null })).not.toBeNull();
  });
});

describe("reading the columns", () => {
  it("is pending while times are held, earliest first", () => {
    const r = readHomeVisitTimeRequest({
      home_visit_time_request_slots: [inHours(50), inHours(30)],
      home_visit_time_request_note: "  mornings please ",
      home_visit_time_requested_at: inHours(0),
    });
    expect(r).toEqual({ kind: "pending", slots: [inHours(30), inHours(50)], note: "mornings please", requestedAt: inHours(0) });
  });
  it("is the clinic's reply once the times are cleared", () => {
    expect(
      readHomeVisitTimeRequest({ home_visit_time_request_reply: "No one free that week, sorry.", home_visit_time_request_replied_at: inHours(1) })
    ).toEqual({ kind: "replied", reply: "No one free that week, sorry.", repliedAt: inHours(1) });
  });
  it("is nothing when nothing was asked", () => {
    expect(readHomeVisitTimeRequest({})).toBeNull();
    expect(readHomeVisitTimeRequest(null)).toBeNull();
  });
});

describe("the admin queue", () => {
  const pending = readHomeVisitTimeRequest({
    home_visit_time_request_slots: [inHours(30)],
    home_visit_time_requested_at: inHours(0),
  });
  it("counts a pending request on an open visit", () => {
    expect(timeRequestAwaitsClinic("confirmed", pending)).toBe(true);
    expect(timeRequestAwaitsClinic("requested", pending)).toBe(true);
  });
  it("drops it once the visit is cancelled or done, or the clinic replied", () => {
    expect(timeRequestAwaitsClinic("cancelled", pending)).toBe(false);
    expect(timeRequestAwaitsClinic("completed", pending)).toBe(false);
    expect(timeRequestAwaitsClinic("confirmed", { kind: "replied", reply: "Not possible, sorry.", repliedAt: null })).toBe(false);
    expect(timeRequestAwaitsClinic("confirmed", null)).toBe(false);
  });
});

describe("the preferred times", () => {
  const opts = { nowMs: NOW, leadTimeHours: 24, currentSlotTime: inHours(48) };
  it("accepts one to three distinct times, earliest first", () => {
    expect(validateRequestedSlots([inHours(72), inHours(30)], opts)).toEqual({ slots: [inHours(30), inHours(72)] });
  });
  it("refuses none, more than three, duplicates, unreadable and too-soon times", () => {
    expect(validateRequestedSlots([], opts)).toHaveProperty("error");
    expect(validateRequestedSlots("x", opts)).toHaveProperty("error");
    expect(validateRequestedSlots([inHours(30), inHours(31), inHours(32), inHours(33)], opts)).toHaveProperty("error");
    expect(validateRequestedSlots([inHours(30), inHours(30)], opts)).toHaveProperty("error");
    expect(validateRequestedSlots(["soon"], opts)).toHaveProperty("error");
    expect(validateRequestedSlots([inHours(5)], opts)).toEqual({ error: "Please pick times at least 24 hours from now." });
  });
  it("refuses the time the visit already has", () => {
    expect(validateRequestedSlots([inHours(48)], opts)).toEqual({ error: "That's the time this visit already has." });
  });
});

describe("note and reply", () => {
  it("trims a note, treats blank as none, caps the length", () => {
    expect(normaliseRequestNote("  after 4 pm ")).toEqual({ note: "after 4 pm" });
    expect(normaliseRequestNote("   ")).toEqual({ note: null });
    expect(normaliseRequestNote(undefined)).toEqual({ note: null });
    expect(normaliseRequestNote("x".repeat(501))).toHaveProperty("error");
  });
  it("needs a reason of ten characters or more", () => {
    expect(validateTimeRequestReply("no")).toHaveProperty("error");
    expect(validateTimeRequestReply("  Fully booked that week.  ")).toEqual({ reply: "Fully booked that week." });
  });
});
