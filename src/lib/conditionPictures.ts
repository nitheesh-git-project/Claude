import { launchConditionFor, type LaunchCondition } from "@/lib/launchConditions";

/**
 * The close-up on a condition's card: one clear subject (a sore shoulder, a
 * spine) that reads at the size of a phone tile, where the uploaded cover --
 * a room, a patient, a laptop and several small insets -- does not.
 *
 * It is for the small picture a patient chooses by: the home page's tiles,
 * the cards on Conditions, Home visit and the patient's Book page, and the
 * booking picker. The detail dialog that opens from a card keeps the uploaded
 * cover (the owner's call), which has the room to be read there.
 *
 * Shipped with the site, cut from the clinic's own covers (640x480 WebP, about
 * a tenth of a cover's bytes): eight full-size covers downloading beside the
 * home page's videos held the videos back by over a second on a phone. A
 * condition the clinic adds later has none, and its card shows its cover.
 */
export const CONDITION_PICTURE_DIR = "/photos/conditions";

/** `focalY`: where a flatter frame than 4:3 should look, so no head is cut. */
export const CONDITION_PICTURES: Record<LaunchCondition, { file: string; focalY: number | null }> = {
  general: { file: "general.webp", focalY: 0 },
  musculoskeletal: { file: "musculoskeletal.webp", focalY: null },
  neurological: { file: "neurological.webp", focalY: null },
  parkinson: { file: "parkinson.webp", focalY: null },
  "joint-replacement": { file: "joint-replacement.webp", focalY: null },
  spine: { file: "spine.webp", focalY: null },
  "pregnancy-postnatal": { file: "pregnancy-postnatal.webp", focalY: null },
  paediatric: { file: "paediatric.webp", focalY: 0 },
};

export type CardPicture = { imageUrl: string | null; focalX: number | null; focalY: number | null };

/** The picture for a condition's card, by its link name: its close-up, else the cover it was given. */
export function conditionCardPicture(linkKey: string, cover: CardPicture): CardPicture {
  const condition = launchConditionFor(linkKey);
  if (!condition) return cover;
  // Never the cover's focal point: that is about another photograph.
  const { file, focalY } = CONDITION_PICTURES[condition];
  return { imageUrl: `${CONDITION_PICTURE_DIR}/${file}`, focalX: null, focalY };
}
