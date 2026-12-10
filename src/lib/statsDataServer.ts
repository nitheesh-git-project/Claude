import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { readAllRows } from "@/lib/supabase/readAllRows";
import { parseAdminSettings, SITE_SETTINGS_SELECT } from "@/lib/adminSettings";
import type { MoneyRates } from "@/lib/adminMetrics";
import type { ExpenseRow } from "@/lib/operatingCosts";
import { statsRangeBounds, type StatsAppointment, type StatsInputs, type StatsPatient, type StatsRangeKey } from "@/lib/statsOverview";
import type { StatsCatalogInputs, StatsHealthInputs, StatsTrustInputs } from "@/lib/statsCatalogTrustHealth";
import { readCheckoutSpeed } from "@/lib/checkoutSpeedServer";
import type { StatsActivity, StatsCategory, StatsPeopleInputs, StatsProfile } from "@/lib/statsPeopleSessions";

// The rows behind the stats page, read with the service role (the page is
// behind its own door, not behind a Supabase sign-in).
//
// They are the rows Admin -> Money -> Summary sums, prepared the way the
// admin dashboard prepares them -- the same rate maps, the same home-visit
// rule, the same "share base only on completed sessions" merge -- so that a
// figure here and its twin in the back office are the same number. The
// difference is the reading: the admin page reads each newer column on its
// own so one missing migration blanks one figure; this page reads them
// together, and any failed or cut-short read is "we couldn't read the
// figures", never a smaller total. A stats page that is quietly wrong is
// worse than one that says it could not look.

type AppointmentRow = {
  id: string;
  slot_time: string | null;
  status: string;
  payment_status: string;
  amount_paid_paise: number | null;
  amount_due_paise: number | null;
  payment_terms: string | null;
  category_id: string | null;
  therapist_id: string | null;
  patient_id: string;
  created_at: string;
  paid_at: string | null;
  no_show: boolean | null;
  refund_status: string | null;
  refund_amount_paise: number | null;
  refunded_at: string | null;
  patient_rating: number | null;
  patient_rating_excluded: boolean | null;
  visit_mode: string | null;
  travel_fee_paise: number | null;
  payment_method: string | null;
  therapist_share_percent_at_completion: number | null;
  hospital_share_percent_at_completion: number | null;
  hospital_id_at_completion: string | null;
  list_price_paise: number | null;
  home_list_price_paise: number | null;
  discount_paise: number | null;
  discount_source: string | null;
  duration_minutes: number | null;
  visit_area_id: string | null;
  promo_code_id: string | null;
  meet_link: string | null;
};

const APPOINTMENT_SELECT =
  "id, slot_time, status, payment_status, amount_paid_paise, amount_due_paise, payment_terms, category_id, therapist_id, patient_id, created_at, paid_at, no_show, refund_status, refund_amount_paise, refunded_at, patient_rating, patient_rating_excluded, visit_mode, travel_fee_paise, payment_method, therapist_share_percent_at_completion, hospital_share_percent_at_completion, hospital_id_at_completion, list_price_paise, home_list_price_paise, discount_paise, discount_source, duration_minutes, visit_area_id, promo_code_id, meet_link";

type ProfileRow = {
  id: string;
  role: string;
  revenue_share_percent: number | null;
  home_visit_revenue_share_percent: number | null;
  referred_by_hospital_id: string | null;
  active: boolean | null;
  approved: boolean | null;
  created_at: string | null;
};

export type StatsDataRead =
  | { status: "ok"; inputs: StatsInputs; people: StatsPeopleInputs }
  | { status: "unreadable" };

/** How many of the newest activity-log rows the Live tab reads. */
const ACTIVITY_ROWS = 40;

/** One appointment row, shaped as the admin dashboard hands it to the Money maths. */
export function toStatsAppointment(r: AppointmentRow): StatsAppointment {
  const homeVisit = r.visit_mode === "home_visit";
  return {
    id: r.id,
    slot_time: r.slot_time,
    status: r.status,
    payment_status: r.payment_status,
    amount_paid_paise: r.amount_paid_paise,
    amount_due_paise: r.amount_due_paise,
    payment_terms: r.payment_terms,
    category_id: r.category_id,
    therapist_id: r.therapist_id,
    patient_id: r.patient_id,
    created_at: r.created_at,
    paid_at: r.paid_at,
    no_show: r.no_show === true,
    refund_status: r.refund_status,
    refund_amount_paise: r.refund_amount_paise,
    refunded_at: r.refunded_at,
    patient_rating: r.patient_rating,
    patient_rating_excluded: r.patient_rating_excluded,
    // An online session is always card/UPI through the gateway; only a home
    // visit carries a travel fee or can be settled in cash (as the admin page).
    visit_mode: homeVisit ? "home_visit" : "online",
    travel_fee_paise: homeVisit ? r.travel_fee_paise : null,
    payment_method: homeVisit ? r.payment_method : null,
    therapist_share_percent_at_completion: r.therapist_share_percent_at_completion,
    hospital_share_percent_at_completion: r.hospital_share_percent_at_completion,
    hospital_id_at_completion: r.hospital_id_at_completion,
    list_price_paise: r.list_price_paise,
    // The Indian list price a foreign-priced session is shared on is merged
    // onto completed sessions only, as the admin page merges it.
    home_list_price_paise: r.status === "completed" ? r.home_list_price_paise : null,
    discount_paise: r.discount_paise,
    discount_source: r.discount_source,
    duration_minutes: r.duration_minutes,
    visit_area_id: homeVisit ? r.visit_area_id : null,
    promo_code_id: r.promo_code_id,
    // Whether a link exists; the link itself never leaves this function.
    has_meet_link: !!r.meet_link,
    // Not read on this page.
    concern: null,
    razorpay_payment_id: null,
    therapist_payout_paid_at: null,
    therapist_payout_amount_paise: null,
    therapist_payout_method: null,
    therapist_payout_note: null,
    patient_feedback: null,
    therapist_rating: null,
    therapist_feedback: null,
  } as StatsAppointment;
}

/** The three rate maps moneyByBucketFor reads, built exactly as the admin page builds them. */
export function moneyRatesFor(profiles: ProfileRow[]): MoneyRates {
  const therapists = profiles.filter((p) => p.role === "therapist");
  const hospitals = profiles.filter((p) => p.role === "hospital");
  const patients = profiles.filter((p) => p.role === "patient");

  const therapistSharePercent: Record<string, number> = {};
  const therapistHomeVisitSharePercent: Record<string, number> = {};
  for (const t of therapists) {
    if (t.revenue_share_percent !== null && t.revenue_share_percent !== undefined) {
      therapistSharePercent[t.id] = t.revenue_share_percent;
    }
    if (t.home_visit_revenue_share_percent !== null && t.home_visit_revenue_share_percent !== undefined) {
      therapistHomeVisitSharePercent[t.id] = t.home_visit_revenue_share_percent;
    }
  }

  const hospitalShare = new Map(
    hospitals
      .filter((h) => h.revenue_share_percent !== null && h.revenue_share_percent !== undefined)
      .map((h) => [h.id, h.revenue_share_percent as number])
  );
  const hospitalActive = new Map(hospitals.map((h) => [h.id, h.active !== false]));
  const patientHospitalSharePercent: Record<string, number> = {};
  const hospitalReferredPatientIds: Record<string, true> = {};
  for (const p of patients) {
    if (!p.referred_by_hospital_id) continue;
    hospitalReferredPatientIds[p.id] = true;
    const share = hospitalShare.get(p.referred_by_hospital_id);
    if (share === undefined) continue;
    // A suspended partner earns nothing going forward: an explicit 0%, not "unknown".
    patientHospitalSharePercent[p.id] = (hospitalActive.get(p.referred_by_hospital_id) ?? true) ? share : 0;
  }

  return { therapistSharePercent, patientHospitalSharePercent, hospitalReferredPatientIds, therapistHomeVisitSharePercent };
}

export async function loadStatsInputs(admin: ReturnType<typeof createAdminClient>): Promise<StatsDataRead> {
  try {
    const [appointments, profiles, purchases, expenses, settings, categories, activity] = await Promise.all([
      readAllRows<AppointmentRow>(() =>
        admin.from("appointments").select(APPOINTMENT_SELECT).order("id", { ascending: true })
      ),
      readAllRows<ProfileRow>(() =>
        admin
          .from("profiles")
          .select("id, role, revenue_share_percent, home_visit_revenue_share_percent, referred_by_hospital_id, active, approved, created_at")
          .in("role", ["patient", "therapist", "hospital"])
          .order("id", { ascending: true })
      ),
      readAllRows<{ category_id: string; payment_status: string; amount_paid_paise: number | null; paid_at: string | null }>(
        () =>
          admin
            .from("patient_package_purchases")
            .select("id, category_id, payment_status, amount_paid_paise, paid_at")
            .order("id", { ascending: true })
      ),
      readAllRows<ExpenseRow>(() =>
        admin
          .from("business_expenses")
          .select("id, incurred_on, category, description, amount_paise")
          .order("id", { ascending: true })
      ),
      admin.from("site_settings").select(SITE_SETTINGS_SELECT).maybeSingle(),
      readAllRows<StatsCategory>(() =>
        admin.from("treatment_categories").select("id, title").order("id", { ascending: true })
      ),
      // The Live feed: the newest rows only, and only what it says, never who.
      admin
        .from("user_activity_log")
        .select("actor_role, action, created_at")
        .order("created_at", { ascending: false })
        .limit(ACTIVITY_ROWS),
    ]);

    for (const read of [appointments, profiles, purchases, expenses, categories]) {
      if (read.error || read.truncated) return { status: "unreadable" };
    }
    // The gateway fee is a setting: unreadable is "we couldn't check", not the default.
    if (settings.error || activity.error) return { status: "unreadable" };
    const adminSettings = parseAdminSettings(settings.data as Parameters<typeof parseAdminSettings>[0]);

    const patients: StatsPatient[] = profiles.rows
      .filter((p) => p.role === "patient")
      .map((p) => ({ id: p.id, created_at: p.created_at, referred: !!p.referred_by_hospital_id }));
    const statsAppointments = appointments.rows.map(toStatsAppointment);

    return {
      status: "ok",
      people: {
        appointments: statsAppointments,
        patients,
        profiles: profiles.rows.map((p): StatsProfile => ({ role: p.role, approved: p.approved, active: p.active })),
        categories: categories.rows,
        activity: (activity.data ?? []) as StatsActivity[],
      },
      inputs: {
        appointments: statsAppointments,
        patients,
        packagePurchases: purchases.rows,
        expenses: expenses.rows,
        rates: moneyRatesFor(profiles.rows),
        gatewayFeePercent: adminSettings.paymentGatewayFeePercent,
      },
    };
  } catch {
    return { status: "unreadable" };
  }
}

// ---------------------------------------------------------------------------
// Catalog, Trust and Health: each tab reads its own tables, and only when it
// is the tab being shown. The same rule as above -- any failed or cut-short
// read is "we couldn't read the figures", never a smaller count.

type AdminClient = ReturnType<typeof createAdminClient>;

type Read<T> = { rows: T[]; truncated: boolean; error: unknown };

function allOk(...reads: Read<unknown>[]): boolean {
  return reads.every((r) => !r.error && !r.truncated);
}

export async function loadStatsCatalogInputs(
  admin: AdminClient,
  appointments: StatsAppointment[]
): Promise<StatsCatalogInputs | null> {
  try {
    const [categories, areas, countries, promos, waitlist] = await Promise.all([
      readAllRows<StatsCatalogInputs["categories"][number]>(() =>
        admin.from("treatment_categories").select("id, title, active").order("id", { ascending: true })
      ),
      readAllRows<StatsCatalogInputs["areas"][number]>(() =>
        admin.from("home_visit_areas").select("id, area_name, city, active").order("id", { ascending: true })
      ),
      readAllRows<StatsCatalogInputs["countries"][number]>(() =>
        admin.from("country_pricing").select("country_code, enabled").order("country_code", { ascending: true })
      ),
      readAllRows<StatsCatalogInputs["promos"][number]>(() =>
        admin.from("promo_codes").select("id, code, active, starts_at, ends_at").order("id", { ascending: true })
      ),
      // Status and date only: who joined the waitlist never leaves the database.
      readAllRows<StatsCatalogInputs["waitlist"][number]>(() =>
        admin.from("home_visit_waitlist").select("status, created_at").order("id", { ascending: true })
      ),
    ]);
    if (!allOk(categories, areas, countries, promos, waitlist)) return null;
    return {
      appointments,
      categories: categories.rows,
      areas: areas.rows,
      countries: countries.rows,
      promos: promos.rows,
      waitlist: waitlist.rows,
    };
  } catch {
    return null;
  }
}

export async function loadStatsTrustInputs(admin: AdminClient): Promise<StatsTrustInputs | null> {
  try {
    // Only the columns that are counted: no name, email, message or note is read.
    const [risks, grievances, dataRequests, deletions, trustedCodes, cookieConsents, whatsappConsents] = await Promise.all([
      readAllRows<StatsTrustInputs["risks"][number]>(() =>
        admin.from("risk_signals").select("severity, status, detected_at").order("id", { ascending: true })
      ),
      readAllRows<StatsTrustInputs["grievances"][number]>(() =>
        admin.from("grievances").select("category, status, created_at, resolved_at").order("id", { ascending: true })
      ),
      readAllRows<StatsTrustInputs["dataRequests"][number]>(() =>
        admin.from("data_requests").select("kind, status, created_at, resolved_at").order("id", { ascending: true })
      ),
      readAllRows<StatsTrustInputs["deletions"][number]>(() =>
        admin.from("account_deletions").select("reason, deleted_at").order("user_id", { ascending: true })
      ),
      readAllRows<StatsTrustInputs["trustedCodes"][number]>(() =>
        admin.from("trusted_patient_codes").select("status").order("id", { ascending: true })
      ),
      readAllRows<StatsTrustInputs["cookieConsents"][number]>(() =>
        admin.from("cookie_consents").select("action, created_at").order("id", { ascending: true })
      ),
      readAllRows<StatsTrustInputs["whatsappConsents"][number]>(() =>
        admin.from("whatsapp_consents").select("patient_id, choice, created_at").order("id", { ascending: true })
      ),
    ]);
    if (!allOk(risks, grievances, dataRequests, deletions, trustedCodes, cookieConsents, whatsappConsents)) return null;
    return {
      risks: risks.rows,
      grievances: grievances.rows,
      dataRequests: dataRequests.rows,
      deletions: deletions.rows,
      trustedCodes: trustedCodes.rows,
      cookieConsents: cookieConsents.rows,
      whatsappConsents: whatsappConsents.rows,
    };
  } catch {
    return null;
  }
}

export async function loadStatsHealthInputs(
  admin: AdminClient,
  appointments: StatsAppointment[],
  range: StatsRangeKey,
  nowMs: number
): Promise<StatsHealthInputs | null> {
  try {
    const since = new Date(statsRangeBounds(range, nowMs).fromMs).toISOString();
    // The message logs are the biggest tables here, so only the range is read,
    // and only the status -- never who a message went to.
    const [emails, whatsapp, tries, failures, sweep, speed] = await Promise.all([
      readAllRows<{ status: string }>(() =>
        admin.from("email_log").select("status").gte("created_at", since).order("id", { ascending: true })
      ),
      readAllRows<{ status: string }>(() =>
        admin.from("whatsapp_log").select("status").gte("created_at", since).order("id", { ascending: true })
      ),
      readAllRows<{ outcome: string }>(() =>
        admin.from("checkout_payment_tries").select("outcome").gte("created_at", since).order("id", { ascending: true })
      ),
      admin.from("payment_failure_log").select("id", { count: "exact", head: true }).gte("created_at", since),
      admin.from("risk_sweep_runs").select("finished_at, complete").eq("id", 1).maybeSingle(),
      readCheckoutSpeed(admin, nowMs),
    ]);
    if (!allOk(emails, whatsapp, tries)) return null;
    if (failures.error || sweep.error) return null;
    return {
      appointments,
      emails: emails.rows,
      whatsapp: whatsapp.rows,
      paymentTries: tries.rows,
      paymentFailures: failures.count ?? 0,
      // An unreadable timing table is "can't tell", which the check says itself.
      checkoutSpeed: speed,
      sweep: sweep.data ? { finished_at: sweep.data.finished_at, complete: sweep.data.complete === true } : null,
    };
  } catch {
    return null;
  }
}
