import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

// Every Calendar write that sets a session's guests also hides them from each
// other (googleCalendar.ts, SESSION_GUEST_PRIVACY). Read from the source, not
// called: the module talks to Google, and what matters is that no insert or
// patch can list the patient and the therapist to one another again.
describe("a session's calendar invite", () => {
  it("never shows one guest the other's email", () => {
    const src = readFileSync(path.join(__dirname, "googleCalendar.ts"), "utf8");
    const writes = src.split("attendees:").slice(1);
    expect(writes.length).toBeGreaterThan(0);
    for (const after of writes) {
      const block = after.slice(0, after.indexOf("\n", after.indexOf("\n") + 1) + 1);
      expect(block).toContain("...SESSION_GUEST_PRIVACY");
    }
    expect(src).toMatch(/guestsCanSeeOtherGuests:\s*false/);
  });
});
