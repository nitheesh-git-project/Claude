import type { Metadata } from "next";
import HospitalLoginCard from "@/components/auth/HospitalLoginCard";
import { phoneLoginOffered } from "@/lib/phoneLoginServer";
import { safeReturnPath } from "@/lib/returnTo";

export const metadata: Metadata = {
  title: "Partner Login",
};

export default async function HospitalLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  // `?next=`: the dashboard page the proxy was asked for while signed out.
  const { next } = await searchParams;
  return <HospitalLoginCard phoneEnabled={await phoneLoginOffered()} returnTo={safeReturnPath("hospital", next)} />;
}
