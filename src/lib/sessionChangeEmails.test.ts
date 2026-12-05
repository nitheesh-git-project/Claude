import { describe, expect, it } from "vitest";
import {
  autoAssignDigestEmail,
  clinicNoTherapistAlertEmail,
  differentTherapistRequestEmail,
  sessionMovedEmail,
  sessionNeedsNewTimeEmail,
  therapistAssignedEmail,
  therapistChangedPatientEmail,
  therapistSessionReleasedEmail,
} from "./sessionChangeEmails";

const brand = { siteName: "MoveRestore", siteUrl: "https://example.test" };

describe("session change emails", () => {
  it("tells the patient the old and new time, and apologises when the clinic missed it", () => {
    const e = sessionMovedEmail(brand, {
      name: "Asha <b>",
      oldWhen: "24 Nov, 6:00 pm IST",
      newWhen: "26 Nov, 11:00 am IST",
      mode: "online",
      reason: "no_therapist",
      dashboardUrl: "https://example.test/patient/dashboard",
    });
    expect(e.text).toContain("has moved to 26 Nov, 11:00 am IST");
    expect(e.text).toContain("couldn't confirm a physiotherapist");
    expect(e.html).not.toContain("<b>");
  });
  it("names no patient in the staff emails", () => {
    const t = therapistSessionReleasedEmail(brand, {
      name: "Dr Rao",
      sessionRef: "SS0042",
      when: "24 Nov, 6:00 pm IST",
      mode: "online",
      change: "cancelled",
      dashboardUrl: "https://example.test/therapist/dashboard",
    });
    expect(t.subject).toBe("Cancelled: session SS0042 on 24 Nov, 6:00 pm IST");
    const c = clinicNoTherapistAlertEmail(brand, {
      sessionRef: "SS0042",
      when: "24 Nov, 6:00 pm IST",
      mode: "home_visit",
      action: "refunded",
      newWhen: null,
      adminUrl: "https://example.test/admin",
    });
    expect(c.text).toContain("refunded in full");
  });
});

describe("therapist change emails (QA Therapist Assign L8)", () => {
  it("tells the patient who is coming, escaping what was typed", () => {
    const e = therapistChangedPatientEmail(brand, {
      name: "Asha <b>",
      therapistName: "Dr Rao",
      when: "24 Nov, 6:00 pm IST",
      mode: "online",
      dashboardUrl: "https://example.test/patient/dashboard/sessions",
    });
    expect(e.subject).toContain("new physiotherapist");
    expect(e.text).toContain("Dr Rao will now take it");
    expect(e.html).not.toContain("<b>");
  });

  it("tells the new therapist it is theirs, with no patient name", () => {
    const e = therapistAssignedEmail(brand, {
      name: "Dr Rao",
      sessionRef: "SS0042",
      when: "24 Nov, 6:00 pm IST",
      mode: "home_visit",
      takenOver: true,
      dashboardUrl: "https://example.test/therapist/dashboard",
    });
    expect(e.subject).toBe("Reassigned to you: session SS0042 on 24 Nov, 6:00 pm IST");
    expect(e.text).toContain("address");
  });

  it("tells the old therapist it was reassigned", () => {
    const e = therapistSessionReleasedEmail(brand, {
      name: "Dr Rao",
      sessionRef: "SS0042",
      when: "24 Nov, 6:00 pm IST",
      mode: "online",
      change: "reassigned",
      dashboardUrl: "https://example.test/therapist/dashboard",
    });
    expect(e.subject.toLowerCase()).toContain("ss0042");
  });
});

describe("affected-session, digest and request emails (L3, L4, L6, L7)", () => {
  it("asks the patient for a new time and offers a refund, in both voices", () => {
    for (const askedByClinic of [true, false]) {
      const e = sessionNeedsNewTimeEmail(brand, {
        name: "Asha",
        when: "24 Nov, 6:00 pm IST",
        mode: "online",
        askedByClinic,
        dashboardUrl: "https://example.test/patient/dashboard/sessions",
      });
      expect(e.subject).toContain("Please pick a new time");
      expect(e.text).toContain("refunded in full");
      expect(e.text).toContain("does not count against your one free change");
    }
  });

  it("lists the automatic assignments with session refs and no patient names", () => {
    const e = autoAssignDigestEmail(brand, {
      dayLabel: "23 Nov",
      rows: [
        { sessionRef: "SS0001", when: "24 Nov, 9:00 am IST", therapistName: "Dr <i>Rao" },
        { sessionRef: "SS0002", when: "24 Nov, 10:00 am IST", therapistName: "Dr Iyer" },
      ],
      adminUrl: "https://example.test/admin",
    });
    expect(e.subject).toBe("2 sessions assigned automatically on 23 Nov");
    expect(e.text).toContain("SS0002 - 24 Nov, 10:00 am IST - Dr Iyer");
    expect(e.html).not.toContain("<i>");
  });

  it("says one session in the singular", () => {
    expect(autoAssignDigestEmail(brand, { dayLabel: "23 Nov", rows: [{ sessionRef: "SS1", when: "x", therapistName: "y" }], adminUrl: "u" }).subject).toBe(
      "1 session assigned automatically on 23 Nov"
    );
  });

  it("tells the clinic a patient asked for someone else, naming the ref not the patient", () => {
    const e = differentTherapistRequestEmail(brand, { sessionRef: "SS0042", when: "24 Nov", mode: "online", adminUrl: "u" });
    expect(e.subject).toContain("SS0042");
    expect(e.text).toContain("Change therapist");
  });
});
