import { useCallback, useSyncExternalStore } from "react";
import type { SessionLanguage } from "@/lib/sessionHindi";

// The language a guided check's patient lines are shown in on this device.
// A choice for the screen in front of the person, not for their account: the
// patient's phone keeps its own, and so does the physiotherapist's laptop for
// the view they share in Meet.
const KEY = "moverestore:session-language";
const CHANGED = "moverestore:session-language-changed";

function read(): SessionLanguage {
  try {
    return window.localStorage.getItem(KEY) === "hi" ? "hi" : "en";
  } catch {
    return "en"; // Storage is switched off: English until they choose again.
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** `offered` is the clinic's Hindi switch: off, and everyone reads English. */
export function useSessionLanguage(offered: boolean): [SessionLanguage, (next: SessionLanguage) => void] {
  const chosen = useSyncExternalStore<SessionLanguage>(subscribe, read, () => "en");
  const choose = useCallback((next: SessionLanguage) => {
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      return;
    }
    window.dispatchEvent(new Event(CHANGED));
  }, []);
  return [offered ? chosen : "en", choose];
}
