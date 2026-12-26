"use client";

import { useState } from "react";
import { computePackageCounts, patientExpiryNotice } from "@/lib/packageProgress";
import PackageDetailModal from "@/components/packages/PackageDetailModal";
import PackageBulkScheduler from "@/components/packages/PackageBulkScheduler";
import type { ProgrammeTag } from "@/lib/programmeId";
import OwnedProgrammeCard from "@/components/packages/OwnedProgrammeCard";
import type { ProgrammeCoverImage } from "@/lib/programmeDisplay";

export type PatientPackageCard = {
  id: string;
  purchaseCode: string | null;
  /** The programme's ID with its progress (PED_PKG001-2/6) - the reference
   *  the patient quotes to the clinic. Falls back to purchaseCode. */
  programmeTag?: ProgrammeTag | null;
  title: string;
  /** The programme's photo (its condition's, for a recommended course) -
   *  src/lib/programmeDisplay.ts. */
  cover: ProgrammeCoverImage | null;
  sessionCount: number;
  sessionsUsed: number;
  completedCount: number;
  scheduledCount: number;
  status: string;
  expiresAt: string | null;
  therapistName: string | null;
  /** What the clinician recommended, and the programme's own scheduling
   *  rules. The scheduler proposes a run of dates from these rather than
   *  opening on an empty calendar. */
  frequencyPerWeek: number | null;
  minGapHours: number | null;
  maxPerWeek: number | null;
};

// The widget the user asked for: a card per package showing how many
// sessions are left and a calendar to schedule more, replacing the old
// one-session-at-a-time BookWithPackageForm. Scheduling and the full
// completed/upcoming/pending history live in the two overlays this opens
// (PackageBulkScheduler, PackageDetailModal) rather than inline here, so
// the card itself stays scannable across several owned packages at once.
export default function PatientPackageWidget({
  heading,
  purchases,
  bulkScheduleMax,
  expiryReminderDays,
}: {
  /** Only when the page shows more than one list. */
  heading?: string;
  purchases: PatientPackageCard[];
  bulkScheduleMax: number;
  // Admin-configured (Settings -> Programmes) -- the programme's expiry is
  // said only inside this many days of it, and only while something is left
  // to book (patientExpiryNotice). Before that the card shows no clock at
  // all: the owner's call, since "N days left" from the day of payment reads
  // as a race the patient never agreed to.
  expiryReminderDays: number;
}) {
  const [now] = useState(() => Date.now());
  const [schedulingId, setSchedulingId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);

  const schedulingPurchase = purchases.find((p) => p.id === schedulingId) ?? null;
  const schedulingCounts = schedulingPurchase
    ? computePackageCounts({
        sessionCount: schedulingPurchase.sessionCount,
        sessionsUsed: schedulingPurchase.sessionsUsed,
        completedCount: schedulingPurchase.completedCount,
        scheduledCount: schedulingPurchase.scheduledCount,
      })
    : null;

  return (
    <div>
      {heading && <h2 className="mb-3 px-1 text-lg font-bold text-slate-900">{heading}</h2>}
      <div className={`grid gap-4 ${purchases.length > 1 ? "lg:grid-cols-2" : ""}`}>
        {purchases.map((p) => {
          const counts = computePackageCounts({
            sessionCount: p.sessionCount,
            sessionsUsed: p.sessionsUsed,
            completedCount: p.completedCount,
            scheduledCount: p.scheduledCount,
          });
          const expiryNotice =
            p.status === "active"
              ? patientExpiryNotice(p.expiresAt, counts.pending, now, expiryReminderDays)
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
              noun="session"
              therapistName={p.therapistName}
              expiryNotice={expiryNotice}
              onBook={() => setSchedulingId(p.id)}
              onManage={() => setDetailId(p.id)}
            />
          );
        })}
      </div>

      {schedulingId && schedulingCounts && (
        <PackageBulkScheduler
          purchaseId={schedulingId}
          pendingCount={schedulingCounts.pending}
          bulkScheduleMax={bulkScheduleMax}
          frequencyPerWeek={schedulingPurchase?.frequencyPerWeek ?? null}
          minGapHours={schedulingPurchase?.minGapHours ?? null}
          maxPerWeek={schedulingPurchase?.maxPerWeek ?? null}
          expiresAt={schedulingPurchase?.expiresAt ?? null}
          onClose={() => setSchedulingId(null)}
        />
      )}
      {detailId && <PackageDetailModal purchaseId={detailId} onClose={() => setDetailId(null)} />}
    </div>
  );
}
