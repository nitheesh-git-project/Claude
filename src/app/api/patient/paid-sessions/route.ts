import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isPatientProfile, isProfileActive, profileCheckUnavailable } from "@/lib/supabase/requireActiveProfile";
import { applyLedgerSessionBalances, applyLedgerVisitBalances, readLedgerAuthoritative } from "@/lib/ledgerBalances";
import { countPaidSessions } from "@/lib/paidSessions";

// How many sessions this patient has already paid for and not booked, so
// either booking wizard can say so before it charges for another. /book is
// cached for everybody, so the wizard asks after it loads.
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const standing = await isProfileActive(user.id);
  if (standing === null) return profileCheckUnavailable();
  if (!standing) return NextResponse.json({ error: "Your account is not active." }, { status: 403 });

  const isPatient = await isPatientProfile(user.id);
  if (isPatient === null) return profileCheckUnavailable();
  if (!isPatient) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const admin = createAdminClient();
  const [sessionPacks, visitPacks, authoritative] = await Promise.all([
    admin
      .from("patient_package_purchases")
      .select("id, session_count, sessions_used, status, expires_at")
      .eq("patient_id", user.id)
      .eq("payment_status", "paid"),
    admin
      .from("home_visit_package_purchases")
      .select("id, visit_count, visits_used, status, expires_at")
      .eq("patient_id", user.id)
      .or("payment_status.eq.paid,payment_mode.eq.cash_on_visit"),
    readLedgerAuthoritative(admin),
  ]);
  // Couldn't check is not "none left": the wizard then says nothing.
  if (sessionPacks.error || visitPacks.error) {
    return NextResponse.json({ error: "Couldn't check your programme just now." }, { status: 503 });
  }

  const [sessions, visits] = await Promise.all([
    applyLedgerSessionBalances(admin, sessionPacks.data ?? [], { authoritative }),
    applyLedgerVisitBalances(admin, visitPacks.data ?? [], { authoritative }),
  ]);
  return NextResponse.json(countPaidSessions(sessions, visits, Date.now()));
}
