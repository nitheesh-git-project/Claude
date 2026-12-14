import { SOCIAL_LINKS } from "@/lib/socialLinks";
import { formatRupees } from "@/lib/formatMoney";

// What a saved setting says back to the owner.
//
// The confirmation has to name the thing that changed and its new state --
// "Home visits are on", not "Saved". A message that does not name the thing
// is a spinner that stopped: it tells somebody a request finished, which
// they could already see, and nothing about what is now true. That is the
// whole complaint this module answers -- a toggle flips, the page re-renders
// into a state that looks identical, and the person is left guessing.
//
// It lives in one module rather than at each call site for the reason
// `moneyTerms.ts` does: eight settings screens writing their own wording
// produce eight vocabularies for one product, and the screen an owner opens
// least often is the one that ends up saying "Updated successfully".
//
// The words are the clinic owner's, not the column's. `home_visit_enabled`
// is a column name; "Home visits are on" is the sentence somebody reads.

/** A setting whose value is a plain on/off. */
type BooleanSetting = { kind: "boolean"; on: string; off: string };
/** A setting carrying a number, with the unit spelled out. */
type NumberSetting = { kind: "number"; describe: (value: number) => string };
/** Anything else -- text, a list, a mode. The value is rarely worth
 *  repeating back, so most of these just name what was changed. */
type TextSetting = { kind: "text"; describe: (value: string) => string };

export type SettingMessage = BooleanSetting | NumberSetting | TextSetting;

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

export const SETTING_MESSAGES: Record<string, SettingMessage> = {
  // --- Home visits -------------------------------------------------------
  home_visit_enabled: {
    kind: "boolean",
    on: "Home visits are on. The public page, the nav link and the booking wizard are live.",
    off: "Home visits are off. The public page and the booking wizard are hidden.",
  },
  home_visit_cash_enabled: {
    kind: "boolean",
    on: "Patients can now pay the therapist at the door.",
    off: "Cash on visit is off. Home visits must be prepaid.",
  },
  pay_later_enabled: {
    kind: "boolean",
    on: "Trusted patients can now be treated first and settle afterwards.",
    off: "Nobody new can be put on pay later. Anything already owed is still owed, and can still be settled.",
  },
  pay_later_approval_required: {
    kind: "boolean",
    on: "Every pay-later booking now waits for an admin to approve it.",
    off: "Pay-later bookings now confirm like paid ones, with no approval step.",
  },
  pay_later_age_warning_enabled: {
    kind: "boolean",
    on: "Balances that sit too long will turn amber.",
    off: "Ageing warnings are off. You will still see what every patient owes.",
  },
  pay_later_aged_after_days: {
    kind: "number",
    describe: (v) =>
      `A patient who has owed for more than ${plural(v, "day", "days")} now shows as worth chasing.`,
  },
  pay_later_max_owed_paise: {
    kind: "number",
    describe: (v) =>
      v === null || v === 0
        ? "There is no limit on what a trusted patient may owe."
        : `A patient is now asked to pay now once they would owe more than ₹${formatRupees(v)}.`,
  },
  home_visit_lead_time_hours: {
    kind: "number",
    describe: (v) => `Home visits must now be booked at least ${plural(v, "hour", "hours")} ahead.`,
  },
  home_visit_cancellation_refund_hours: {
    kind: "number",
    describe: (v) =>
      `A home visit cancelled more than ${plural(v, "hour", "hours")} ahead is now refunded in full.`,
  },
  home_visit_default_validity_days: {
    kind: "number",
    describe: (v) => `New home-visit packages now last ${plural(v, "day", "days")}.`,
  },
  home_visit_bulk_schedule_max: {
    kind: "number",
    describe: (v) => `A patient can now book ${plural(v, "visit", "visits")} at a time.`,
  },
  home_visit_travel_buffer_minutes: {
    kind: "number",
    describe: (v) =>
      `Therapists now get ${plural(v, "minute", "minutes")} either side of a home visit to travel.`,
  },
  home_visit_page_heading: { kind: "text", describe: () => "The Home Visit page heading is updated." },
  home_visit_page_subheading: {
    kind: "text",
    describe: () => "The Home Visit page subheading is updated.",
  },

  // --- What the site says about itself ------------------------------------
  // Blank is a real value for both, so the sentence has to distinguish "you
  // rewrote it" from "you cleared it and it is back to the wording it
  // shipped with" -- otherwise clearing the box confirms an edit that is
  // really an undo.
  mission_statement: {
    kind: "text",
    describe: (value) =>
      value.trim().length > 0
        ? "Your mission is updated. It shows on the Home page and Our Mission."
        : "Your mission is back to the wording the site shipped with.",
  },
  vision_statement: {
    kind: "text",
    describe: (value) =>
      value.trim().length > 0
        ? "Your vision is updated. It shows on the Home page and Our Mission."
        : "Your vision is back to the wording the site shipped with.",
  },

  // --- Booking a single session -----------------------------------------
  online_booking_lead_time_hours: {
    kind: "number",
    describe: (v) => `Sessions must now be booked at least ${plural(v, "hour", "hours")} ahead.`,
  },
  online_cancellation_refund_hours: {
    kind: "number",
    describe: (v) =>
      `A session cancelled more than ${plural(v, "hour", "hours")} ahead is now refunded in full.`,
  },
  payment_tries_before_access: {
    kind: "number",
    describe: (v) =>
      `A new patient's account now unlocks after ${plural(v, "unsuccessful payment try", "unsuccessful payment tries")}.`,
  },
  patient_cancel_cutoff_minutes: {
    kind: "number",
    describe: (v) =>
      v === 0
        ? "Patients can now cancel an online session right up to its start."
        : `Patients can no longer cancel an online session in the last ${plural(v, "minute", "minutes")} before it starts.`,
  },
  patient_reschedule_cutoff_hours: {
    kind: "number",
    describe: (v) =>
      `Patients can now move an online session themselves up to ${plural(v, "hour", "hours")} before it starts, once per booking.`,
  },
  booking_horizon_days: {
    kind: "number",
    describe: (v) =>
      `Patients can now book or move a session up to ${plural(v, "day", "days")} ahead.`,
  },
  unassigned_rescue_hours: {
    kind: "number",
    describe: (v) =>
      `A session with no physiotherapist ${plural(v, "hour", "hours")} before it starts now offers the patient a refund or a new time.`,
  },
  abandoned_booking_account_days: {
    kind: "number",
    describe: (v) =>
      `Unpaid booking accounts are now deleted after ${plural(v, "day", "days")}.`,
  },
  join_window_minutes: {
    kind: "number",
    describe: (v) => `Patients can now join ${plural(v, "minute", "minutes")} before their session.`,
  },
  join_window_after_minutes: {
    kind: "number",
    describe: (v) => `The join link now stays open ${plural(v, "minute", "minutes")} after the start.`,
  },
  session_completed_after_minutes: {
    kind: "number",
    describe: (v) =>
      `A session now reads as completed ${plural(v, "minute", "minutes")} after its start time.`,
  },
  live_check_banner_after_minutes: {
    kind: "number",
    describe: (v) =>
      v === 0
        ? "The live check banner now goes at the session's end time."
        : `The live check banner now goes ${plural(v, "minute", "minutes")} after the session's end time.`,
  },
  booking_languages: { kind: "text", describe: () => "The booking languages are updated." },
  booking_hindi_enabled: {
    kind: "boolean",
    on: "Visitors in India can now read the booking steps in Hindi.",
    off: "Hindi is off. The booking steps show in English for everyone.",
  },
  google_meet_enabled: {
    kind: "boolean",
    on: "Sessions now get a Google Meet link.",
    off: "Auto-create is off. New video sessions get no calendar invite or Meet link; home visits still get their invite.",
  },
  meet_open_access_enabled: {
    kind: "boolean",
    on: "New meetings now open without a waiting room.",
    off: "New meetings keep their waiting room. Someone must let each person in.",
  },
  auto_assign_therapist_enabled: {
    kind: "boolean",
    on: "Paid sessions now assign themselves when exactly one therapist is free.",
    off: "Paid sessions now wait in the admin queue for a therapist.",
  },
  therapist_suggestions_enabled: {
    kind: "boolean",
    on: "Therapists can now propose the next session on a programme.",
    off: "Therapists can no longer propose sessions.",
  },

  // --- Programmes and recommendations -----------------------------------
  care_plan_requires_approval: {
    kind: "boolean",
    on: "Recommendations now wait for your approval before the patient sees them.",
    off: "Recommendations now reach the patient as soon as a therapist writes one.",
  },
  care_plan_fast_track_enabled: {
    kind: "boolean",
    on: "Recommendations that need no decision now reach the patient straight away; the rest still wait for you.",
    off: "Every recommendation now waits for your approval again.",
  },
  care_plan_default_expiry_days: {
    kind: "number",
    describe: (v) => `An approved recommendation now holds for ${plural(v, "day", "days")}.`,
  },
  care_plan_max_frequency_per_week: {
    kind: "number",
    describe: (v) =>
      `Clinicians can now ask for at most ${plural(v, "session", "sessions")} a week.`,
  },
  package_default_validity_days: {
    kind: "number",
    describe: (v) => `New programmes now last ${plural(v, "day", "days")}.`,
  },
  package_bulk_schedule_max: {
    kind: "number",
    describe: (v) => `A patient can now book ${plural(v, "session", "sessions")} at a time.`,
  },
  package_expiry_reminder_days: {
    kind: "number",
    describe: (v) => `Patients are now reminded ${plural(v, "day", "days")} before a programme ends.`,
  },
  package_therapist_lock_enabled: {
    kind: "boolean",
    on: "A programme now stays with the therapist who ran its first session.",
    off: "A programme's sessions can now go to any therapist.",
  },
  entitlement_ledger_authoritative: {
    kind: "boolean",
    on: "Session balances now come from the credit ledger.",
    off: "Session balances now come from the older counters.",
  },

  // --- Offers and discounts ---------------------------------------------
  first_session_offer_enabled: {
    kind: "boolean",
    on: "New patients now get money off their first session.",
    off: "The first-session offer is off. New patients pay list price.",
  },
  first_session_offer_type: {
    kind: "text",
    describe: () => "The first-session offer now takes a different kind of discount.",
  },
  first_session_offer_value: {
    kind: "number",
    describe: () => "The first-session offer amount is updated.",
  },
  promo_codes_enabled: {
    kind: "boolean",
    on: "Patients can now type a promo code at checkout.",
    off: "Promo codes are off. The code field is hidden at checkout.",
  },
  promo_codes_first_timers_enabled: {
    kind: "boolean",
    on: "New patients can now use a promo code on their first session.",
    off: "Promo codes are now for returning patients only.",
  },
  first_session_promo_stacking: {
    kind: "text",
    describe: (v) =>
      v === "combine"
        ? "A new patient's promo code now adds to the First session offer."
        : "A new patient now gets the bigger of their promo code and the First session offer.",
  },
  invite_rewards_enabled: {
    kind: "boolean",
    on: "Patients can now invite a friend and both get money off.",
    off: "Patient invites are off. Rewards already promised are still honoured.",
  },
  invite_welcome_paise: {
    kind: "number",
    describe: (v) => `An invited friend now gets ₹${formatRupees(v)} off.`,
  },
  invite_reward_paise: {
    kind: "number",
    describe: (v) => `An inviter now gets ₹${formatRupees(v)} off their next session.`,
  },
  invite_max_rewards_per_patient: {
    kind: "number",
    describe: (v) => `One patient can now earn at most ${plural(v, "reward", "rewards")}.`,
  },

  // --- Team, access and contact -----------------------------------------
  contact_masking_enabled: {
    kind: "boolean",
    on: "A patient's phone number is now masked on therapist screens.",
    off: "Therapists now see patients' full phone numbers.",
  },
  contact_scan_mode: {
    kind: "text",
    describe: (v) =>
      v === "off"
        ? "Message scanning is off. Nothing is checked or recorded."
        : v === "flag_only"
          ? "Messages are now recorded when they carry contact details, and nothing is refused."
          : "Payment handles and links are now refused, and contact details recorded.",
  },
  session_timeout_minutes: {
    kind: "number",
    describe: (v) => `People are now signed out after ${plural(v, "minute", "minutes")} of inactivity.`,
  },
  farewell_banner_seconds: {
    kind: "number",
    describe: (v) => `The goodbye message now shows for ${plural(v, "second", "seconds")}.`,
  },

  // --- Clinical ----------------------------------------------------------
  enabled_intake_specialties: {
    kind: "text",
    describe: () => "The condition types a therapist can triage into are updated.",
  },
  enabled_licensed_measures: {
    kind: "text",
    describe: () => "The licensed scales your therapists can record are updated.",
  },
  six_minute_walk_equation: {
    kind: "text",
    describe: (v) =>
      v && v !== "null"
        ? "The six-minute walk's predicted distance now uses the equation you chose."
        : "No six-minute walk equation is chosen, so no percentage of predicted is shown.",
  },
  check_tests_off: {
    kind: "text",
    describe: () => "The tests the guided check offers are updated.",
  },
  exercises_off: {
    kind: "text",
    describe: () => "The home exercises therapists can give are updated.",
  },
  sternal_precautions_rule: {
    kind: "text",
    describe: (v) =>
      v === "tube"
        ? "After open-heart surgery, arm exercises kept in the tube are now allowed."
        : "After open-heart surgery, arm exercises now stay ruled out until the surgeon's date.",
  },
  risk_signals_enabled: {
    kind: "boolean",
    on: "Risk checks are on. Findings appear on Today → Risk.",
    off: "Risk checks are off. Nothing new will be flagged.",
  },

  // --- Brand and the public site ----------------------------------------
  site_name: { kind: "text", describe: () => "Your clinic's name is updated across the site." },
  site_tagline: { kind: "text", describe: () => "Your tagline is updated." },
  site_description: { kind: "text", describe: () => "Your site description is updated." },
  contact_email: { kind: "text", describe: () => "Your contact email is updated." },
  contact_phone: { kind: "text", describe: () => "Your contact phone number is updated." },
  whatsapp_number: { kind: "text", describe: () => "Your WhatsApp number is updated." },
  footer_copyright_text: { kind: "text", describe: () => "The footer text is updated." },
  // The footer's social links. Blank is how an admin takes one down, so the
  // sentence says the icon is gone rather than that a link was "updated".
  ...Object.fromEntries(
    SOCIAL_LINKS.map((link) => [
      link.column,
      {
        kind: "text" as const,
        describe: (v: string) =>
          v.trim()
            ? `Your ${link.label} link is updated in the website footer.`
            : `The ${link.label} icon is removed from the website footer.`,
      },
    ])
  ),
  promises_section_visible: {
    kind: "boolean",
    on: "What We Promise is shown again on the home page and Our Mission.",
    off: "What We Promise is hidden from the home page and Our Mission. The promises are kept here.",
  },
  limits_section_visible: {
    kind: "boolean",
    on: "What We Will Not Do is shown again on Our Mission.",
    off: "What We Will Not Do is hidden from Our Mission. Its entries are kept here.",
  },
  testimonials_section_visible: {
    kind: "boolean",
    on: "Testimonials are shown again on the home page and Our Mission.",
    off: "Testimonials are hidden from the home page and Our Mission. The stories are kept here.",
  },
  site_theme: {
    kind: "text",
    describe: (v) =>
      v === "dark"
        ? "The whole app is now dark for every visitor."
        : v === "device"
          ? "The app now follows each visitor's device: dark on a dark device, light on a light one."
          : "The whole app is now light for every visitor.",
  },
  home_variant: {
    kind: "text",
    describe: (v) =>
      v === "mix"
        ? "The new home page is now live for every visitor. Every other page is unchanged."
        : "The current home page is live for every visitor again.",
  },
  dev_contact_enabled: {
    kind: "boolean",
    on: "Developer credit is now shown. The footer line and the contact pages are live.",
    off: "Developer credit is now hidden. The footer line is gone and the contact pages no longer open.",
  },
  dev_contact_email: {
    kind: "text",
    describe: (v) =>
      v.trim() === ""
        ? "The email row on the contact page is hidden."
        : "The email shown on the contact page is updated.",
  },
  journey_step_seconds: {
    kind: "number",
    describe: (v) =>
      v === 0
        ? "The home page walkthrough no longer rotates by itself."
        : `The home page walkthrough now moves on every ${plural(v, "second", "seconds")}.`,
  },
  splash_enabled: {
    kind: "boolean",
    on: "The opening greeting is on.",
    off: "The opening greeting is off.",
  },
  splash_brand_line: {
    kind: "text",
    describe: (v) =>
      v.trim() === ""
        ? "The greeting now uses your clinic's name."
        : "The name on the greeting is updated.",
  },
  splash_phrase: { kind: "text", describe: () => "The greeting's line is updated." },
  splash_hold_seconds: {
    kind: "number",
    describe: (v) => `The greeting now holds for ${v} ${v === 1 ? "second" : "seconds"}.`,
  },
  splash_revisit_minutes: {
    kind: "number",
    describe: (v) =>
      v === 0
        ? "The greeting now shows on a first load only."
        : `A tab away for more than ${plural(v, "minute", "minutes")} is now greeted again.`,
  },

  // --- Business Health ---------------------------------------------------
  //
  // These four switches change a *reading* of money that has already moved,
  // never the money itself -- so each sentence says which figure now reads
  // differently, rather than implying anything was charged or paid.
  finance_cogs_therapist_share: {
    kind: "boolean",
    on: "Therapists' share now counts as a cost of delivering a session, so it comes off gross profit.",
    off: "Therapists' share now counts as an overhead. Gross profit goes up; what you finally keep does not change.",
  },
  finance_cogs_partner_share: {
    kind: "boolean",
    on: "Partners' share now counts as a cost of delivering a session, so it comes off gross profit.",
    off: "Partners' share now counts as an overhead. Gross profit goes up; what you finally keep does not change.",
  },
  finance_cogs_payment_fees: {
    kind: "boolean",
    on: "Payment fees now count as a cost of delivering a session, so they come off gross profit.",
    off: "Payment fees now count as an overhead. Gross profit goes up; what you finally keep does not change.",
  },
  finance_include_app_balances: {
    kind: "boolean",
    on: "Working capital now includes what therapists are owed, cash they are holding, refunds to hand back and sessions paid for but not used.",
    off: "Working capital now shows only the figures you entered yourself.",
  },
  finance_break_even_price_paise: {
    kind: "number",
    describe: (v) =>
      v === 0
        ? "Break-even is back to using what your own sessions actually sold for."
        : `Break-even now assumes a session sells for ₹${formatRupees(v)}.`,
  },
  finance_break_even_variable_cost_paise: {
    kind: "number",
    describe: (v) =>
      v === 0
        ? "Break-even is back to using what your own sessions actually cost to deliver."
        : `Break-even now assumes a session costs ₹${formatRupees(v)} to deliver.`,
  },
  finance_run_rate_basis: {
    kind: "text",
    describe: (v) =>
      v === "weekly"
        ? "Run rate now reads this period as a week and multiplies by 52."
        : v === "monthly"
        ? "Run rate now reads this period as a month and multiplies by 12."
        : v === "quarterly"
        ? "Run rate now reads this period as a quarter and multiplies by 4."
        : "Run rate now stretches whatever dates you pick out to a full year.",
  },
};

/**
 * The sentence for one saved setting, or a plain fallback.
 *
 * The fallback exists so a setting added without an entry still confirms
 * *something* rather than silently going back to the behaviour this module
 * replaced -- but `settingMessages.test.ts` fails when a key the UI writes
 * has no entry, so reaching it means somebody skipped a step rather than
 * that the fallback is the design.
 */
export function settingSavedMessage(key: string, value: unknown): string {
  const entry = SETTING_MESSAGES[key];
  if (!entry) return "Saved.";

  if (entry.kind === "boolean") {
    return value ? entry.on : entry.off;
  }
  if (entry.kind === "number") {
    const n = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(n)) return "Saved.";
    return entry.describe(n);
  }
  return entry.describe(typeof value === "string" ? value : String(value ?? ""));
}
