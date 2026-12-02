import { describe, expect, it } from "vitest";
import { FAST_TRACK_REASON, fastTrackVerdict, type FastTrackInput } from "./carePlanFastTrack";

const clear: FastTrackInput = {
  enabled: true,
  authoredByTherapist: true,
  versionReadable: true,
  drift: null,
  unusedSessions: 0,
};

describe("fast-tracking a recommendation", () => {
  it("publishes only when switched on and nothing needs a decision", () => {
    expect(fastTrackVerdict(clear)).toEqual({ publish: true });
  });

  it("stays in the queue when the switch is off or unreadable", () => {
    expect(fastTrackVerdict({ ...clear, enabled: false })).toEqual({ publish: false, why: "off" });
    expect(fastTrackVerdict({ ...clear, enabled: null })).toEqual({ publish: false, why: "off" });
  });

  it("never fast-tracks what a person would look at", () => {
    expect(fastTrackVerdict({ ...clear, drift: "It now costs more." })).toEqual({ publish: false, why: "drift" });
    expect(fastTrackVerdict({ ...clear, unusedSessions: 2 })).toEqual({ publish: false, why: "unused" });
    expect(fastTrackVerdict({ ...clear, authoredByTherapist: false })).toEqual({ publish: false, why: "not_therapist" });
  });

  it("treats anything it could not read as a reason to wait, never a pass", () => {
    expect(fastTrackVerdict({ ...clear, unusedSessions: null })).toEqual({ publish: false, why: "unreadable" });
    expect(fastTrackVerdict({ ...clear, versionReadable: false })).toEqual({ publish: false, why: "unreadable" });
  });

  it("records a reason long enough for the review row's CHECK", () => {
    expect(FAST_TRACK_REASON.trim().length).toBeGreaterThanOrEqual(10);
  });
});
