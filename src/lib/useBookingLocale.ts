"use client";

import { useCallback, useSyncExternalStore } from "react";
import { isBookingLocale, type BookingLocale } from "./bookingCopy";

// The booking wizard's language switch, remembered on this device. English
// until the patient switches: the server renders English and the switch is
// read after hydration, so nothing flips under a patient who never asked.
const KEY = "mr.booking.locale";
const EVENT = "mr-booking-locale";

function read(): BookingLocale {
  try {
    const v = window.localStorage.getItem(KEY);
    return isBookingLocale(v) ? v : "en";
  } catch {
    return "en";
  }
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function useBookingLocale(): [BookingLocale, (next: BookingLocale) => void] {
  const locale = useSyncExternalStore(subscribe, read, () => "en" as const);
  const set = useCallback((next: BookingLocale) => {
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      // Private mode: the switch still works for this page view.
    }
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return [locale, set];
}
