import { describe, expect, it } from "vitest";
import { LAUNCH_CONDITION_LINK_KEYS, LAUNCH_CONDITIONS, launchConditionFor } from "@/lib/launchConditions";
import { conditionClipFor } from "@/lib/conditionClips";
import { CONDITION_PICTURES } from "@/lib/conditionPictures";

// The names each site's own catalogue uses, as its pages link to them. The
// two were filled in separately, so both lists are written out: a film or a
// picture that works on staging and not on the live site is the failure here.
const LIVE = [
  "musculoskeletal-care",
  "neurological-conditions",
  "general-physiotherapy-consultation",
  "physiotherapy-for-parkinson-s",
  "recovery-after-joint-replacement",
  "spine-and-back-conditions",
  "pregnancy-and-postnatal-care",
  "paediatric-physiotherapy",
];
const STAGING = [
  "general-consultation",
  "musculoskeletal-conditions",
  "neurological-conditions",
  "parkinson-conditions",
  "post-joint-replacement-condition",
  "spine-conditions",
  "antenatal-postnatal-care",
  "paediatric-physiotherapy",
];

describe("launch conditions", () => {
  it.each([
    ["the live site", LIVE],
    ["staging", STAGING],
  ])("gives every condition on %s its film and its picture", (_site, keys) => {
    const found = keys.map((key) => launchConditionFor(key));
    expect(new Set(found)).toEqual(new Set(LAUNCH_CONDITIONS));
    for (const key of keys) {
      expect(conditionClipFor(key), key).not.toBeNull();
      expect(CONDITION_PICTURES[launchConditionFor(key)!], key).toBeTruthy();
    }
  });

  it("lists no link name twice", () => {
    const all = Object.values(LAUNCH_CONDITION_LINK_KEYS).flat();
    expect(new Set(all).size).toBe(all.length);
  });

  it("knows nothing about a condition added later, or an inherited key", () => {
    expect(launchConditionFor("a-condition-added-later")).toBeNull();
    expect(launchConditionFor("constructor")).toBeNull();
  });
});
