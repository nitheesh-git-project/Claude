"use client";

import { useCallback, useEffect, useState } from "react";
import NoShowPanel from "@/components/admin/NoShowPanel";
import { formatClinicDateTime } from "@/lib/formatDateTime";

// The queue of no-shows a patient has disputed and nobody has answered. Each
// opens inline on the same panel the session drawer uses, so there is one
// place that knows how to excuse or keep a no-show. Renders nothing when the
// queue is empty -- a section that is usually "none" would only be noise.

type Dispute = {
  id: string;
  sessionCode: string | null;
  slotTime: string | null;
  patientName: string;
  therapistName: string | null;
  patientReason: string | null;
  disputedAt: string;
};

export default function AdminNoShowDisputes() {
  const [disputes, setDisputes] = useState<Dispute[]>([]);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/no-show-disputes");
      if (!res.ok) return;
      const data = await res.json();
      setDisputes(Array.isArray(data.disputes) ? data.disputes : []);
    } catch {
      // A queue that cannot load is just not shown; the sessions list below is unaffected.
    }
  }, []);

  useEffect(() => {
    // Reading from the server on mount: the sanctioned shape for a fetch.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (disputes.length === 0) return null;

  return (
    <section
      aria-labelledby="no-show-disputes-heading"
      className="mb-4 rounded-2xl border border-amber-200 bg-amber-50/60 p-4"
      data-testid="no-show-disputes"
    >
      <h3 id="no-show-disputes-heading" className="text-sm font-bold text-amber-900">
        Disputed no-shows ({disputes.length})
      </h3>
      <p className="mt-0.5 text-[11px] text-amber-800">
        A patient says they were marked absent in error. Nothing changes until you decide.
      </p>
      <ul className="mt-3 space-y-3">
        {disputes.map((d) => (
          <li key={d.id} className="rounded-xl bg-white p-3 text-xs shadow-sm">
            <p className="font-semibold text-slate-800">
              {d.patientName}
              {d.sessionCode ? ` - ${d.sessionCode}` : ""}
              {d.slotTime ? ` - ${formatClinicDateTime(d.slotTime)}` : ""}
            </p>
            {d.therapistName && <p className="text-[11px] text-slate-500">Therapist: {d.therapistName}</p>}
            <NoShowPanel appointmentId={d.id} onChanged={load} />
          </li>
        ))}
      </ul>
    </section>
  );
}
