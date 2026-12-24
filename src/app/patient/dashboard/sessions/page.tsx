import type { Metadata } from "next";
import PatientDashboardShell from "@/components/patient/PatientDashboardShell";
import { emptyTabAction } from "@/lib/emptyTabAction";
import ProgressLink from "@/components/system/ProgressLink";
import SessionsView from "@/components/dashboard/SessionsView";
import { renderPatientSessionCard } from "@/components/patient/PatientSessionCard";
import { loadPatientDashboard } from "@/lib/patientDashboardData";
import { patientSessionStatus } from "@/lib/sessionRowStatus";
import { BOOKING_FROM_DASHBOARD } from "@/components/BookingBackToSessions";
import TabSummary from "@/components/dashboard/TabSummary";
import { sessionsSummary } from "@/lib/tabSummaries";

export const metadata: Metadata = {
  title: "Your Sessions",
};

// One screen for every session -- video and home visit together, as a
// filtered list or a month calendar. "When is my next session?" should be
// one place to look; see SessionsView and SessionFilterList for the full
// reasoning.
export default async function Page() {
  const d = await loadPatientDashboard("sessions");

  const sessions = d.appointments.map((a) => ({
    id: a.id,
    slotTime: a.slot_time,
    status: a.status,
    noShow: a.no_show,
    isHomeVisit: d.visitDetailById.get(a.id)?.visit_mode === "home_visit",
    // The desktop list's row: the same words the card leads with.
    title: a.concern ?? "General Consultation",
    detail: a.therapist_id ? d.therapistMap.get(a.therapist_id) ?? undefined : "Physiotherapist not yet assigned",
    // The card's own status word, so the row and the card agree.
    statusLabel: patientSessionStatus({
      status: a.status,
      no_show: a.no_show,
      therapist_id: a.therapist_id,
      package_purchase_id: a.package_purchase_id,
      pay_later_approval: a.pay_later_approval,
      payment_status: a.payment_status,
      payment_terms: a.payment_terms,
      home_visit_purchase_id: d.visitDetailById.get(a.id)?.home_visit_purchase_id ?? null,
    }),
  }));
  // The next one, by the list's own rule (sessionBucket), so the card marked
  // here is the one the list opens on.
  const summary = sessionsSummary(sessions, d.nowMs);
  // Sessions already paid for are booked from the programme, not bought again.
  const offer = emptyTabAction({ waiting: null, nextSessionWhen: null, leftToBook: d.leftToBook, bookHref: BOOKING_FROM_DASHBOARD });
  const cardsById = Object.fromEntries(
    d.appointments.map((a) => [
      a.id,
      renderPatientSessionCard(d, a, d.visitDetailById.get(a.id) ?? null, { lead: a.id === summary.next?.id }),
    ])
  );

  return (
    <PatientDashboardShell
      data={d}
      title="Your Sessions"
      subtitle="Video sessions and home visits, in one list."
    >
      {/* With a session ahead the list opens with it, marked "Your next
          session", and nothing above repeats it. With none, this says so and
          offers one -- and for somebody who has never booked it is the page. */}
      {!summary.next && (
        <TabSummary
          testId="sessions-summary"
          eyebrow="Your next session"
          title="Nothing coming up"
          detail={offer.line ?? "Book a session and it shows up here with your joining details."}
          action={{ label: offer.label, href: offer.href, icon: offer.icon }}
        />
      )}
      {sessions.length > 0 && (
        <SessionsView
          sessions={sessions}
          cardsById={cardsById}
          nowMs={d.nowMs}
          showMotivation
          openOnPast
          open
          actions={
            summary.next ? (
              <ProgressLink
                href={offer.href}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-teal-700 bg-white px-4 text-sm font-semibold text-teal-800 transition hover:bg-teal-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
              >
                <i aria-hidden className="fa-solid fa-plus text-sm" />
                Book another
              </ProgressLink>
            ) : null
          }
          emptyTitle="Nothing here yet"
          emptyBody="Book a session and it shows up here with your joining details."
        />
      )}
    </PatientDashboardShell>
  );
}
