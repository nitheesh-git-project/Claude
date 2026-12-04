import { describe, expect, it } from "vitest";
import {
  isWaitingProgrammeSession,
  programmeOfferNotice,
  programmeWaitBadge,
  programmeWaitPhrase,
  programmeWaitSettings,
  programmeWaitState,
  waitOffersNewTime,
  type ProgrammeWaitRow,
} from "./programmeWait";

const H = 3_600_000;
const NOW = Date.parse("2026-12-04T12:00:00Z");
const settings = programmeWaitSettings({ confirmationHours: 24, offerAfterHours: 48 });
const row = (hoursAgo: number | null, over: Partial<ProgrammeWaitRow> = {}): ProgrammeWaitRow => ({
  status: "requested",
  therapist_id: null,
  package_purchase_id: "p1",
  slot_time: "2026-12-12T10:00:00Z",
  created_at: hoursAgo === null ? null : new Date(NOW - hoursAgo * H).toISOString(),
  ...over,
});

describe("programmeWaitSettings", () => {
  it("falls back to the defaults for anything unusable", () => {
    expect(programmeWaitSettings()).toEqual({ confirmationHours: 24, offerAfterHours: 48 });
    expect(programmeWaitSettings({ confirmationHours: 0, offerAfterHours: "x" })).toEqual({ confirmationHours: 24, offerAfterHours: 48 });
    expect(programmeWaitSettings({ confirmationHours: 2.5 }).confirmationHours).toBe(24);
  });

  it("never offers a new time sooner than the usual wait", () => {
    expect(programmeWaitSettings({ confirmationHours: 72, offerAfterHours: 12 })).toEqual({ confirmationHours: 72, offerAfterHours: 72 });
  });
});

describe("programmeWaitState", () => {
  it("steps from usual to slow to offer at exactly the thresholds", () => {
    expect(programmeWaitState(row(23.9), NOW, settings)).toBe("usual");
    expect(programmeWaitState(row(24), NOW, settings)).toBe("slow");
    expect(programmeWaitState(row(47.9), NOW, settings)).toBe("slow");
    expect(programmeWaitState(row(48), NOW, settings)).toBe("offer");
  });

  it("is not a wait once anybody is on it, or it is no programme session", () => {
    expect(programmeWaitState(row(60, { therapist_id: "t" }), NOW, settings)).toBe("none");
    expect(programmeWaitState(row(60, { status: "confirmed" }), NOW, settings)).toBe("none");
    expect(programmeWaitState(row(60, { package_purchase_id: null }), NOW, settings)).toBe("none");
    expect(programmeWaitState(row(60, { home_visit_purchase_id: "h", package_purchase_id: null }), NOW, settings)).toBe("offer");
  });

  it("does not call an unknown booking time late, nor a passed slot a wait", () => {
    expect(programmeWaitState(row(null), NOW, settings)).toBe("none");
    expect(programmeWaitState(row(60, { slot_time: "2026-12-04T11:00:00Z" }), NOW, settings)).toBe("none");
  });

  it("offers a new time only at the offer point", () => {
    expect(waitOffersNewTime(row(30), NOW, settings)).toBe(false);
    expect(waitOffersNewTime(row(50), NOW, settings)).toBe(true);
    expect(isWaitingProgrammeSession(row(1))).toBe(true);
  });
});

describe("what each side reads", () => {
  it("phrases the usual wait in hours, or days from two", () => {
    expect(programmeWaitPhrase(1)).toBe("usually within 1 hour");
    expect(programmeWaitPhrase(24)).toBe("usually within 24 hours");
    expect(programmeWaitPhrase(48)).toBe("usually within 2 days");
  });

  it("badges slow amber and offered red, and nothing else", () => {
    expect(programmeWaitBadge("usual")).toBeNull();
    expect(programmeWaitBadge("none")).toBeNull();
    expect(programmeWaitBadge("slow")?.tone).toBe("warn");
    expect(programmeWaitBadge("offer")?.tone).toBe("bad");
  });

  it("tells the patient nothing changes unless they choose", () => {
    expect(programmeOfferNotice(48).detail).toMatch(/Nothing changes unless you choose/);
  });
});
