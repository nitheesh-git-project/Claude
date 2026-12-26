"use client";

import ProgrammeCover from "@/components/packages/ProgrammeCover";
import ProgrammeIdChip from "@/components/dashboard/ProgrammeIdChip";
import { programmeHeadline, type PackageCounts } from "@/lib/packageProgress";
import type { ProgrammeCoverImage } from "@/lib/programmeDisplay";
import type { ProgrammeTag } from "@/lib/programmeId";

/**
 * A programme the patient owns, online or home visits: what is left, said
 * once, and the one button that books it. The card is the tab's answer, so
 * nothing above it repeats the count or the button.
 */
export default function OwnedProgrammeCard({
  title,
  cover,
  programmeTag,
  purchaseCode,
  status,
  counts,
  noun,
  therapistName,
  expiryNotice,
  payAtDoor = false,
  onBook,
  onManage,
}: {
  title: string;
  cover: ProgrammeCoverImage | null;
  programmeTag?: ProgrammeTag | null;
  purchaseCode: string | null;
  status: string;
  counts: PackageCounts;
  noun: "session" | "visit";
  therapistName: string | null;
  expiryNotice: string | null;
  payAtDoor?: boolean;
  onBook: () => void;
  onManage: () => void;
}) {
  const bookable = status === "active" && counts.pending > 0;
  const percent = counts.total > 0 ? Math.min(100, Math.round((counts.completed / counts.total) * 100)) : 0;
  return (
    <section
      data-testid="owned-programme"
      aria-label={title}
      className={`mr-rise overflow-hidden rounded-2xl border bg-white shadow-sm ${bookable ? "border-teal-600 ring-1 ring-teal-600" : "border-slate-200"}`}
    >
      {/* Shown whole rather than cropped into a strip (ProgrammeCover), and
          the same photo the recommendation carried; none, no empty box. */}
      {cover?.src && (
        <ProgrammeCover src={cover.src} focalX={cover.focalX} focalY={cover.focalY} className="h-28 sm:h-40" testId="programme-cover" />
      )}
      <div className="space-y-3 p-5 text-base text-slate-700">
        <div>
          <p className="font-semibold text-slate-700">{title}</p>
          <h2 className="mt-0.5 text-2xl font-bold leading-snug text-slate-900">{programmeHeadline(status, counts, noun)}</h2>
        </div>

        <div>
          <div aria-hidden className="h-2 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full bg-teal-600" style={{ width: `${percent}%` }} />
          </div>
          <p className="mt-2">
            {counts.completed} of {counts.total} done
            {counts.scheduled > 0 && ` · ${counts.scheduled} booked`}
            {therapistName && ` · with ${therapistName}`}
          </p>
        </div>

        {payAtDoor && (
          <p className="flex items-center gap-2">
            <i className="fa-solid fa-money-bill-wave text-teal-600" aria-hidden="true" />
            Pay at the door
          </p>
        )}
        {expiryNotice && (
          <p className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 font-semibold text-amber-800">
            <i className="fa-solid fa-triangle-exclamation" aria-hidden="true" />
            {expiryNotice}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {bookable && (
            <button
              type="button"
              onClick={onBook}
              className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-teal-700 px-5 text-base font-bold text-white transition hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 sm:flex-none"
            >
              <i className="fa-solid fa-calendar-plus text-sm" aria-hidden="true" />
              Book your next {noun}
            </button>
          )}
          <button
            type="button"
            onClick={onManage}
            className="min-h-12 rounded-xl px-4 text-base font-semibold text-teal-700 transition hover:bg-teal-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
          >
            See all {noun}s
          </button>
        </div>

        {programmeTag ? (
          <p className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3 text-sm text-slate-600">
            <ProgrammeIdChip tag={programmeTag} />
            <span>Quote this ID if you contact the clinic.</span>
          </p>
        ) : (
          purchaseCode && <p className="border-t border-slate-100 pt-3 font-mono text-sm text-slate-600">{purchaseCode}</p>
        )}
      </div>
    </section>
  );
}
