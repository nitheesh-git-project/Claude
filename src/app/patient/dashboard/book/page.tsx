import type { Metadata } from "next";
import PatientDashboardShell from "@/components/patient/PatientDashboardShell";
import { loadPatientDashboard } from "@/lib/patientDashboardData";
import PaidSessionsNotice from "@/components/booking/PaidSessionsNotice";
import PatientBookingHub from "@/components/patient/PatientBookingHub";

export const metadata: Metadata = {
  title: "Book a Session",
};

export default async function Page() {
  const d = await loadPatientDashboard("book");

  return (
    <PatientDashboardShell
      data={d}
      title="Book a Session"
      // Named rather than fixed: with home visits switched off the hub shows
      // consultations alone, and a subtitle promising visits at home is the
      // clinic advertising something it has stopped offering -- on the one
      // screen a patient comes to in order to book it.
      subtitle={
        d.adminSettings.homeVisitEnabled
          ? "Video consultations and home visits, in one place."
          : "Everything you can book, in one place."
      }
    >
      {/* No title of its own: the page header right above already says
          "Book a Session" and what is in it. Saying it twice was the first
          thing a patient read on the one screen they came to act on. */}
      <div id="book">
        <PaidSessionsNotice paid={d.paidSessions} className="mb-5" />
        <PatientBookingHub
          categories={d.bookableCategories ?? []}
          homeVisitConditions={d.hubHomeVisitConditions}
        />
      </div>
    </PatientDashboardShell>
  );
}
