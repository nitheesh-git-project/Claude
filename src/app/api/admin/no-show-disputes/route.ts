import { NextResponse } from "next/server";
import { getAdminContext } from "@/lib/supabase/requireAdmin";
import { scopeCanOpen } from "@/lib/adminScope";
import { createAdminClient } from "@/lib/supabase/admin";
import { serverError } from "@/lib/apiError";

// The queue of no-shows a patient has disputed and nobody has answered yet,
// oldest first. Own read for the same reason as no-show-state.
export async function GET() {
  const context = await getAdminContext();
  if (!context || !scopeCanOpen(context.scope, "sessions")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("appointments")
    .select("id, session_code, slot_time, patient_id, therapist_id, no_show_reason, no_show_disputed_at, no_show_dispute_reason")
    .eq("no_show", true)
    .not("no_show_disputed_at", "is", null)
    .is("no_show_dispute_resolved_at", null)
    .is("no_show_excused_at", null)
    .order("no_show_disputed_at", { ascending: true })
    .limit(50);
  if (error) return serverError("admin/no-show-disputes", error);
  const rows = data ?? [];
  const ids = Array.from(new Set(rows.flatMap((r) => [r.patient_id, r.therapist_id]).filter((v): v is string => !!v)));
  const names = new Map<string, string>();
  if (ids.length) {
    const { data: people } = await admin.from("profiles").select("id, full_name").in("id", ids);
    for (const p of people ?? []) names.set(p.id, p.full_name ?? "Unknown");
  }
  return NextResponse.json({
    disputes: rows.map((r) => ({
      id: r.id,
      sessionCode: r.session_code,
      slotTime: r.slot_time,
      patientName: r.patient_id ? names.get(r.patient_id) ?? "Unknown" : "Unknown",
      therapistName: r.therapist_id ? names.get(r.therapist_id) ?? "Unknown" : null,
      therapistReason: r.no_show_reason,
      disputedAt: r.no_show_disputed_at,
      patientReason: r.no_show_dispute_reason,
    })),
  });
}
