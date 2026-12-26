import { createAdminClient } from "@/lib/supabase/admin";
import AdminRefundsTab, { type RefundListRow } from "@/components/admin/AdminRefundsTab";
import type { RefundSession } from "@/lib/refundQueue";

// Money -> Payments & refunds -> Refunds. Reads what Razorpay reported itself;
// the sessions with a refund still to give back come from the page, which has
// them. Money scope, as is every route behind its buttons. An unreadable table
// says so, and what has to be handed back is listed either way.
export default async function RefundsSettings({
  canManage,
  sessions,
  patientNames,
}: {
  canManage: boolean;
  sessions: RefundSession[];
  patientNames: Record<string, string>;
}) {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("razorpay_refunds")
    .select(
      "razorpay_refund_id, razorpay_payment_id, amount_paise, status, source, appointment_id, package_purchase_id, home_visit_purchase_id, patient_id, applied, applied_note, gateway_created_at, processed_at, failed_at, reviewed_at, first_seen_at"
    )
    .order("first_seen_at", { ascending: false })
    .limit(1000);
  const rows = data ?? [];
  const patientIds = [...new Set(rows.map((r) => r.patient_id).filter((id): id is string => !!id))];
  const apptIds = [...new Set(rows.map((r) => r.appointment_id).filter((id): id is string => !!id))];
  const [people, appts] = await Promise.all([
    patientIds.length ? admin.from("profiles").select("id, full_name").in("id", patientIds) : Promise.resolve({ data: [] as { id: string; full_name: string | null }[] }),
    apptIds.length ? admin.from("appointments").select("id, session_code").in("id", apptIds) : Promise.resolve({ data: [] as { id: string; session_code: string | null }[] }),
  ]);
  const nameById = new Map((people.data ?? []).map((p) => [p.id, p.full_name ?? "Unnamed patient"]));
  const codeById = new Map((appts.data ?? []).map((a) => [a.id, a.session_code]));
  const list: RefundListRow[] = rows.map((r) => ({
    refundId: r.razorpay_refund_id,
    paymentId: r.razorpay_payment_id,
    amountPaise: r.amount_paise,
    status: r.status,
    source: r.source,
    appointmentId: r.appointment_id,
    patientId: r.patient_id,
    patientName: r.patient_id ? nameById.get(r.patient_id) ?? "Unknown patient" : null,
    sessionCode: r.appointment_id ? codeById.get(r.appointment_id) ?? null : null,
    against: r.appointment_id ? "session" : r.package_purchase_id ? "programme" : r.home_visit_purchase_id ? "home visits" : null,
    applied: r.applied,
    note: r.applied_note,
    at: r.processed_at ?? r.failed_at ?? r.gateway_created_at ?? r.first_seen_at,
    reviewedAt: r.reviewed_at,
  }));
  return (
    <AdminRefundsTab rows={list} sessions={sessions} patientNames={patientNames} canManage={canManage} unreadable={!!error} />
  );
}
