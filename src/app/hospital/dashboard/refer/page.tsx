import type { Metadata } from "next";
import HospitalDashboardShell from "@/components/hospital/HospitalDashboardShell";
import { loadHospitalDashboard } from "@/lib/hospitalDashboardData";
import SurfaceCard from "@/components/dashboard/SurfaceCard";
import SubmitReferralForm from "@/components/hospital/SubmitReferralForm";
import SelfReferralQr from "@/components/hospital/SelfReferralQr";
import { headers } from "next/headers";

export const metadata: Metadata = {
  title: "Refer a Patient | MoveRestore",
};

export default async function Page() {
  const d = await loadHospitalDashboard("refer");
  // The QR's link is absolute (it is scanned on another phone), so it is
  // built from the address this page was opened at.
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") || host?.startsWith("127.") ? "http" : "https");
  const code = d.profile?.referral_code ?? null;
  const selfReferralLink = host && code ? `${proto}://${host}/r/${encodeURIComponent(code)}` : null;

  return (
    <HospitalDashboardShell data={d} title="Refer a Patient" subtitle="Send a patient across and the clinic takes it from there.">
        <SurfaceCard
          id="refer"
        >
          <SubmitReferralForm
            homeVisitEnabled={d.adminSettings.homeVisitEnabled}
            languages={d.adminSettings.bookingLanguages}
          />
        </SurfaceCard>
        {selfReferralLink && (
          <SurfaceCard id="qr" title="Or let patients refer themselves" icon="fa-qrcode" className="mt-6">
            <SelfReferralQr link={selfReferralLink} hospitalName={d.profile?.organization_name ?? d.profile?.full_name ?? "your hospital"} />
          </SurfaceCard>
        )}
    </HospitalDashboardShell>
  );
}
