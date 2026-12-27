"use client";

import { useState } from "react";
import PackageDetailModal from "@/components/packages/PackageDetailModal";

// Small tappable chip dropped into any session card for a package-covered
// appointment -- patient dashboard, therapist dashboard, and (eventually)
// admin's own card renderers all funnel through the same
// /api/packages/purchase-detail-backed modal, so "what's the story on this
// package" always opens the same view regardless of where it was tapped.
export default function PackageChip({
  purchaseId,
  label,
}: {
  purchaseId: string;
  label?: string | null;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-teal-700 hover:underline"
      >
        <i className="fa-solid fa-layer-group" aria-hidden="true" />
        {/* The programme's ID with its progress (PED_PKG001-2/6), or the old
            code where the database has no ID yet. */}
        {label ? `Programme ${label}` : "Part of a programme"}
      </button>
      {open && <PackageDetailModal purchaseId={purchaseId} onClose={() => setOpen(false)} />}
    </>
  );
}
