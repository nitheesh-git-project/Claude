import { describe, expect, it } from "vitest";
import { activitySubject } from "./adminActivityLog";

describe("activitySubject", () => {
  it("says a setting in words, never its column name", () => {
    expect(activitySubject("setting.update", "online_booking_lead_time_hours")).toBe("How far ahead patients must book online");
    expect(activitySubject("setting.update", "home_visit_enabled")).toBe("Home visit");
  });
  it("leaves every other subject, and an empty one, alone", () => {
    expect(activitySubject("payout.settle", "asha_rao")).toBe("asha_rao");
    expect(activitySubject("setting.update", "Sign in with a phone code")).toBe("Sign in with a phone code");
    expect(activitySubject("setting.update", null)).toBeNull();
  });
});
