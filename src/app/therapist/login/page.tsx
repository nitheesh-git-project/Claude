import type { Metadata } from "next";
import TherapistAuthCard from "@/components/auth/TherapistAuthCard";
import { phoneLoginOffered } from "@/lib/phoneLoginServer";
import { safeReturnPath } from "@/lib/returnTo";

export const metadata: Metadata = {
  title: "Therapist Network",
};

export default async function TherapistLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  // `?next=`: the dashboard page the proxy was asked for while signed out.
  const { next } = await searchParams;
  return <TherapistAuthCard phoneEnabled={await phoneLoginOffered()} returnTo={safeReturnPath("therapist", next)} />;
}
