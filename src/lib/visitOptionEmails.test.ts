import { describe, expect, it } from "vitest";
import { programmeTherapistChangedEmail, visitNeedsNewTimeEmail } from "./visitOptionEmails";

const brand = { siteName: "MoveRestore", siteUrl: "https://example.test" };

describe("visitNeedsNewTimeEmail", () => {
  const f = {
    name: "Asha <script>",
    when: "12 Dec, 11:00 am IST",
    reasons: ["slot_taken" as const],
    responseHours: 24,
    dashboardUrl: "https://example.test/patient/dashboard/sessions",
  };

  it("offers the new time or the refund, the window, and no change without an answer", () => {
    const e = visitNeedsNewTimeEmail(brand, f);
    expect(e.subject).toBe("Your home visit on 12 Dec, 11:00 am IST needs a new time");
    expect(e.text).toContain("take a full refund");
    expect(e.text).toContain("within 24 hours");
    expect(e.text).toContain("Nothing changes until you do");
    expect(e.text).toContain("https://example.test/patient/dashboard/sessions");
  });

  it("escapes what a person typed and carries no health detail", () => {
    const e = visitNeedsNewTimeEmail(brand, f);
    expect(e.html).not.toContain("<script>");
    expect(e.html).toContain("&lt;script&gt;");
    expect(e.html).toMatch(/never sent by email/);
  });
});

describe("programmeTherapistChangedEmail", () => {
  it("names the new physiotherapist and says completed sessions keep theirs", () => {
    const e = programmeTherapistChangedEmail(brand, {
      name: "Ravi",
      programmeTitle: "Back pain programme",
      newTherapistName: "Dr Rao",
      dashboardUrl: "https://example.test/patient/dashboard",
    });
    expect(e.subject).toBe("Your physiotherapist for Back pain programme has changed");
    expect(e.text).toContain("is now Dr Rao");
    expect(e.text).toContain("already had keep the physiotherapist who ran them");
  });
});
