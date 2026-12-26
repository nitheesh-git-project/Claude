import type { Metadata } from "next";
import PatientDashboardShell from "@/components/patient/PatientDashboardShell";
import { loadPatientDashboard } from "@/lib/patientDashboardData";
import PatientPackageWidget from "@/components/packages/PatientPackageWidget";
import HomeVisitPackageWidget from "@/components/patient/HomeVisitPackageWidget";
import EmptyTabCard from "@/components/patient/EmptyTabCard";
import { emptyTabAction } from "@/lib/emptyTabAction";
import { formatSlotTime } from "@/lib/formatSlotTime";
import { BOOKING_FROM_DASHBOARD } from "@/components/BookingBackToSessions";
import { byLeftToBook } from "@/lib/packageProgress";

export const metadata: Metadata = {
  title: "My programme",
};

export default async function Page() {
  const d = await loadPatientDashboard("packages");

  const online = byLeftToBook(d.ownedPackages ?? [], (p) => p.session_count - p.sessions_used);
  const visits = byLeftToBook(d.ownedHomeVisitPackages ?? [], (p) => p.visit_count - p.visits_used);
  const both = online.length > 0 && visits.length > 0;

  return (
    <PatientDashboardShell data={d} title="My programme" subtitle="The treatment your physiotherapist arranged, and the sessions you have left.">
      {/* Each programme's own card is the answer: what is left and the one
          button that books it. A summary above it said both a second time. */}
      <div id="your-packages" className="scroll-mt-24 space-y-8">
      {online.length > 0 && (
          <PatientPackageWidget
            heading={both ? "Video sessions" : undefined}
            bulkScheduleMax={d.adminSettings.packageBulkScheduleMax}
            expiryReminderDays={d.adminSettings.packageExpiryReminderDays}
            purchases={online.map((p) => ({
              id: p.id,
              purchaseCode: p.purchase_code,
              programmeTag: d.programmeTagByPurchase.get(p.id) ?? null,
              title: d.programmeDisplayByPurchase.get(p.id)?.title ?? "Your programme",
              cover: d.programmeDisplayByPurchase.get(p.id)?.cover ?? null,
              sessionCount: p.session_count,
              sessionsUsed: p.sessions_used,
              completedCount: d.completedCountByPurchase.get(p.id) ?? 0,
              scheduledCount: d.scheduledCountByPurchase.get(p.id) ?? 0,
              status: p.status,
              expiresAt: p.expires_at,
              therapistName: p.locked_therapist_id ? d.therapistMap.get(p.locked_therapist_id) ?? null : null,
              frequencyPerWeek: d.frequencyByPurchase.get(p.id) ?? null,
              minGapHours: d.ownedPackageInfoMap.get(p.package_id)?.min_gap_hours ?? null,
              maxPerWeek: d.ownedPackageInfoMap.get(p.package_id)?.max_sessions_per_week ?? null,
            }))}
          />
      )}
      {visits.length > 0 && (
        <div id="your-home-visit-packages">
          <HomeVisitPackageWidget
            heading={both ? "Home visits" : undefined}
            bulkScheduleMax={d.adminSettings.homeVisitBulkScheduleMax}
            expiryReminderDays={d.adminSettings.packageExpiryReminderDays}
            leadTimeHours={d.adminSettings.homeVisitLeadTimeHours}
            purchases={visits.map((p) => ({
              id: p.id,
              purchaseCode: p.purchase_code,
              programmeTag: d.programmeTagByPurchase.get(p.id) ?? null,
              title: d.programmeDisplayByPurchase.get(p.id)?.title ?? "Home visits",
              cover: d.programmeDisplayByPurchase.get(p.id)?.cover ?? null,
              visitCount: p.visit_count,
              visitsUsed: p.visits_used,
              completedCount: d.completedCountByHomeVisitPurchase.get(p.id) ?? 0,
              scheduledCount: d.scheduledCountByHomeVisitPurchase.get(p.id) ?? 0,
              status: p.status,
              expiresAt: p.expires_at,
              therapistName: p.locked_therapist_id ? d.therapistMap.get(p.locked_therapist_id) ?? null : null,
              paymentMode: p.payment_mode,
            }))}
          />
        </div>
      )}
      </div>

      {/* The tab is hidden from the nav until there is a programme, but the
          URL, the tutorial and an old bookmark still reach it -- and it used
          to answer with a title over a blank page. */}
      {online.length === 0 && visits.length === 0 && (
        <EmptyTabCard
          testId="programme-empty"
          icon="fa-box-open"
          title="No programme yet"
          body="When your physiotherapist recommends a course of sessions and you accept it, it shows here with the sessions you have left to book."
          action={emptyTabAction({
            waiting: d.suggestedTeaser,
            nextSessionWhen: d.nextSession?.slot_time ? formatSlotTime(d.nextSession.slot_time, d.nextSession.timezone) : null,
            bookHref: BOOKING_FROM_DASHBOARD,
          })}
        />
      )}
    </PatientDashboardShell>
  );
}
