import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { readAllRows } from "@/lib/supabase/readAllRows";
import { loadGaInput, loadGaLive } from "@/lib/googleAnalyticsServer";
import { istDayStart } from "@/lib/statsBento";
import type { BAppt, BPayment, BSiteVisit } from "@/lib/statsBentoInputs";
import { buildLiveView, LIVE_DOT_MS, type LiveRows, type LiveView } from "@/lib/statsLive";

// Live View's rows, read with the service role behind the stats page's door.
// It is asked for every ten seconds, so it reads today's rows only, never the
// whole books as the page does (statsBentoServer.ts), and the earlier
// payments of just the people who paid today (to tell a returning one).
//
// The rule is the page's: a source that failed or was cut short is null, and
// its card says so. No name, email, phone or address line is read.

type AdminClient = ReturnType<typeof createAdminClient>;

const APPT = "id, patient_id, created_at, status, payment_status, payment_terms, visit_mode, pricing_country, discount_paise, category_id, cash_collected_amount_paise, cash_collected_at, visit_city, promo_code_id";
const PAYMENT = "purpose, status, amount_paise, captured_amount_paise, refunded_paise, target_appointment_id, target_package_purchase_id, target_home_visit_purchase_id, patient_id, created_at, captured_at";
/** Ids per request: an address longer than this is refused by some proxies. */
const IDS = 100;

export async function loadLiveView(admin: AdminClient, nowMs: number): Promise<LiveView> {
  const dayStart = istDayStart(nowMs);
  // Just after midnight "the last half hour" is still yesterday.
  const since = new Date(Math.min(dayStart, nowMs - LIVE_DOT_MS)).toISOString();
  const all = async <T>(build: () => PromiseLike<{ data: unknown[] | null; error: unknown }>): Promise<T[] | null> => {
    try {
      const r = await readAllRows<T>(build as never);
      return r.error || r.truncated ? null : r.rows;
    } catch {
      return null;
    }
  };
  /** Rows for a list of ids, a hundred at a time; one failed piece fails them all. */
  const byIds = async <T>(ids: string[], build: (some: string[]) => PromiseLike<{ data: unknown[] | null; error: unknown }>): Promise<T[] | null> => {
    const parts = await Promise.all(Array.from({ length: Math.ceil(ids.length / IDS) }, (_, i) => all<T>(() => build(ids.slice(i * IDS, (i + 1) * IDS)))));
    return parts.some((p) => p === null) ? null : (parts as T[][]).flat();
  };

  const [opened, captured, booked, cash, refunds, categories, cookies, activity, visits, gaLive, ga] = await Promise.all([
    all<BPayment & { id: string }>(() => admin.from("payments").select(`id, ${PAYMENT}`).gte("created_at", since).order("id")),
    all<BPayment & { id: string }>(() => admin.from("payments").select(`id, ${PAYMENT}`).gte("captured_at", since).order("id")),
    all<BAppt>(() => admin.from("appointments").select(APPT).gte("created_at", since).order("id")),
    all<BAppt>(() => admin.from("appointments").select(APPT).gte("cash_collected_at", since).order("id")),
    // Yesterday's too: a refund counts by when it was processed, and one can be seen the day before.
    all<NonNullable<LiveRows["razorpayRefunds"]>[number]>(() => admin.from("razorpay_refunds").select("amount_paise, status, appointment_id, patient_id, first_seen_at, processed_at, failed_at, gateway_created_at").or(`processed_at.gte.${since},first_seen_at.gte.${since}`).order("razorpay_refund_id")),
    all<{ id: string; title: string }>(() => admin.from("treatment_categories").select("id, title").order("id")),
    all<NonNullable<LiveRows["cookies"]>[number]>(() => admin.from("cookie_consents").select("visitor_id, country, created_at").gte("created_at", since).order("id")),
    all<NonNullable<LiveRows["activity"]>[number]>(() => admin.from("user_activity_log").select("actor_id, actor_role, created_at").gte("created_at", since).order("id")),
    all<BSiteVisit>(() => admin.from("site_visits").select("visitor_id, user_id, started_at, last_at, country, city").gte("last_at", since).order("id")),
    loadGaLive(),
    loadGaInput(nowMs),
  ]);

  const fresh = opened && captured ? [...opened, ...captured] : null;
  const payers = fresh && booked && cash ? [...new Set([...fresh.map((p) => p.patient_id), ...cash.map((a) => a.patient_id)].filter(Boolean))] : null;
  const [earlier, earlierCash] = payers
    ? await Promise.all([
        byIds<BPayment & { id: string }>(payers, (ids) => admin.from("payments").select(`id, ${PAYMENT}`).in("patient_id", ids).not("captured_at", "is", null).order("id")),
        byIds<BAppt>(payers, (ids) => admin.from("appointments").select(APPT).in("patient_id", ids).not("cash_collected_at", "is", null).order("id")),
      ])
    : [null, null];

  const payments = fresh && earlier ? [...new Map([...fresh, ...earlier].map((p) => [p.id, p])).values()] : null;
  const idsOf = (pick: (p: BPayment) => string | null) => [...new Set((payments ?? []).map(pick).filter((x): x is string => !!x))];
  const [paidFor, packages] = payments
    ? await Promise.all([
        byIds<BAppt>(idsOf((p) => p.target_appointment_id), (ids) => admin.from("appointments").select(APPT).in("id", ids).order("id")),
        byIds<NonNullable<LiveRows["packages"]>[number]>(idsOf((p) => p.target_package_purchase_id), (ids) => admin.from("patient_package_purchases").select("id, category_id, pricing_country").in("id", ids).order("id")),
      ])
    : [null, null];
  const appointments = booked && cash && earlierCash && paidFor ? [...new Map([...booked, ...cash, ...earlierCash, ...paidFor].map((a) => [a.id, toAppt(a)])).values()] : null;

  return buildLiveView({ payments, appointments, packages, categories, razorpayRefunds: refunds, cookies, activity, visits, gaLive, ga }, nowMs);
}

/** A home visit's city only, as the page reads it. */
function toAppt(a: BAppt): BAppt {
  const home = (a.visit_mode as string | null) === "home_visit";
  return { ...a, visit_mode: home ? "home_visit" : "online", visit_city: home ? a.visit_city : null };
}
