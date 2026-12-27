"use client";

// The two things an admin does to a single home visit -- fix the address it
// is being delivered to, and put a therapist on it. They used to live inside
// a Home Visit-only queue screen; the queue itself is gone (a home visit is
// a delivery mode, not a parallel booking system -- see
// docs/rules/home-visit.md), so its
// rows are now part of the one All Sessions list and these two forms are
// rendered from the shared session drawer instead.

import { useTherapistUnavailable } from "@/components/admin/TherapistUnavailableDialog";
import { useState, useTransition } from "react";
import { useRouter } from "@/lib/useRouter";
import { formatClinicDateTime } from "@/lib/formatDateTime";
import TherapistOptions, { startingTherapist } from "@/components/admin/TherapistOptions";
import {
  HOME_VISIT_TIME_REQUEST_REPLY_MIN,
  HOME_VISIT_TIME_REQUEST_TEXT_MAX,
  type HomeVisitTimeRequest,
} from "@/lib/homeVisitTimeRequest";


export type HomeVisitRow = {
  id: string;
  session_code: string | null;
  slot_time: string | null;
  timezone: string | null;
  concern: string | null;
  status: string;
  duration_minutes: number | null;
  patient_id: string;
  therapist_id: string | null;
  payment_status: string;
  amount_paid_paise: number | null;
  travel_fee_paise: number | null;
  no_show: boolean;
  visit_address_line1: string | null;
  visit_address_line2: string | null;
  visit_landmark: string | null;
  visit_city: string | null;
  visit_state: string | null;
  visit_pincode: string | null;
  visit_latitude: number | null;
  visit_longitude: number | null;
  visit_contact_phone: string | null;
  visit_access_notes: string | null;
  cash_collected_at: string | null;
  // Read by HomeVisitCashLedger, not by this component -- carried on the
  // same row rather than a second fetch, since AdminHomeVisitsTab already
  // has this exact query loaded for the queue above.
  cash_collected_amount_paise: number | null;
  cash_remitted_at: string | null;
  payment_method: string | null;
  home_visit_purchase_id: string | null;
  refund_status: string | null;
  refund_amount_paise: number | null;
  /** Bought as one visit, so cancelling it in time refunds the payment. */
  refunds_on_cancel?: boolean;
  patientName: string;
  patientCode: string | null;
  therapistName: string | null;
  /** The patient's "Ask for a new time" (homeVisitTimeRequest.ts), read on
   *  its own and merged on by the dashboard page. */
  time_request?: HomeVisitTimeRequest | null;
};

/**
 * What the patient asked for, and the clinic's second answer to it. The
 * first answer is moving the visit with the session's own reschedule form
 * above -- a trigger clears the request on any change of time, so nothing
 * here needs to be pressed after a move. Replying closes it without a move,
 * with a reason the patient reads on their card.
 */
export function HomeVisitTimeRequestCard({
  visit,
  canManage,
}: {
  visit: HomeVisitRow;
  canManage: boolean;
}) {
  const request = visit.time_request;
  const [replying, setReplying] = useState(false);
  const [reply, setReply] = useState("");
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  if (!request || request.kind !== "pending") return null;

  function handleReply() {
    setError(null);
    startTransition(async () => {
      const res = await fetch("/api/admin/home-visit-time-request/reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appointmentId: visit.id, reply }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Could not send the reply. Please try again.");
        if (res.status === 409) router.refresh();
        return;
      }
      setReplying(false);
      router.refresh();
    });
  }

  return (
    <div data-testid="admin-time-request" className="space-y-1.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[12px] text-amber-900">
      <p className="font-bold">The patient asked for a new time</p>
      <p className="text-amber-800">Asked {formatClinicDateTime(request.requestedAt)}. Times that suit them:</p>
      <ul className="list-disc pl-5">
        {request.slots.map((s) => (
          <li key={s}>{formatClinicDateTime(s)}</li>
        ))}
      </ul>
      {request.note && <p>Their note: {request.note}</p>}
      <p className="text-amber-800">
        Move the visit to one of these with the session&apos;s time controls - the request closes itself. If none can work, reply instead.
      </p>
      {canManage && !replying && (
        <button
          type="button"
          onClick={() => setReplying(true)}
          className="text-[11px] font-semibold text-amber-900 hover:underline"
        >
          Reply without moving
        </button>
      )}
      {canManage && replying && (
        <div className="space-y-1.5">
          <label className="block">
            <span className="text-[11px] font-semibold">Reply to the patient (they read this)</span>
            <textarea data-draft={`admin-visit-reply:${visit.id}`}
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              rows={2}
              maxLength={HOME_VISIT_TIME_REQUEST_TEXT_MAX}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs text-slate-800"
              placeholder="e.g. None of those work for our therapists that week. Could you call us to find a time?"
            />
          </label>
          {error && <p className="text-[11px] text-red-600">{error}</p>}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleReply}
              disabled={isPending || reply.trim().length < HOME_VISIT_TIME_REQUEST_REPLY_MIN}
              className="rounded-lg bg-teal-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              Send reply
            </button>
            <button type="button" onClick={() => setReplying(false)} className="text-[11px] text-slate-600 hover:underline">
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function inputCls() {
  return "w-full p-2 rounded-lg border border-slate-300 text-xs";
}

export function HomeVisitAddressEditor({
  visit,
  onDone,
}: {
  visit: HomeVisitRow;
  onDone: () => void;
}) {
  const [line1, setLine1] = useState(visit.visit_address_line1 ?? "");
  const [line2, setLine2] = useState(visit.visit_address_line2 ?? "");
  const [landmark, setLandmark] = useState(visit.visit_landmark ?? "");
  const [city, setCity] = useState(visit.visit_city ?? "");
  const [state, setState] = useState(visit.visit_state ?? "");
  const [pincode, setPincode] = useState(visit.visit_pincode ?? "");
  const [contactPhone, setContactPhone] = useState(visit.visit_contact_phone ?? "");
  const [accessNotes, setAccessNotes] = useState(visit.visit_access_notes ?? "");
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const router = useRouter();

  function handleSave() {
    setError(null);
    setWarning(null);
    startTransition(async () => {
      const res = await fetch("/api/admin/update-home-visit-address", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appointmentId: visit.id,
          line1,
          line2: line2 || null,
          landmark: landmark || null,
          city: city || null,
          state: state || null,
          pincode,
          contactPhone: contactPhone || null,
          accessNotes: accessNotes || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Could not save. Please try again.");
        return;
      }
      // Saved either way -- an admin correcting an address is making a
      // deliberate call, so an out-of-area pincode is a warning, not a
      // rejection. Say so rather than letting it pass silently.
      if (data.serviceable === false) {
        setWarning("Saved, but that pincode isn't a service area - no travel fee applies.");
        router.refresh();
        return;
      }
      router.refresh();
      onDone();
    });
  }

  return (
    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <input value={line1} onChange={(e) => setLine1(e.target.value)} className={inputCls()} placeholder="Flat / house and street" />
      <input value={line2} onChange={(e) => setLine2(e.target.value)} className={inputCls()} placeholder="Area / locality" />
      <input value={landmark} onChange={(e) => setLandmark(e.target.value)} className={inputCls()} placeholder="Landmark" />
      <div className="grid grid-cols-3 gap-2">
        <input value={city} onChange={(e) => setCity(e.target.value)} className={inputCls()} placeholder="City" />
        <input value={state} onChange={(e) => setState(e.target.value)} className={inputCls()} placeholder="State" />
        <input value={pincode} onChange={(e) => setPincode(e.target.value)} className={inputCls()} placeholder="Pincode" />
      </div>
      <input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} className={inputCls()} placeholder="Phone to call on arrival" />
      <textarea data-draft={`admin-visit-access:${visit.id}`} value={accessNotes} onChange={(e) => setAccessNotes(e.target.value)} rows={2} className={inputCls()} placeholder="Access notes" />
      <p className="text-[10px] text-slate-500">
        Editing here changes this visit only - the patient&apos;s saved address is untouched.
        Any map pin is cleared, since it belonged to the old address.
      </p>
      {error && <p className="text-[11px] text-red-600">{error}</p>}
      {warning && <p className="text-[11px] text-amber-700">{warning}</p>}
      <div className="flex items-center gap-3">
        <button
          onClick={handleSave}
          disabled={isPending}
          className="rounded-lg bg-teal-600 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-teal-700 disabled:opacity-60"
        >
          Save address
        </button>
        <button onClick={onDone} className="text-[11px] text-slate-500 hover:underline">
          Cancel
        </button>
      </div>
    </div>
  );
}

export function HomeVisitAssignForm({
  visit,
  therapists,
  programmeTherapistId,
  programmeTherapistFree = true,
  freeTherapistIds = null,
}: {
  visit: HomeVisitRow;
  therapists: { id: string; full_name: string }[];
  /** A visit programme's own therapist (programmeTherapistFor): selected
   *  and marked "Programme therapist" while the roster says they are free. */
  programmeTherapistId?: string | null;
  programmeTherapistFree?: boolean;
  freeTherapistIds?: string[] | null;
}) {
  const programmeIsListed =
    !!programmeTherapistId && therapists.some((t) => t.id === programmeTherapistId);
  const [therapistId, setTherapistId] = useState(
    visit.therapist_id ??
      startingTherapist(therapists, [programmeTherapistFree ? programmeTherapistId : null], freeTherapistIds)
  );
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const { showIfUnavailable, dialog: unavailableDialog } = useTherapistUnavailable();

  function handleAssign() {
    if (!therapistId) return;
    setError(null);
    startTransition(async () => {
      const res = await fetch("/api/admin/assign-appointment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appointmentId: visit.id, therapistId }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        router.refresh();
      } else if (!showIfUnavailable(data, therapistId)) {
        setError(data.error ?? "Could not assign. Please try again.");
      }
    });
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {programmeIsListed && !visit.therapist_id && (
          <span className="w-full text-sm font-semibold text-teal-800">
            {programmeTherapistFree ? "Programme therapist" : "Programme therapist isn't free - choose someone"}
          </span>
        )}
        <select
          aria-label="Therapist to assign"
          value={therapistId}
          onChange={(e) => setTherapistId(e.target.value)}
          className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm sm:w-auto sm:min-w-56"
        >
          <TherapistOptions
            therapists={therapists}
            freeIds={freeTherapistIds}
            tagOf={(id) => (id === programmeTherapistId ? " (programme therapist)" : "")}
          />
        </select>
        <button
          onClick={handleAssign}
          disabled={isPending || !therapistId}
          className="min-h-11 rounded-lg bg-teal-700 px-4 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:opacity-60"
        >
          {visit.therapist_id ? "Reassign" : "Assign & Confirm"}
        </button>
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}
      {unavailableDialog}
    </div>
  );
}
