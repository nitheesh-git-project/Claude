import type { Metadata } from "next";
import HospitalDashboardShell from "@/components/hospital/HospitalDashboardShell";
import HospitalHomeCard from "@/components/hospital/HospitalHomeCard";
import DashboardOverview from "@/components/dashboard/DashboardOverview";
import { loadHospitalDashboard } from "@/lib/hospitalDashboardData";

export const metadata: Metadata = {
  title: "Partner Dashboard",
};

// The landing screen. Refer a Patient, Your Referrals and Revenue are
// each their own route now rather than anchors on one scroll.
export default async function HospitalDashboardPage() {
  const d = await loadHospitalDashboard();

  return (
    <HospitalDashboardShell
      data={d}
      title={`Welcome, ${d.profile?.organization_name ?? d.profile?.full_name ?? "Partner"}`}
      subtitle={`Referral code: ${d.profile?.referral_code ?? "-"}`}
    >
        <DashboardOverview
          lead={
            <HospitalHomeCard
              total={d.referrals.length}
              withClinic={d.pendingReferrals}
              unread={d.loadIssues.missing.includes("your referrals")}
              hasSessions={d.deliveredSessions.length > 0}
            />
          }
          cells={d.overviewCells}
          feed={d.hospitalFeed}
          feedSubtitle="Newest first."
          feedPageSize={5}
          hideEmptyFeed
          // No Quick actions: all four were the menu's own entries.
        />
    </HospitalDashboardShell>
  );
}
