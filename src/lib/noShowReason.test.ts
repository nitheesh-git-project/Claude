import { describe, expect, it } from "vitest";
import { NO_SHOW_REASON_MAX, NO_SHOW_REASON_MIN, noShowReasonProblem } from "./noShowReason";

describe("noShowReasonProblem", () => {
  it("accepts a short honest reason", () => {
    expect(noShowReasonProblem("Waited 15 minutes, called twice")).toBeNull();
  });
  it("refuses nothing, blanks and one-word shrugs", () => {
    for (const bad of [undefined, null, 5, "", "   ", "no"]) expect(noShowReasonProblem(bad)).not.toBeNull();
  });
  it("counts the trimmed text, at both ends", () => {
    expect(noShowReasonProblem("  " + "x".repeat(NO_SHOW_REASON_MIN) + "  ")).toBeNull();
    expect(noShowReasonProblem("x".repeat(NO_SHOW_REASON_MAX))).toBeNull();
    expect(noShowReasonProblem("x".repeat(NO_SHOW_REASON_MAX + 1))).not.toBeNull();
  });
});
