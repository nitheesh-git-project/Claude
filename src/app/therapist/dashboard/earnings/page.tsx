import TabSummary, { JumpChips } from "@/components/dashboard/TabSummary";
import { formatInr } from "@/lib/formatMoney";
import type { Metadata } from "next";
import TherapistPayoutReceiptsSection from "@/components/TherapistPayoutReceiptsSection";
import TherapistDashboardShell from "@/components/therapist/TherapistDashboardShell";
import { loadTherapistDashboard } from "@/lib/therapistDashboardData";
import RequestPayoutButton from "@/components/RequestPayoutButton";
import TherapistEarningsTab from "@/components/TherapistEarningsTab";
import SurfaceCard, { EmptyState } from "@/components/dashboard/SurfaceCard";

export const metadata: Metadata = {
  title: "Earnings",
};

export default async function Page() {
  const d = await loadTherapistDashboard("earnings");

  return (
    <TherapistDashboardShell data={d} title="Earnings" subtitle="What you have earned, what is owed, and every payout the clinic has settled.">
      {d.earningsLoadFailed ? (
        // Money is shown whole or not at all. A failed home-visit read
        // priced visits at the online share, a failed payout read said "Not
        // yet requested" and an empty history -- figures a therapist would
        // reasonably act on, built from reads that never happened. The
        // banner above names what could not be read.
        <div id="earnings" className="mt-8">
          <SurfaceCard title="Earnings" info="card:earnings" icon="fa-chart-line">
            <EmptyState
              icon="fa-triangle-exclamation"
              title="We couldn't load all of your earnings"
              body="Nothing is shown rather than a figure that may be wrong. What you're owed and your payout history are unchanged. Refresh the page to try again."
            />
          </SurfaceCard>
        </div>
      ) : (
      <>
      {/* What is owed, said once on this page, with the way to ask for it --
          the same figure, to the paisa, as Home's "Owed to you". Inside the
          loaded branch only: money is shown whole or not at all. */}
      <TabSummary
        testId="earnings-summary"
        eyebrow="Owed to you"
        tone="hero"
        title={formatInr(d.pendingOwedPaise)}
        detail={
          d.requestStatus === "none"
            ? d.pendingOwedPaise > 0
              ? "From sessions you have completed and not been paid for yet."
              : "Nothing owed right now. Each session you complete adds up here."
            : d.requestStatus === "reviewing"
              ? "The clinic is reviewing your payout request."
              : "Your payout request has been sent to the clinic."
        }
        control={<RequestPayoutButton owedPaise={d.pendingOwedPaise} requestStatus={d.requestStatus} />}
        facts={[
          ...(d.profile?.revenue_share_percent !== null && d.profile?.revenue_share_percent !== undefined
            ? [{ label: "Your share", value: `${d.profile.revenue_share_percent}%`, tone: "teal" as const }]
            : []),
          {
            label: "Rating",
            value: d.ownRating.average === null ? "None yet" : d.ownRating.average.toFixed(1),
            note:
              d.ownRating.average === null
                ? undefined
                : `${d.ownRating.count} ${d.ownRating.count === 1 ? "rating" : "ratings"}${d.profile?.rating_visible === false ? " · hidden from public pages" : ""}`,
            tone: "amber" as const,
          },
          ...(d.payoutReceipts.length > 0 ? [{ label: "Payouts settled", value: String(d.payoutReceipts.length), tone: "green" as const }] : []),
          // Settling pays what is owed less this, so the two are said together.
          ...(d.cashHeldPaise > 0 ? [{ label: "Cash you're holding", value: formatInr(d.cashHeldPaise), note: "Comes off your payout", tone: "amber" as const }] : []),
        ]}
      />
      <JumpChips
        className=""
        items={[
          { id: "earnings", label: "Earnings" },
          ...(d.payoutReceipts.length > 0 ? [{ id: "receipts", label: "Payouts" }] : []),
        ]}
      />
      <div id="earnings">
        <TherapistEarningsTab
          rows={d.earningRows}
          latestCompletedRequest={
            d.latestCompletedRequest
              ? {
                  id: d.latestCompletedRequest.id,
                  requestedAmountPaise: d.latestCompletedRequest.requested_amount_paise,
                  requestedAt: d.latestCompletedRequest.requested_at,
                  completedAt: d.latestCompletedRequest.completed_at ?? null,
                }
              : null
          }
        />
      </div>
      {d.payoutReceipts.length > 0 && (
        <div id="receipts">
          <TherapistPayoutReceiptsSection receipts={d.payoutReceipts} sessionCodeByAppointmentId={d.sessionCodeByAppointmentId} />
        </div>
      )}
      </>
      )}
    </TherapistDashboardShell>
  );
}
