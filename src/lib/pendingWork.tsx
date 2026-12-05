"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { HoldRegistry, holdCeilingMs, type HoldKind } from "@/lib/navigationHold";

/**
 * One count of "the app is doing something the person is waiting for".
 *
 * Every mutating button in this app already had a local `loading` flag, and
 * that flag was the problem rather than the fix: the pattern was
 * `setLoading(false); router.refresh();`, so the button went back to looking
 * idle and *then* the expensive half started. On the admin dashboard a
 * refresh re-runs the whole Server Component -- ~49 queries and every screen
 * -- with nothing on screen saying so, which is exactly the "it froze"
 * report. A per-button flag cannot cover that: the work outlives the button,
 * and on a navigation the button is unmounted before the new page arrives.
 *
 * So the signal is global and counted rather than boolean: two overlapping
 * actions must not have the first one to finish switch the indicator off.
 */
type PendingWorkValue = {
  pending: boolean;
  /** Whether part of that work is a move to another page -- the one kind the
   *  full loader (NavigationLoader) answers. A refresh after a button press
   *  only gets the teal bar: the page is staying where it is. */
  navigating: boolean;
  /** Marks work as started; the returned function marks it finished. Safe to
   *  call twice -- the second call is ignored, so a `finally` that runs after
   *  an early return cannot drive the count negative. Pass "navigation" when
   *  the work is going to another page. Every hold also ends on its own at
   *  its ceiling (navigationHold.ts), so a reporter that never calls back
   *  cannot hold the loader over the page for ever. */
  begin: (kind?: WorkKind) => () => void;
  /** Ends every navigation hold at once: the URL changed, the page came back
   *  from the back/forward cache, or the person chose to stay. */
  endNavigation: () => void;
};

export type WorkKind = HoldKind;

const PendingWorkContext = createContext<PendingWorkValue | null>(null);

export function PendingWorkProvider({ children }: { children: React.ReactNode }) {
  const registry = useRef<HoldRegistry | null>(null);
  if (registry.current === null) registry.current = new HoldRegistry();
  const timers = useRef(new Map<number, number>());
  const [count, setCount] = useState(0);
  const [navCount, setNavCount] = useState(0);

  const sync = useCallback(() => {
    const r = registry.current!;
    setCount(r.count());
    setNavCount(r.count("navigation"));
  }, []);

  const drop = useCallback((ids: number[]) => {
    ids.forEach((id) => {
      const t = timers.current.get(id);
      if (t !== undefined) window.clearTimeout(t);
      timers.current.delete(id);
    });
  }, []);

  const begin = useCallback(
    (kind: WorkKind = "work") => {
      const r = registry.current!;
      const id = r.add(kind);
      const release = () => {
        if (!r.release(id)) return;
        drop([id]);
        sync();
      };
      if (typeof window !== "undefined") {
        timers.current.set(id, window.setTimeout(release, holdCeilingMs(kind)));
      }
      sync();
      return release;
    },
    [drop, sync]
  );

  const endNavigation = useCallback(() => {
    const gone = registry.current!.releaseAll("navigation");
    if (gone.length === 0) return;
    drop(gone);
    sync();
  }, [drop, sync]);

  // A page restored from the back/forward cache was frozen mid-navigation,
  // loader and all. Whatever it was waiting for finished long ago.
  useEffect(() => {
    function onPageShow(event: PageTransitionEvent) {
      if (!event.persisted) return;
      const gone = registry.current!.releaseAll();
      drop(gone);
      sync();
    }
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, [drop, sync]);

  const value = useMemo(
    () => ({ pending: count > 0, navigating: navCount > 0, begin, endNavigation }),
    [count, navCount, begin, endNavigation]
  );

  return (
    <PendingWorkContext.Provider value={value}>{children}</PendingWorkContext.Provider>
  );
}

/**
 * Reports work in progress to the global indicator.
 *
 * Returns a no-op outside the provider rather than throwing: these hooks are
 * called from components that also render in tests and in isolated stories,
 * and a missing progress bar must never be the reason a booking button stops
 * working.
 */
export function usePendingWork(): PendingWorkValue {
  return (
    useContext(PendingWorkContext) ?? {
      pending: false,
      navigating: false,
      begin: () => () => {},
      endNavigation: () => {},
    }
  );
}
