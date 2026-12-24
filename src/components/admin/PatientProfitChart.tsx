import { formatRupees } from "@/lib/formatMoney";
import { formatClinicDateShort } from "@/lib/formatDateTime";
import type { PatientProfit } from "@/lib/patientProfit";

// Chart colors are picked separately from the app's teal-700 brand accent -
// teal-700 itself is too low-chroma to read reliably as a chart series, and
// a plain slate neutral sits too close to it for colorblind-safe separation
// (both checked with the dataviz skill's palette validator). teal-600 +
// indigo-600 pass every check: lightness band, chroma floor, CVD separation
// at the 6-8 floor and above, and contrast against a white card.
const PAYOUT_COLOR = "var(--chart-indigo)"; // indigo-600
const PROFIT_COLOR = "var(--chart-brand-soft)"; // teal-600

function formatInr(paise: number) {
  return `₹${formatRupees(paise)}`;
}

/** One patient's money, after refunds: what they paid, the therapists' share
 *  and what stayed with the clinic. The sums are patientProfit.ts's. */
export default function PatientProfitChart({ profit }: { profit: PatientProfit }) {
  const upcoming = profit.upcomingPaise > 0 && (
    <p className="text-[11px] text-slate-500 mt-3">
      {`${formatInr(profit.upcomingPaise)} more is paid for sessions still to come. It counts once they happen.`}
    </p>
  );
  const unsplit = profit.unsplitCount > 0 && (
    <p className="text-[11px] text-slate-500 mt-3">
      {profit.unsplitCount === 1 ? "1 session is" : `${profit.unsplitCount} sessions are`} left out: no
      share is set for the therapist or the hospital.
    </p>
  );
  if (profit.sessions.length === 0) {
    return (
      <div>
        <p className="text-xs text-slate-500 py-4 text-center">Nothing earned from this patient yet.</p>
        {upcoming}
        {unsplit}
      </div>
    );
  }
  const sessions = profit.sessions.map((l) => ({
    id: l.appointmentId,
    label: formatClinicDateShort(l.slotTime),
    paidPaise: l.netPaise,
    payoutPaise: l.therapistCutPaise + l.hospitalCutPaise,
    profitPaise: l.clinicSharePaise,
  }));

  const barWidth = 24;
  const gap = 28;
  const chartHeight = 140;
  const labelSpace = 22;
  const maxPaise = Math.max(...sessions.map((s) => s.paidPaise), 1);
  const svgWidth = sessions.length * (barWidth + gap) + gap;

  return (
    <div>
      <div className="grid grid-cols-3 gap-3 mb-5">
        <div className="bg-slate-50 rounded-xl p-3 text-center">
          <p className="text-[11px] text-slate-500">Paid, after refunds</p>
          <p className="text-base font-bold text-slate-900">{formatInr(profit.paidPaise)}</p>
        </div>
        <div className="bg-slate-50 rounded-xl p-3 text-center">
          <p className="text-[11px] text-slate-500">Therapist&apos;s share</p>
          <p className="text-base font-bold text-slate-900" style={{ color: PAYOUT_COLOR }}>
            {formatInr(profit.payoutPaise)}
          </p>
        </div>
        <div className="bg-teal-50 rounded-xl p-3 text-center">
          <p className="text-[11px] text-slate-500">You kept</p>
          <p className="text-base font-bold" style={{ color: PROFIT_COLOR }}>
            {formatInr(profit.keptPaise)}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-4 mb-2 text-[11px] text-slate-500">
        <span className="flex items-center gap-1.5">
          <span
            className="inline-block w-2.5 h-2.5 rounded-sm"
            style={{ backgroundColor: PAYOUT_COLOR }}
          />
          Therapist&apos;s share
        </span>
        <span className="flex items-center gap-1.5">
          <span
            className="inline-block w-2.5 h-2.5 rounded-sm"
            style={{ backgroundColor: PROFIT_COLOR }}
          />
          You kept
        </span>
      </div>

      <div className="overflow-x-auto">
        <svg
          width={svgWidth}
          height={chartHeight + labelSpace}
          role="img"
          aria-label="Paid amount per session, split into the therapist's share and what you kept"
        >
          <line
            x1={0}
            y1={chartHeight}
            x2={svgWidth}
            y2={chartHeight}
            stroke="var(--chart-grid)"
            strokeWidth={1}
          />
          {sessions.map((s, i) => {
            const x = gap + i * (barWidth + gap);
            const totalH = (s.paidPaise / maxPaise) * (chartHeight - 20);
            const payoutH = s.paidPaise > 0 ? (s.payoutPaise / s.paidPaise) * totalH : 0;
            const profitH = Math.max(totalH - payoutH - (payoutH > 0 ? 2 : 0), 0);
            const payoutY = chartHeight - payoutH;
            const profitY = payoutY - profitH - (payoutH > 0 && profitH > 0 ? 2 : 0);

            return (
              <g key={s.id}>
                {/* Single interpolated string, not multiple JSX children --
                    with multiple children, suppressHydrationWarning only
                    silences the console warning but React still discards
                    and re-renders the subtree client-side. Same pattern
                    already used by AdminMetricsTab's chart tooltips. */}
                <title suppressHydrationWarning>
                  {`${s.label}: paid ${formatInr(s.paidPaise)}, therapist ${formatInr(
                    s.payoutPaise
                  )}, kept ${formatInr(s.profitPaise)}`}
                </title>
                {payoutH > 0 && (
                  <rect
                    x={x}
                    y={payoutY}
                    width={barWidth}
                    height={payoutH}
                    fill={PAYOUT_COLOR}
                    rx={profitH > 0 ? 0 : 4}
                  />
                )}
                {profitH > 0 && (
                  <rect
                    x={x}
                    y={profitY}
                    width={barWidth}
                    height={profitH}
                    fill={PROFIT_COLOR}
                    rx={4}
                  />
                )}
                <text
                  x={x + barWidth / 2}
                  y={Math.min(payoutY, profitY) - 6}
                  textAnchor="middle"
                  fontSize={10}
                  fontWeight={700}
                  fill="var(--chart-ink)"
                >
                  {formatInr(s.paidPaise)}
                </text>
                <text
                  x={x + barWidth / 2}
                  y={chartHeight + 15}
                  textAnchor="middle"
                  fontSize={9.5}
                  fill="#94a3b8"
                >
                  {s.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {upcoming}
      {unsplit}
    </div>
  );
}
