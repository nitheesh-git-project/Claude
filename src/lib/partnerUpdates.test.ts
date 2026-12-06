import { describe, expect, it } from "vitest";
import { monthBounds, partnerStatementEmail, partnerUpdateEmail, partnerUpdateFor, previousMonthKey, statementWorthSending } from "./partnerUpdates";

const brand = { siteName: "MoveRestore", siteUrl: "https://moverestorephysio.com" };

describe("partner referral updates", () => {
  it("emails real news only: not the hospital's own withdrawal, not a repeat", () => {
    expect(partnerUpdateFor("pending_review", "therapist_assigned")).toBe("therapist_assigned");
    expect(partnerUpdateFor("therapist_assigned", "invite_sent")).toBe("invite_sent");
    expect(partnerUpdateFor("invite_sent", "converted")).toBe("converted");
    expect(partnerUpdateFor("pending_review", "declined")).toBe("declined");
    expect(partnerUpdateFor("pending_review", "withdrawn")).toBeNull();
    expect(partnerUpdateFor("converted", "converted")).toBeNull();
    expect(partnerUpdateFor("therapist_assigned", "pending_review")).toBeNull();
  });

  it("names the patient the hospital wrote, and nothing about their health", () => {
    const e = partnerUpdateEmail(brand, { patientName: "Asha K", status: "therapist_assigned", dashboardUrl: "https://x/hospital/dashboard/referrals" });
    expect(e.subject).toBe("Asha K has been taken on");
    expect(e.html).toContain("See your referrals");
    for (const word of ["knee", "pain", "condition", "concern"]) expect(e.text.toLowerCase()).not.toContain(word);
  });
});

describe("the monthly statement", () => {
  it("covers the month before, across a year's turn", () => {
    expect(previousMonthKey(Date.parse("2026-12-03T05:00:00Z"))).toBe("2026-11");
    expect(previousMonthKey(Date.parse("2027-01-02T05:00:00Z"))).toBe("2026-12");
    expect(monthBounds("2026-12")).toEqual({ from: "2026-12-01T00:00:00.000Z", to: "2027-01-01T00:00:00.000Z" });
  });

  it("counts, points at the Earnings page for money, and skips an empty month", () => {
    const e = partnerStatementEmail(brand, { month: "2026-11", referralsSent: 4, takenOn: 3, sessionsDelivered: 9, earningsUrl: "https://x/hospital/dashboard/revenue" });
    expect(e.subject).toBe("Your November 2026 statement");
    expect(e.text).toContain("Sessions delivered to patients you referred: 9");
    expect(e.text).not.toMatch(/₹|Rs\.?\s?\d/);
    expect(statementWorthSending({ referralsSent: 0, takenOn: 0, sessionsDelivered: 0 })).toBe(false);
  });
});
