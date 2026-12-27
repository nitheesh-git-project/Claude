import { describe, expect, it } from "vitest";
import {
  adminReferralLinkNote,
  hospitalReferralLinkNote,
  referralInviteMessage,
  referralLinkAge,
  referralLinkNeedsFollowUp,
  referralReminderDays,
} from "./referralReminder";

const NOW = Date.parse("2026-12-02T09:00:00Z");
const daysBefore = (d: number) => new Date(NOW - d * 86_400_000).toISOString();

describe("referral link age", () => {
  it("is only measured while the link is out", () => {
    expect(referralLinkAge("pending_review", daysBefore(5), NOW)).toEqual({ kind: "none" });
    expect(referralLinkAge("converted", daysBefore(5), NOW)).toEqual({ kind: "none" });
    expect(referralLinkAge("invite_sent", daysBefore(4), NOW)).toEqual({ kind: "known", days: 4 });
  });
  it("says unknown, never zero, for a link sent before the stamp", () => {
    expect(referralLinkAge("invite_sent", null, NOW)).toEqual({ kind: "unknown" });
  });
  it("counts whole days and never goes negative", () => {
    expect(referralLinkAge("invite_sent", new Date(NOW - 23 * 3_600_000).toISOString(), NOW)).toEqual({ kind: "known", days: 0 });
    expect(referralLinkAge("invite_sent", new Date(NOW + 3_600_000).toISOString(), NOW)).toEqual({ kind: "known", days: 0 });
  });
});

describe("follow-up", () => {
  it("starts at the threshold, and for unknown ages", () => {
    expect(referralLinkNeedsFollowUp({ kind: "known", days: 2 }, 3)).toBe(false);
    expect(referralLinkNeedsFollowUp({ kind: "known", days: 3 }, 3)).toBe(true);
    expect(referralLinkNeedsFollowUp({ kind: "unknown" }, 3)).toBe(true);
    expect(referralLinkNeedsFollowUp({ kind: "none" }, 3)).toBe(false);
  });
  it("takes a usable setting over the default", () => {
    expect(referralReminderDays(undefined)).toBe(3);
    expect(referralReminderDays(5)).toBe(5);
    expect(referralReminderDays(0)).toBe(3);
  });
});

describe("what each side reads", () => {
  it("tells the partner the age, and that the clinic follows up once it is old", () => {
    expect(hospitalReferralLinkNote({ kind: "known", days: 1 }, 3)).toBe(
      "Accepted yesterday. The clinic sends them a link to sign up and pay."
    );
    expect(hospitalReferralLinkNote({ kind: "known", days: 4 }, 3)).toBe(
      "Accepted 4 days ago. The patient hasn't signed up yet, so the clinic will follow up with them."
    );
    expect(hospitalReferralLinkNote({ kind: "none" }, 3)).toBeNull();
  });
  it("asks the clinic to send it again once it is old", () => {
    expect(adminReferralLinkNote({ kind: "known", days: 0 }, 3)).toBe("Link made today. Send it to them if you haven't yet.");
    expect(adminReferralLinkNote({ kind: "known", days: 5 }, 3)).toBe("Link made 5 days ago and not used. Send it again?");
    expect(adminReferralLinkNote({ kind: "unknown" }, 3)).toMatch(/Send their link again/);
  });
  it("writes the message with the link and no health detail", () => {
    const m = referralInviteMessage({ firstName: "Anita", hospitalName: "City Hospital", link: "https://x.test/r" });
    expect(m).toBe(
      "Hello Anita, City Hospital referred you to us for physiotherapy. Your session is ready: open this link to sign up and confirm it. https://x.test/r"
    );
    expect(referralInviteMessage({ firstName: "", hospitalName: null, link: "L" })).toMatch(/^Hello, you were referred/);
  });
});
