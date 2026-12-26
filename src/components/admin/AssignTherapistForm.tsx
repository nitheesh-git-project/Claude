"use client";

import { useTherapistUnavailable } from "@/components/admin/TherapistUnavailableDialog";
import { useState } from "react";
import { useRouter } from "@/lib/useRouter";
import { useUnloadWarning } from "@/lib/useUnloadWarning";
import Spinner from "@/components/system/Spinner";
import TherapistOptions, { startingTherapist } from "@/components/admin/TherapistOptions";

export default function AssignTherapistForm({
  appointmentId,
  therapists,
  preferredTherapistId,
  programmeTherapistId,
  programmeTherapistFree = true,
  freeTherapistIds = null,
}: {
  appointmentId: string;
  therapists: { id: string; full_name: string; specialization?: string | null }[];
  preferredTherapistId?: string | null;
  /** A programme session's own therapist (programmeTherapistFor): selected
   *  first and labelled "Programme therapist", ahead of a patient's request.
   *  Not pre-selected when the roster says they can no longer take the time
   *  -- the drawer says so above, and choosing someone else is the job. */
  programmeTherapistId?: string | null;
  programmeTherapistFree?: boolean;
  /** Who the roster says can take this time; null when it was not worked out. */
  freeTherapistIds?: string[] | null;
}) {
  const preferredIsAvailable =
    !!preferredTherapistId && therapists.some((t) => t.id === preferredTherapistId);
  const programmeIsListed =
    !!programmeTherapistId && therapists.some((t) => t.id === programmeTherapistId);
  const [therapistId, setTherapistId] = useState(
    startingTherapist(
      therapists,
      [programmeTherapistFree ? programmeTherapistId : null, preferredTherapistId],
      freeTherapistIds
    )
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const { showIfUnavailable, dialog: unavailableDialog } = useTherapistUnavailable();
  useUnloadWarning(loading);

  async function handleAssign() {
    if (!therapistId) return;
    setLoading(true);
    setError(null);
    const res = await fetch("/api/admin/assign-appointment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appointmentId, therapistId }),
      // Lets the browser try to finish delivering this request even if the
      // tab is closing/navigating away mid-request, rather than the
      // connection just being torn down before the server ever sees it.
      keepalive: true,
    });
    setLoading(false);
    if (res.ok) {
      router.refresh();
    } else {
      const data = await res.json().catch(() => ({}));
      if (showIfUnavailable(data, therapistId)) return;
      setError(data.error ?? "Could not assign. Please try again.");
    }
  }

  if (therapists.length === 0) {
    return (
      <p className="text-[11px] text-slate-500">
        No approved, active therapist to assign - approve or unsuspend one under
        People → Therapists first.
      </p>
    );
  }

  return (
    <div className="flex items-center gap-2 flex-wrap">
      {programmeIsListed ? (
        <span className="w-full text-sm text-teal-800 font-semibold">
          {programmeTherapistFree ? "Programme therapist" : "Programme therapist isn't free - choose someone"}
        </span>
      ) : preferredTherapistId && (
        <span className="w-full text-sm text-teal-800 font-semibold">
          {preferredIsAvailable ? "Patient requested this therapist" : "Patient's requested therapist isn't available"}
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
          tagOf={(id) =>
            id === programmeTherapistId ? " (programme therapist)" : id === preferredTherapistId ? " (requested)" : ""
          }
        />
      </select>
      <button
        onClick={handleAssign}
        disabled={loading || !therapistId}
        className="min-h-11 rounded-lg bg-teal-700 px-4 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:opacity-60"
      >
        {loading ? (
          <span className="inline-flex items-center gap-1.5">
            <Spinner /> Assigning…
          </span>
        ) : (
          "Assign & Confirm"
        )}
      </button>
      {error && <span className="text-sm text-red-700">{error}</span>}
      {unavailableDialog}
    </div>
  );
}
