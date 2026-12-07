import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { deliverEmail } from "@/lib/emailServer";
import { getLayoutSettings } from "@/lib/siteSettingsCache";
import { parseAdminSettings } from "@/lib/adminSettings";
import { siteOrigin } from "@/lib/appointmentEmailServer";
import {
  monthBounds,
  partnerStatementEmail,
  partnerUpdateEmail,
  partnerUpdateFor,
  previousMonthKey,
  statementWorthSending,
} from "@/lib/partnerUpdates";

// The partner-hospital step of the maintenance sweep (maintenanceSweep.ts):
// tell a hospital when a referral it sent moves on, and send last month's
// statement once. Before this, a hospital learned of a change only by opening
// its dashboard and looking.
//
// Once only, by a claim: `patient_referrals.partner_notified_status` is the
// status the hospital was last told about, and `profiles.partner_statement_month`
// the last month it got a statement for. Each is moved with a conditional
// update that only one run can win, and only the winner sends -- the
// scheduled sweep and an admin dashboard load racing each other cost nothing.
// The claim comes first, so a failed send is not retried (a missed update is
// still on the dashboard; a repeated one is noise).
//
// Bounded: recent referrals only (a status change on one older than
// LOOKBACK_DAYS is rare and is on the dashboard), and at most MAX_PER_RUN of
// each kind a run.

type Admin = ReturnType<typeof createAdminClient>;

const LOOKBACK_DAYS = 120;
const MAX_PER_RUN = 50;
async function brand() {
  const { brand } = await getLayoutSettings();
  const origin = await siteOrigin();
  return { siteName: parseAdminSettings(brand).siteName, siteUrl: origin };
}

async function hospitalEmails(admin: Admin, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await admin.from("profiles").select("id, email").in("id", ids).eq("role", "hospital");
  if (error) throw error;
  return new Map((data ?? []).filter((r) => r.email).map((r) => [String(r.id), String(r.email)]));
}

export async function sendPartnerReferralUpdates(admin: Admin, nowMs: number = Date.now()): Promise<number> {
  const since = new Date(nowMs - LOOKBACK_DAYS * 86_400_000).toISOString();
  const { data, error } = await admin
    .from("patient_referrals")
    .select("id, hospital_id, patient_name, status, partner_notified_status")
    .gte("created_at", since)
    .order("created_at", { ascending: true })
    .limit(1000);
  if (error) throw error;
  const due = (data ?? []).filter((r) => r.status !== r.partner_notified_status).slice(0, MAX_PER_RUN);
  if (due.length === 0) return 0;
  const emails = await hospitalEmails(admin, [...new Set(due.map((r) => String(r.hospital_id)))]);
  const site = await brand();
  let sent = 0;
  for (const r of due) {
    const previous = (r.partner_notified_status as string | null) ?? null;
    let claim = admin.from("patient_referrals").update({ partner_notified_status: r.status }).eq("id", r.id);
    claim = previous === null ? claim.is("partner_notified_status", null) : claim.eq("partner_notified_status", previous);
    const { data: won, error: claimError } = await claim.select("id");
    if (claimError) throw claimError;
    if (!won || won.length === 0) continue;
    const news = partnerUpdateFor(previous, String(r.status));
    const to = emails.get(String(r.hospital_id));
    if (!news || !to) continue;
    await deliverEmail(
      to,
      partnerUpdateEmail(site, { patientName: String(r.patient_name ?? ""), status: news, dashboardUrl: `${site.siteUrl}/hospital/dashboard/referrals` }),
      { kind: "partner" }
    );
    sent += 1;
  }
  return sent;
}

export async function sendPartnerStatements(admin: Admin, nowMs: number = Date.now()): Promise<number> {
  const month = previousMonthKey(nowMs);
  const { from, to } = monthBounds(month);
  const { data: hospitals, error } = await admin
    .from("profiles")
    .select("id, email, partner_statement_month, created_at")
    .eq("role", "hospital")
    .eq("approved", true)
    .or(`partner_statement_month.is.null,partner_statement_month.lt.${month}`)
    .lt("created_at", to)
    .limit(MAX_PER_RUN);
  if (error) throw error;
  if (!hospitals || hospitals.length === 0) return 0;
  const site = await brand();
  let sent = 0;
  for (const h of hospitals) {
    const previous = (h.partner_statement_month as string | null) ?? null;
    let claim = admin.from("profiles").update({ partner_statement_month: month }).eq("id", h.id);
    claim = previous === null ? claim.is("partner_statement_month", null) : claim.eq("partner_statement_month", previous);
    const { data: won, error: claimError } = await claim.select("id");
    if (claimError) throw claimError;
    if (!won || won.length === 0 || !h.email) continue;

    const [sentRes, takenRes, patientsRes] = await Promise.all([
      admin.from("patient_referrals").select("id", { count: "exact", head: true }).eq("hospital_id", h.id).gte("created_at", from).lt("created_at", to),
      admin
        .from("patient_referrals")
        .select("id", { count: "exact", head: true })
        .eq("hospital_id", h.id)
        .gte("created_at", from)
        .lt("created_at", to)
        .in("status", ["therapist_assigned", "invite_sent", "converted"]),
      admin.from("profiles").select("id").eq("referred_by_hospital_id", h.id).limit(5000),
    ]);
    if (sentRes.error || takenRes.error || patientsRes.error) throw sentRes.error ?? takenRes.error ?? patientsRes.error;
    const patientIds = (patientsRes.data ?? []).map((p) => String(p.id));
    let sessionsDelivered = 0;
    if (patientIds.length > 0) {
      const { count, error: sessionsError } = await admin
        .from("appointments")
        .select("id", { count: "exact", head: true })
        .in("patient_id", patientIds)
        .eq("status", "completed")
        .or("no_show.is.null,no_show.eq.false")
        .gte("slot_time", from)
        .lt("slot_time", to);
      if (sessionsError) throw sessionsError;
      sessionsDelivered = count ?? 0;
    }
    const facts = { referralsSent: sentRes.count ?? 0, takenOn: takenRes.count ?? 0, sessionsDelivered };
    if (!statementWorthSending(facts)) continue;
    await deliverEmail(
      String(h.email),
      partnerStatementEmail(site, { month, ...facts, earningsUrl: `${site.siteUrl}/hospital/dashboard/revenue` }),
      { kind: "partner" }
    );
    sent += 1;
  }
  return sent;
}
