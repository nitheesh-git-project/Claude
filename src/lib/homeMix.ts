/**
 * Pure helpers for the new home page (MixHome, `home_variant = 'mix'`).
 * Dependency-free so the rules they hold are unit-tested
 * (homeMix.test.ts) rather than buried in components.
 */

/** How many condition tiles the "What hurts?" picker shows. */
export const HERO_CONDITION_LIMIT = 8;

/**
 * The conditions the hero picker offers, up to `limit`: the ones an admin
 * ticked as featured first, then the rest with a cover photo, then the rest
 * -- each group in catalogue order. A tile without a photo reads as
 * unfinished beside seven with one, so it waits its turn.
 *
 * Not `pickFeatured`: that one shows *only* the ticked rows when any are
 * ticked, which suits a four-card band but would leave a picker built for
 * eight showing four. `hasMore` says whether /conditions lists anything
 * the picker does not.
 */
export function pickHeroConditions<T extends { featured?: boolean | null; image_url?: string | null }>(
  rows: T[],
  limit: number = HERO_CONDITION_LIMIT
): { shown: T[]; hasMore: boolean } {
  const ticked = rows.filter((r) => r.featured === true);
  const pictured = rows.filter((r) => r.featured !== true && !!r.image_url);
  const rest = rows.filter((r) => r.featured !== true && !r.image_url);
  const shown = [...ticked, ...pictured, ...rest].slice(0, Math.max(0, limit));
  return { shown, hasMore: rows.length > shown.length };
}

export type HomeFigure = {
  key: "rating" | "team" | "conditions" | "length";
  /** A number counts up on scroll; text (a session length) does not. */
  value: number | string;
  /** Decimals to show while a number counts up (a rating's one). */
  decimals?: number;
  prefix?: string;
  label: string;
};

/**
 * The numbers band, from real figures only. Each figure is left out when
 * it is not known -- never a placeholder, never a guess -- and an empty list
 * means the band is not drawn at all.
 *
 *  - rating: the aggregate from public_rating_summary, and only once there
 *    are `minRatings` of them (one rating is not proof of anything).
 *  - team: how many physiotherapists /team shows. A failed count is unknown.
 *  - conditions: how many conditions the live catalogue offers.
 *  - length: the catalogue's own session length ("30-60 min").
 */
export function homeFigures(input: {
  rating: { avg: number; count: number } | null;
  minRatings: number;
  teamCount: number | null;
  conditionCount: number;
  sessionLength: string | null;
  ratingLabel: (count: number) => string;
}): HomeFigure[] {
  const out: HomeFigure[] = [];
  const { rating } = input;
  if (rating && Number.isFinite(rating.avg) && rating.count >= input.minRatings) {
    out.push({
      key: "rating",
      value: Math.round(rating.avg * 10) / 10,
      decimals: 1,
      prefix: "★ ",
      label: input.ratingLabel(rating.count),
    });
  }
  if (input.teamCount !== null && input.teamCount > 0) {
    out.push({
      key: "team",
      value: input.teamCount,
      label: input.teamCount === 1 ? "licensed physiotherapist" : "licensed physiotherapists",
    });
  }
  if (input.conditionCount > 0) {
    out.push({
      key: "conditions",
      value: input.conditionCount,
      label: input.conditionCount === 1 ? "condition we treat" : "conditions we treat",
    });
  }
  if (input.sessionLength) {
    out.push({ key: "length", value: input.sessionLength, label: "each session, one-to-one" });
  }
  return out;
}

/** Where the quick-start card's button goes for a mode and a condition.
 *  A home visit may also carry the pincode the card already checked, so the
 *  wizard's first box is filled in (it checks the area again itself). */
export function quickStartHref(
  mode: "video" | "home",
  categoryKey: string | null,
  pincode: string | null = null
): string {
  const base = mode === "home" ? "/book-home-visit" : "/book";
  const query = new URLSearchParams();
  if (categoryKey) query.set("category", categoryKey);
  if (mode === "home" && pincode && /^[1-9]\d{5}$/.test(pincode)) query.set("pincode", pincode);
  const qs = query.toString();
  return qs ? `${base}?${qs}` : base;
}
