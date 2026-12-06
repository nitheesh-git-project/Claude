import type { SupabaseClient } from "@supabase/supabase-js";
import { consentOnFile, currentTermsVersion, type PolicyContext, type PolicyDocument } from "@/lib/policyAcceptance";

// Writes agreements to policy_acceptances with the service-role client.
//
// Best effort on a booking: the patient ticked the box and the booking is
// real, so a failed record is logged rather than turned into a failed
// booking. The accept-terms route, whose whole job is the record, checks the
// result itself instead of calling this.

export type AcceptanceRow = {
  userId: string;
  document: PolicyDocument;
  version: string;
  context: PolicyContext;
  appointmentId?: string | null;
};

export async function recordPolicyAcceptances(
  admin: SupabaseClient,
  rows: AcceptanceRow[]
): Promise<boolean> {
  if (rows.length === 0) return true;
  try {
    const { error } = await admin.from("policy_acceptances").insert(
      rows.map((r) => ({
        user_id: r.userId,
        document: r.document,
        version: r.version,
        context: r.context,
        appointment_id: r.appointmentId ?? null,
      }))
    );
    if (error) {
      console.error("Could not record a policy acceptance", error.message);
      return false;
    }
    return true;
  } catch (e) {
    console.error("Could not record a policy acceptance", e);
    return false;
  }
}

/**
 * Whether this patient's telehealth consent is on file for this service at
 * today's terms (consentOnFile). Null when it could not be read -- "couldn't
 * check" is never "on file": the box is asked.
 */
export async function readConsentOnFile(admin: SupabaseClient, userId: string, categoryId: string): Promise<boolean | null> {
  try {
    const { data, error } = await admin
      .from("policy_acceptances")
      .select("version, appointment_id, appointments!inner(category_id)")
      .eq("user_id", userId)
      .eq("document", "telehealth_consent")
      .eq("version", currentTermsVersion())
      .eq("appointments.category_id", categoryId)
      .limit(1);
    if (error) return null;
    const rows = (data ?? []).map((r) => {
      const appt = (r as { appointments?: { category_id?: string | null } | { category_id?: string | null }[] }).appointments;
      const category = Array.isArray(appt) ? appt[0]?.category_id ?? null : appt?.category_id ?? null;
      return { version: String((r as { version: string }).version), category_id: category };
    });
    return consentOnFile(rows, categoryId);
  } catch {
    return null;
  }
}
