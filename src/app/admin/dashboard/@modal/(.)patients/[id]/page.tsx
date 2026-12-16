import { notFound } from "next/navigation";
import DetailOverlayModal from "@/components/admin/DetailOverlayModal";
import PatientDetailContent from "@/components/admin/PatientDetailContent";
import { getAdminContext } from "@/lib/supabase/requireAdmin";

export default async function PatientDetailModal({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  // Interception skips the full page's guard: check here too (the content
  // component also refuses). notFound, not the login, so the overlay names
  // nothing to a caller the back office refused.
  if (!(await getAdminContext())) notFound();

  return (
    <DetailOverlayModal>
      <PatientDetailContent id={id} />
    </DetailOverlayModal>
  );
}
