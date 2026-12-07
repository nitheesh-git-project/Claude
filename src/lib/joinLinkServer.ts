import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseAdminSettings, SITE_SETTINGS_SELECT } from "@/lib/adminSettings";
import { joinHeldForPayment } from "@/lib/sessionPatientActions";
import { joinLinkExpiry, joinLinkSecretUsable, joinLinkVerdict, JOIN_LINK_PATH, readJoinToken, signJoinToken, type JoinLinkVerdict } from "@/lib/joinLink";

export type ResolvedJoinLink = {
  verdict: JoinLinkVerdict | { kind: "unavailable" };
  nowMs: number;
  slotMs: number;
};

/** What a tap on /j/<token> should do now (see src/lib/joinLink.ts). */
export async function resolveJoinLink(token: string): Promise<ResolvedJoinLink> {
  const nowMs = Date.now();
  const secret = process.env.JOIN_LINK_SECRET;
  const read = joinLinkSecretUsable(secret) ? readJoinToken(token, secret, nowMs) : null;
  if (!read || !read.ok) return { verdict: { kind: "closed" }, nowMs, slotMs: nowMs };

  const admin = createAdminClient();
  const [{ data: row, error }, { data: settingsRow, error: settingsError }] = await Promise.all([
    admin
      .from("appointments")
      .select("status, visit_mode, meet_link, slot_time, duration_minutes, payment_status, payment_terms, package_purchase_id, home_visit_purchase_id, therapist_id")
      .eq("id", read.appointmentId)
      .maybeSingle(),
    admin.from("site_settings").select(SITE_SETTINGS_SELECT).maybeSingle(),
  ]);
  // A failed read is "we couldn't check", never "closed".
  if (error || settingsError) return { verdict: { kind: "unavailable" }, nowMs, slotMs: nowMs };
  if (!row || !row.slot_time) return { verdict: { kind: "closed" }, nowMs, slotMs: nowMs };
  const settings = parseAdminSettings(settingsRow);
  const slotMs = Date.parse(String(row.slot_time));
  const verdict = joinLinkVerdict({
    status: String(row.status),
    visitMode: (row.visit_mode as string | null) ?? null,
    meetLink: (row.meet_link as string | null) ?? null,
    heldForPayment: joinHeldForPayment({
      status: String(row.status),
      therapist_id: (row.therapist_id as string | null) ?? null,
      slot_time: String(row.slot_time),
      payment_status: String(row.payment_status ?? ""),
      payment_terms: (row.payment_terms as string | null) ?? null,
      package_purchase_id: (row.package_purchase_id as string | null) ?? null,
      home_visit_purchase_id: (row.home_visit_purchase_id as string | null) ?? null,
      visit_mode: (row.visit_mode as string | null) ?? null,
    }),
    slotMs,
    durationMinutes: (row.duration_minutes as number | null) ?? null,
    nowMs,
    beforeMinutes: settings.joinWindowMinutes,
    afterMinutes: settings.joinWindowAfterMinutes,
    completedAfterMinutes: settings.sessionCompletedAfterMinutes,
  });
  return { verdict, nowMs, slotMs };
}

/** The reminder's Join link for a session, or null when the feature is off
 *  (no usable JOIN_LINK_SECRET) or the session is not a video one. */
export function joinLinkFor(origin: string, appointment: { id: string; slot_time: string; duration_minutes: number | null; visit_mode?: string | null }): string | null {
  const secret = process.env.JOIN_LINK_SECRET;
  if (!joinLinkSecretUsable(secret) || appointment.visit_mode === "home_visit") return null;
  const token = signJoinToken(appointment.id, joinLinkExpiry(Date.parse(appointment.slot_time), appointment.duration_minutes), secret);
  return `${origin}${JOIN_LINK_PATH}${token}`;
}
