import type { SupabaseClient } from "@supabase/supabase-js";
import type { BookingFor } from "@/lib/bookingFor";
import { careRecipientKey, type CareRecipientLite } from "@/lib/careRecipient";

// The database half of src/lib/careRecipient.ts.

const COLUMNS = "id, full_name, relationship, age_years";

/** The account's recipients. `null` when the read failed -- "we could not
 *  check" is not "there are none", and the caller must say so. */
export async function listCareRecipients(
  admin: SupabaseClient,
  accountId: string
): Promise<CareRecipientLite[] | null> {
  const { data, error } = await admin.from("care_recipients").select(COLUMNS).eq("account_id", accountId);
  if (error) return null;
  return (data ?? []) as CareRecipientLite[];
}

/** The recipient a family answer names, if the account already has one. */
export async function findCareRecipient(
  admin: SupabaseClient,
  accountId: string,
  who: Pick<BookingFor, "name" | "relationship">
): Promise<{ ok: true; recipient: CareRecipientLite | null } | { ok: false }> {
  const all = await listCareRecipients(admin, accountId);
  if (all === null) return { ok: false };
  const key = careRecipientKey(who.name, who.relationship);
  return { ok: true, recipient: all.find((r) => careRecipientKey(r.full_name, r.relationship) === key) ?? null };
}

/**
 * The recipient a family answer names, made if this is the first time. The
 * age is kept current (a mother is 62 now and 63 next year); the name and
 * relationship are the identity and never change here.
 */
export async function ensureCareRecipient(
  admin: SupabaseClient,
  accountId: string,
  who: Pick<BookingFor, "name" | "relationship" | "age">
): Promise<{ ok: true; id: string } | { ok: false }> {
  const found = await findCareRecipient(admin, accountId, who);
  if (!found.ok) return { ok: false };
  if (found.recipient) {
    if (found.recipient.age_years !== who.age) {
      await admin
        .from("care_recipients")
        .update({ age_years: who.age, updated_at: new Date().toISOString() })
        .eq("id", found.recipient.id);
    }
    return { ok: true, id: found.recipient.id };
  }
  const { data, error } = await admin
    .from("care_recipients")
    .insert({ account_id: accountId, full_name: who.name, relationship: who.relationship, age_years: who.age })
    .select("id")
    .single();
  if (data) return { ok: true, id: data.id as string };
  // Two requests fired together both missed it: the unique index let one in,
  // and the other reads what the first wrote.
  if (error?.code === "23505") {
    const again = await findCareRecipient(admin, accountId, who);
    if (again.ok && again.recipient) return { ok: true, id: again.recipient.id };
  }
  return { ok: false };
}

/**
 * Whose record a clinical write belongs to.
 *
 * A therapist's exam or note is filed under the person the session was for.
 * `appointmentId` is the session the write belongs to when the caller knows
 * it (the session card does); without it, the session the therapist is in
 * with this patient right now is used -- a confirmed one inside its join
 * window, nearest to now, else the most recent completed one. `null` means
 * the account holder's own record.
 */
export async function careRecipientForClinicalWrite(
  admin: SupabaseClient,
  input: {
    therapistId: string;
    patientId: string;
    appointmentId?: string | null;
    joinWindowMinutes: number;
    nowMs: number;
  }
): Promise<{ ok: true; careRecipientId: string | null; appointmentId: string | null } | { ok: false; status: number; error: string }> {
  const opensBy = new Date(input.nowMs + Math.max(0, input.joinWindowMinutes) * 60_000).toISOString();
  const { data, error } = await admin
    .from("appointments")
    .select("id, slot_time, status, care_recipient_id")
    .eq("patient_id", input.patientId)
    .eq("therapist_id", input.therapistId)
    .or(`status.eq.completed,and(status.eq.confirmed,slot_time.lte.${opensBy})`)
    .order("slot_time", { ascending: false })
    .limit(50);
  if (error) return { ok: false, status: 503, error: "We couldn't check the session this belongs to just now. Please try again." };
  const rows = (data ?? []) as { id: string; slot_time: string | null; status: string; care_recipient_id: string | null }[];

  if (input.appointmentId) {
    const chosen = rows.find((r) => r.id === input.appointmentId);
    if (!chosen) {
      return { ok: false, status: 409, error: "That session isn't one you can record findings for yet." };
    }
    return { ok: true, careRecipientId: chosen.care_recipient_id, appointmentId: chosen.id };
  }
  if (rows.length === 0) return { ok: true, careRecipientId: null, appointmentId: null };

  const live = rows
    .filter((r) => r.status === "confirmed" && r.slot_time)
    .sort(
      (a, b) =>
        Math.abs(new Date(a.slot_time as string).getTime() - input.nowMs) -
        Math.abs(new Date(b.slot_time as string).getTime() - input.nowMs)
    );
  const pick = live[0] ?? rows.find((r) => r.status === "completed") ?? rows[0];
  return { ok: true, careRecipientId: pick.care_recipient_id, appointmentId: pick.id };
}

/** The recipient a given appointment was booked for (null: the booker). */
export async function careRecipientOfAppointment(
  admin: SupabaseClient,
  appointmentId: string
): Promise<{ ok: true; careRecipientId: string | null; patientId: string } | { ok: false }> {
  const { data, error } = await admin
    .from("appointments")
    .select("patient_id, care_recipient_id")
    .eq("id", appointmentId)
    .maybeSingle();
  if (error || !data) return { ok: false };
  return { ok: true, careRecipientId: (data.care_recipient_id as string | null) ?? null, patientId: data.patient_id as string };
}

/**
 * Which person's record a chart page is showing. A chart is the ACCOUNT
 * HOLDER's own by default; `?recipient=<id>` shows one family member's. An id
 * that is not one of this account's recipients (or that the viewer's row
 * level security does not let them read) falls back to the account holder's,
 * so a hand-typed id never opens anything. `unreadable` is "we could not
 * check", which the page says rather than silently showing the wrong record.
 */
export async function loadRecipientView(
  client: SupabaseClient,
  accountId: string,
  requestedId: string | null | undefined
): Promise<{ recipients: CareRecipientLite[]; active: CareRecipientLite | null; unreadable: boolean }> {
  const recipients = await listCareRecipients(client, accountId);
  if (recipients === null) return { recipients: [], active: null, unreadable: true };
  const active = requestedId ? (recipients.find((r) => r.id === requestedId) ?? null) : null;
  return { recipients, active, unreadable: false };
}
