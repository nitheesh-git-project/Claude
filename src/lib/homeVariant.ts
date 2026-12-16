import { allHomeClipsReady } from "@/lib/homeClips";

/**
 * Which home page `/` shows: the current one ("classic") or the redesigned
 * one the owner assembled on the design canvas ("mix", My Mix).
 *
 * `site_settings.home_variant` holds the live choice; null (nobody has
 * picked) and anything unreadable mean the current page, so a database
 * without the column, or a read that failed, never swaps the page anyone
 * sees. Only `/` changes -- every other page is the same under both.
 *
 * An admin can preview the new page on their own browser before making it
 * live: `HOME_PREVIEW_COOKIE` is set by `/api/admin/home-preview` (settings
 * scope), the proxy sends `/` to `/home-preview` while it is present, and
 * that page re-checks the admin session on every request. The cookie is a
 * request to see the preview, never proof of being allowed to.
 */
export type HomeVariant = "classic" | "mix";

export const HOME_VARIANTS: readonly HomeVariant[] = ["classic", "mix"];

export function isHomeVariant(value: unknown): value is HomeVariant {
  return value === "classic" || value === "mix";
}

/** The live page from the stored value: anything but "mix" is the current page. */
export function resolveHomeVariant(stored: unknown): HomeVariant {
  return stored === "mix" ? "mix" : "classic";
}

/** Set on the admin's own browser only; holds no identity, just "1". */
export const HOME_PREVIEW_COOKIE = "mr_home_preview";

/** A week: long enough to review across a few sittings, short enough to lapse. */
export const HOME_PREVIEW_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

/** The internal path the proxy rewrites `/` to while the preview cookie is set. */
export const HOME_PREVIEW_PATH = "/home-preview";

export function wantsHomePreview(cookieValue: string | undefined): boolean {
  return cookieValue === "1";
}

export const HOME_VARIANT_LABEL: Record<HomeVariant, string> = {
  classic: "Current home page",
  mix: "New home page (My Mix)",
};

/**
 * Whether the new home page's video clips are in place: true once every
 * step's clip is listed in homeClips.ts. Until then the page can be
 * previewed but not made live (the update-setting route refuses "mix", and
 * Settings says why): the owner's call was that nothing goes live before
 * the videos.
 */
export const MIX_HOME_VIDEOS_READY: boolean = allHomeClipsReady();

/** Why "mix" cannot be made live yet, for the route and the Settings card. */
export const MIX_HOME_NOT_READY_MESSAGE =
  "The new home page can go live once its three videos are added. Preview it until then.";

/** Whether a variant may be saved as the live page right now. */
export function canMakeLive(variant: HomeVariant, videosReady: boolean = MIX_HOME_VIDEOS_READY): boolean {
  return variant === "classic" || videosReady;
}
