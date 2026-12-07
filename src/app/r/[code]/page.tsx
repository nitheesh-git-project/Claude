import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = {
  title: "Join MoveRestore | MoveRestore",
  robots: { index: false, follow: false },
};

// A partner hospital's short link, printed as a QR at their desk: the
// patient lands on sign-up with the hospital's referral code filled in and
// checked, so their sessions are credited to that hospital without anyone
// filling in a referral. Nothing is read or decided here; sign-up checks the
// code as it always has.
export default async function HospitalShortLink({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const clean = decodeURIComponent(code).trim().slice(0, 40);
  redirect(`/patient/login?tab=register&hospital=${encodeURIComponent(clean)}`);
}
