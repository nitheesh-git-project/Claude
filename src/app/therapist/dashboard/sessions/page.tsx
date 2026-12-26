import TabSummary from "@/components/dashboard/TabSummary";
import { sessionsSummary } from "@/lib/tabSummaries";
import type { Metadata } from "next";
import TherapistDashboardShell from "@/components/therapist/TherapistDashboardShell";
import SessionsView from "@/components/dashboard/SessionsView";
import {
  renderTherapistSessionCard,
  renderTherapistHomeVisitCard,
} from "@/components/therapist/TherapistSessionCards";
import { loadTherapistDashboard } from "@/lib/therapistDashboardData";

export const metadata: Metadata = {
  title: "Sessions",
};

// One list of everything assigned to this therapist. Video consultations
// and home visits were two screens over the same rows, so "what am I doing
// tomorrow?" meant reading both and merging them by hand.
export default async function Page({ searchParams }: { searchParams: Promise<{ show?: string | string[]; session?: string | string[] }> }) {
  const [d, params] = await Promise.all([loadTherapistDashboard("sessions"), searchParams]);

  const sessions = d.appointments.map((a) => ({
    id: a.id,
    slotTime: a.slot_time,
    status: a.status,
    noShow: a.no_show,
    isHomeVisit: a.visit?.visit_mode === "home_visit",
    // The desktop list's row: the same words the card leads with.
    title: d.patientMap.get(a.patient_id)?.full_name ?? "Unknown patient",
    detail: a.concern ?? "General Consultation",
  }));
  // By the list's own rule, so the card marked "Next session" is the one the
  // list opens on.
  const next = sessionsSummary(sessions, d.nowMs).next;
  const cardsById = Object.fromEntries(
    d.appointments.map((a) => [
      a.id,
      (a.visit?.visit_mode === "home_visit" ? renderTherapistHomeVisitCard : renderTherapistSessionCard)(d, a, { lead: a.id === next?.id }),
    ])
  );

  return (
    <TherapistDashboardShell
      data={d}
      title="Sessions"
      subtitle="Video sessions and home visits, in one list."
    >
      {/* With a session ahead the list opens with it, marked "Next session",
          and nothing above repeats it. With none, this says so. */}
      {!next && (
        <TabSummary
          testId="therapist-sessions-summary"
          eyebrow="Next session"
          title="Nothing coming up"
          detail="Keep your weekly availability up to date - the clinic assigns bookings into the hours you have open."
          secondary={{ label: "My availability", href: "/therapist/dashboard/availability", icon: "fa-calendar-days" }}
        />
      )}
      {sessions.length > 0 && (
        <SessionsView
          sessions={sessions}
          cardsById={cardsById}
          nowMs={d.nowMs}
          open
          openOnPast
          writeUpIds={d.toWriteUpIds}
          startOnWriteUp={params.show === "notes"}
          onlyId={typeof params.session === "string" ? params.session : null}
          emptyTitle="Nothing here yet"
          emptyBody="The clinic assigns bookings into the hours you have open."
        />
      )}
    </TherapistDashboardShell>
  );
}
