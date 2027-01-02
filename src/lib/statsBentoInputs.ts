// The rows the Bento stats page reads, as plain types. Each source is `null`
// when its read failed or was cut short: the widgets that need it say "we
// couldn't read this one" and every other widget still shows -- a stats page
// that quietly sums a partial read is worse than one that says it could not.
//
// Names are read only to be masked on the server (statsBento.maskName);
// nothing here carries an email, a phone number, a message body or a code a
// patient could use.

import type { GaInput } from "./googleAnalyticsReport";
import type { GscInput } from "./searchConsoleReport";
import type { GscIndexInput } from "./searchConsoleIndex";
import type { StatsGoals } from "./statsGoals";
import type { AdminSettings } from "./adminSettings";
import type { StatsInputs } from "./statsOverview";
import type { OwedTo, PaidOut } from "./statsOwed";
import type { PayLaterPaymentRow } from "./patientBalances";
import type { VisitStep } from "./visitRecord";

export type BAppt = {
  id: string;
  patient_id: string;
  therapist_id: string | null;
  session_code: string | null;
  slot_time: string | null;
  created_at: string;
  status: string;
  payment_status: string;
  payment_terms: string | null;
  visit_mode: "online" | "home_visit";
  pricing_country: string | null;
  amount_paid_paise: number | null;
  amount_due_paise: number | null;
  list_price_paise: number | null;
  discount_paise: number | null;
  category_id: string | null;
  cash_collected_amount_paise: number | null;
  cash_collected_at: string | null;
  refund_status: string | null;
  refund_amount_paise: number | null;
  refunded_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  no_show: boolean;
  patient_rating: number | null;
  patient_rating_excluded: boolean;
  therapist_rating: number | null;
  therapist_rating_excluded: boolean;
  duration_minutes: number | null;
  visit_area_id: string | null;
  visit_city: string | null;
  promo_code_id: string | null;
  package_purchase_id: string | null;
  home_visit_purchase_id: string | null;
  therapist_payout_paid_at: string | null;
  pay_later_outcome: string | null;
  pay_later_forgiven_paise: number | null;
  has_meet_link: boolean;
};

export type BProfile = {
  id: string;
  role: string;
  /** Masked on the server before it reaches a block. */
  full_name: string | null;
  organization_name: string | null;
  created_at: string | null;
  approved: boolean | null;
  active: boolean | null;
  on_leave: boolean | null;
  on_leave_from: string | null;
  on_leave_to: string | null;
  admin_scope: string | null;
  deleted_at: string | null;
  specialization: string | null;
};

export type BPayment = {
  purpose: string;
  status: string;
  amount_paise: number;
  captured_amount_paise: number | null;
  refunded_paise: number;
  target_appointment_id: string | null;
  target_package_purchase_id: string | null;
  target_home_visit_purchase_id: string | null;
  patient_id: string;
  created_at: string;
  captured_at: string | null;
};

export type BPackage = {
  id: string;
  patient_id: string;
  category_id: string | null;
  session_count: number;
  sessions_used: number;
  amount_paid_paise: number | null;
  payment_status: string;
  paid_at: string | null;
  created_at: string;
  locked_therapist_id: string | null;
  expires_at: string | null;
  status: string;
  pricing_country: string | null;
};

export type BHomePack = {
  id: string;
  patient_id: string;
  visit_count: number;
  visits_used: number;
  amount_paid_paise: number | null;
  payment_status: string;
  payment_mode: string;
  paid_at: string | null;
  created_at: string;
  locked_therapist_id: string | null;
  expires_at: string | null;
  status: string;
};

/** One visit to the public website (site_visits). Without a visitor_id it is a time and nothing more. */
export type BSiteVisit = {
  visitor_id: string | null;
  user_id: string | null;
  started_at: string;
  last_at: string;
  steps: VisitStep[];
  country: string | null;
  city: string | null;
  device: string | null;
  source: string | null;
};

export type BActivity = {
  actor_id: string | null;
  actor_role: string;
  /** Masked on the server. */
  actor_name: string | null;
  /** Whose record it was about, when the system wrote it. Masked on the server. */
  patient_name?: string | null;
  action: string;
  created_at: string;
  amount_paise: number | null;
  condition_name: string | null;
  session_code: string | null;
};

export type BentoInputs = {
  nowMs: number;
  /** Visits to the public website, the last 90 days. */
  visits: BSiteVisit[] | null;
  appointments: BAppt[] | null;
  profiles: BProfile[] | null;
  payments: BPayment[] | null;
  packages: BPackage[] | null;
  homePacks: BHomePack[] | null;
  /** The rows Admin -> Money -> This month adds up, for profit & loss over the page's own days. */
  books: StatsInputs | null;
  tries: { patient_id: string | null; flow: string; outcome: string; created_at: string }[] | null;
  failures: { error_reason: string | null; error_description: string | null; created_at: string; patient_id: string | null }[] | null;
  razorpayRefunds: { byHand?: boolean; amount_paise: number; status: string; appointment_id: string | null; patient_id: string | null; first_seen_at: string; processed_at: string | null; failed_at: string | null; gateway_created_at: string | null }[] | null;
  /** What the clinic owes now, and what it has paid out: the back office's own
   *  sums (statsOwed.ts). Null when any read behind them failed. */
  owedTherapists: OwedTo[] | null;
  owedHospitals: OwedTo[] | null;
  paidTherapists: PaidOut[] | null;
  paidHospitals: PaidOut[] | null;
  /** Confirmed pay-later payments not yet put against a session. */
  payLaterPool: PayLaterPaymentRow[] | null;
  payoutRequests: { therapist_id: string; requested_amount_paise: number | null; status: string; requested_at: string; completed_at: string | null }[] | null;
  expenses: { incurred_on: string; category: string; amount_paise: number; cost_class: string | null }[] | null;
  capital: { amount_paise: number; present_value_paise: number | null }[] | null;
  balance: { as_of: string; side: string; label: string; amount_paise: number }[] | null;
  trustedCodes: { status: string; patient_name: string | null; created_at: string; redeemed_at: string | null; revoked_at: string | null; redeemed_by: string | null }[] | null;
  carePlans: { status: string; created_at: string; accepted_at: string | null }[] | null;
  painAssessments: { patient_id: string; pain_percent: number | null; created_at: string }[] | null;
  /** Appointments that have a session note: ids only. */
  notedAppointmentIds: Set<string> | null;
  conditionProfiles: { patient_id: string; status: string; updated_at: string | null; specialty: string | null }[] | null;
  conditionChanges: { patient_id: string; status: string; created_at: string; proposed_specialty: string | null }[] | null;
  /** The fields a request asks to change, never the new values. */
  profileChanges: { user_id: string; status: string; created_at: string; fields: string[] }[] | null;
  declined: { kind: string; reason_code: string | null; declined_at: string }[] | null;
  referrals: { hospital_id: string; status: string; created_at: string }[] | null;
  availability: { therapist_id: string; day_of_week: number; hour: number }[] | null;
  overrides: { therapist_id: string; date: string; hour: number; available: boolean }[] | null;
  risks: { severity: string; status: string; rule_key: string; detected_at: string }[] | null;
  riskRules: Map<string, string> | null;
  riskSweepAt: string | null;
  grievances: { reference: string | null; category: string; status: string; created_at: string; resolved_at: string | null }[] | null;
  dataRequests: { reference: string | null; kind: string; role: string; status: string; created_at: string; resolved_at: string | null }[] | null;
  deletionsDone: { role: string | null; deleted_at: string }[] | null;
  adminLog: { actor_id: string | null; action: string; created_at: string }[] | null;
  impersonations: { started_at: string }[] | null;
  /** The last 90 days of cookie-banner answers (one per visitor per answer). */
  cookies: { visitor_id: string; analytics: boolean; action: string; page_path: string | null; country: string | null; created_at: string }[] | null;
  cookiesAllTime: { total: number; analytics: number } | null;
  /** Google Analytics 4 (googleAnalyticsServer.ts); absent in fixtures. */
  ga?: GaInput;
  /** Google Search Console (searchConsoleServer.ts); absent in fixtures. */
  gsc?: GscInput;
  /** Which sitemap pages Google has indexed (searchConsoleServer.ts); absent in fixtures. */
  gscIndex?: GscIndexInput;
  policyAcceptors: number | null;
  whatsappConsents: { patient_id: string; choice: string; created_at: string }[] | null;
  categories: { id: string; title: string; active: boolean; price_paise: number | null; is_default: boolean | null }[] | null;
  areas: { id: string; area_name: string; city: string; active: boolean }[] | null;
  countryPricing: { country_code: string; currency_code: string; enabled: boolean; markup_percent: number; units_per_inr: number | null; price_rounding: string | null; rate_fetched_at: string | null }[] | null;
  promos: { id: string; code: string; kind: string; value: number; active: boolean; starts_at: string | null; ends_at: string | null; max_redemptions: number | null }[] | null;
  waitlist: { city: string | null; pincode: string | null; status: string; created_at: string }[] | null;
  /** The last 7 days of message log statuses. */
  emails: { status: string; created_at: string }[] | null;
  whatsapp: { status: string; created_at: string }[] | null;
  webhooks: { received_at: string; processed_at: string | null; processing_error: string | null }[] | null;
  announcements: { id: string; title: string; audiences: string[] | null; published_at: string | null; created_at: string; recipients: number; read: number }[] | null;
  /** The last 90 days of what people did in their dashboards. */
  activity: BActivity[] | null;
  testimonial: { quote: string; rating: number | null; condition_label: string | null } | null;
  settings: AdminSettings | null;
  /** This month's goals from the stats door's settings; null when that row could not be read. */
  goals: StatsGoals | null;
};
