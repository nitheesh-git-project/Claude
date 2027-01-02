import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { readAllRows } from "@/lib/supabase/readAllRows";
import { parseAdminSettings, SITE_SETTINGS_SELECT } from "@/lib/adminSettings";
import { loadStatsInputs } from "@/lib/statsDataServer";
import type { BAppt, BentoInputs, BSiteVisit } from "@/lib/statsBentoInputs";
import { loadGaInput } from "@/lib/googleAnalyticsServer";
import { loadGscIndexInput, loadGscInput } from "@/lib/searchConsoleServer";
import { everyRefund, refundsByPayment, withRefunds } from "@/lib/paymentRefunds";
import { parseStatsGoalsRow } from "@/lib/statsGoals";
import { readHospitalPayoutRecords } from "@/lib/hospitalEarningsServer";
import type { PayLaterPaymentRow } from "@/lib/patientBalances";
import { owedToHospitals, owedToTherapists, paidToHospitals, paidToTherapists, type OwedProfile, type OwedSession } from "@/lib/statsOwed";

// The rows behind the Bento stats page, read with the service role (the page
// is behind its own door, not a Supabase sign-in).
//
// Every source is read on its own and becomes `null` when its read failed or
// was cut short: that widget then says "we couldn't read this one" and the
// rest of the page still shows. A partial read is never summed.
//
// Only the columns a widget counts are read. Names are read to be masked on
// the server; no email, phone, message body, address line, note or patient
// code is selected, and the trusted-patient codes themselves are never read.

type AdminClient = ReturnType<typeof createAdminClient>;
type Read<T> = { rows: T[]; truncated: boolean; error: unknown };

function rowsOrNull<T>(r: Read<T>): T[] | null {
  return r.error || r.truncated ? null : r.rows;
}

/** The newest 90 days of a log: enough for every window the page offers. */
const LOG_DAYS = 90;

const APPT_SELECT =
  "id, razorpay_payment_id, refund_id, patient_id, therapist_id, session_code, slot_time, created_at, status, payment_status, payment_terms, visit_mode, pricing_country, amount_paid_paise, amount_due_paise, list_price_paise, discount_paise, category_id, cash_collected_amount_paise, cash_collected_at, refund_status, refund_amount_paise, refunded_at, completed_at, cancelled_at, no_show, patient_rating, patient_rating_excluded, therapist_rating, therapist_rating_excluded, duration_minutes, visit_area_id, visit_city, promo_code_id, package_purchase_id, home_visit_purchase_id, therapist_payout_paid_at, pay_later_outcome, pay_later_forgiven_paise, meet_link, travel_fee_paise, home_list_price_paise, discount_source, cash_remitted_at, therapist_payout_amount_paise, therapist_share_percent_at_completion, hospital_share_percent_at_completion, hospital_id_at_completion";

type PaymentRow = NonNullable<BentoInputs["payments"]>[number] & { razorpay_payment_id: string | null };
type RefundRow = NonNullable<BentoInputs["razorpayRefunds"]>[number] & { razorpay_refund_id: string; razorpay_payment_id: string; source: string };
type ApptRow = Omit<BAppt, "visit_mode" | "has_meet_link" | "no_show" | "patient_rating_excluded" | "therapist_rating_excluded"> & OwedSession & {
  razorpay_payment_id: string | null;
  refund_id: string | null;
  visit_mode: string | null;
  meet_link: string | null;
  no_show: boolean | null;
  patient_rating_excluded: boolean | null;
  therapist_rating_excluded: boolean | null;
};

function toAppt(r: ApptRow): BAppt {
  const home = r.visit_mode === "home_visit";
  const { meet_link, ...rest } = r;
  return {
    ...rest,
    visit_mode: home ? "home_visit" : "online",
    no_show: r.no_show === true,
    patient_rating_excluded: r.patient_rating_excluded === true,
    therapist_rating_excluded: r.therapist_rating_excluded === true,
    // Whether a link exists; the link itself never leaves this function.
    has_meet_link: !!meet_link,
    visit_area_id: home ? r.visit_area_id : null,
    visit_city: home ? r.visit_city : null,
  };
}

async function safe<T>(p: PromiseLike<T>): Promise<T | null> {
  try {
    return await p;
  } catch {
    return null;
  }
}

/** Each payment with its refunds, from the map Transactions reads. When the
 *  refunds could not be read the payments pass as they are, and the one
 *  widget that shows refunds by payment says it could not be read. */
function paymentsWithRefunds(payments: PaymentRow[] | null, refunds: RefundRow[] | null, sessions: ApptRow[] | null) {
  if (!payments || !refunds) return payments;
  const map = refundsByPayment(refunds.map((r) => ({ ...r, at: r.processed_at ?? r.first_seen_at })), sessions ?? []);
  return payments.map((p) => withRefunds(p, map));
}

export async function loadBentoInputs(admin: AdminClient, nowMs: number): Promise<BentoInputs> {
  const since = new Date(nowMs - LOG_DAYS * 86_400_000).toISOString();
  const week = new Date(nowMs - 8 * 86_400_000).toISOString();
  // Google Analytics, beside the database reads rather than after them.
  const gaRead = loadGaInput(nowMs);
  const gscRead = loadGscInput(nowMs);
  const all = <T>(build: () => PromiseLike<{ data: T[] | null; error: unknown }>) =>
    safe(readAllRows<T>(build as never)).then((r) => (r ? rowsOrNull(r as Read<T>) : null));

  const [
    appointments, profiles, payments, packages, homePacks, tries, failures, razorpayRefunds,
    hospitalPaid, payLaterPool, payoutRequests, expenses, capital, balance, trustedCodes, carePlans, painAssessments,
    notes, conditionProfiles, conditionChanges, profileChanges, declined, referrals, availability, overrides, risks,
    riskRules, sweep, grievances, dataRequests, deletionsDone, adminLog, impersonations, cookies, cookiesTotal,
    cookiesAnalytics, policy, whatsappConsents, categories, areas, countryPricing, promos, waitlist, emails, whatsapp,
    webhooks, announcements, activity, testimonial, settingsRow, money, goalsRow, visits,
  ] = await Promise.all([
    all<ApptRow>(() => admin.from("appointments").select(APPT_SELECT).order("id", { ascending: true })),
    all<NonNullable<BentoInputs["profiles"]>[number] & OwedProfile>(() =>
      admin
        .from("profiles")
        .select("id, role, full_name, organization_name, created_at, approved, active, on_leave, on_leave_from, on_leave_to, admin_scope, deleted_at, specialization, revenue_share_percent, home_visit_revenue_share_percent, referred_by_hospital_id")
        .order("id", { ascending: true })
    ),
    all<PaymentRow>(() => admin.from("payments").select("razorpay_payment_id, purpose, status, amount_paise, captured_amount_paise, refunded_paise, target_appointment_id, target_package_purchase_id, target_home_visit_purchase_id, patient_id, created_at, captured_at").order("id", { ascending: true })),
    all(() => admin.from("patient_package_purchases").select("id, patient_id, category_id, session_count, sessions_used, amount_paid_paise, payment_status, paid_at, created_at, locked_therapist_id, expires_at, status, pricing_country").order("id", { ascending: true })),
    all(() => admin.from("home_visit_package_purchases").select("id, patient_id, visit_count, visits_used, amount_paid_paise, payment_status, payment_mode, paid_at, created_at, locked_therapist_id, expires_at, status").order("id", { ascending: true })),
    all(() => admin.from("checkout_payment_tries").select("patient_id, flow, outcome, created_at").gte("created_at", since).order("id", { ascending: true })),
    all(() => admin.from("payment_failure_log").select("error_reason, error_description, created_at, patient_id").gte("created_at", since).order("id", { ascending: true })),
    all<RefundRow>(() => admin.from("razorpay_refunds").select("razorpay_refund_id, razorpay_payment_id, source, amount_paise, status, appointment_id, patient_id, first_seen_at, processed_at, failed_at, gateway_created_at").order("razorpay_refund_id", { ascending: true })),
    // What a hospital has been paid, as Who to pay reads it.
    safe(readHospitalPayoutRecords(admin)),
    all<PayLaterPaymentRow>(() => admin.from("pay_later_payments").select("id, patient_id, status, unallocated_paise").eq("status", "confirmed").gt("unallocated_paise", 0).order("id", { ascending: true })),
    all(() => admin.from("therapist_payout_requests").select("therapist_id, requested_amount_paise, status, requested_at, completed_at").order("id", { ascending: true })),
    all(() => admin.from("business_expenses").select("incurred_on, category, amount_paise, cost_class").order("id", { ascending: true })),
    all(() => admin.from("capital_investments").select("amount_paise, present_value_paise").order("id", { ascending: true })),
    all(() => admin.from("balance_sheet_entries").select("as_of, side, label, amount_paise").order("id", { ascending: true })),
    // Never the code itself: who it was for (masked) and where it stands.
    all(() => admin.from("trusted_patient_codes").select("status, patient_name, created_at, redeemed_at, revoked_at, redeemed_by").order("id", { ascending: true })),
    all(() => admin.from("care_plans").select("status, created_at, accepted_at").order("id", { ascending: true })),
    all(() => admin.from("pain_assessments").select("patient_id, pain_percent, created_at").order("id", { ascending: true })),
    all<{ appointment_id: string | null }>(() => admin.from("session_notes").select("appointment_id").order("id", { ascending: true })),
    all(() => admin.from("patient_condition_profiles").select("patient_id, status, updated_at, specialty").order("id", { ascending: true })),
    all(() => admin.from("condition_change_requests").select("patient_id, status, created_at, proposed_specialty").order("id", { ascending: true })),
    // The new values stay in the database; only which fields are asked about leaves it.
    all<{ user_id: string; status: string; created_at: string; changes: Record<string, unknown> | null }>(() =>
      admin.from("profile_change_requests").select("user_id, status, created_at, changes").order("id", { ascending: true })
    ),
    all(() => admin.from("declined_applications").select("kind, reason_code, declined_at").order("id", { ascending: true })),
    all(() => admin.from("patient_referrals").select("hospital_id, status, created_at").order("id", { ascending: true })),
    // Paged in plain sight (rosterReadsPaged.test.ts): the whole clinic's template.
    safe(
      readAllRows(() =>
        admin.from("therapist_availability_template").select("therapist_id, day_of_week, hour").order("id", { ascending: true })
      )
    ).then((r) => (r ? rowsOrNull(r as Read<{ therapist_id: string; day_of_week: number; hour: number }>) : null)),
    all(() => admin.from("therapist_availability_override").select("therapist_id, date, hour, available").gte("date", new Date(nowMs - 8 * 86_400_000).toISOString().slice(0, 10)).order("id", { ascending: true })),
    all(() => admin.from("risk_signals").select("severity, status, rule_key, detected_at").order("id", { ascending: true })),
    all<{ rule_key: string; label: string }>(() => admin.from("risk_rules").select("rule_key, label").order("rule_key", { ascending: true })),
    safe(admin.from("risk_sweep_runs").select("finished_at").eq("id", 1).maybeSingle()),
    all(() => admin.from("grievances").select("reference, category, status, created_at, resolved_at").order("id", { ascending: true })),
    all(() => admin.from("data_requests").select("reference, kind, role, status, created_at, resolved_at").order("id", { ascending: true })),
    all(() => admin.from("account_deletions").select("role, deleted_at").order("user_id", { ascending: true })),
    all(() => admin.from("admin_activity_log").select("actor_id, action, created_at").gte("created_at", since).order("id", { ascending: true })),
    all(() => admin.from("admin_impersonation_sessions").select("started_at").gte("started_at", since).order("id", { ascending: true })),
    all(() => admin.from("cookie_consents").select("visitor_id, analytics, action, page_path, country, created_at").gte("created_at", since).order("id", { ascending: true })),
    safe(admin.from("cookie_consents").select("id", { count: "exact", head: true })),
    safe(admin.from("cookie_consents").select("id", { count: "exact", head: true }).eq("analytics", true)),
    all<{ user_id: string }>(() => admin.from("policy_acceptances").select("user_id").order("id", { ascending: true })),
    all(() => admin.from("whatsapp_consents").select("patient_id, choice, created_at").order("id", { ascending: true })),
    all(() => admin.from("treatment_categories").select("id, title, active, price_paise, is_default").order("id", { ascending: true })),
    all(() => admin.from("home_visit_areas").select("id, area_name, city, active").order("id", { ascending: true })),
    all(() => admin.from("country_pricing").select("country_code, currency_code, enabled, markup_percent, units_per_inr, price_rounding, rate_fetched_at").order("country_code", { ascending: true })),
    all(() => admin.from("promo_codes").select("id, code, kind, value, active, starts_at, ends_at, max_redemptions").order("id", { ascending: true })),
    // Where people asked for, never who: no name, phone or email.
    all(() => admin.from("home_visit_waitlist").select("city, pincode, status, created_at").order("id", { ascending: true })),
    all(() => admin.from("email_log").select("status, created_at").gte("created_at", week).order("id", { ascending: true })),
    all(() => admin.from("whatsapp_log").select("status, created_at").gte("created_at", week).order("id", { ascending: true })),
    all(() => admin.from("payment_webhook_events").select("received_at, processed_at, processing_error").gte("received_at", week).order("id", { ascending: true })),
    all<{ id: string; title: string; audiences: string[] | null; published_at: string | null; created_at: string }>(() =>
      admin.from("announcements").select("id, title, audiences, published_at, created_at").order("id", { ascending: true })
    ),
    all(() => admin.from("user_activity_log").select("actor_id, actor_role, actor_name, patient_name, action, created_at, amount_paise, condition_name, session_code").gte("created_at", since).order("id", { ascending: true })),
    safe(admin.from("testimonials").select("quote, rating, condition_label").eq("active", true).not("consent_recorded_at", "is", null).order("display_order", { ascending: true }).limit(1).maybeSingle()),
    safe(admin.from("site_settings").select(SITE_SETTINGS_SELECT).maybeSingle()),
    safe(loadStatsInputs(admin)),
    // The goals only: the same row holds the door's secrets, which are never read here.
    safe(admin.from("stats_door_controls").select("goal_money_paise, goal_sessions").eq("id", 1).maybeSingle()),
    all<BSiteVisit>(() => admin.from("site_visits").select("visitor_id, user_id, started_at, last_at, steps, country, city, device, source").gte("started_at", since).order("id", { ascending: true })),
  ]);

  // Announcement reach: recipients and reads for the newest few only.
  let announcementRows: BentoInputs["announcements"] = null;
  if (announcements) {
    const newest = [...announcements].sort((a, b) => Date.parse(b.published_at ?? b.created_at) - Date.parse(a.published_at ?? a.created_at)).slice(0, 12);
    const ids = newest.map((a) => a.id);
    const [recips, receipts] = ids.length
      ? await Promise.all([
          all<{ announcement_id: string }>(() => admin.from("announcement_recipients").select("announcement_id").in("announcement_id", ids).order("announcement_id", { ascending: true })),
          all<{ announcement_id: string; read_at: string | null }>(() => admin.from("announcement_receipts").select("announcement_id, read_at").in("announcement_id", ids).order("announcement_id", { ascending: true })),
        ])
      : [[], []];
    if (recips && receipts) {
      announcementRows = announcements.map((a) => ({
        ...a,
        recipients: recips.filter((r) => r.announcement_id === a.id).length,
        read: receipts.filter((r) => r.announcement_id === a.id && r.read_at).length,
      }));
    }
  }

  const settings = settingsRow && !settingsRow.error && settingsRow.data
    ? parseAdminSettings(settingsRow.data as Parameters<typeof parseAdminSettings>[0])
    : null;

  return {
    nowMs,
    visits,
    appointments: appointments ? appointments.map(toAppt) : null,
    profiles,
    payments: paymentsWithRefunds(payments, razorpayRefunds, appointments),
    packages,
    homePacks,
    books: money && money.status === "ok" ? money.inputs : null,
    tries,
    failures,
    razorpayRefunds: razorpayRefunds && appointments ? everyRefund(razorpayRefunds, appointments) : null,
    owedTherapists: appointments && profiles ? owedToTherapists(appointments, profiles, nowMs) : null,
    owedHospitals: appointments && profiles && hospitalPaid ? owedToHospitals(appointments, profiles, hospitalPaid) : null,
    paidTherapists: appointments && profiles ? paidToTherapists(appointments, profiles) : null,
    paidHospitals: hospitalPaid ? paidToHospitals(hospitalPaid) : null,
    payLaterPool,
    payoutRequests,
    expenses,
    capital,
    balance,
    trustedCodes,
    carePlans,
    painAssessments,
    notedAppointmentIds: notes ? new Set(notes.map((n) => n.appointment_id).filter((id): id is string => !!id)) : null,
    conditionProfiles,
    conditionChanges,
    profileChanges: profileChanges
      ? profileChanges.map((r) => ({ user_id: r.user_id, status: r.status, created_at: r.created_at, fields: Object.keys(r.changes ?? {}) }))
      : null,
    declined,
    referrals,
    availability,
    overrides,
    risks,
    riskRules: riskRules ? new Map(riskRules.map((r) => [r.rule_key, r.label])) : null,
    riskSweepAt: sweep && !sweep.error ? (sweep.data?.finished_at ?? null) : null,
    grievances,
    dataRequests,
    deletionsDone,
    adminLog,
    impersonations,
    cookies,
    cookiesAllTime:
      cookiesTotal && !cookiesTotal.error && cookiesAnalytics && !cookiesAnalytics.error
        ? { total: cookiesTotal.count ?? 0, analytics: cookiesAnalytics.count ?? 0 }
        : null,
    policyAcceptors: policy ? new Set(policy.map((p) => p.user_id)).size : null,
    whatsappConsents,
    categories,
    areas,
    countryPricing,
    promos,
    waitlist,
    emails,
    whatsapp,
    webhooks,
    announcements: announcementRows,
    activity,
    testimonial: testimonial && !testimonial.error && testimonial.data ? testimonial.data : null,
    settings,
    goals: goalsRow && !goalsRow.error && goalsRow.data ? (({ moneyPaise, sessions }) => ({ moneyPaise, sessions }))(parseStatsGoalsRow(goalsRow.data)) : null,
    ga: await gaRead,
    gsc: await gscRead,
    gscIndex: loadGscIndexInput(),
  } as BentoInputs;
}
