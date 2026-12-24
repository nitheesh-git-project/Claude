import type { Metadata } from "next";
import { therapistNoNextUpLine } from "@/lib/therapistNextUp";
import TherapistDashboardShell from "@/components/therapist/TherapistDashboardShell";
import DashboardOverview from "@/components/dashboard/DashboardOverview";
import { loadTherapistDashboard } from "@/lib/therapistDashboardData";
import OnboardingNeededBanner from "@/components/therapist/OnboardingNeededBanner";
import { renderTherapistNextUp } from "@/components/therapist/TherapistSessionCards";
import TherapistToday from "@/components/therapist/TherapistToday";
import RateSessionReminder from "@/components/dashboard/RateSessionReminder";
import { sessionToRate } from "@/lib/rateReminder";
import { formatSessionWhen } from "@/lib/sessionWhenLabel";

export const metadata: Metadata = {
  title: "Therapist Dashboard",
};

// The landing screen. Availability, Assigned Sessions, Home Visits,
// Programme Patients, Calendar, Earnings and Payout Receipts are each
// their own route now, so the sidebar navigates rather than scroll-spying
// down one long page.
export default async function TherapistDashboardPage() {
  const d = await loadTherapistDashboard();

  // A completed session this therapist has not rated keeps a card on Home
  // until they do (rateReminder.ts) -- the most recent first, one at a time.
  const toRate = sessionToRate(d.appointments.map((a) => ({ ...a, rating: a.therapist_rating })));
  const ratePatient = toRate?.session.patient_id ? d.patientMap.get(toRate.session.patient_id)?.full_name ?? null : null;
  const rateReminder = toRate
    ? {
        appointmentId: toRate.session.id,
        when: formatSessionWhen(toRate.session.slot_time!, toRate.session.duration_minutes ?? 60, `with ${ratePatient ?? "a patient"}`),
        counterpartName: ratePatient,
        more: toRate.more,
      }
    : null;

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
        greeting="Your practice today"
        // The session in progress, or the next one, as a card with what can
        // be done with it now (renderTherapistNextUp).
        headline={
          renderTherapistNextUp(d) ?? therapistNoNextUpLine(d.appointments, d.nowMs)
        }
        // Today's sessions in order, right under Next up: the shape of the
        // day without opening Sessions. Then the upkeep: patients whose Health
        // Profile is locked until somebody fills it in, and the session still
        // to rate. Both used to come first, which on a phone put the next
        // session a screen and a half down.
        lead={
          <div className="space-y-5">
            <TherapistToday
              rows={d.todayRows}
              names={new Map([...d.patientMap].map(([id, p]) => [id, p.full_name ?? "A patient"]))}
            />
            {d.onboardingBanner.length > 0 && <OnboardingNeededBanner patients={d.onboardingBanner} />}
            <RateSessionReminder
              role="therapist"
              reminder={rateReminder}
              viewerName={d.profile?.full_name ?? null}
              sessionsHref="/therapist/dashboard/sessions"
            />
          </div>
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
