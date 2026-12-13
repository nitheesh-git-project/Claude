import type { Metadata } from "next";
import PatientAuthCard from "@/components/auth/PatientAuthCard";
import { phoneLoginOffered } from "@/lib/phoneLoginServer";
import { safeReturnPath } from "@/lib/returnTo";

export const metadata: Metadata = {
  title: "Patient Portal",
};

export default async function PatientLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[]; hospital?: string | string[]; next?: string | string[] }>;
}) {
  // `?tab=register` opens the sign-up side (the bare /patient/register
  // address redirects here with it).
  // `?next=`: the dashboard page the proxy was asked for while signed out.
  const { tab, hospital, next } = await searchParams;
  // `?hospital=<code>`: a partner's QR or short link (/r/<code>). It opens
  // the sign-up side with their referral code filled in and checked.
  const referralCode = typeof hospital === "string" ? hospital.trim().slice(0, 40) : "";
  return (
    <PatientAuthCard
      initialTab={tab === "register" || referralCode ? "register" : "login"}
      phoneEnabled={await phoneLoginOffered()}
      initialReferralCode={referralCode}
      returnTo={safeReturnPath("patient", next)}
    />
  );
}
