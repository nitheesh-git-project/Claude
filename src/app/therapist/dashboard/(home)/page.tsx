import type { Metadata } from "next";
import { pickNextUp, therapistNoNextUpLine } from "@/lib/therapistNextUp";
import TherapistDashboardShell from "@/components/therapist/TherapistDashboardShell";
import DashboardOverview from "@/components/dashboard/DashboardOverview";
import { loadTherapistDashboard } from "@/lib/therapistDashboardData";
import OnboardingNeededBanner from "@/components/therapist/OnboardingNeededBanner";
import { renderTherapistNextUp } from "@/components/therapist/TherapistSessionCards";
import TherapistJobs from "@/components/therapist/TherapistJobs";
import TherapistToday from "@/components/therapist/TherapistToday";
import RateSessionReminder from "@/components/dashboard/RateSessionReminder";
import { sessionToRate } from "@/lib/rateReminder";
import { formatClinicWeekdayDate } from "@/lib/formatDateTime";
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

  const nextUp = renderTherapistNextUp(d);
  const nextUpId = pickNextUp(d.appointments, d.nowMs)?.appointment.id ?? null;

  return (
    <TherapistDashboardShell
      data={d}
      title={`Welcome, ${d.profile?.full_name ?? "there"}`}
      subtitle={formatClinicWeekdayDate(d.nowMs)}
    >
      <DashboardOverview
        // The session in progress, or the next one, as a card with what can
        // be done with it now (renderTherapistNextUp).
        greeting={nextUp ? undefined : "Next up"}
        headline={nextUp ?? therapistNoNextUpLine(d.appointments, d.nowMs)}
        // Then the work only they can finish, the shape of today, and the
        // upkeep: patients to onboard in their first session, and a session
        // still to rate. Each is drawn only while it has something in it.
        lead={
          // Two columns from a laptop up, so nobody scrolls past wide cards
          // with a line in each; on a phone the same order, one under another.
          <div className="space-y-5">
            <div className={`space-y-5 ${d.onboardingBanner.length > 0 ? "xl:grid xl:grid-cols-2 xl:items-start xl:gap-5 xl:space-y-0" : ""}`}>
              <div className="space-y-5">
                <TherapistJobs jobs={d.therapistJobs} />
                <TherapistToday
                  rows={d.todayRows}
                  nextUpId={nextUpId}
                  names={new Map([...d.patientMap].map(([id, p]) => [id, p.full_name ?? "A patient"]))}
                />
              </div>
              <OnboardingNeededBanner patients={d.onboardingBanner} nowMs={d.nowMs} />
            </div>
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
        feedSubtitle="Newest first."
        feedPageSize={4}
        hideEmptyFeed
        // No Quick actions: all four were the menu's own entries, and the
        // share and rating that sat under the title are on Earnings.
      />
    </TherapistDashboardShell>
  );
}
