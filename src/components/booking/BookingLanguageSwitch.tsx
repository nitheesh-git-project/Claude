"use client";

import type { BookingCopy, BookingLocale } from "@/lib/bookingCopy";

/** "हिन्दी में देखें" / "View in English": the wizard's language, not the
 *  session's (that is the Language chip on Step 1). */
export default function BookingLanguageSwitch({
  copy,
  onSwitch,
}: {
  copy: BookingCopy;
  onSwitch: (next: BookingLocale) => void;
}) {
  return (
    <button
      type="button"
      data-testid="booking-locale-switch"
      lang={copy.switchToLang}
      onClick={() => onSwitch(copy.switchToLang)}
      className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/30 px-3 py-2 text-sm font-semibold text-white hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
    >
      <i className="fa-solid fa-language" aria-hidden="true"></i>
      {copy.switchTo}
    </button>
  );
}
