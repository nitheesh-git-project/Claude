import { describe, expect, it } from "vitest";
import { onboardingCreateErrorStatus, parseHospitalOnboarding } from "./hospitalOnboarding";

const good = { email: " Partner@Hospital.example ", organizationName: " City Hospital ", fullName: "Dr Asha Rao", revenueSharePercent: "15" };

describe("onboarding a hospital", () => {
  it("accepts what the form sends, tidied", () => {
    expect(parseHospitalOnboarding(good)).toEqual({
      email: "partner@hospital.example",
      organizationName: "City Hospital",
      fullName: "Dr Asha Rao",
      revenueSharePercent: 15,
    });
    expect(parseHospitalOnboarding({ ...good, revenueSharePercent: 12.5 })).toMatchObject({ revenueSharePercent: 12.5 });
    expect(parseHospitalOnboarding({ ...good, revenueSharePercent: "0" })).toMatchObject({ revenueSharePercent: 0 });
  });

  it("refuses a share that is not really a number from 0 to 100", () => {
    for (const bad of ["", "  ", true, null, undefined, "ten", "-5", -1, 101, "1e2", Number.NaN, {}]) {
      expect(parseHospitalOnboarding({ ...good, revenueSharePercent: bad }), String(bad)).toEqual({
        error: "Revenue share must be a number between 0 and 100.",
      });
    }
  });

  it("refuses a malformed email before it reaches the auth server", () => {
    for (const bad of ["", "not-an-email", "a@b", "a b@c.d", 42, `${"x".repeat(250)}@a.io`]) {
      expect(parseHospitalOnboarding({ ...good, email: bad })).toHaveProperty("error");
    }
  });

  it("refuses names that are missing, not text, or too long", () => {
    expect(parseHospitalOnboarding({ ...good, organizationName: { a: 1 } })).toEqual({ error: "Enter the organisation name." });
    expect(parseHospitalOnboarding({ ...good, organizationName: "x" })).toHaveProperty("error");
    expect(parseHospitalOnboarding({ ...good, organizationName: "x".repeat(151) })).toHaveProperty("error");
    expect(parseHospitalOnboarding({ ...good, fullName: 7 })).toEqual({ error: "Enter the contact person's name." });
    expect(parseHospitalOnboarding({ ...good, fullName: "y".repeat(101) })).toHaveProperty("error");
  });

  it("answers the auth server's address refusals with 4xx", () => {
    expect(onboardingCreateErrorStatus("A user with this email address has already been registered")).toBe(409);
    expect(onboardingCreateErrorStatus("Unable to validate email address: invalid format")).toBe(400);
    expect(onboardingCreateErrorStatus("Database error creating new user")).toBe(500);
    expect(onboardingCreateErrorStatus(undefined)).toBe(500);
  });
});
