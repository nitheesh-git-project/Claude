import type { Metadata } from "next";
import { therapistNoNextUpLine } from "@/lib/therapistNextUp";
import TherapistDashboardShell from "@/components/therapist/TherapistDashboardShell";
import DashboardOverview from "@/components/dashboard/DashboardOverview";
import { loadTherapistDashboard } from "@/lib/therapistDashboardData";
import OnboardingNeededBanner from "@/components/therapist/OnboardingNeededBanner";
import { renderTherapistNextUp } from "@/components/therapist/TherapistSessionCards";
import TherapistToday from "@/components/therapist/TherapistToday";
import CashRemittancePrompt from "@/components/therapist/CashRemittancePrompt";
import { readTherapistCashHeld } from "@/lib/cashHeldLimitServer";

export const metadata: Metadata = {
  title: "Therapist Dashboard | MoveRestore",
};

// The landing screen. Availability, Assigned Sessions, Home Visits,
// Programme Patients, Calendar, Earnings and Payout Receipts are each
// their own route now, so the sidebar navigates rather than scroll-spying
// down one long page.
export default async function TherapistDashboardPage() {
  const d = await loadTherapistDashboard();
  const cashHeld = d.user?.id ? await readTherapistCashHeld(d.user.id).catch(() => null) : null;

  return (
    <TherapistDashboardShell
      data={d}
      title={`Welcome, ${d.profile?.full_name ?? "there"}`}
      subtitle={
        <>
          <p>{d.profile?.credentials}</p>
          {d.profile?.revenue_share_percent !== null &&
            d.profile?.revenue_share_percent !== undefined && (
              <p className="mt-1">
                Your Revenue Share:{" "}
                <strong className="text-slate-600">{d.profile.revenue_share_percent}%</strong>
              </p>
            )}
          <p className="mt-1">
            Your Rating:{" "}
            {d.ownRating.average === null ? (
              <strong className="text-slate-600">No ratings yet</strong>
            ) : (
              <strong className="text-slate-600">
                {d.ownRating.average.toFixed(1)} ({d.ownRating.count} rating
                {d.ownRating.count === 1 ? "" : "s"})
              </strong>
            )}
            {d.profile?.rating_visible === false && (
              <span className="text-slate-500"> - hidden from public pages</span>
            )}
          </p>
        </>
      }
    >
      <DashboardOverview
        // Above the greeting while a patient waits on onboarding: their own
        // Health Profile is locked until it is done.
        banner={
          d.onboardingBanner.length > 0 || cashHeld ? (
            <div className="space-y-3">
              {cashHeld && <CashRemittancePrompt heldPaise={cashHeld.heldPaise} limitPaise={cashHeld.limitPaise} />}
              {d.onboardingBanner.length > 0 && <OnboardingNeededBanner patients={d.onboardingBanner} />}
            </div>
          ) : undefined
        }
        greeting="Your practice today"
        // The session in progress, or the next one, as a card with what can
        // be done with it now (renderTherapistNextUp).
        headline={
          renderTherapistNextUp(d) ?? therapistNoNextUpLine(d.appointments, d.nowMs)
        }
        // Today's sessions in order, right under Next up: the shape of the
        // day without opening Sessions.
        lead={
          <TherapistToday
            rows={d.todayRows}
            names={new Map([...d.patientMap].map(([id, p]) => [id, p.full_name ?? "A patient"]))}
          />
        }
        cells={d.overviewCells}
        feed={d.therapistFeed}
        feedEmptyBody="Assignments, completed sessions and payouts show up here as they happen."
        // Every one of these is a real route. Availability stopped being an
        // anchor on this page when the dashboard sections became routes, and
        // a stale "#availability" href simply reloaded Overview.
        actions={[
          // The sessions come first; availability is weekly upkeep, not today's work.
          { label: "Your assigned sessions", hint: "Join, complete, or mark a no-show", icon: "fa-clipboard-list", href: "/therapist/dashboard/sessions", primary: true },
          { label: "Patient health profiles", hint: "Intake answers and pain maps", icon: "fa-notes-medical", href: "/therapist/dashboard/health-profile" },
          { label: "Earnings and payouts", hint: "What you've earned and what's owed", icon: "fa-chart-line", href: "/therapist/dashboard/earnings" },
          { label: "Set your availability", hint: "Weekly hours and day overrides", icon: "fa-calendar-days", href: "/therapist/dashboard/availability" },
        ]}
      />
    </TherapistDashboardShell>
  );
}
