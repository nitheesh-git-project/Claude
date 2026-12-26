"use client";

import { useState, type ReactNode } from "react";
import { usePricing } from "@/components/pricing/PricingProvider";

type Mode = "video" | "home";

const CHOICES: { mode: Mode; icon: string; title: string; note: string }[] = [
  { mode: "video", icon: "fa-video", title: "Video session", note: "From anywhere" },
  { mode: "home", icon: "fa-house-medical", title: "Home visit", note: "We check your pincode first" },
];

/**
 * How you want to be seen, asked once at the top of the patient's Book page,
 * then only that kind's cards. The two lists used to follow each other, so
 * every condition was on the page twice and home visits started ten cards
 * down on a phone. Both choices stay in view, so neither is hidden from a
 * patient who has not used it yet.
 *
 * A visitor in a country we do not visit gets the video list and no choice.
 */
export default function BookingModeSwitch({ video, home }: { video: ReactNode; home: ReactNode }) {
  const { homeVisitsOffered } = usePricing();
  const [picked, setPicked] = useState<Mode>("video");
  if (!homeVisitsOffered) return <>{video}</>;
  return (
    <div>
      <div role="group" aria-label="How do you want to be seen?" className="mb-6 grid grid-cols-2 gap-2 sm:max-w-xl sm:gap-3">
        {CHOICES.map((c) => {
          const on = picked === c.mode;
          return (
            <button
              key={c.mode}
              type="button"
              aria-pressed={on}
              onClick={() => setPicked(c.mode)}
              data-testid={`booking-mode-${c.mode}`}
              className={`flex min-h-16 flex-col items-start justify-start gap-1 rounded-2xl border px-3 py-3 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 focus-visible:ring-offset-2 sm:flex-row sm:items-center sm:gap-3 sm:px-4 ${
                on
                  ? "border-teal-700 bg-teal-700 text-white"
                  : "border-slate-300 bg-white text-slate-900 hover:border-teal-400"
              }`}
            >
              <i className={`fa-solid ${c.icon} text-lg ${on ? "text-white" : "text-teal-700"}`} aria-hidden="true" />
              <span>
                <span className="block text-base font-bold leading-tight">{c.title}</span>
                <span className={`mt-0.5 block text-sm leading-snug ${on ? "text-teal-50" : "text-slate-600"}`}>
                  {c.note}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      {picked === "video" ? video : home}
    </div>
  );
}
