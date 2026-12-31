// What the public booking wizards offer, as one shape.
//
// Both wizards ask the same question -- "which of these am I buying?" -- of
// the same conditions: `/book` sells one video session of each at its own
// price, `/book-home-visit` one visit of each at its home-visit price
// (`src/lib/homeVisitRates.ts`). One picker serves both, so
// the rows meet here rather than inside the component: the two mappings are a
// judgement about what a patient is shown (which chips, which price unit,
// which figures in the detail view) and this codebase keeps that kind of
// judgement in a dependency-free module with its own tests, not inside a
// component nobody can run without a browser.
//
// It maps only. Nothing here filters or prices: which conditions carry a
// home-visit price is `homeVisitRates.ts`, and the callers apply it.

import { conditionCardPicture, type CardPicture } from "@/lib/conditionPictures";

/** One figure in the detail view. Shaped like `StatTile` in
 *  `CatalogVisuals.tsx` so the component can pass it straight through --
 *  declared here rather than imported from there, because that file is a
 *  client component and this module has to stay importable by a test with no
 *  DOM. */
export type ServiceStat = { label: string; value: string; icon: string };

/**
 * One thing the patient may choose, in the shape both the card and the
 * detail view read.
 *
 * `focalX` / `focalY` are deliberately `number | null` and never defaulted to
 * a number here. `clampFocal` already answers "unset" with dead centre, and
 * it guards `null` and `""` *before* `Number()` for the reason its own
 * docblock gives -- `Number(null)` is `0`, which would pin an unset cover to
 * the top-left corner rather than centring it. Defaulting in this module
 * would hand that function a `0` it could no longer tell from a real one.
 */
export type ServiceOption = {
  id: string;
  title: string;
  /** The line under the title on the card, and under the heading in the
   *  dialog. */
  summary: string | null;
  /** The longer read, shown in the detail view only. */
  about: string | null;
  terms: string | null;
  imageUrl: string | null;
  focalX: number | null;
  focalY: number | null;
  /** The picture on this row's card: a launch condition's close-up, else the
   *  cover above. The detail view shows the cover (conditionPictures.ts). */
  cardPicture: CardPicture;
  badge: string | null;
  highlight: boolean;
  /** Small grey chips on the card: pre-worded, because what is worth saying
   *  differs by table and a component that worked it out would have to know
   *  about both. */
  meta: string[];
  points: string[];
  pricePaise: number;
  compareAtPaise: number | null;
  savingsPaise: number | null;
  priceUnit: string;
  /** How long one appointment of this is, in minutes -- read by the wizard
   *  header and by the clash pre-check, so it stays a number rather than
   *  being folded into `meta`. */
  durationMinutes: number;
  /** Named above the heading in the detail view. */
  eyebrow: string;
  stats: ServiceStat[];
  /** Vector fallback for a row with no cover. */
  icon: string;
};

/** The columns this module reads off `treatment_categories`. Everything
 *  except the four the page has always selected is optional: those columns
 *  are migration-dependent and are read in their own queries, so a database
 *  mid-migration must still produce a bookable option. */
export type CategoryServiceRow = {
  id: string;
  /** The readable name in a booking link (`/book?category=back-pain`);
   *  absent on a database without the column, where links use the id. */
  slug?: string | null;
  title: string;
  price_paise: number;
  duration_minutes?: number | null;
  description?: string | null;
  points?: unknown;
  image_url?: string | null;
  image_focal_x?: number | null;
  image_focal_y?: number | null;
};

/** A condition offered as a home visit: the condition's own copy and cover,
 *  priced at its home-visit rate (src/lib/homeVisitRates.ts -- its own price,
 *  else the clinic-wide one). `price_paise` here is the *visit* price, never
 *  the condition's online consultation price. */
export type HomeVisitConditionRow = {
  id: string;
  slug?: string | null;
  title: string;
  price_paise: number;
  visit_duration_minutes?: number | null;
  travel_fee_included?: boolean | null;
  description?: string | null;
  points?: unknown;
  image_url?: string | null;
  image_focal_x?: number | null;
  image_focal_y?: number | null;
};

/** Both `points` and `benefits` are jsonb, so a hand-edited row can hold an
 *  object, a string or null. Anything that is not an array of non-empty
 *  strings is no list at all -- rendering `[object Object]` as a benefit is
 *  worse than rendering nothing. */
function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === "string" && v.trim() !== "");
}

/** Absent, null, or anything unusable is `null`, never a number. See the note
 *  on `focalX` above: a `0` here is a position, not an absence. */
function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** An empty or whitespace-only text column is nothing to say, not an empty
 *  paragraph to render. */
function textOrNull(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/** The uploaded cover and where its subject sits. */
function coverOf(row: Pick<CategoryServiceRow, "image_url" | "image_focal_x" | "image_focal_y">): CardPicture {
  return {
    imageUrl: textOrNull(row.image_url),
    focalX: numberOrNull(row.image_focal_x),
    focalY: numberOrNull(row.image_focal_y),
  };
}

/** What the clinic calls one appointment's length when the column is absent.
 *  Matches `treatment_categories.duration_minutes`'s own default. */
export const DEFAULT_SERVICE_DURATION_MINUTES = 60;

function durationOf(value: unknown): number {
  const n = numberOrNull(value);
  return n !== null && n > 0 ? n : DEFAULT_SERVICE_DURATION_MINUTES;
}

/**
 * The standing fallback condition, by its fixed id.
 *
 * `schema.sql` seeds this row and keeps re-seeding it if it is ever deleted
 * entirely, precisely so "a patient whose issue doesn't match any listed
 * condition" always has somewhere to go and booking never dead-ends. It is
 * identified by id rather than by title on purpose -- an admin may rename it,
 * re-price it or move it in the list, and it is still the same row.
 */
export const GENERAL_CONSULTATION_CATEGORY_ID =
  "00000000-0000-0000-0000-000000000001";

/**
 * Which condition `/book` (and `/book-home-visit`) opens with.
 *
 * In order:
 *
 * 1. **What the link asked for.** `/book?category=<id>` comes from
 *    `/conditions`, from the patient's own booking screen and from a
 *    therapist's profile, and it is a decision somebody already made.
 * 2. **The admin's booking default** -- the one service switched on as
 *    "Default on booking" on Catalog -> Conditions (`is_default`, at most one
 *    row; schema.sql). `configuredDefaultId` is that row's id, `null` when
 *    the read worked and no service is switched on, and `undefined` when it
 *    could not be read (a database without the column yet).
 * 3. **Only when the setting could not be read: the general consultation**,
 *    the behaviour from before the switch existed -- an unreadable setting
 *    is "we couldn't check", not "the admin chose none" (CLAUDE.md).
 * 4. **Otherwise nothing.** Never the first row by display order: which
 *    condition happens to sort first is an admin's ordering decision about a
 *    *list*, not a statement about what a stranger most likely needs, and a
 *    booking pre-filled from it would be a choice nobody made. An admin who
 *    switches every default off gets the picker unanswered, which is honest.
 */
export function defaultCategoryId(
  rows: { id: string; slug?: string | null; title?: string | null }[],
  requestedId?: string | null,
  configuredDefaultId?: string | null
): string {
  const requested = requestedCategory(rows, requestedId);
  if (requested) return requested.id;
  if (configuredDefaultId !== undefined) {
    return configuredDefaultId && rows.some((r) => r.id === configuredDefaultId)
      ? configuredDefaultId
      : "";
  }
  const general =
    rows.find((r) => r.id === GENERAL_CONSULTATION_CATEGORY_ID) ??
    // A database the seed has not reached yet (production before schema.sql
    // is re-applied) can hold the general consultation under a random id,
    // and the booking opened on "select one of 8" there. Its title is the
    // fallback; the seed adopts that row onto the fixed id when it runs.
    rows.find((r) => (r.title ?? "").trim().toLowerCase() === "general consultation");
  return general ? general.id : "";
}

/** A video consultation, from a treatment category. */
export function categoryServiceOption(row: CategoryServiceRow): ServiceOption {
  const duration = durationOf(row.duration_minutes);
  const cover = coverOf(row);
  return {
    id: row.id,
    title: row.title,
    summary: textOrNull(row.description),
    about: textOrNull(row.description),
    terms: null,
    ...cover,
    cardPicture: conditionCardPicture(categoryLinkKey(row), cover),
    badge: null,
    highlight: false,
    meta: [`${duration} min`, "Video session", "1-on-1"],
    points: stringList(row.points),
    pricePaise: row.price_paise,
    compareAtPaise: null,
    savingsPaise: null,
    priceUnit: `/ ${duration} min session`,
    durationMinutes: duration,
    eyebrow: "Video consultation",
    stats: [
      { label: "Session length", value: `${duration} minutes`, icon: "fa-clock" },
      { label: "Delivered", value: "HD video call", icon: "fa-video" },
      { label: "With", value: "One therapist, 1-on-1", icon: "fa-user-doctor" },
    ],
    icon: "fa-laptop-medical",
  };
}

/** One visit at the patient's own address, for a condition.
 *
 * One visit, always: no visit count, no "each", no validity. A course of
 * visits is something a therapist recommends after seeing someone, never a
 * row on this list.
 *
 * The travel chip is the one that matters here: `travel_fee_included` decides
 * whether the advertised price is the whole of it or whether the patient's
 * own area adds a fee at checkout, and that is the question the pincode
 * answer on Step 1 goes on to repeat. */
export function homeVisitConditionOption(row: HomeVisitConditionRow): ServiceOption {
  const duration = durationOf(row.visit_duration_minutes);
  const cover = coverOf(row);
  const travelIncluded = row.travel_fee_included === true;

  return {
    id: row.id,
    title: row.title,
    summary: textOrNull(row.description),
    about: textOrNull(row.description),
    terms: null,
    ...cover,
    cardPicture: conditionCardPicture(categoryLinkKey(row), cover),
    badge: null,
    highlight: false,
    meta: [
      `${duration} min`,
      "At your address",
      travelIncluded ? "Travel included" : "Travel by area",
    ],
    points: stringList(row.points),
    pricePaise: row.price_paise,
    compareAtPaise: null,
    savingsPaise: null,
    priceUnit: "/ visit",
    durationMinutes: duration,
    eyebrow: "Home visit",
    stats: [
      { label: "Visit length", value: `${duration} minutes`, icon: "fa-clock" },
      {
        label: "Travel",
        value: travelIncluded ? "Included" : "Added for your area",
        icon: "fa-car",
      },
      { label: "With", value: "One therapist, at your door", icon: "fa-user-doctor" },
    ],
    icon: "fa-house-medical",
  };
}

/**
 * The condition a booking link names. `?category=` carries the condition's
 * slug (`back-pain`) on every link this app builds, and its id on older
 * links and on a database without the slug column; both are honoured.
 */
export function requestedCategory<T extends { id: string; slug?: string | null }>(
  rows: T[],
  requested?: string | null
): T | null {
  const key = (requested ?? "").trim();
  if (!key) return null;
  return rows.find((r) => r.id === key) ?? rows.find((r) => !!r.slug && r.slug === key.toLowerCase()) ?? null;
}

/** What a booking link carries for a condition: its slug when it has one,
 *  else its id (a database without the column yet). */
export function categoryLinkKey(row: { id: string; slug?: string | null }): string {
  return row.slug || row.id;
}

/**
 * The address bar's query string with an old id link (`?category=<uuid>`)
 * swapped for that service's readable slug, every other parameter kept; null
 * when there is nothing to tidy (no `category`, already a slug, an unknown
 * id, or a service with no slug yet). Only the display changes: both forms
 * keep resolving through `requestedCategory`, so a link already shared never
 * breaks.
 */
export function canonicalCategorySearch(
  search: string,
  rows: Array<{ id: string; slug?: string | null }>
): string | null {
  const params = new URLSearchParams(search);
  const raw = (params.get("category") ?? "").trim();
  if (!raw) return null;
  const row = rows.find((r) => r.id === raw);
  if (!row?.slug) return null;
  params.set("category", row.slug);
  return `?${params.toString()}`;
}
