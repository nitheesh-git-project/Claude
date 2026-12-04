import { describe, expect, it } from "vitest";
import {
  careRecipientKey,
  recipientBanner,
  sameCareRecipient,
  sessionsForSameRecipient,
  whoIsThisForSummary,
} from "./careRecipient";

describe("careRecipientKey", () => {
  it("treats case and spacing as the same person", () => {
    expect(careRecipientKey("  Asha   RAO ", "My Mother")).toBe(careRecipientKey("asha rao", "my mother"));
  });
  it("keeps a different relationship apart", () => {
    expect(careRecipientKey("Asha Rao", "my mother")).not.toBe(careRecipientKey("Asha Rao", "my aunt"));
  });
});

describe("sameCareRecipient", () => {
  it("counts null and undefined as the booker", () => {
    expect(sameCareRecipient(null, undefined)).toBe(true);
    expect(sameCareRecipient("r1", "r1")).toBe(true);
    expect(sameCareRecipient("r1", null)).toBe(false);
    expect(sameCareRecipient("r1", "r2")).toBe(false);
  });
});

describe("sessionsForSameRecipient (M6)", () => {
  const rows = [
    { id: "own", care_recipient_id: null },
    { id: "mum", care_recipient_id: "r1" },
    { id: "dad", care_recipient_id: "r2" },
  ];
  it("the booker clashes only with their own sessions", () => {
    expect(sessionsForSameRecipient(rows, null).map((r) => r.id)).toEqual(["own"]);
  });
  it("a relative clashes only with that relative's sessions", () => {
    expect(sessionsForSameRecipient(rows, "r1").map((r) => r.id)).toEqual(["mum"]);
  });
  it("a relative with no record yet clashes with nothing", () => {
    expect(sessionsForSameRecipient(rows, undefined)).toEqual([]);
  });
});

describe("recipientBanner (M7)", () => {
  it("names the patient and the booker", () => {
    expect(
      recipientBanner({ recipientName: "Asha Rao", relationship: "my mother", age: 62, bookerName: "Priya Sharma", someoneWithThem: true })
    ).toBe("Patient is Asha Rao (age 62, my mother), booked by Priya Sharma. Someone will be with them on the call.");
  });
  it("copes with missing details", () => {
    expect(recipientBanner({ recipientName: "Asha" })).toBe("Patient is Asha, booked by the account holder.");
  });
});

describe("whoIsThisForSummary (M14)", () => {
  it("is null for the booker themselves", () => {
    expect(whoIsThisForSummary({ recipientName: null })).toBeNull();
  });
  it("restates the answer", () => {
    expect(whoIsThisForSummary({ recipientName: "Asha Rao", relationship: "my mother", age: 62, someoneWithThem: false })).toBe(
      "This session is for Asha Rao (age 62, my mother); nobody will be with them on the call."
    );
  });
});
