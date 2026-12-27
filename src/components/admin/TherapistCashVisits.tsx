"use client";

import ListPager from "@/components/dashboard/ListPager";
import { usePagedList } from "@/lib/usePagedList";
import { useId, useState, useTransition } from "react";
import { useRouter } from "@/lib/useRouter";
import { formatSlotTime } from "@/lib/formatSlotTime";
import { useConfirm } from "@/lib/useConfirm";
import {
  computeTherapistCashSummary,
  oldestUnremittedAgeDays,
  type CashAppointment,
} from "@/lib/therapistCashLedger";
import type { HomeVisitRow } from "@/components/admin/HomeVisitVisitActions";
import { formatInr } from "@/lib/formatMoney";
import { useToast } from "@/lib/toast";

function MarkRemittedButton({ appointmentId, amountPaise }: { appointmentId: string; amountPaise: number }) {
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const { confirm, dialog } = useConfirm();
  const { show } = useToast();

  async function handleClick() {
    if (!(await confirm(`Has this therapist given you the ${formatInr(amountPaise)}? This can't be undone.`))) {
      return;
    }
    startTransition(async () => {
      const res = await fetch("/api/admin/mark-cash-remitted", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appointmentId }),
      }).catch(() => null);
      if (!res?.ok) {
        const data = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
        show(data?.error ?? "That didn't save. Please try again.", "error");
        return;
      }
      show("Marked as handed in.", "success");
      router.refresh();
    });
  }

  return (
    <>
      <button
        onClick={handleClick}
        disabled={isPending}
        className="min-h-11 rounded-xl border border-teal-700 bg-white px-3 text-sm font-semibold text-teal-800 transition hover:bg-teal-50 disabled:opacity-60"
      >
        {isPending ? "Saving..." : "They handed it in"}
      </button>
      {dialog}
    </>
  );
}

/**
 * Correcting what a therapist is recorded as having collected.
 *
 * The therapist's own route no longer accepts an amount -- the person
 * holding the cash does not get to decide how much of it the clinic knows
 * about -- so this is the only way the figure ever changes, and it is the
 * reason that closure did not simply break the honest exception: a patient
 * short of cash, or an adjustment agreed at the door.
 *
 * The reason is mandatory here as well as server-side, since this figure
 * nets straight off what the therapist owes and a correction with no
 * explanation is indistinguishable from a favour.
 */
function CorrectCashButton({
  appointmentId,
  amountPaise,
}: {
  appointmentId: string;
  amountPaise: number;
}) {
  const amountId = useId();
  const reasonId = useId();
  const [open, setOpen] = useState(false);
  const [rupees, setRupees] = useState(String(Math.round(amountPaise / 100)));
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  function submit() {
    setError(null);
    startTransition(async () => {
      const res = await fetch("/api/admin/correct-cash-amount", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appointmentId,
          amountPaise: Math.round(Number(rupees) * 100),
          reason,
        }),
      });
      if (res.ok) {
        setOpen(false);
        router.refresh();
        return;
      }
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not save. Please try again.");
    });
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="min-h-11 px-2 text-sm font-semibold text-slate-600 transition hover:text-slate-900"
      >
        Fix amount
      </button>
    );
  }

  return (
    <div className="w-full rounded-lg border border-slate-200 bg-white p-2.5">
      <label htmlFor={amountId} className="block text-[11px] font-semibold text-slate-700">
        Amount actually collected (₹)
      </label>
      <input
        id={amountId}
        type="number"
        min={0}
        value={rupees}
        onChange={(e) => setRupees(e.target.value)}
        className="mt-1 w-32 rounded-lg border border-slate-300 p-1.5 text-xs"
      />
      <label htmlFor={reasonId} className="mt-2 block text-[11px] font-semibold text-slate-700">
        Why is this being corrected?
      </label>
      <textarea data-draft={`admin-cash-correct:${appointmentId}`}
        id={reasonId}
        rows={2}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="e.g. patient paid ₹200 short, agreed at the door"
        className="mt-1 w-full rounded-lg border border-slate-300 p-1.5 text-xs"
      />
      {error && <p className="mt-1.5 text-[11px] font-semibold text-red-600">{error}</p>}
      <div className="mt-2 flex items-center gap-3">
        <button
          type="button"
          onClick={submit}
          disabled={isPending}
          className="rounded-lg bg-teal-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
        >
          {isPending ? "Saving…" : "Save correction"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="text-[11px] font-semibold text-slate-500 hover:text-slate-800"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

/**
 * The cash one therapist has collected and not handed over, visit by visit,
 * inside their row on Money -> Who to pay. Paying them takes it off what
 * you transfer; this is for when they hand it over instead.
 */
export default function TherapistCashVisits({ visits, nowMs }: { visits: HomeVisitRow[]; nowMs: number }) {
  const held = visits.filter((v) => v.cash_collected_at && !v.cash_remitted_at);
  const { rows, pager } = usePagedList(held, { defaultPageSize: 5 });
  if (visits.length === 0) return null;

  const asCash: CashAppointment[] = visits.map((v) => ({
    id: v.id,
    therapist_id: v.therapist_id,
    cash_collected_at: v.cash_collected_at,
    cash_collected_amount_paise: v.cash_collected_amount_paise,
    cash_remitted_at: v.cash_remitted_at,
  }));
  const summary = computeTherapistCashSummary(visits[0].therapist_id ?? "", asCash);
  const ageDays = oldestUnremittedAgeDays(asCash, nowMs);

  return (
    <section data-testid="cash-held">
      <h4 className="font-semibold text-slate-800">
        {held.length > 0 ? `Cash they hold: ${formatInr(summary.heldPaise)}` : "No cash with them now"}
      </h4>
      <p className="mt-0.5 text-sm text-slate-500">
        {held.length > 0 && "It comes off their next pay by itself. If they hand it to you instead, mark it here. "}
        {summary.remittedPaise > 0 && `${formatInr(summary.remittedPaise)} handed in so far.`}
        {ageDays !== null && ageDays >= 7 && (
          <span className="font-semibold text-red-600"> The oldest is {ageDays} days old.</span>
        )}
      </p>
      {held.length > 0 && (
        <>
          <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
            {rows.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                <span className="text-slate-600">
                  <span className="font-semibold text-slate-900">{formatInr(v.cash_collected_amount_paise ?? 0)}</span>
                  {" from "}
                  {v.patientName}
                  {v.slot_time && `, ${formatSlotTime(v.slot_time, v.timezone)}`}
                  {v.session_code && <span className="ml-1.5 font-mono text-xs">{v.session_code}</span>}
                </span>
                <span className="flex items-center gap-2">
                  <CorrectCashButton appointmentId={v.id} amountPaise={v.cash_collected_amount_paise ?? 0} />
                  <MarkRemittedButton appointmentId={v.id} amountPaise={v.cash_collected_amount_paise ?? 0} />
                </span>
              </li>
            ))}
          </ul>
          <ListPager pager={pager} noun="visit" />
        </>
      )}
    </section>
  );
}
