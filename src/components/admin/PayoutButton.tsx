"use client";

import { useState } from "react";
import { useRouter } from "@/lib/useRouter";
import { useToast } from "@/lib/toast";
import { useConfirm } from "@/lib/useConfirm";
import Spinner from "@/components/system/Spinner";
import { formatRupees } from "@/lib/formatMoney";

type PayoutMethod = "cash" | "online";
type View = "closed" | "choose" | "confirm";

const METHOD_LABEL: Record<PayoutMethod, string> = { cash: "cash", online: "an online transfer" };
const NOTE_PLACEHOLDER: Record<PayoutMethod, string> = {
  cash: "Optional note (e.g. handed over in person, 30 Jul)",
  online: "Optional note (e.g. UPI reference / UTR number, date sent)",
};

/**
 * Records that a therapist or a hospital has been paid. It sends no money: the
 * admin pays them outside the app first. Each route works the amount out again
 * itself; what is passed here is only what the button says.
 */
export default function PayoutButton({
  payee,
  payeeId,
  owedPaise,
  cashHeldPaise = 0,
}: {
  payee: "therapist" | "hospital";
  payeeId: string;
  owedPaise: number;
  // Cash the therapist is already holding from home-visit collections,
  // netted off what this button actually transfers -- the server computes
  // the authoritative figure itself either way, this is only for what the
  // button and confirm dialog say before that call happens.
  cashHeldPaise?: number;
}) {
  const netPayablePaise = Math.max(0, owedPaise - cashHeldPaise);
  const [view, setView] = useState<View>("closed");
  const [method, setMethod] = useState<PayoutMethod>("cash");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [settled, setSettled] = useState<{ amountPaise: number; count: number; method: PayoutMethod; warning?: string | null } | null>(
    null
  );
  const router = useRouter();
  const { confirm, dialog } = useConfirm();
  const { show } = useToast();

  function openConfirm(m: PayoutMethod) {
    setMethod(m);
    setView("confirm");
  }

  async function handleConfirm() {
    const confirmMessage =
      cashHeldPaise > 0
        ? `Mark ₹${formatRupees(netPayablePaise)} as paid via ${METHOD_LABEL[method]} to this ${payee}? (₹${formatRupees(owedPaise)} owed, minus ₹${formatRupees(cashHeldPaise)} they're already holding in cash.) This can't be undone.`
        : `Mark ₹${formatRupees(netPayablePaise)} as paid via ${METHOD_LABEL[method]} to this ${payee}? This can't be undone.`;
    if (!(await confirm(confirmMessage))) {
      return;
    }
    setLoading(true);
    setError(null);
    const res = await fetch(`/api/admin/settle-${payee}-payout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ [`${payee}Id`]: payeeId, method, note: note.trim() || undefined }),
    });
    const data = await res.json().catch(() => ({}));
    setLoading(false);
    if (!res.ok) {
      setError(data.error ?? "Could not record the payout. Please try again.");
      if (res.status === 409) {
        // Someone else (another tab, or another admin) already settled this
        // - refresh so the owed balance reflects that instead of still
        // inviting a second payout for the same sessions.
        router.refresh();
      }
      return;
    }
    // Show what the server actually settled, not the owedPaise this
    // component was rendered with - a payment could have landed in the
    // gap between page load and this click, so the two can differ.
    setSettled({
      amountPaise: data.settledAmountPaise,
      count: data.settledCount,
      method,
      // The route says so when the transfer went through and the activity
      // log did not record it. Money has left the clinic and cannot be
      // recalled, so this is not a failed payout -- but it is the one thing
      // the admin needs to write down elsewhere, and a console line is not
      // a place anybody looks.
      warning: typeof data.warning === "string" ? data.warning : null,
    });
    // On a pay list the row leaves the "To pay" filter with this button in it,
    // so what happened is also said above the page.
    show(`Recorded: ₹${formatRupees(data.settledAmountPaise)} paid by ${METHOD_LABEL[method]}.`);
    if (typeof data.warning === "string") show(data.warning, "error");
    setView("closed");
    setNote("");
    router.refresh();
  }

  // Gated on owedPaise too, not just the local "did we just settle"
  // flag - this component doesn't remount on router.refresh(), so if new
  // sessions become owed later in the same page view, owedPaise will
  // reflect that on the next server refetch and this stale success
  // banner needs to step aside for a fresh "Pay" button instead of
  // showing forever.
  if (settled && owedPaise <= 0) {
    return (
      <div className="bg-teal-50 border border-teal-200 rounded-lg p-3 text-xs text-teal-900">
        Paid ₹{formatRupees(settled.amountPaise)} via {METHOD_LABEL[settled.method]}{" "}
        across {settled.count} session{settled.count > 1 ? "s" : ""}.
        {settled.warning && (
          <p className="mt-2 rounded-md bg-amber-50 px-2 py-1.5 text-amber-900">
            {settled.warning}
          </p>
        )}
      </div>
    );
  }

  if (owedPaise <= 0) {
    return (
      <button
        disabled
        className="min-h-11 text-sm font-semibold px-4 rounded-xl bg-slate-100 text-slate-600 cursor-not-allowed"
      >
        Nothing to pay
      </button>
    );
  }

  if (view === "closed") {
    return (
      <button
        onClick={() => setView("choose")}
        className="min-h-11 text-sm font-semibold px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white transition"
      >
        {netPayablePaise > 0 ? `Pay ₹${formatRupees(netPayablePaise)}` : "Settle with the cash they hold"}
      </button>
    );
  }

  if (view === "choose") {
    return (
      <div className="flex items-center gap-2 flex-wrap">
        <button
          onClick={() => openConfirm("cash")}
          className="min-h-11 text-sm font-semibold px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white transition"
        >
          I paid cash
        </button>
        <button
          onClick={() => openConfirm("online")}
          className="min-h-11 text-sm font-semibold px-4 rounded-xl bg-slate-700 hover:bg-slate-800 text-white transition"
        >
          I sent it online
        </button>
        <button
          onClick={() => setView("closed")}
          className="min-h-11 text-sm font-semibold text-slate-600 px-2"
        >
          Cancel
        </button>
      </div>
    );
  }

  return (
    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs space-y-2">
      {error && <p className="text-red-600">{error}</p>}
      <p className="text-slate-600">
        This records that you paid{" "}
        <strong className="text-slate-900">₹{formatRupees(netPayablePaise)}</strong> by{" "}
        {METHOD_LABEL[method]}
        {cashHeldPaise > 0 && (
          <>
            {" "}
            (₹{formatRupees(owedPaise)} earned, less ₹
            {formatRupees(cashHeldPaise)} cash they already hold)
          </>
        )}
        . It does not send any money, so pay them first.
      </p>
      <textarea data-draft={`admin-payout-note:${payeeId}`}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder={NOTE_PLACEHOLDER[method]}
        rows={2}
        className="w-full p-2 rounded-lg border border-slate-300"
      />
      <div className="flex gap-2">
        <button
          onClick={() => setView("choose")}
          className="bg-slate-200 hover:bg-slate-300 text-slate-800 min-h-11 font-semibold px-4 rounded-xl transition"
        >
          Back
        </button>
        <button
          onClick={handleConfirm}
          disabled={loading}
          className="bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white min-h-11 font-semibold px-4 rounded-xl transition"
        >
          {loading ? (
          <span className="inline-flex items-center gap-1.5">
            <Spinner /> Recording…
          </span>
        ) : (
          "Yes, I have paid them"
        )}
        </button>
      </div>
      {dialog}
    </div>
  );
}
