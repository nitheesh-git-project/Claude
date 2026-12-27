import type { Metadata } from "next";
import HospitalDashboardShell from "@/components/hospital/HospitalDashboardShell";
import { loadHospitalDashboard } from "@/lib/hospitalDashboardData";
import SurfaceCard from "@/components/dashboard/SurfaceCard";
import SubmitReferralForm from "@/components/hospital/SubmitReferralForm";
import SelfReferralQr from "@/components/hospital/SelfReferralQr";
import { printedLinkOrigin } from "@/lib/seo";
import { headers } from "next/headers";

export const metadata: Metadata = {
  title: "Refer a Patient",
};

export default async function Page() {
  const d = await loadHospitalDashboard("refer");
  // The QR's link is absolute: it is scanned on another phone, often off paper.
  const h = await headers();
  const origin = printedLinkOrigin(h.get("x-forwarded-host") ?? h.get("host"), h.get("x-forwarded-proto"), process.env);
  const code = d.profile?.referral_code ?? null;
  const selfReferralLink = origin && code ? `${origin}/r/${encodeURIComponent(code)}` : null;

  return (
    <HospitalDashboardShell data={d} title="Refer a Patient" subtitle="Send a patient across and the clinic takes it from there.">
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <SurfaceCard id="refer">
          <SubmitReferralForm
            homeVisitEnabled={d.adminSettings.homeVisitEnabled}
            languages={d.adminSettings.bookingLanguages}
          />
        </SurfaceCard>
        {selfReferralLink && (
          <SurfaceCard id="qr" title="Or let patients refer themselves" icon="fa-qrcode">
            <SelfReferralQr link={selfReferralLink} hospitalName={d.profile?.organization_name ?? d.profile?.full_name ?? "your hospital"} />
          </SurfaceCard>
        )}
      </div>
    </HospitalDashboardShell>
  );
}
