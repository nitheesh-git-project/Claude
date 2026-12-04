import DetailOverlayModal from "@/components/admin/DetailOverlayModal";
import ConditionDetailContent from "@/components/admin/ConditionDetailContent";

export default async function ConditionDetailModal({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ recipient?: string }>;
}) {
  const { id } = await params;
  const { recipient } = await searchParams;

  return (
    <DetailOverlayModal>
      <ConditionDetailContent id={id} recipientId={recipient} />
    </DetailOverlayModal>
  );
}
