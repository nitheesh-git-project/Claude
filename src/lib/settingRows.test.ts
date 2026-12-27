import { describe, expect, it } from "vitest";
import { settingRowProblem } from "@/lib/settingRows";

describe("settingRowProblem", () => {
  it("takes a whole number inside its limits", () => {
    expect(settingRowProblem("12", 0, 24)).toBeNull();
    expect(settingRowProblem(" 0 ")).toBeNull();
  });
  it("refuses an empty box rather than saving it as 0", () => {
    expect(settingRowProblem("", 0, 24)).toBe("Type a whole number from 0 to 24.");
  });
  it("refuses a decimal, a word and a figure past either end", () => {
    for (const v of ["1.5", "ten", "25", "-1"]) expect(settingRowProblem(v, 0, 24)).toMatch(/whole number from 0 to 24/);
    expect(settingRowProblem("0", 1)).toBe("Type a whole number, 1 or more.");
  });
});
