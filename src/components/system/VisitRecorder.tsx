"use client";

import { useEffect, useRef } from "react";
import { channelOf, isTrackablePath } from "@/lib/analytics";
import { COOKIE_CONSENT_EVENT } from "@/lib/cookieConsent";
import { countVisit, flushVisitSteps, noteVisitStep } from "@/lib/visitRecorder";
import { useRoutePathname } from "@/lib/useRoutePathname";

/** Where an account's own pages start. Nothing about them is recorded, only that the visitor signed in. */
const SIGNED_IN = /^\/(dashboard|pending-approval|patient\/dashboard|therapist\/dashboard|hospital\/dashboard)(\/|$)/;

// The clinic's own visit record, on the public pages and the booking widget
// (src/lib/visitRecord.ts). Draws nothing. Someone who has not said yes to
// analytics is counted once, when they leave, and never followed.
export default function VisitRecorder() {
  const pathname = useRoutePathname();
  const onPublic = isTrackablePath(pathname);
  const saidSignedIn = useRef(false);

  // Each page once, and the page they are on the moment they say yes.
  const last = useRef("");
  useEffect(() => {
    if (!pathname) return;
    const note = () => {
      if (onPublic) {
        if (last.current === pathname) return;
        last.current = pathname;
        noteVisitStep({ k: "page", p: pathname });
      } else if (SIGNED_IN.test(pathname) && !saidSignedIn.current) {
        saidSignedIn.current = true;
        noteVisitStep({ k: "signed-in" });
      }
    };
    note();
    const onChoice = () => {
      last.current = "";
      note();
    };
    window.addEventListener(COOKIE_CONSENT_EVENT, onChoice);
    return () => window.removeEventListener(COOKIE_CONSENT_EVENT, onChoice);
  }, [pathname, onPublic]);

  useEffect(() => {
    if (!onPublic) return;
    const onClick = (e: MouseEvent) => {
      const href = (e.target as Element | null)?.closest?.("a[href]")?.getAttribute("href");
      const channel = href ? channelOf(href) : null;
      if (channel) noteVisitStep({ k: "contact", w: channel });
    };
    const onLeave = () => {
      flushVisitSteps();
      countVisit();
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") onLeave();
    };
    document.addEventListener("click", onClick);
    document.addEventListener("visibilitychange", onHide);
    // Older Safari says only this when a link is followed away. Counted once either way.
    window.addEventListener("pagehide", onLeave);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onLeave);
    };
  }, [onPublic]);

  return null;
}
