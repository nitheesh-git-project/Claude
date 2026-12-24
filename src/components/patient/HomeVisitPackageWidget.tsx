"use client";

import { useState } from "react";
import { computeHomeVisitCounts } from "@/lib/homeVisitProgress";
import { patientExpiryNotice } from "@/lib/packageProgress";
import HomeVisitDetailModal from "@/components/HomeVisitDetailModal";
import HomeVisitBulkScheduler from "@/components/HomeVisitBulkScheduler";
import type { ProgrammeTag } from "@/lib/programmeId";
import OwnedProgrammeCard from "@/components/packages/OwnedProgrammeCard";
import type { ProgrammeCoverImage } from "@/lib/programmeDisplay";

export type PatientHomeVisitCard = {
  id: string;
  purchaseCode: string | null;
  /** The programme's ID with its progress (PED_PKG001-2/6) - the reference
   *  the patient quotes to the clinic. Falls back to purchaseCode. */
  programmeTag?: ProgrammeTag | null;
  title: string;
  /** The programme's photo (its condition's, for a recommended course) -
   *  src/lib/programmeDisplay.ts. */
  cover: ProgrammeCoverImage | null;
  visitCount: number;
  visitsUsed: number;
  completedCount: number;
  scheduledCount: number;
  status: string;
  expiresAt: string | null;
  therapistName: string | null;
  paymentMode: string;
};

// The home-visit twin of PatientPackageWidget -- a card per programme
// showing visits remaining and a calendar to schedule more. Scheduling and
// the full history live in the two overlays this opens
// (HomeVisitBulkScheduler, HomeVisitDetailModal), same split as the online
// version.
export default function HomeVisitPackageWidget({
  heading,
  purchases,
  bulkScheduleMax,
  expiryReminderDays,
  leadTimeHours,
}: {
  /** Only when the page shows more than one list. */
  heading?: string;
  purchases: PatientHomeVisitCard[];
  bulkScheduleMax: number;
  expiryReminderDays: number;
  leadTimeHours: number;
}) {
  const [now] = useState(() => Date.now());
  const [schedulingId, setSchedulingId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);

  const schedulingPurchase = purchases.find((p) => p.id === schedulingId) ?? null;
  const schedulingCounts = schedulingPurchase
    ? computeHomeVisitCounts({
        visitCount: schedulingPurchase.visitCount,
        visitsUsed: schedulingPurchase.visitsUsed,
        completedCount: schedulingPurchase.completedCount,
        scheduledCount: schedulingPurchase.scheduledCount,
      })
    : null;

  return (
    <div>
      {heading && <h2 className="mb-3 px-1 text-lg font-bold text-slate-900">{heading}</h2>}
      <div className={`grid gap-4 ${purchases.length > 1 ? "lg:grid-cols-2" : ""}`}>
        {purchases.map((p) => {
          const counts = computeHomeVisitCounts({
            visitCount: p.visitCount,
            visitsUsed: p.visitsUsed,
            completedCount: p.completedCount,
            scheduledCount: p.scheduledCount,
          });
          // Said only near the end, as a date -- see PatientPackageWidget.
          const expiryNotice =
            p.status === "active"
              ? patientExpiryNotice(p.expiresAt, counts.pending, now, expiryReminderDays, "visit")
              : null;

          return (
            <OwnedProgrammeCard
              key={p.id}
              title={p.title}
              cover={p.cover}
              programmeTag={p.programmeTag}
              purchaseCode={p.purchaseCode}
              status={p.status}
              counts={counts}
              noun="visit"
              therapistName={p.therapistName}
              expiryNotice={expiryNotice}
              payAtDoor={p.paymentMode === "cash_on_visit"}
              onBook={() => setSchedulingId(p.id)}
              onManage={() => setDetailId(p.id)}
            />
          );
        })}
      </div>

      {schedulingId && schedulingCounts && (
        <HomeVisitBulkScheduler
          purchaseId={schedulingId}
          pendingCount={schedulingCounts.pending}
          bulkScheduleMax={bulkScheduleMax}
          leadTimeHours={leadTimeHours}
          onClose={() => setSchedulingId(null)}
        />
      )}
      {detailId && <HomeVisitDetailModal purchaseId={detailId} onClose={() => setDetailId(null)} />}
    </div>
  );
}
