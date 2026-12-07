"use client";

import { useState } from "react";
import { useRouter } from "@/lib/useRouter";
import { useToast } from "@/lib/toast";
import { useUnloadWarning } from "@/lib/useUnloadWarning";
import BookingCalendar from "@/components/booking/BookingCalendar";
import SelectableChipGroup from "@/components/booking/SelectableChipGroup";
import Spinner from "@/components/system/Spinner";
import {
  bookableHoursForDate,
  earliestBookableDateKey,
  leadTimeMsFromHours,
  slotStartMs,
} from "@/lib/bookingSlots";
import { formatHourRange } from "@/lib/therapistAvailability";
import { useOpenSlots } from "@/lib/useOpenSlots";
import { DEFAULT_BOOKING_HORIZON_DAYS } from "@/lib/bookingHorizon";
import { debugNow, debugNowHeaders } from "@/lib/debugNow";
import { formatClinicDateTime } from "@/lib/formatDateTime";
import {
  HOME_VISIT_TIME_REQUEST_MAX,
  HOME_VISIT_TIME_REQUEST_TEXT_MAX,
  type HomeVisitTimeRequest,
} from "@/lib/homeVisitTimeRequest";
import { forgetDraft } from "@/lib/textDrafts";

/**
 * "Ask for a new time" on a patient's upcoming home visit
 * (homeVisitTimeRequest.ts). A home visit is moved by the clinic, so this
 * never moves anything: it sends up to three times that suit the patient,
 * and the card then says the clinic has it, with a way to withdraw. The
 * clinic either moves the visit (the request clears itself) or replies,
 * and the reply shows here with a way to ask again.
 */
export default function HomeVisitTimeRequestPanel({
  appointmentId,
  categoryId,
  leadTimeHours,
  horizonDays = DEFAULT_BOOKING_HORIZON_DAYS,
  request,
  canAsk,
}: {
  appointmentId: string;
  categoryId: string | null;
  leadTimeHours: number;
  /** booking_horizon_days: days after this are greyed out (bookingHorizon.ts). */
  horizonDays?: number;
  request: HomeVisitTimeRequest | null;
  /** homeVisitTimeRequestBlock returned null for this visit. */
  canAsk: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [dateKey, setDateKey] = useState("");
  const [hour, setHour] = useState<number | "">("");
  const [picked, setPicked] = useState<number[]>([]);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const { show } = useToast();
  const { isOpen, checked, loading } = useOpenSlots(open ? nowMs : null, categoryId, {
    excludeAppointmentId: appointmentId,
    visitMode: "home_visit",
    horizonDays,
  });
  useUnloadWarning(saving);
  const leadTimeMs = leadTimeMsFromHours(leadTimeHours);
  const hours = nowMs !== null && dateKey ? bookableHoursForDate(dateKey, nowMs, leadTimeMs, isOpen) : [];

  function openPicker() {
    const now = debugNow();
    setNowMs(now);
    setDateKey(earliestBookableDateKey(now, leadTimeMs) ?? "");
    setHour("");
    setPicked([]);
    setNote("");
    setError(null);
    setOpen(true);
  }

  function addTime() {
    if (!dateKey || hour === "") return;
    const ms = slotStartMs(dateKey, hour);
    if (picked.includes(ms) || picked.length >= HOME_VISIT_TIME_REQUEST_MAX) return;
    setPicked([...picked, ms].sort((x, y) => x - y));
    setHour("");
  }

  async function send(body: Record<string, unknown>, done: string) {
    setSaving(true);
    setError(null);
    const res = await fetch("/api/appointments/home-visit-time-request", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...debugNowHeaders() },
      body: JSON.stringify({ appointmentId, ...body }),
    });
    const data = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) {
      setError(data.error ?? "Something went wrong. Please try again.");
      if (res.status === 409) router.refresh();
      return;
    }
    forgetDraft(`visit-time-request:${appointmentId}`);
    show(done);
    setOpen(false);
    router.refresh();
  }

  if (request?.kind === "pending") {
    return (
      <div data-testid="home-visit-time-request-pending" className="basis-full space-y-1 rounded-xl border border-teal-200 bg-teal-50 p-3 text-sm text-teal-900">
        <p className="font-semibold">You&apos;ve asked the clinic for a new time</p>
        <ul className="list-disc pl-5">
          {request.slots.map((s) => (
            <li key={s}>{formatClinicDateTime(s)}</li>
          ))}
        </ul>
        {request.note && <p className="text-teal-800">Your note: {request.note}</p>}
        <p className="text-teal-800">
          Your visit stays at its current time until the clinic moves it or replies here.
        </p>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <button
          type="button"
          onClick={() => send({ action: "withdraw" }, "Request withdrawn. Your visit keeps its time.")}
          disabled={saving}
          className="min-h-11 px-1 text-sm font-semibold text-slate-700 hover:underline disabled:opacity-60"
        >
          Withdraw request
        </button>
      </div>
    );
  }

  if (!canAsk) return null;

  if (!open) {
    return (
      <div className="basis-full space-y-2">
        {request?.kind === "replied" && (
          <div data-testid="home-visit-time-request-reply" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <p className="font-semibold">The clinic replied about a new time</p>
            <p>{request.reply}</p>
          </div>
        )}
        <button
          type="button"
          onClick={openPicker}
          data-testid="home-visit-ask-new-time"
          className="min-h-11 px-1 text-sm font-semibold text-teal-700 hover:underline"
        >
          {request?.kind === "replied" ? "Ask for another time" : "Ask for a new time"}
        </button>
      </div>
    );
  }

  return (
    <div className="w-full space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-3">
      <p className="text-sm font-semibold text-slate-900">Which times suit you?</p>
      <p className="text-sm text-slate-600">
        Pick up to {HOME_VISIT_TIME_REQUEST_MAX}. The clinic plans the therapist&apos;s travel, so it
        moves the visit for you and lets you know. Until then your visit keeps its current time.
      </p>
      {nowMs !== null && (
        <BookingCalendar
          compact
          selectedDateKey={dateKey}
          onSelect={(next) => {
            setDateKey(next);
            setHour("");
          }}
          nowMs={nowMs}
          leadTimeMs={leadTimeMs}
          isSlotOpen={isOpen}
          autoSelected={false}
          loading={loading}
        />
      )}
      {dateKey && !loading && (
        <SelectableChipGroup
          idPrefix={`time-request-hour-${appointmentId}`}
          label={checked ? "Available times" : "Time"}
          options={hours.map((h) => ({ value: String(h), label: formatHourRange(h) }))}
          value={hour === "" ? "" : String(hour)}
          onChange={(next) => setHour(Number(next))}
          emptyMessage="No times left on this date - please pick another day."
        />
      )}
      <button
        type="button"
        onClick={addTime}
        disabled={hour === "" || picked.length >= HOME_VISIT_TIME_REQUEST_MAX}
        className="min-h-11 rounded-xl border border-teal-700 px-4 text-sm font-semibold text-teal-700 hover:bg-teal-50 disabled:opacity-50"
      >
        {picked.length >= HOME_VISIT_TIME_REQUEST_MAX ? `${HOME_VISIT_TIME_REQUEST_MAX} times picked` : "Add this time"}
      </button>
      {picked.length > 0 && (
        <ul className="space-y-1 text-sm text-slate-800" aria-label="Times you picked">
          {picked.map((ms) => (
            <li key={ms} className="flex items-center justify-between gap-3 rounded-lg bg-white px-3 py-1.5">
              <span>{formatClinicDateTime(ms)}</span>
              <button
                type="button"
                onClick={() => setPicked(picked.filter((p) => p !== ms))}
                className="min-h-11 px-1 text-sm font-semibold text-slate-600 hover:underline"
                aria-label={`Remove ${formatClinicDateTime(ms)}`}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <label className="block text-sm text-slate-700">
        Anything the clinic should know? (optional)
        <textarea data-draft={`visit-time-request:${appointmentId}`}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={HOME_VISIT_TIME_REQUEST_TEXT_MAX}
          rows={2}
          className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-base"
        />
      </label>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() =>
            send(
              {
                action: "request",
                slots: picked.map((ms) => new Date(ms).toISOString()),
                note,
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
              },
              "Request sent. The clinic will move your visit or reply here."
            )
          }
          disabled={saving || picked.length === 0}
          className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
        >
          {saving ? (
            <span className="inline-flex items-center gap-1.5">
              <Spinner /> Sending…
            </span>
          ) : (
            "Send to the clinic"
          )}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          disabled={saving}
          className="text-sm font-semibold text-slate-600 hover:underline"
        >
          Keep the current time
        </button>
      </div>
      {picked.length === 0 && <p className="text-xs text-slate-600">Add at least one time to send the request.</p>}
    </div>
  );
}
