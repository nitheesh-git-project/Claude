import { describe, expect, it } from "vitest";
import { emptyTabAction } from "./emptyTabAction";

const base = { waiting: null, nextSessionWhen: null, bookHref: "/book?from=dashboard" };

describe("emptyTabAction", () => {
  it("sends a patient to a recommendation only when one is waiting", () => {
    expect(emptyTabAction({ ...base, waiting: { kind: "times", count: 2 }, nextSessionWhen: "x" }).href).toBe("/patient/dashboard/suggested");
    expect(emptyTabAction(base).href).not.toContain("suggested");
  });

  it("names the session that is already booked", () => {
    const a = emptyTabAction({ ...base, nextSessionWhen: "Mon 12 Jan, 6:00 pm" });
    expect(a.line).toBe("Your next session is Mon 12 Jan, 6:00 pm.");
    expect(a.href).toBe("/patient/dashboard/sessions");
  });

  it("never sends somebody with programme sessions left to a page that charges", () => {
    const a = emptyTabAction({ ...base, leftToBook: 1 });
    expect(a.line).toBe("You have 1 session left to book in your programme.");
    expect(a.href).toBe("/patient/dashboard/packages#your-packages");
    expect(emptyTabAction({ ...base, leftToBook: 0 }).href).toBe("/book?from=dashboard");
  });

  it("offers booking to everybody else", () => {
    expect(emptyTabAction(base)).toMatchObject({ label: "Book a session", href: "/book?from=dashboard", line: null });
  });
});
