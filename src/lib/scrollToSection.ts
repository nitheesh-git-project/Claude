/**
 * Scrolling helpers shared by the section rail and the scroll-cue arrow so
 * the two can never disagree about where a section starts.
 *
 * Each section carries its own `scroll-mt-*` for the sticky navbar, so the
 * true top of a section is its box top minus that scroll margin -- read off
 * computed style rather than hardcoded, since a section with a taller header
 * offset would otherwise be considered "already passed" and get skipped.
 */
export function sectionOffsetTop(el: HTMLElement): number {
  const margin = parseFloat(getComputedStyle(el).scrollMarginTop) || 0;
  return el.getBoundingClientRect().top - margin;
}

export function scrollToSection(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/**
 * Of sections measured as `{ id, top }` (top relative to the viewport, less
 * its scroll margin), the nearest one that starts more than 4px below
 * `floor`. The 4px slack absorbs sub-pixel layout rounding, which would
 * otherwise make a tap re-target the section already sitting at the top of
 * the viewport.
 */
export function pickNextSection(sections: { id: string; top: number }[], floor = 0): string | null {
  let best: { id: string; top: number } | null = null;
  for (const s of sections) {
    if (s.top > floor + 4 && (best === null || s.top < best.top)) best = s;
  }
  return best?.id ?? null;
}

/**
 * The nearest section that still starts below the current scroll position.
 * Chosen by measured position rather than by list order, so the arrow lands
 * correctly even if a page lists its sections out of document order.
 *
 * `after` is the section a glide is still heading for: a tap while the page
 * is on its way there means "the one after that", not the section the page
 * has not reached yet (which a mid-glide position would pick again, so a
 * quick second tap did nothing).
 */
export function nextSectionId(ids: string[], after: string | null = null): string | null {
  const sections: { id: string; top: number }[] = [];
  for (const id of ids) {
    const el = document.getElementById(id);
    if (el) sections.push({ id, top: sectionOffsetTop(el) });
  }
  const target = after ? sections.find((s) => s.id === after) : undefined;
  return pickNextSection(sections, target ? Math.max(0, target.top) : 0);
}
