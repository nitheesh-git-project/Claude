import { describe, it, expect } from "vitest";
import { validateBookingAccountDetails } from "./bookingAccountDetails";

const anyPhone = () => true;
const noPhone = () => false;

describe("correcting a booking account's details", () => {
  it("tidies what was typed", () => {
    const r = validateBookingAccountDetails(
      { fullName: "  Priya   Sharma ", email: " Priya@Example.COM ", phone: " +919876543210 " },
      anyPhone
    );
    expect(r).toEqual({
      ok: true,
      value: { fullName: "Priya Sharma", email: "priya@example.com", phone: "+919876543210" },
    });
  });

  it("names the field that is wrong", () => {
    expect(validateBookingAccountDetails({ fullName: " ", email: "a@b.co", phone: "" }, anyPhone)).toMatchObject({
      ok: false,
      field: "fullName",
    });
    expect(validateBookingAccountDetails({ fullName: "A", email: "nope", phone: "" }, anyPhone)).toMatchObject({
      ok: false,
      field: "email",
    });
    expect(validateBookingAccountDetails({ fullName: "A", email: "a@b.co", phone: "12" }, noPhone)).toMatchObject({
      ok: false,
      field: "phone",
    });
    expect(
      validateBookingAccountDetails({ fullName: "x".repeat(101), email: "a@b.co", phone: "" }, anyPhone)
    ).toMatchObject({ ok: false, field: "fullName" });
  });

  it("leaves the phone optional", () => {
    expect(validateBookingAccountDetails({ fullName: "A", email: "a@b.co", phone: "" }, noPhone).ok).toBe(true);
  });
});
