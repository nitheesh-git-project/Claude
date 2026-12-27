"use client";

import { useState, type ReactNode } from "react";
import { formatInr } from "@/lib/formatMoney";
import type { MoneyMonth } from "@/lib/moneyMonth";
import type { PeriodChange } from "@/lib/adminMetrics";
import { COST_COLOR, HOSPITAL_CUT_COLOR, PROFIT_COLOR, THERAPIST_CUT_COLOR } from "@/components/admin/TrendCharts";

export type SplitKey = "therapists" | "partners" | "fees" | "costs" | "kept" | "unsplit";

type Part = { key: SplitKey; label: string; paise: number; color: string; why: string };

/**
 * Where every rupee went, as one sentence and one bar: money came in, each
 * person was paid their part, and this is what was kept. Tap a part for what
 * it means and the sessions behind it. The whole answer to "how did we do",
 * so nothing else on the page prints these figures again.
 */
export default function MoneySplitBar({
  month,
  periodLabel,
  change,
  detail,
}: {
  month: MoneyMonth;
  /** Said mid-sentence at the start: "This month", "1 Dec to 9 Dec 2026". */
  periodLabel: string;
  change: PeriodChange | null;
  /** What to offer under a part's explanation: a link, a list, a button. */
  detail: (key: SplitKey) => ReactNode;
}) {
  const [open, setOpen] = useState<SplitKey | null>(null);
  const cameIn = month.cameInPaise;
  const nothing = cameIn <= 0;
  const all: Part[] = [
    { key: "therapists", label: "Therapists", paise: month.therapistPaise, color: THERAPIST_CUT_COLOR, why: "What your therapists earned for the sessions they gave, travel included." },
    { key: "partners", label: "Hospitals", paise: month.partnerPaise, color: HOSPITAL_CUT_COLOR, why: "Commission to the partner hospitals that sent you these patients." },
    { key: "fees", label: "Payment fees", paise: month.feesPaise, color: "var(--chart-slate, #64748b)", why: "What Razorpay keeps for taking the money online. It keeps it on a refund too." },
    { key: "costs", label: "Your costs", paise: month.costsPaise, color: COST_COLOR, why: "Rent, salaries, ads and everything else you recorded for these dates." },
    { key: "kept", label: "You kept", paise: Math.max(0, month.keptPaise), color: PROFIT_COLOR, why: "What is left for the clinic once everyone else is paid." },
    { key: "unsplit", label: "Not shared out yet", paise: month.unsplitPaise, color: "#94a3b8", why: "Paid sessions we can't share out yet, because something about them isn't set. Held back from what you kept until it is." },
  ];
  const list = all.filter((p) => p.paise > 0);
  // Out of what everybody was paid, so a loss still draws a whole bar.
  const whole = Math.max(cameIn, list.reduce((sum, p) => sum + p.paise, 0), 1);
  const shown = list.find((p) => p.key === open);

  return (
    <section className="rounded-2xl border border-slate-200 border-l-4 border-l-teal-600 bg-white p-5 shadow-sm sm:p-6" data-testid="money-split" aria-labelledby="money-split-title">
      <h2 id="money-split-title" className="font-display text-xl font-bold leading-snug text-slate-900 sm:text-2xl">
        {nothing && list.length === 0 ? (
          <>{periodLabel}: nothing came in yet.</>
        ) : (
          <>
            {periodLabel}: {nothing ? "nothing" : <span data-testid="money-came-in">{formatInr(cameIn)}</span>} came in.{" "}
            {month.keptPaise >= 0 ? (
              <>
                You kept <span className="text-emerald-700" data-testid="money-kept">{formatInr(month.keptPaise)}</span>.
              </>
            ) : (
              <>
                You spent <span className="text-red-600" data-testid="money-kept">{formatInr(-month.keptPaise)}</span> more than you made.
              </>
            )}
          </>
        )}
      </h2>
      <p className="mt-1.5 text-sm text-slate-600">
        {month.lines.length === 0
          ? "Money counts on the day of the session it paid for."
          : `From ${month.lines.length} session${month.lines.length === 1 ? "" : "s"}${
              month.refundedPaise > 0 ? `, after ${formatInr(month.refundedPaise)} of refunds` : ""
            }.`}
        {change && (
          <span
            className={`ml-1.5 font-semibold ${
              change.direction === "up" ? "text-emerald-700" : change.direction === "down" ? "text-red-600" : "text-slate-600"
            }`}
          >
            {change.label}.
          </span>
        )}
      </p>

      {list.length > 0 && (
        <>
          <div aria-hidden className="mt-5 flex h-4 w-full gap-[3px] overflow-hidden rounded-full">
            {list.map((p) => (
              <span key={p.key} className="min-w-[6px]" style={{ flexGrow: (p.paise * 100) / whole, background: p.color }} />
            ))}
          </div>
          <ul className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
            {list.map((p) => (
              <li key={p.key}>
                <button
                  type="button"
                  onClick={() => setOpen(open === p.key ? null : p.key)}
                  aria-expanded={open === p.key}
                  className={`flex h-full min-h-11 w-full flex-col items-start gap-0.5 rounded-xl border px-3 py-2.5 text-left transition ${
                    open === p.key ? "border-teal-600 bg-teal-50/60" : "border-slate-200 bg-white hover:border-slate-300"
                  }`}
                >
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-600">
                    <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: p.color }} />
                    {p.label}
                  </span>
                  <span className="font-display text-lg font-bold tabular-nums text-slate-900">{formatInr(p.paise)}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-3 text-sm text-slate-600" aria-live="polite">
            {shown ? (
              <div className="rounded-xl bg-slate-50 px-4 py-3">
                <p>
                  <strong className="text-slate-800">{shown.label}.</strong> {shown.why}
                </p>
                {detail(shown.key)}
              </div>
            ) : (
              <p className="text-slate-500">Tap any part to see what it is.</p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
