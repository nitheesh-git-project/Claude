import { describe, expect, it } from "vitest";
import { addressesSummary, emergencySummary, personalSummary } from "./profileSummaries";

const me = { date_of_birth: "1988-05-15", gender: "Female", phone: "+919876543210" };

describe("the profile's closed rows", () => {
  it("shows what is on file, in the clinic's date format", () => {
    expect(personalSummary(me, {})).toBe("15 May 1988 · Female · +919876543210");
    expect(personalSummary({ ...me, gender: null, date_of_birth: null }, {})).toBe("+919876543210");
  });

  it("asks for details when there are none", () => {
    expect(personalSummary({ date_of_birth: null, gender: null, phone: null }, {})).toMatch(/^Add your/);
  });

  it("puts a change the clinic is checking, or answered, first", () => {
    expect(personalSummary(me, { phone: { status: "pending" } })).toBe("The clinic is checking your change");
    expect(personalSummary(me, { phone: { status: "declined", notes: "Wrong number" } })).toMatch(/wrote back/);
    // Refused with nothing said leaves nothing to read inside.
    expect(personalSummary(me, { phone: { status: "declined", notes: null } })).toContain("15 May 1988");
  });

  it("names the emergency contact, or says there is none", () => {
    expect(emergencySummary({ emergency_contact_name: "Ravi", emergency_contact_phone: "+91", preferred_language: "Tamil" })).toBe("Ravi · Tamil");
    expect(emergencySummary({ emergency_contact_name: null, emergency_contact_phone: null, preferred_language: null })).toBe("No emergency contact yet");
  });

  it("never calls addresses that failed to load an empty list", () => {
    expect(addressesSummary(null)).toBe("Didn't load just now");
    expect(addressesSummary([])).toBe("None saved yet");
    expect(addressesSummary([{ label: "Home", is_default: true }])).toBe("Home");
    expect(addressesSummary([{ label: "Home", is_default: true }, { label: null, is_default: false }])).toBe("2 saved");
  });
});
