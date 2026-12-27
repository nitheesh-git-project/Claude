"use client";

import { lockPageScroll } from "@/lib/pageScrollLock";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatClinicDateTime } from "@/lib/formatDateTime";
import { PROGRAMME_BOOKED_LABEL } from "@/lib/sessionRowStatus";
import { useRouter } from "@/lib/useRouter";
import { AnimatePresence, motion } from "motion/react";
import {
  bookableHoursForDate,
  formatDateKeyLong,
  leadTimeMsFromHours,
} from "@/lib/bookingSlots";
import BookingCalendar from "@/components/booking/BookingCalendar";
import { useOpenSlots } from "@/lib/useOpenSlots";
import { formatHourRange } from "@/lib/therapistAvailability";
import { bookingCellClass, BOOKING_OPTION_GRID, BOOKING_OPTION_CELL } from "@/lib/bookingCellStyles";
import { forgetDraft } from "@/lib/textDrafts";

const EASE = [0.16, 1, 0.3, 1] as const;

type Slot = { dateKey: string; hour: number };
type SlotResult = { slotDateTime: string; success: boolean; error?: string };

function slotDateTimeOf(slot: Slot): string {
  return `${slot.dateKey}T${String(slot.hour).padStart(2, "0")}:00`;
}

/**
 * The home-visit twin of PackageBulkScheduler -- same calendar, same
 * client-side pre-cap, same server-authoritative rule enforcement via
 * /api/home-visit/book-visits. No address step here: a home-visit
 * programme is delivered to the address it was bought against, so every
 * visit in the batch reuses that saved address automatically.
 */
export default function HomeVisitBulkScheduler({
  purchaseId,
  pendingCount,
  bulkScheduleMax,
  leadTimeHours,
  onClose,
}: {
  purchaseId: string;
  pendingCount: number;
  bulkScheduleMax: number;
  // site_settings.home_visit_lead_time_hours -- every date/hour helper below
  // defaults to the ONLINE session's fixed lead time otherwise, which would
  // let a patient bulk-schedule a home visit with less notice than the
  // admin actually configured for this delivery mode.
  leadTimeHours: number;
  onClose: () => void;
}) {
  const router = useRouter();
  const [nowMs] = useState(() => Date.now());
  const leadTimeMs = useMemo(() => leadTimeMsFromHours(leadTimeHours), [leadTimeHours]);
  const [activeDateKey, setActiveDateKey] = useState<string | null>(null);
  // Only hours a physiotherapist can take, with the clinic's travel time
  // kept clear either side of their other visits -- the rule the visit is
  // assigned by. Nothing is preselected here, so nothing needs dropping.
  const { isOpen, checked: openHoursChecked, loading: openHoursLoading } = useOpenSlots(nowMs, null, {
    visitMode: "home_visit",
  });
  const [selected, setSelected] = useState<Slot[]>([]);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<SlotResult[] | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const lastFocused = useRef<HTMLElement | null>(null);

  const maxSelectable = Math.max(0, Math.min(pendingCount, bulkScheduleMax));

  // Held in a ref so `close` is stable and the open/close effect below runs
  // once per mount. Keyed on `onClose`, it re-ran whenever the parent
  // re-rendered with a fresh inline handler, and its cleanup moved focus
  // back to the opener -- out of a field mid-typing, so only one letter
  // landed at a time. Same pattern as `useDialogChrome`.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  const close = useCallback(() => onCloseRef.current(), []);

  useEffect(() => {
    lastFocused.current = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    const unlockPageScroll = lockPageScroll();
    return () => {
      document.removeEventListener("keydown", onKey);
      unlockPageScroll();
      lastFocused.current?.focus?.();
    };
  }, [close]);


  function toggleHour(dateKey: string, hour: number) {
    setSelected((prev) => {
      const exists = prev.some((s) => s.dateKey === dateKey && s.hour === hour);
      if (exists) return prev.filter((s) => !(s.dateKey === dateKey && s.hour === hour));
      if (prev.length >= maxSelectable) return prev;
      return [...prev, { dateKey, hour }].sort((a, b) => slotDateTimeOf(a).localeCompare(slotDateTimeOf(b)));
    });
  }

  const activeHours = useMemo(
    () => (activeDateKey ? bookableHoursForDate(activeDateKey, nowMs, leadTimeMs, isOpen) : []),
    [activeDateKey, nowMs, leadTimeMs, isOpen]
  );

  async function handleSubmit() {
    if (selected.length === 0) return;
    setSubmitting(true);
    setError(null);
    // try/catch around the fetch itself, not just the response -- a raw
    // network failure (not a non-2xx response) would otherwise throw
    // unhandled here, leaving submitting stuck true and the button
    // disabled forever with no way to retry.
    try {
      const res = await fetch("/api/home-visit/book-visits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          homeVisitPurchaseId: purchaseId,
          // A real instant plus the zone it was picked in, the way the
          // booking wizard sends it. The bare wall time this used to send was
          // read in the *server's* zone -- on a UTC host every pick landed at
          // :30 in India and was refused as "not on the hour".
          slots: selected.map((s) => ({
            slotDateTime: new Date(slotDateTimeOf(s)).toISOString(),
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          })),
          notes: notes || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Could not schedule these visits. Please try again.");
        return;
      }
      setResults(data.results ?? []);
      forgetDraft(`visit-schedule:${purchaseId}`);
      router.refresh();
    } catch {
      setError("Could not reach the server. Please check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const bookedCount = results?.filter((r) => r.success).length ?? 0;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"
        onClick={close}
      >
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="home-visit-bulk-scheduler-title"
          initial={{ opacity: 0, y: 40, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 24, scale: 0.98 }}
          transition={{ duration: 0.28, ease: EASE }}
          onClick={(e) => e.stopPropagation()}
          className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl"
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4 sm:px-8">
            <h3 id="home-visit-bulk-scheduler-title" className="font-display text-lg font-bold text-slate-900">
              Schedule visits
            </h3>
            <button
              ref={closeRef}
              onClick={close}
              aria-label="Close"
              className="flex h-11 w-11 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            >
              <i aria-hidden="true" className="fa-solid fa-xmark" />
            </button>
          </div>

          <div className="px-6 py-5 text-sm sm:px-8">
            {results ? (
              <div className="space-y-4">
                <p className="text-sm font-semibold text-slate-800">
                  {bookedCount} of {results.length} visit{results.length === 1 ? "" : "s"} scheduled.
                </p>
                {bookedCount > 0 && (
                  // Every programme visit goes through the clinic: it is
                  // booked and paid for, and an admin confirms who takes it
                  // (docs/rules/programmes.md).
                  <p className="text-xs text-slate-600">
                    {"The clinic confirms your therapist for each one - the joining details show on your Sessions once it's confirmed."}
                  </p>
                )}
                <ul className="space-y-1.5 text-xs">
                  {results.map((r) => (
                    <li
                      key={r.slotDateTime}
                      className={`flex items-center justify-between rounded-lg border px-3 py-2 ${
                        r.success ? "border-teal-100 bg-teal-50" : "border-red-100 bg-red-50"
                      }`}
                    >
                      <span>{formatClinicDateTime(r.slotDateTime)}</span>
                      <span className={r.success ? "text-teal-700 font-semibold" : "text-red-600"}>
                        {r.success ? PROGRAMME_BOOKED_LABEL : r.error ?? "Failed"}
                      </span>
                    </li>
                  ))}
                </ul>
                <button
                  onClick={close}
                  className="w-full rounded-xl bg-teal-700 py-3 text-sm font-bold text-white transition hover:bg-teal-800"
                >
                  Done
                </button>
              </div>
            ) : (
              <>
                <p className="mb-4 text-xs text-slate-500">
                  Pick up to {maxSelectable} visit{maxSelectable === 1 ? "" : "s"} to schedule now, all delivered
                  to the address on this package. You can always come back for the rest.
                </p>
                {error && (
                  <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                    {error}
                  </div>
                )}

                {/* The patient's own calendar, not a copy of it. This screen used
                    to carry its own month grid for one difference -- a dot on days
                    that already hold a chosen slot -- which is now a prop. */}
                <BookingCalendar
                  selectedDateKey={activeDateKey ?? ""}
                  onSelect={setActiveDateKey}
                  nowMs={nowMs}
                  leadTimeMs={leadTimeMs}
                  autoSelected={false}
                  markedDateKeys={selected.map((s) => s.dateKey)}
                  gridLabel="Choose dates"
                  isSlotOpen={isOpen}
                  loading={openHoursLoading}
                />

                {activeDateKey && !openHoursLoading && (
                  <div className="mt-4">
                    <p className="mb-2 text-xs font-semibold text-slate-700">
                      {formatDateKeyLong(activeDateKey)}
                      {openHoursChecked && <span className="font-normal text-slate-500"> · Available times</span>}
                    </p>
                    {activeHours.length === 0 ? (
                      <p className="text-xs text-slate-500">No bookable times on this date.</p>
                    ) : (
                      <div className={BOOKING_OPTION_GRID}>
                        {activeHours.map((hour) => {
                          const isSelected = selected.some((s) => s.dateKey === activeDateKey && s.hour === hour);
                          const atCap = !isSelected && selected.length >= maxSelectable;
                          return (
                            <button
                              key={hour}
                              type="button"
                              disabled={atCap}
                              onClick={() => toggleHour(activeDateKey, hour)}
                              className={`${bookingCellClass({ selected: isSelected, disabled: atCap })} ${BOOKING_OPTION_CELL}`}
                            >
                              {formatHourRange(hour)}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {selected.length > 0 && (
                  <div className="mt-5 space-y-1.5 border-t border-slate-100 pt-4">
                    <p className="text-xs font-semibold text-slate-700">
                      Selected ({selected.length}/{maxSelectable})
                    </p>
                    {selected.map((s) => (
                      <div
                        key={slotDateTimeOf(s)}
                        className="flex items-center justify-between rounded-lg border border-teal-100 bg-teal-50 pl-3 text-sm"
                      >
                        <span>{formatClinicDateTime(slotDateTimeOf(s))}</span>
                        <button
                          onClick={() => toggleHour(s.dateKey, s.hour)}
                          aria-label={`Remove ${formatClinicDateTime(slotDateTimeOf(s))}`}
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-teal-700 hover:bg-teal-100 hover:text-teal-900"
                        >
                          <i className="fa-solid fa-xmark" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <label className="mt-5 block">
                  <span className="mb-1.5 block text-xs font-semibold text-slate-900">
                    Notes for these visits <span className="font-normal text-slate-500">(optional)</span>
                  </span>
                  <textarea data-draft={`visit-schedule:${purchaseId}`}
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 p-3 text-xs"
                  />
                </label>

                <button
                  onClick={handleSubmit}
                  disabled={submitting || openHoursLoading || selected.length === 0}
                  className="mt-5 w-full rounded-xl bg-teal-700 py-3.5 text-sm font-bold text-white shadow-lg transition hover:bg-teal-800 disabled:opacity-60"
                >
                  {submitting
                    ? "Scheduling..."
                    : `Schedule ${selected.length || ""} Visit${selected.length === 1 ? "" : "s"}`}
                </button>
              </>
            )}
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
