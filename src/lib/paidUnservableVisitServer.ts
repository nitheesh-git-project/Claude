import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isSlotClosed, readTravelBufferMinutes } from "@/lib/openHoursServer";
import { normalizePincode } from "@/lib/homeVisitAreas";
import {
  isPaidButUnservable,
  unservableReasons,
  type ServiceContext,
  type UnservableReason,
} from "@/lib/paidUnservableVisit";

// Reads what the clinic knows about serving each paid, unassigned home visit,
// and says which ones it cannot serve as booked (paidUnservableVisit.ts has the
// rule). One read of the switch, one of the areas, and one open-hours check
// per candidate -- the candidates are few: paid, `requested`, nobody on it.
// A read that fails is `null` in the context and never a reason.

const MAX_CANDIDATES = 60;

export type UnservableVisit = {
  id: string;
  patientId: string;
  sessionCode: string | null;
  slotTime: string;
  pincode: string | null;
  paidAt: string | null;
  createdAt: string | null;
  offeredAt: string | null;
  reasons: UnservableReason[];
};

type Candidate = {
  id: string;
  patient_id: string;
  session_code: string | null;
  slot_time: string | null;
  duration_minutes: number | null;
  visit_pincode: string | null;
  paid_at: string | null;
  created_at: string | null;
  new_time_offered_at: string | null;
  status: string;
  therapist_id: string | null;
  payment_status: string;
  visit_mode: string | null;
  home_visit_purchase_id: string | null;
};

async function areaStates(admin: SupabaseClient, pincodes: string[]): Promise<Map<string, "served" | "deactivated" | "unknown"> | null> {
  if (pincodes.length === 0) return new Map();
  const { data, error } = await admin.from("home_visit_areas").select("pincode, active").in("pincode", pincodes);
  if (error) return null;
  const byPincode = new Map<string, boolean>();
  for (const row of data ?? []) {
    const key = normalizePincode(row.pincode as string);
    byPincode.set(key, (byPincode.get(key) ?? false) || row.active !== false);
  }
  const states = new Map<string, "served" | "deactivated" | "unknown">();
  for (const pin of pincodes) {
    const active = byPincode.get(pin);
    states.set(pin, active === undefined ? "unknown" : active ? "served" : "deactivated");
  }
  return states;
}

/** The paid home visits the clinic cannot serve as booked, oldest first. `null`
 *  when the list could not be read at all -- never an empty answer for a failure. */
export async function listPaidUnservableVisits(admin: SupabaseClient, nowMs: number): Promise<UnservableVisit[] | null> {
  const { data, error } = await admin
    .from("appointments")
    .select(
      "id, patient_id, session_code, slot_time, duration_minutes, visit_pincode, paid_at, created_at, new_time_offered_at, status, therapist_id, payment_status, visit_mode, home_visit_purchase_id"
    )
    .eq("visit_mode", "home_visit")
    .eq("status", "requested")
    .eq("payment_status", "paid")
    .is("therapist_id", null)
    .order("created_at", { ascending: true })
    .limit(MAX_CANDIDATES);
  if (error) return null;
  const candidates = (data ?? []) as Candidate[];
  if (candidates.length === 0) return [];

  const { data: settings, error: settingsError } = await admin.from("site_settings").select("home_visit_enabled").maybeSingle();
  const homeVisitsEnabled = settingsError ? null : (settings as { home_visit_enabled?: boolean } | null)?.home_visit_enabled ?? null;
  const pins = [...new Set(candidates.map((c) => normalizePincode(c.visit_pincode)).filter(Boolean))];
  const areas = await areaStates(admin, pins);
  const bufferMinutes = await readTravelBufferMinutes(admin);

  const out: UnservableVisit[] = [];
  for (const c of candidates) {
    if (!c.slot_time) continue;
    const pin = normalizePincode(c.visit_pincode);
    const ctx: ServiceContext = {
      homeVisitsEnabled,
      area: areas ? (pin ? areas.get(pin) ?? null : "unknown") : null,
      slotOpen: null,
    };
    // Only worth the roster read when nothing already explains it, and only
    // for a time still ahead.
    if (Date.parse(c.slot_time) > nowMs && unservableReasons(c, ctx, nowMs).length === 0) {
      const closed = await isSlotClosed(admin, c.slot_time, {
        durationMinutes: c.duration_minutes ?? 60,
        bufferMinutes,
      });
      ctx.slotOpen = closed ? false : true;
    }
    if (!isPaidButUnservable(c, ctx, nowMs)) continue;
    out.push({
      id: c.id,
      patientId: c.patient_id,
      sessionCode: c.session_code,
      slotTime: c.slot_time,
      pincode: pin || null,
      paidAt: c.paid_at,
      createdAt: c.created_at,
      offeredAt: c.new_time_offered_at,
      reasons: unservableReasons(c, ctx, nowMs),
    });
  }
  return out;
}
