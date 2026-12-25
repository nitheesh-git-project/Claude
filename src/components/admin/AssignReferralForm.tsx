"use client";

import { CLINIC_TIMEZONE, type SlotOpenCheck } from "@/lib/bookingSlots";
import { useTherapistUnavailable } from "@/components/admin/TherapistUnavailableDialog";
import { useEffect, useState } from "react";
import { useRouter } from "@/lib/useRouter";
import AdminSlotPicker, { earliestSlot, slotToMs } from "@/components/admin/AdminSlotPicker";
import { useOpenSlots } from "@/lib/useOpenSlots";
import { BOOKING_LEAD_TIME_HOURS, leadTimeMsFromHours } from "@/lib/bookingSlots";
import { specialtyLabel } from "@/lib/therapistSpecialties";

export default function AssignReferralForm({
  referralId,
  therapists,
  leadTimeHours = BOOKING_LEAD_TIME_HOURS,
}: {
  referralId: string;
  therapists: { id: string; full_name: string; specialization?: string | null }[];
  /** The clinic's own booking lead time. This form defaulted to the constant
   *  while `/api/appointments/create` read the setting, so a clinic that
   *  widened its window promised a referred patient a slot its own booking
   *  rules refuse. The constant is the fallback, never the answer. */
  leadTimeHours?: number;
}) {
  const leadTimeMs = leadTimeMsFromHours(leadTimeHours);
  const [therapistId, setTherapistId] = useState(therapists[0]?.id ?? "");
  // One instant for the whole form, read once **after mount**: the picker
  // offers dates against it and the check below validates against the same
  // value, so the two cannot disagree about where the lead-time boundary
  // falls.
  //
  // After mount rather than in a `useState` initialiser, which is what this
  // replaces. `earliestSlot` works in local wall-clock time, so the server
  // resolved it in UTC and the browser resolved it again in the viewer's
  // zone -- and the two disagreed. React reported it as
  // "the server rendered text didn't match the client" on the *whole admin
  // dashboard* (the referral card renders inside it) and regenerated that
  // entire tree on the client, which is a re-render of every screen the
  // dashboard mounts at once. Observed live: the server rendered
  // "Sunday, September 13, 2026 - 8 PM - 9 PM" where the client wanted
  // "Monday, September 14, 2026 - 6 AM - 7 AM".
  //
  // `AdminNewBookingTab` already does it this way and says so; this is the
  // same fix applied to the two pickers that never got it.
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [slot, setSlot] = useState<{ dateKey: string; hour: number | null }>({
    dateKey: "",
    hour: null,
  });
  useEffect(() => {
    const now = Date.now();
    // set-state-in-effect is the sanctioned shape for reading a clock the
    // server must not read -- see AdminNewBookingTab for the long version.
    /* eslint-disable react-hooks/set-state-in-effect */
    setNowMs(now);
    setSlot(earliestSlot(now, leadTimeMs));
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [leadTimeMs]);
  // Whether the time on screen is the admin's own choice or the form's.
  const [slotPicked, setSlotPicked] = useState(false);
  const [loading, setLoading] = useState(false);
  // The chosen therapist's free hours (openHours.ts): the assign route
  // refuses a therapist who is not working or already booked, so the picker
  // offers only the hours it would accept.
  const {
    isOpen: isSlotOpen,
    checked: openHoursChecked,
    loading: openHoursLoading,
  } = useOpenSlots(nowMs, null, {
    therapistId: therapistId || null,
    // AdminSlotPicker draws the clinic's hours.
    gridTimeZone: CLINIC_TIMEZONE,
  });
  // Once the hours are in, a time this therapist cannot take is not left on
  // screen to be refused on submit (it used to open on 10 PM, when nobody
  // works): the form's own suggestion moves to their first free hour, and an
  // hour the admin picked is cleared for them to pick again.
  const [appliedOpenHours, setAppliedOpenHours] = useState<SlotOpenCheck>(null);
  if (isSlotOpen !== appliedOpenHours) {
    // Wrapped: a bare function passed to a state setter runs as an updater.
    setAppliedOpenHours(() => isSlotOpen);
    const chosenMs = slotToMs(slot.dateKey, slot.hour);
    if (isSlotOpen && nowMs !== null) {
      if (!slotPicked) setSlot(earliestSlot(nowMs, leadTimeMs, CLINIC_TIMEZONE, isSlotOpen));
      else if (chosenMs !== null && !isSlotOpen(chosenMs)) setSlot({ dateKey: slot.dateKey, hour: null });
    }
  }
  const [error, setError] = useState<string | null>(null);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const router = useRouter();
  const { showIfUnavailable, dialog: unavailableDialog } = useTherapistUnavailable();

  async function handleAssign(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const slotMs = slotToMs(slot.dateKey, slot.hour);
    // `nowMs` is null until the clock is read after mount, and the picker is
    // not on screen before then -- so a submit that gets here without it has
    // nothing chosen anyway.
    if (!therapistId || slotMs === null || nowMs === null) {
      setError("Pick a date and time for the session.");
      return;
    }
    // The picker cannot offer a slot inside the lead time, so this only fires
    // when a card has been left open long enough for the boundary to move
    // past the chosen slot -- which is exactly when a silent submit would
    // hand the patient a time the platform would refuse.
    if (slotMs < nowMs + leadTimeMs) {
      setError("That time is no longer far enough ahead. Pick a later slot.");
      return;
    }
    setLoading(true);
    setError(null);
    const res = await fetch("/api/admin/assign-referral", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        referralId,
        therapistId,
        slotDateTime: new Date(slotMs).toISOString(),
      }),
    });
    const data = await res.json();
    setLoading(false);
    if (!res.ok) {
      if (showIfUnavailable(data, therapistId)) return;
      setError(data.error ?? "Could not assign. Please try again.");
      return;
    }
    setInviteLink(`${window.location.origin}/patient/register?ref=${data.inviteToken}`);
  }

  if (inviteLink) {
    return (
      <div className="bg-teal-50 border border-teal-200 rounded-xl p-3 text-sm space-y-2">
        <p className="font-bold text-teal-900">
          Assigned. Send this link to the patient so they can sign up:
        </p>
        <p className="break-all font-mono bg-white border border-teal-200 rounded-lg p-2">
          {inviteLink}
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => navigator.clipboard.writeText(inviteLink)}
            className="bg-teal-700 hover:bg-teal-800 text-white font-semibold px-3 py-1.5 rounded-lg transition"
          >
            Copy link
          </button>
          <button
            type="button"
            onClick={() => router.refresh()}
            className="bg-slate-200 hover:bg-slate-300 text-slate-800 font-semibold px-3 py-1.5 rounded-lg transition"
          >
            Done
          </button>
        </div>
      </div>
    );
  }

  if (therapists.length === 0) {
    return (
      <p className="text-slate-500">
        No approved therapists yet. Approve one on Home → Approvals first.
      </p>
    );
  }

  return (
    <form onSubmit={handleAssign} className="w-full space-y-3">
      <label className="block">
        <span className="mb-1 block font-semibold text-slate-700">Therapist</span>
        <select
          aria-label="Therapist to assign"
          value={therapistId}
          onChange={(e) => setTherapistId(e.target.value)}
          className="min-h-11 w-full max-w-md truncate rounded-lg border border-slate-300 bg-white px-3 text-sm"
        >
          {therapists.map((t) => (
            <option key={t.id} value={t.id}>
              {specialtyLabel(t.specialization)
                ? `${t.full_name} - ${specialtyLabel(t.specialization)}`
                : t.full_name}
            </option>
          ))}
        </select>
      </label>
      {/* Inline rather than a dialog: the slot is being chosen for the
          referral this form sits inside, and a pop-up would cover the
          medical issue and the patient's number it is chosen against. */}
      {/* Held back until the clock is read in the browser: the server has no
          honest value for `nowMs`, so it renders the resting shape of the
          control rather than a date it would have to guess at. */}
      {nowMs === null ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-500">
          Loading the calendar…
        </div>
      ) : (
        <AdminSlotPicker
          dateKey={slot.dateKey}
          hour={slot.hour}
          onChange={(next) => {
            setSlotPicked(true);
            setSlot(next);
          }}
          nowMs={nowMs}
          leadTimeMs={leadTimeMs}
          disabled={loading}
          isSlotOpen={isSlotOpen}
          openHoursLoading={openHoursLoading}
          openHoursChecked={openHoursChecked}
        />
      )}
      {error && <p className="text-sm text-red-700">{error}</p>}
      <button
        type="submit"
        disabled={loading}
        className="min-h-11 rounded-xl bg-teal-700 px-4 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:opacity-60"
      >
        {loading ? "Assigning..." : "Assign and get their link"}
      </button>
      {unavailableDialog}
    </form>
  );
}
