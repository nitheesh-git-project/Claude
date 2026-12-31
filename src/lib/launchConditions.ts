/**
 * The eight conditions the clinic launched with, by link name.
 *
 * Media shipped with the code (the film behind "You picked", the close-up on
 * a condition's card) is keyed by the catalogue row's link name
 * (`categoryLinkKey`). A slug is made from the title a row had when it was
 * created, and staging and the live site were filled in separately, so the
 * same condition is `spine-conditions` on one and `spine-and-back-conditions`
 * on the other. Keyed by staging's names alone, six of the eight films never
 * appeared on the live site, and nothing said so: a condition without a film
 * is allowed. Every name a launch condition goes by is therefore listed here,
 * once, and every media list reads it through `launchConditionFor`.
 */
export const LAUNCH_CONDITION_LINK_KEYS = {
  general: ["general-consultation", "general-physiotherapy-consultation"],
  musculoskeletal: ["musculoskeletal-conditions", "musculoskeletal-care"],
  neurological: ["neurological-conditions"],
  parkinson: ["parkinson-conditions", "physiotherapy-for-parkinson-s"],
  "joint-replacement": ["post-joint-replacement-condition", "recovery-after-joint-replacement"],
  spine: ["spine-conditions", "spine-and-back-conditions"],
  "pregnancy-postnatal": ["antenatal-postnatal-care", "pregnancy-and-postnatal-care"],
  paediatric: ["paediatric-physiotherapy"],
} as const satisfies Record<string, readonly string[]>;

export type LaunchCondition = keyof typeof LAUNCH_CONDITION_LINK_KEYS;

export const LAUNCH_CONDITIONS = Object.keys(LAUNCH_CONDITION_LINK_KEYS) as LaunchCondition[];

const BY_LINK_KEY = new Map<string, LaunchCondition>(
  LAUNCH_CONDITIONS.flatMap((c) => LAUNCH_CONDITION_LINK_KEYS[c].map((key) => [key, c] as const))
);

/** The launch condition a catalogue row's link name belongs to, or null for one added since. */
export function launchConditionFor(linkKey: string): LaunchCondition | null {
  return BY_LINK_KEY.get(linkKey) ?? null;
}
