import { describe, expect, it } from "vitest";
import { patientGreeting } from "./patientGreeting";

describe("patientGreeting", () => {
  it("uses the first name, and 'back' only for somebody who has booked before", () => {
    expect(patientGreeting("Meera Krishnan", true)).toBe("Welcome back, Meera");
    expect(patientGreeting("Anil Kumar", false)).toBe("Welcome, Anil");
  });
  it("skips titles and initials", () => {
    expect(patientGreeting("Mrs. Lakshmi Rao", true)).toBe("Welcome back, Lakshmi");
    expect(patientGreeting("K. R. Anil", false)).toBe("Welcome, Anil");
  });
  it("greets a person with no name on file without inventing one", () => {
    expect(patientGreeting(null, false)).toBe("Welcome");
    expect(patientGreeting("  ", true)).toBe("Welcome back");
  });
});
