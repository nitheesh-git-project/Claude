import type { Metadata } from "next";
import { redirect } from "next/navigation";
import ConditionDetailContent from "@/components/admin/ConditionDetailContent";
import AdminDetailDashboard from "@/components/admin/AdminDetailDashboard";
import { getAdminContext } from "@/lib/supabase/requireAdmin";

export const metadata: Metadata = {
  title: "Health Profile | MoveRestore",
};

// The real page behind the dashboard's overlay. Interception only covers
// client-side navigation, so a reload, a shared link, a new tab and the
// router.refresh() an action inside the overlay fires all land here -- which
// is why it has to look like the back office rather than like a different,
// plainer site. See AdminDetailDashboard.
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ recipient?: string }>;
}) {
  const { id } = await params;
  const { recipient } = await searchParams;
  // The proxy already guards this route tree. This is the session that
  // lapsed between the proxy and here: the dashboard answers a missing user
  // with an empty render, which would paint an overlay over nothing, so the
  // login is the honest destination.
  const admin = await getAdminContext();
  if (!admin) redirect("/admin/login");

  return (
    <AdminDetailDashboard section="people" tab="patients">
      <ConditionDetailContent id={id} recipientId={recipient} />
    </AdminDetailDashboard>
  );
}
