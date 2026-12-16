/**
 * Where the page should scroll to bring a panel into view under a sticky
 * header -- the new home page's "You picked" panel after a condition tile is
 * tapped (ConditionPicker). Pure numbers in, a scroll position (or null for
 * "leave the page where it is") out, so it is tested without a browser.
 *
 * All positions are CSS pixels; `panelTop` is the panel's top relative to the
 * viewport (getBoundingClientRect().top), the rest describe the screen.
 */
export type PanelScrollInput = {
  /** The page's current scroll position (window.scrollY). */
  scrollY: number;
  /** The panel's top edge, relative to the viewport. */
  panelTop: number;
  panelHeight: number;
  viewportHeight: number;
  /** Where the sticky header ends once the page has scrolled (debug bar + site bar). */
  headerBottom: number;
  /** Anything fixed over the bottom of the screen (the phone's Book bar). */
  bottomInset: number;
  /** Breathing room left between the header and the panel. */
  gap: number;
  /**
   * How far the page above the panel will move up during the scroll (the new
   * home's header eases from 64px to 56px once scrolled, and it sits in the
   * page's flow, so everything under it rises by the difference).
   */
  layoutShift?: number;
  /** Align even when the panel is already wholly on screen (the settling pass). */
  force?: boolean;
  /** Moves smaller than this are left alone. */
  minMove?: number;
};

/** Moves smaller than this are not worth animating: the panel is already there. */
export const PANEL_SCROLL_MIN_PX = 8;

export function panelScrollTarget(input: PanelScrollInput): number | null {
  const { scrollY, panelTop, panelHeight, viewportHeight, headerBottom, bottomInset, gap } = input;
  const { layoutShift = 0, force = false, minMove = PANEL_SCROLL_MIN_PX } = input;
  const bottom = panelTop + panelHeight;
  // Already wholly on screen, clear of the header and the bottom bar: the
  // visitor can see it, so the page does not move under them.
  if (!force && panelTop >= headerBottom && bottom <= viewportHeight - bottomInset) return null;
  const target = Math.max(0, Math.round(scrollY + panelTop - layoutShift - headerBottom - gap));
  return Math.abs(target - scrollY) < minMove ? null : target;
}

/**
 * Whether a finished glide may be nudged onto the exact spot: only when it
 * ended close to where it was sent. Farther off means the visitor scrolled
 * during it, and the page is theirs again.
 */
export const PANEL_SETTLE_MAX_PX = 32;

export function mayNudge(intended: number, landed: number): boolean {
  return Math.abs(intended - landed) <= PANEL_SETTLE_MAX_PX;
}
