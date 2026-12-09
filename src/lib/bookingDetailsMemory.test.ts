import { describe, it, expect } from "vitest";
import { parseBookingDetails } from "./bookingDetailsMemory";

describe("what the booking wizard remembers across a refresh", () => {
  it("reads back the four fields it keeps, and never a password", () => {
    const raw = JSON.stringify({
      fullName: "Priya",
      email: "p@example.com",
      phone: "+919876543210",
      referralCode: "",
      password: "secret",
    });
    const got = parseBookingDetails(raw);
    expect(got).toEqual({ fullName: "Priya", email: "p@example.com", phone: "+919876543210", referralCode: "" });
    expect(Object.keys(got ?? {})).not.toContain("password");
  });

  it("treats nothing, junk or an empty form as nothing remembered", () => {
    expect(parseBookingDetails(null)).toBeNull();
    expect(parseBookingDetails("{not json")).toBeNull();
    expect(parseBookingDetails(JSON.stringify({ fullName: "", email: "" }))).toBeNull();
    expect(parseBookingDetails(JSON.stringify({ fullName: 5, email: ["x"] }))).toBeNull();
  });

  it("bounds what it reads", () => {
    const got = parseBookingDetails(JSON.stringify({ fullName: "x".repeat(500) }));
    expect(got?.fullName.length).toBe(100);
  });
});
