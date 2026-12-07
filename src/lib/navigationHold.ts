/**
 * How long the page loader may stand over the screen, and what lets a
 * person out from under it.
 *
 * The loader (NavigationLoader) is raised by four separate reporters - the
 * root click listener, `ProgressLink`'s `useLinkStatus`, `useRouter`'s
 * transition and `useLeavingPage` - and each one used to own its own
 * release. Two of them had no ceiling at all: a `useLinkStatus` that never
 * went back to "not pending" (a navigation Next abandoned, a phone that lost
 * the connection mid-fetch, a link tapped while another was in flight) held
 * the full-screen word roll over a page the person could see but not touch.
 * That is the "Get started stuck on loading" soft lock.
 *
 * So the rules live here, once, and the provider enforces them for every
 * reporter whatever it forgets:
 *
 * 1. **Every navigation hold expires** after `NAVIGATION_HOLD_CEILING_MS`.
 *    A real page that takes longer than that is still arriving; the loader
 *    stops covering it, and the teal bar (which never blocks a tap) keeps
 *    saying the app is working.
 * 2. **The URL changing ends every navigation hold.** That is what "we got
 *    there" looks like, whichever reporter raised it.
 * 3. **A page restored from the back/forward cache ends every hold.** It was
 *    frozen with the loader up; the navigation it was waiting for finished
 *    long ago.
 * 4. **The person can always leave.** After `LOADER_ESCAPE_AFTER_MS` the
 *    loader offers "Stay on this page" and "Reload" - a loader is never the
 *    last word on whether the screen can be used.
 *
 * Dependency-free so the rules are tested without rendering.
 */

/** No navigation hold outlives this. Long enough for the slowest real page
 *  (the admin dashboard, ~4s on a phone), short enough that a stuck hold is
 *  a pause rather than a lock. */
export const NAVIGATION_HOLD_CEILING_MS = 8000;

/** When the loader starts offering a way out. */
export const LOADER_ESCAPE_AFTER_MS = 4000;

/** Ordinary work (a save, a refresh) only drives the teal bar, which never
 *  blocks a tap; it still must not run for ever. */
export const WORK_HOLD_CEILING_MS = 30000;

export type HoldKind = "work" | "navigation";

export function holdCeilingMs(kind: HoldKind): number {
  return kind === "navigation" ? NAVIGATION_HOLD_CEILING_MS : WORK_HOLD_CEILING_MS;
}

/**
 * A counted set of holds where each one can be released exactly once -
 * by its owner, by its ceiling, or by `releaseAll` - and a second release of
 * the same hold is a no-op. The counts can therefore never go negative and
 * never stick above zero once everything that raised them is gone.
 */
export class HoldRegistry {
  private next = 1;
  private readonly holds = new Map<number, HoldKind>();

  add(kind: HoldKind): number {
    const id = this.next++;
    this.holds.set(id, kind);
    return id;
  }

  /** True when this call is the one that released it. */
  release(id: number): boolean {
    return this.holds.delete(id);
  }

  /** Releases every hold of a kind (all kinds when omitted); returns the ids. */
  releaseAll(kind?: HoldKind): number[] {
    const gone: number[] = [];
    for (const [id, k] of this.holds) {
      if (kind === undefined || k === kind) gone.push(id);
    }
    gone.forEach((id) => this.holds.delete(id));
    return gone;
  }

  count(kind?: HoldKind): number {
    if (kind === undefined) return this.holds.size;
    let n = 0;
    for (const k of this.holds.values()) if (k === kind) n += 1;
    return n;
  }
}
