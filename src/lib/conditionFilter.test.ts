import { describe, expect, it } from "vitest";
import { conditionFilterKey, conditionFilterOptions, matchesConditionFilter } from "./conditionFilter";

describe("conditionFilterKey", () => {
  it("uses the patient-word groups, and 'other' for what none claims", () => {
    expect(conditionFilterKey("Spine Conditions")).toBe("back-joint");
    expect(conditionFilterKey("Post Joint Replacement Condition")).toBe("surgery");
    expect(conditionFilterKey("Parkinson Conditions")).toBe("neuro");
    expect(conditionFilterKey("Paediatric Physiotherapy")).toBe("children");
    expect(conditionFilterKey("General Consultation")).toBe("other");
    expect(conditionFilterKey("Antenatal & Postnatal Care")).toBe("other");
    expect(conditionFilterKey(null)).toBe("other");
  });
});

describe("conditionFilterOptions", () => {
  it("offers All, the groups present in a fixed order, then Something else", () => {
    const opts = conditionFilterOptions([
      "General Consultation",
      "Paediatric Physiotherapy",
      "Spine Conditions",
      "Musculoskeletal Conditions",
      "Neurological Conditions",
    ]);
    expect(opts.map((o) => o.key)).toEqual(["all", "back-joint", "neuro", "children", "other"]);
    expect(opts.find((o) => o.key === "all")?.count).toBe(5);
    expect(opts.find((o) => o.key === "back-joint")?.count).toBe(2);
    expect(opts.find((o) => o.key === "other")?.label).toBe("Something else");
  });

  it("draws no chips when there is nothing to choose between", () => {
    expect(conditionFilterOptions([])).toEqual([]);
    expect(conditionFilterOptions(["Spine Conditions", "Knee pain"])).toEqual([]);
    expect(conditionFilterOptions(["General Consultation"])).toEqual([]);
  });

  it("never offers a group with no condition in it", () => {
    const keys = conditionFilterOptions(["Spine Conditions", "General Consultation"]).map((o) => o.key);
    expect(keys).toEqual(["all", "back-joint", "other"]);
  });
});

describe("matchesConditionFilter", () => {
  it("shows everything under All and only its own under a chip", () => {
    expect(matchesConditionFilter("Spine Conditions", "all")).toBe(true);
    expect(matchesConditionFilter("Spine Conditions", "back-joint")).toBe(true);
    expect(matchesConditionFilter("Spine Conditions", "neuro")).toBe(false);
    expect(matchesConditionFilter("General Consultation", "other")).toBe(true);
  });
});
