import { describe, expect, it } from "vitest";
import type { LiveDisplayView } from "@/lib/assessmentRun";
import {
  LIVE_CHECK_BANNER_AFTER_DEFAULT,
  isLiveCheckBannerAfterMinutes,
  liveCheckBanner,
  liveCheckEndsPrefix,
  sessionEndMs,
} from "@/lib/liveCheckBanner";

const at = (iso: string) => Date.parse(iso);
const view = (over: Partial<LiveDisplayView> = {}): LiveDisplayView => ({
  runId: "r1",
  stepId: "step_down_control",
  phase: "ready",
  clock: null,
  text: { progress: "Step 8 of 10", title: "Step down from a stair", line: "Hold the rail.", picture: "standing" } as LiveDisplayView["text"],
  ended: false,
  updatedAt: "2026-12-08T02:30:00Z",
  ...over,
});
// 8:00-8:45 am IST is 02:30-03:15 UTC.
const session = { slotTime: "2026-12-08T02:30:00Z", durationMinutes: 45 };

describe("live check banner", () => {
  it("shows the step while the check is live, with the end time and when it goes", () => {
    expect(liveCheckBanner(view(), at("2026-12-08T02:40:00Z"), session, 10)).toEqual({
      progress: "Step 8 of 10",
      title: "Step down from a stair",
      endsAt: "2026-12-08T03:15:00.000Z",
      hideAt: "2026-12-08T03:25:00.000Z",
    });
  });
  it("goes the moment the check ends", () => {
    expect(liveCheckBanner(view({ ended: true }), at("2026-12-08T02:40:00Z"), session, 10)).toBeNull();
    expect(liveCheckBanner(null, at("2026-12-08T02:40:00Z"), session, 10)).toBeNull();
  });
  it("goes the clinic's minutes after the session's end time if nobody ends it", () => {
    expect(liveCheckBanner(view(), at("2026-12-08T03:24:59Z"), session, 10)).not.toBeNull();
    expect(liveCheckBanner(view(), at("2026-12-08T03:25:00Z"), session, 10)).toBeNull();
    // 0 means at the end time itself.
    expect(liveCheckBanner(view(), at("2026-12-08T03:14:59Z"), session, 0)).not.toBeNull();
    expect(liveCheckBanner(view(), at("2026-12-08T03:15:00Z"), session, 0)).toBeNull();
  });
  it("reads an unusable setting as the default", () => {
    expect(liveCheckBanner(view(), at("2026-12-08T02:40:00Z"), session, 999)?.hideAt).toBe(
      new Date(at("2026-12-08T03:15:00Z") + LIVE_CHECK_BANNER_AFTER_DEFAULT * 60_000).toISOString()
    );
  });
  it("has no end time for a check started outside a session", () => {
    const b = liveCheckBanner(view(), at("2026-12-08T05:00:00Z"), null, 10);
    expect(b).toMatchObject({ endsAt: null, hideAt: null });
    expect(sessionEndMs({ slotTime: "nonsense", durationMinutes: 45 })).toBeNull();
    expect(sessionEndMs({ slotTime: session.slotTime, durationMinutes: 0 })).toBeNull();
  });
  it("accepts whole minutes from 0 to 60 only", () => {
    expect([0, 10, 60].every(isLiveCheckBannerAfterMinutes)).toBe(true);
    expect([-1, 61, 2.5, "10", null].some(isLiveCheckBannerAfterMinutes)).toBe(false);
  });
});

describe("live check banner end time wording", () => {
  it("says the session ends until the end time, and ended once it has passed", () => {
    const endsAt = "2026-12-08T03:15:00.000Z";
    expect(liveCheckEndsPrefix(endsAt, at("2026-12-08T03:14:59Z"))).toBe("Session ends");
    expect(liveCheckEndsPrefix(endsAt, at("2026-12-08T03:15:00Z"))).toBe("Session ended");
    expect(liveCheckEndsPrefix(endsAt, at("2026-12-08T03:24:00Z"))).toBe("Session ended");
  });
  it("keeps the future wording when the end time cannot be read", () => {
    expect(liveCheckEndsPrefix("not a time", at("2026-12-08T03:24:00Z"))).toBe("Session ends");
  });
});
