"use client";

import { useOptimistic, useState, useTransition } from "react";
import { useRouter } from "@/lib/useRouter";

// Settings -> Booking rules: whether the booking wizard offers Hindi. Even
// when on, only a visitor in India sees the switch (bookingCopy.ts
// hindiOffered); everyone else reads English. `enabled` is null when the
// setting could not be read, and the screen says so rather than showing a
// guess as the saved value.
export default function BookingHindiToggle({
  enabled,
  onSave,
}: {
  enabled: boolean | null;
  onSave: (value: boolean) => Promise<void>;
}) {
  const router = useRouter();
  const [optimistic, setOptimistic] = useOptimistic(enabled);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleToggle() {
    if (optimistic === null) return;
    const next = !optimistic;
    setError(null);
    startTransition(async () => {
      setOptimistic(next);
      try {
        await onSave(next);
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not save. Please try again.");
      }
    });
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6" data-testid="booking-hindi-setting">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h3 className="font-bold text-sm text-slate-800">Hindi in the booking steps</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-md">
            On, a visitor in India sees &ldquo;हिन्दी में देखें&rdquo; at the top of the booking
            steps and can read them in Hindi. Visitors in any other country always see English.
            The consent and the Terms stay in English either way. It also puts a Hindi button on
            the patient{"'"}s screen in a guided check.
          </p>
        </div>
        {optimistic === null ? (
          <p className="text-xs text-amber-700 max-w-xs" data-testid="booking-hindi-unread">
            We couldn&apos;t read this setting, so patients see English only. Reload to try again.
          </p>
        ) : (
          <button
            type="button"
            onClick={handleToggle}
            disabled={isPending}
            aria-pressed={optimistic}
            data-testid="booking-hindi-toggle"
            className={`text-xs font-semibold px-4 py-2 rounded-lg transition disabled:opacity-60 ${
              optimistic
                ? "bg-teal-700 hover:bg-teal-800 text-white"
                : "bg-slate-200 hover:bg-slate-300 text-slate-800"
            }`}
          >
            {optimistic ? "On in India" : "Off"}
          </button>
        )}
      </div>
      {error && <p className="text-[11px] text-red-600 mt-2">{error}</p>}
    </div>
  );
}
