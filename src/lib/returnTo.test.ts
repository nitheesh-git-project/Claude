import { describe, expect, it } from "vitest";
import { doorForPath, safeReturnPath, signInRedirect } from "./returnTo";

describe("signInRedirect", () => {
  it("carries the page that was asked for", () => {
    expect(signInRedirect("patient", "/patient/dashboard/appointments", "?id=42")).toBe(
      "/patient/login?next=%2Fpatient%2Fdashboard%2Fappointments%3Fid%3D42"
    );
  });

  it("keeps the plain address for the dashboard's front page", () => {
    expect(signInRedirect("therapist", "/therapist/dashboard", "")).toBe("/therapist/login");
  });

  it("drops an absurdly long address rather than carrying it", () => {
    expect(signInRedirect("patient", `/patient/dashboard/${"a".repeat(600)}`, "")).toBe("/patient/login");
  });
});

describe("doorForPath", () => {
  it("maps each dashboard to its door and nothing else", () => {
    expect(doorForPath("/patient/dashboard/x")).toBe("patient");
    expect(doorForPath("/hospital/dashboard")).toBe("hospital");
    expect(doorForPath("/patient/dashboards")).toBeNull();
    expect(doorForPath("/book")).toBeNull();
  });
});

describe("safeReturnPath", () => {
  it("accepts a page inside the door's own dashboard", () => {
    expect(safeReturnPath("patient", "/patient/dashboard/appointments?id=42#notes")).toBe(
      "/patient/dashboard/appointments?id=42#notes"
    );
    expect(safeReturnPath("admin", "/admin/dashboard/money")).toBe("/admin/dashboard/money");
  });

  it("refuses another role's dashboard and public pages", () => {
    expect(safeReturnPath("patient", "/admin/dashboard")).toBeNull();
    expect(safeReturnPath("patient", "/therapist/dashboard/x")).toBeNull();
    expect(safeReturnPath("patient", "/book")).toBeNull();
  });

  it("refuses every way of pointing off the site", () => {
    for (const evil of [
      "https://evil.example/patient/dashboard",
      "//evil.example/patient/dashboard",
      "/\\evil.example/patient/dashboard",
      "javascript:alert(1)",
      "patient/dashboard",
      "/patient/dashboard/../../admin/dashboard",
      "/patient/dashboard/%2e%2e/%2e%2e/admin/dashboard",
      "/patient/dashboard\n/x",
    ]) {
      expect(safeReturnPath("patient", evil), evil).toBeNull();
    }
  });

  it("ignores anything that is not a usable string", () => {
    expect(safeReturnPath("patient", undefined)).toBeNull();
    expect(safeReturnPath("patient", ["/patient/dashboard"])).toBeNull();
    expect(safeReturnPath("patient", "")).toBeNull();
    expect(safeReturnPath("patient", `/patient/dashboard/${"a".repeat(600)}`)).toBeNull();
  });
});
