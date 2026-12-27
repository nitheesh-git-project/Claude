import { NextRequest, NextResponse } from "next/server";
import { isThemeMode } from "@/lib/deviceTheme";
import { canMakeLive, isHomeVariant, MIX_HOME_NOT_READY_MESSAGE } from "@/lib/homeVariant";
import { LIVE_CHECK_BANNER_AFTER_MAX, LIVE_CHECK_BANNER_AFTER_MIN, isLiveCheckBannerAfterMinutes } from "@/lib/liveCheckBanner";
import { PUBLIC_SECTION_TOGGLES } from "@/lib/publicSectionVisibility";
import { revalidatePath } from "next/cache";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import {
  MAX_SPLASH_BRAND_LINE_LENGTH,
  MAX_SPLASH_HOLD_SECONDS,
  MAX_SPLASH_PHRASE_LENGTH,
  MAX_SPLASH_REVISIT_MINUTES,
  MIN_SPLASH_HOLD_SECONDS,
} from "@/lib/splashScreen";
import { isContactScanMode } from "@/lib/adminSettings";
import { normaliseLicensedMeasureSelection } from "@/lib/licensedMeasures";
import { normaliseSixMinuteWalkEquationChoice } from "@/lib/sixMinuteWalkEquation";
import { CONDITION_SPECIALTY_KEYS, isConditionSpecialty } from "@/lib/conditionSpecialty";
import { MAX_MISSION_LENGTH, MAX_VISION_LENGTH } from "@/lib/mission";
import { isRunRateBasis } from "@/lib/financeMetrics";
import {
  MIN_PAY_LATER_AGED_AFTER_DAYS,
  MAX_PAY_LATER_AGED_AFTER_DAYS,
} from "@/lib/patientBalances";
import { EMAIL_RE, MAX_DEV_REACHOUT_EMAIL_LENGTH } from "@/lib/devReachout";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { SOCIAL_LINK_COLUMNS, normaliseSocialUrl, socialLinkForColumn } from "@/lib/socialLinks";
import { serverError } from "@/lib/apiError";
import { STERNAL_RULES, normaliseKeyList } from "@/lib/checkSettings";
import { CHECK_TESTS } from "@/lib/checkLibrary";
import { EXERCISE_LIBRARY } from "@/lib/exerciseLibrary";

const PUBLIC_SECTION_COLUMN_SET: ReadonlySet<string> = new Set(PUBLIC_SECTION_TOGGLES.map((t) => t.column));
const CHECK_TEST_KEYS: ReadonlySet<string> = new Set(CHECK_TESTS.map((t) => t.key));
const EXERCISE_KEYS: ReadonlySet<string> = new Set(EXERCISE_LIBRARY.map((e) => e.key));

const ALLOWED_COLUMNS = new Set([
  "therapist_suggestions_enabled",
  "auto_assign_therapist_enabled",
  "entitlement_ledger_authoritative",
  "contact_scan_mode",
  "contact_masking_enabled",
  "risk_signals_enabled",
  "care_plan_requires_approval",
  "care_plan_fast_track_enabled",
  "first_session_offer_enabled",
  "first_session_offer_type",
  "first_session_offer_value",
  "promo_codes_enabled",
  // Whether a patient who has never paid for a session is offered the code
  // field, and how their code meets the First session offer. Both sit
  // beside the master switch on Money -> Your costs.
  "promo_codes_first_timers_enabled",
  "first_session_promo_stacking",
  // Whether the booking wizard offers its Hindi switch to visitors in India.
  "booking_hindi_enabled",
  // How long a trusted patient's balance may sit before the clinic calls it
  // worth chasing. Its control lives on Money -> Patients owe rather than
  // in Settings, beside the figure it colours -- same placement, and same
  // reasoning, as promo_codes_enabled sitting beside its campaigns.
  // Whether anybody may be treated on pay-later terms at all. Off for its
  // first release, and read everywhere else in its own call failing closed.
  "pay_later_enabled",
  // Whether each pay-later booking waits for an admin's approval (owner's
  // decision, on by default). Its control sits beside the master switch.
  "pay_later_approval_required",
  "pay_later_aged_after_days",
  "pay_later_max_owed_paise",
  // Whether that ageing warning runs at all. A switch rather than a zero in
  // the number above, because zero there reads as "chase everything" to one
  // person and "never warn me" to another.
  "pay_later_age_warning_enabled",
  "invite_rewards_enabled",
  "invite_reward_paise",
  "invite_welcome_paise",
  "invite_max_rewards_per_patient",
  "care_plan_default_expiry_days",
  "care_plan_max_frequency_per_week",
  "session_timeout_minutes",
  "google_meet_enabled",
  // Whether a new session's Meet space is opened so neither party is held
  // in the waiting room. Off is the escape hatch for a Google account that
  // cannot grant the Meet scope, not a preference.
  "meet_open_access_enabled",
  "join_window_minutes",
  "join_window_after_minutes",
  "session_completed_after_minutes",
  // Minutes after a session's end time the live check banner goes by
  // itself (liveCheckBanner.ts); 0-60.
  "live_check_banner_after_minutes",
  "booking_languages",
  "enabled_intake_specialties",
  // Which licensed outcome measures the clinic has confirmed it holds a
  // licence for (Settings -> Clinical Questions). Read everywhere else in
  // its own call, failing closed (loadEnabledLicensedMeasures).
  "enabled_licensed_measures",
  // The six-minute walk's predicted-distance equation (Settings -> Clinical
  // Questions). Null is the value and the default: "not chosen yet", which
  // predicts nothing. Read elsewhere in its own call
  // (loadSixMinuteWalkEquation).
  "six_minute_walk_equation",
  // "Check, find, treat" (Settings -> Clinical Questions): the library tests
  // and home exercises the clinic has switched off, and the sternal rule
  // after open-heart surgery. Read elsewhere in their own call
  // (loadCheckSettings).
  "check_tests_off",
  "exercises_off",
  "sternal_precautions_rule",
  "package_default_validity_days",
  "package_therapist_lock_enabled",
  "package_bulk_schedule_max",
  "package_expiry_reminder_days",
  "site_name",
  "site_tagline",
  "site_description",
  "contact_email",
  "whatsapp_number",
  "contact_phone",
  "footer_copyright_text",
  // The footer's social profiles. Blank (null) is a real value: it hides
  // that network's icon. See src/lib/socialLinks.ts.
  ...SOCIAL_LINK_COLUMNS,
  // The developer credit under the footer, and the address its contact page
  // publishes. Their own screen is Settings -> Developer messages.
  "dev_contact_enabled",
  "dev_contact_email",
  // Show or hide three public sections (publicSectionVisibility.ts).
  ...PUBLIC_SECTION_TOGGLES.map((t) => t.column),
  "home_visit_enabled",
  "home_visit_cash_enabled",
  "home_visit_lead_time_hours",
  "home_visit_cancellation_refund_hours",
  "home_visit_default_validity_days",
  "home_visit_bulk_schedule_max",
  "home_visit_travel_buffer_minutes",
  "home_visit_page_heading",
  "home_visit_page_subheading",
  // Why the practice exists, and what it looks like if it succeeds. Blank
  // means "use the line in src/lib/mission.ts" -- see below.
  "mission_statement",
  "vision_statement",
  // The online twins of home_visit_lead_time_hours /
  // home_visit_cancellation_refund_hours. Same rule, same level of control:
  // changing the online refund window used to need a deploy.
  "online_booking_lead_time_hours",
  "online_cancellation_refund_hours",
  // How many failed payment tries unlock a new patient's account, and how
  // long a locked one that never paid is kept. Both ranged by a CHECK.
  "payment_tries_before_access",
  "abandoned_booking_account_days",
  // How close to an online session's start a patient may still cancel it.
  "patient_cancel_cutoff_minutes",
  // How close to an online session a patient may still move it themselves.
  "patient_reschedule_cutoff_hours",
  "booking_horizon_days",
  // Under this many hours with nobody assigned: refund or a new time.
  "unassigned_rescue_hours",
  // Drives the automatic payment-fee cost line on the Money screens.
  "payment_gateway_fee_percent",
  // How Business Health reads the same money: which cost lines count as the
  // cost of delivering a session, whether the balances this app knows join
  // the working-capital snapshot, what a session is assumed to sell for and
  // cost when modelling, and how a period is stretched to a year.
  "finance_cogs_therapist_share",
  "finance_cogs_partner_share",
  "finance_cogs_payment_fees",
  "finance_include_app_balances",
  "finance_break_even_price_paise",
  "finance_break_even_variable_cost_paise",
  "finance_run_rate_basis",
  // How long the post-logout banner stays up. 0 = until dismissed.
  "farewell_banner_seconds",
  "journey_step_seconds",
  // The opening splash: on/off, its one line, how long it holds, and how
  // long a tab must be away to earn a second greeting.
  "splash_enabled",
  "splash_brand_line",
  "splash_phrase",
  "splash_hold_seconds",
  "splash_revisit_minutes",
  // Appearance: follow the device's light/dark setting.
  "follow_device_theme",
  // Light, dark or the device (deviceTheme.ts); supersedes the switch above.
  "site_theme",
  // Which home page `/` shows: the current one or My Mix (homeVariant.ts).
  "home_variant",
]);

// The home page walkthrough's rotation pace. Neither of the numeric rules
// below fits it: 0 is legal (it means "don't rotate"), but 1 is not -- a
// one-second step is unreadable, which is a worse outcome than a widget
// that never advances. The ceiling is a typo guard.
const MIN_JOURNEY_STEP_SECONDS = 2;
const MAX_JOURNEY_STEP_SECONDS = 60;

// Bounds on the admin-managed /book language list -- not business rules so
// much as guards against a single fat-fingered paste becoming an unusable
// wall of chips on the booking page.
// The one numeric setting that is legitimately fractional -- gateway rates
// are quoted as 2%, 2.36%, and rounding to a whole number would put a
// visible error into the profit figure it feeds. Capped at 100 because a fee
// larger than the payment is not a fee, and a typo here silently changes
// what the business reports as profit.
function isValidGatewayFeePercent(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100;
}

const MAX_BOOKING_LANGUAGES = 25;
const MAX_LANGUAGE_LENGTH = 40;

// Bounds on the Brand & Contact Details text fields -- these render in the
// Navbar/Footer on every public page, so a blank or wildly long value would
// break layout there, not just look odd in the admin form.
const BRAND_TEXT_FIELDS = new Set(["site_name", "site_tagline", "footer_copyright_text"]);
const MAX_BRAND_TEXT_LENGTH = 120;
const LONG_TEXT_FIELDS = new Set(["site_description"]);
const MAX_LONG_TEXT_LENGTH = 300;
const CONTACT_FIELDS = new Set(["whatsapp_number", "contact_phone"]);
const MAX_CONTACT_LENGTH = 40;

// The /home-visit page's hero copy. Longer bounds than the brand fields --
// this is a headline and a supporting sentence on one page, not a string
// repeated in the Navbar on every page -- and blank is allowed, since
// parseAdminSettings() falls back to DEFAULT_HOME_VISIT_PAGE_* for an empty
// value rather than rendering nothing.
const HOME_VISIT_COPY_FIELDS = new Set([
  "home_visit_page_heading",
  "home_visit_page_subheading",
]);
const MAX_HOME_VISIT_HEADING_LENGTH = 120;
const MAX_HOME_VISIT_SUBHEADING_LENGTH = 300;

// The mission and the vision. Blank is a real value, as it is for
// splash_brand_line: it means "use the line in src/lib/mission.ts", which is
// how an admin undoes an edit without retyping the original out of a code
// file they cannot read. The caps match the columns' own check constraints,
// so a value the database would reject is refused here with a sentence.
const MISSION_COPY_FIELDS = new Set(["mission_statement", "vision_statement"]);

// Writes one Feature Control column on the site_settings singleton row --
// same table/pattern as /api/admin/set-ratings-visible-publicly, just
// generalized to any of this feature's columns instead of one dedicated
// route per toggle.
export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("settings");
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{
    key?: string;
    value?: unknown;
  }>(request);
  if (parseError) return parseError;
  const { key, value } = body;
  if (typeof key !== "string" || !ALLOWED_COLUMNS.has(key)) {
    return NextResponse.json({ error: "Unknown setting key" }, { status: 400 });
  }
  if (
    (key === "first_session_offer_enabled" ||
      key === "promo_codes_enabled" ||
      key === "promo_codes_first_timers_enabled" ||
      key === "booking_hindi_enabled" ||
      key === "invite_rewards_enabled" ||
      key === "care_plan_requires_approval" ||
      key === "care_plan_fast_track_enabled" ||
      key === "google_meet_enabled" ||
      key === "package_therapist_lock_enabled" ||
      key === "home_visit_enabled" ||
      key === "dev_contact_enabled" ||
      key === "home_visit_cash_enabled" ||
      key === "therapist_suggestions_enabled" ||
      key === "auto_assign_therapist_enabled" ||
      key === "entitlement_ledger_authoritative" ||
      key === "contact_masking_enabled" ||
      key === "risk_signals_enabled" ||
      key === "finance_cogs_therapist_share" ||
      key === "finance_cogs_partner_share" ||
      key === "finance_cogs_payment_fees" ||
      key === "finance_include_app_balances" ||
      key === "splash_enabled" ||
      key === "follow_device_theme" ||
      key === "pay_later_age_warning_enabled" ||
      key === "pay_later_enabled" ||
      key === "pay_later_approval_required" ||
      PUBLIC_SECTION_COLUMN_SET.has(key)) &&
    typeof value !== "boolean"
  ) {
    return NextResponse.json({ error: "value must be a boolean" }, { status: 400 });
  }
  // The two break-even overrides are the only settings in this file where
  // **null is the value**: it means "work it out from the sessions in view",
  // which is the default reading and the one an owner returns to when they
  // stop modelling. Refusing null would leave no way back from a figure typed
  // in once.
  if (
    key === "finance_break_even_price_paise" ||
    key === "finance_break_even_variable_cost_paise"
  ) {
    const cleared = value === null;
    if (
      !cleared &&
      (typeof value !== "number" ||
        !Number.isInteger(value) ||
        value < 0 ||
        value > 10_000_000_000_00)
    ) {
      return NextResponse.json(
        { error: "Enter an amount, or clear it to work it out from your own sessions." },
        { status: 400 }
      );
    }
  }
  if (key === "finance_run_rate_basis" && !isRunRateBasis(value)) {
    return NextResponse.json(
      { error: "Pick how a period is stretched to a year." },
      { status: 400 }
    );
  }
  // Matches the column's own check constraint, so a value the database
  // would reject is refused here with a sentence rather than a 500.
  if (key === "site_theme" && !isThemeMode(value)) {
    return NextResponse.json({ error: "Choose light, dark or the visitor's device." }, { status: 400 });
  }
  // Matches the column's own check constraint, like site_theme above.
  if (key === "home_variant" && !isHomeVariant(value)) {
    return NextResponse.json({ error: "Choose the current home page or the new one." }, { status: 400 });
  }
  // Nothing goes live before its videos (the owner's call): the new page
  // can be previewed but not saved as live until MIX_HOME_VIDEOS_READY.
  // Switching back to the current page is always allowed.
  if (key === "home_variant" && isHomeVariant(value) && !canMakeLive(value)) {
    return NextResponse.json({ error: MIX_HOME_NOT_READY_MESSAGE }, { status: 409 });
  }
  if (key === "contact_scan_mode" && !isContactScanMode(value)) {
    return NextResponse.json(
      { error: "Unknown checking mode." },
      { status: 400 }
    );
  }
  // Mirrors the column's own CHECK, so a value the database would reject is
  // refused here with a sentence rather than a 500. Deliberately NOT in the
  // non-negative-integer branch below: zero is legitimate for every key there
  // and is exactly what must not be accepted here -- see the constants' own
  // comment for why a zero threshold is ambiguous rather than merely small.
  if (key === "pay_later_aged_after_days") {
    if (
      typeof value !== "number" ||
      !Number.isInteger(value) ||
      value < MIN_PAY_LATER_AGED_AFTER_DAYS ||
      value > MAX_PAY_LATER_AGED_AFTER_DAYS
    ) {
      return NextResponse.json(
        {
          error: `Enter a whole number of days between ${MIN_PAY_LATER_AGED_AFTER_DAYS} and ${MAX_PAY_LATER_AGED_AFTER_DAYS}.`,
        },
        { status: 400 }
      );
    }
  }
  // Null is a real value here and is the default: blank means no ceiling,
  // exactly as before the column existed. Zero is refused rather than read as
  // "refuse every booking" -- somebody who types 0 has almost certainly
  // cleared the box, and a field that says nothing about switching the
  // feature off must not be able to.
  if (key === "pay_later_max_owed_paise") {
    const ok =
      value === null ||
      (typeof value === "number" &&
        Number.isInteger(value) &&
        value >= 1 &&
        value <= 100_000_000);
    if (!ok) {
      return NextResponse.json(
        {
          error:
            "Enter a whole number of rupees between 1 and 10,00,000, or leave it blank for no limit.",
        },
        { status: 400 }
      );
    }
  }
  if (key === "live_check_banner_after_minutes" && !isLiveCheckBannerAfterMinutes(value)) {
    return NextResponse.json(
      { error: `Enter a whole number of minutes from ${LIVE_CHECK_BANNER_AFTER_MIN} to ${LIVE_CHECK_BANNER_AFTER_MAX}.` },
      { status: 400 }
    );
  }
  if (key === "payment_gateway_fee_percent" && !isValidGatewayFeePercent(value)) {
    return NextResponse.json(
      { error: "Enter a percentage between 0 and 100." },
      { status: 400 }
    );
  }
  if (
    (key === "session_timeout_minutes" ||
      key === "join_window_minutes" ||
      key === "join_window_after_minutes" ||
      key === "package_expiry_reminder_days" ||
      // A zero travel buffer is meaningful: it means "don't pad home-visit
      // conflict checks at all", which is the correct setting for a
      // single-neighbourhood operation.
      key === "home_visit_travel_buffer_minutes" ||
      // Zero here means "no cancellation grace period" -- every
      // cancellation forfeits. A real (if harsh) policy, so not excluded.
      key === "home_visit_cancellation_refund_hours" ||
      // Same two rules on the online side. Zero lead time is legitimate
      // here in a way it isn't for a home visit -- an online session needs
      // a free therapist, not a therapist who can physically arrive -- and
      // zero refund hours is the same harsh-but-real policy as above.
      key === "online_booking_lead_time_hours" ||
      key === "online_cancellation_refund_hours" ||
      // Zero means "leave the goodbye banner up until someone dismisses
      // it", which is what it did before it was configurable.
      key === "farewell_banner_seconds") &&
    (typeof value !== "number" || !Number.isInteger(value) || value < 0)
  ) {
    return NextResponse.json(
      { error: "value must be a non-negative whole number" },
      { status: 400 }
    );
  }
  // Matches the column's own check constraint, so a value the database
  // would reject is refused here with a sentence rather than a 500.
  if (key === "farewell_banner_seconds" && typeof value === "number" && value > 300) {
    return NextResponse.json(
      { error: "Keep this to 300 seconds or less." },
      { status: 400 }
    );
  }
  // Matches each column's CHECK, so an out-of-range value is a sentence
  // rather than a 500.
  if (key === "payment_tries_before_access" || key === "abandoned_booking_account_days") {
    const [min, max] = key === "payment_tries_before_access" ? [1, 10] : [1, 90];
    if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
      return NextResponse.json(
        { error: `Choose a whole number from ${min} to ${max}.` },
        { status: 400 }
      );
    }
  }
  if (key === "patient_cancel_cutoff_minutes") {
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 1440) {
      return NextResponse.json(
        { error: "Choose a whole number of minutes from 0 to 1440." },
        { status: 400 }
      );
    }
  }
  if (key === "booking_horizon_days") {
    if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 365) {
      return NextResponse.json(
        { error: "Choose a whole number of days from 1 to 365." },
        { status: 400 }
      );
    }
  }
  if (key === "patient_reschedule_cutoff_hours") {
    if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 168) {
      return NextResponse.json(
        { error: "Choose a whole number of hours from 1 to 168." },
        { status: 400 }
      );
    }
  }
  if (key === "unassigned_rescue_hours") {
    if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 48) {
      return NextResponse.json(
        { error: "Choose a whole number of hours from 1 to 48." },
        { status: 400 }
      );
    }
  }
  if (key === "journey_step_seconds") {
    if (
      typeof value !== "number" ||
      !Number.isInteger(value) ||
      (value !== 0 &&
        (value < MIN_JOURNEY_STEP_SECONDS || value > MAX_JOURNEY_STEP_SECONDS))
    ) {
      return NextResponse.json(
        {
          error: `value must be 0 (no auto-advance) or between ${MIN_JOURNEY_STEP_SECONDS} and ${MAX_JOURNEY_STEP_SECONDS} seconds`,
        },
        { status: 400 }
      );
    }
  }
  // The splash's own three values. The hold is the one timing in this file
  // that is legitimately fractional -- a second and a half is the point of
  // it, and rounding to whole seconds would make the only two useful
  // settings 1 and 2. Zero minutes away is legal and means "greet the first
  // load of a tab only"; there is deliberately no value meaning "greet on
  // every tab focus", which would splash over a checkout in progress.
  if (key === "splash_hold_seconds") {
    if (
      typeof value !== "number" ||
      !Number.isFinite(value) ||
      value < MIN_SPLASH_HOLD_SECONDS ||
      value > MAX_SPLASH_HOLD_SECONDS
    ) {
      return NextResponse.json(
        {
          error: `Hold must be between ${MIN_SPLASH_HOLD_SECONDS} and ${MAX_SPLASH_HOLD_SECONDS} seconds.`,
        },
        { status: 400 }
      );
    }
  }
  if (key === "splash_revisit_minutes") {
    if (
      typeof value !== "number" ||
      !Number.isInteger(value) ||
      value < 0 ||
      value > MAX_SPLASH_REVISIT_MINUTES
    ) {
      return NextResponse.json(
        {
          error: `Use 0 for first load only, or up to ${MAX_SPLASH_REVISIT_MINUTES} minutes.`,
        },
        { status: 400 }
      );
    }
  }

  // Unlike the timers above, these two are a divisor and a loop bound
  // downstream (per-session validity math, the bulk scheduler's date
  // limit) -- zero is meaningless for either, so they're held to > 0
  // rather than >= 0, matching the DB check constraints on the matching
  // site_settings columns.
  if (
    (key === "package_default_validity_days" ||
      key === "package_bulk_schedule_max" ||
      key === "home_visit_default_validity_days" ||
      key === "home_visit_bulk_schedule_max" ||
      // Zero would mark a session finished the moment it was due to start,
      // so this one is held to at least a minute like the bounds above.
      key === "session_completed_after_minutes" ||
      // A zero-hour lead time would let someone book a visit for a slot
      // that has already started, with no chance of a therapist reaching
      // the address -- the whole point of this setting being separate from
      // the online lead time is that travel takes real hours.
      key === "home_visit_lead_time_hours" ||
      // A zero-day expiry would lapse a recommendation the moment it was
      // written, so the patient would never see one.
      key === "care_plan_default_expiry_days") &&
    (typeof value !== "number" || !Number.isInteger(value) || value < 1)
  ) {
    return NextResponse.json({ error: "value must be a positive whole number" }, { status: 400 });
  }

  // A week has seven days, so a frequency cap outside 1-7 is not a
  // stricter rule, it is a typo.
  if (
    key === "care_plan_max_frequency_per_week" &&
    (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 7)
  ) {
    return NextResponse.json(
      { error: "value must be a whole number between 1 and 7" },
      { status: 400 }
    );
  }

  // The offer's own two columns. Bounded here as well as by their CHECK
  // constraints, because a misconfigured discount is the one setting on this
  // route that changes what somebody is charged -- and "50" typed into a
  // field that wanted paise is a fifty-paise session.
  if (
    key === "first_session_offer_type" &&
    value !== "fixed" &&
    value !== "percent"
  ) {
    return NextResponse.json(
      { error: "value must be 'fixed' or 'percent'" },
      { status: 400 }
    );
  }
  if (key === "first_session_promo_stacking" && value !== "largest" && value !== "combine") {
    return NextResponse.json(
      { error: "value must be 'largest' or 'combine'" },
      { status: 400 }
    );
  }
  // Zero is meaningful for all three: an invite half set to zero is a half
  // the clinic is not paying, and a reward ceiling of zero stops new invites
  // being claimed without switching the feature off for the ones already
  // promised.
  if (
    (key === "invite_reward_paise" ||
      key === "invite_welcome_paise" ||
      key === "invite_max_rewards_per_patient") &&
    (typeof value !== "number" || !Number.isInteger(value) || value < 0)
  ) {
    return NextResponse.json(
      { error: "value must be a non-negative whole number" },
      { status: 400 }
    );
  }
  if (
    key === "first_session_offer_value" &&
    (typeof value !== "number" || !Number.isInteger(value) || value < 1)
  ) {
    return NextResponse.json(
      { error: "value must be a positive whole number" },
      { status: 400 }
    );
  }

  // Normalized here rather than trusted from the client: this list is
  // rendered as-is to every visitor on /book, and it's the one setting
  // whose value is free text instead of a bounded number/boolean.
  let nextValue = value;
  if (key === "booking_languages") {
    if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) {
      return NextResponse.json({ error: "value must be an array of strings" }, { status: 400 });
    }
    const seen = new Set<string>();
    const languages: string[] = [];
    for (const entry of value as string[]) {
      const trimmed = entry.trim();
      if (!trimmed || seen.has(trimmed.toLowerCase())) continue;
      if (trimmed.length > MAX_LANGUAGE_LENGTH) {
        return NextResponse.json(
          { error: `Language names must be ${MAX_LANGUAGE_LENGTH} characters or fewer.` },
          { status: 400 }
        );
      }
      seen.add(trimmed.toLowerCase());
      languages.push(trimmed);
    }
    if (languages.length === 0) {
      return NextResponse.json(
        { error: "Keep at least one language - booking needs something to offer." },
        { status: 400 }
      );
    }
    if (languages.length > MAX_BOOKING_LANGUAGES) {
      return NextResponse.json(
        { error: `Please keep the list to ${MAX_BOOKING_LANGUAGES} languages or fewer.` },
        { status: 400 }
      );
    }
    nextValue = languages;
  }

  // Which specialties triage offers. Normalised rather than trusted for
  // the same reason as booking_languages, plus two invariants the parser
  // in adminSettings.ts also enforces: never empty, and always containing
  // ortho. An admin who switched every type off would leave the therapist's
  // onboarding picker with nothing to pick and no way to onboard anybody.
  if (key === "enabled_intake_specialties") {
    if (!Array.isArray(value)) {
      return NextResponse.json({ error: "value must be an array" }, { status: 400 });
    }
    const picked = new Set<string>(["ortho"]);
    for (const entry of value) {
      if (!isConditionSpecialty(entry)) {
        return NextResponse.json({ error: "Unknown condition type." }, { status: 400 });
      }
      picked.add(entry);
    }
    nextValue = CONDITION_SPECIALTY_KEYS.filter((s) => picked.has(s));
  }

  // Licensed scales the clinic has switched on. Normalised against the
  // registry rather than trusted: every key must be a measure that is
  // licensed (a free measure is always on and a typo must not read as
  // saved), stored once each in registry order. Empty is the default and a
  // legitimate value -- it switches every licensed scale back off.
  if (key === "enabled_licensed_measures") {
    const selection = normaliseLicensedMeasureSelection(value);
    if (!selection.ok) {
      return NextResponse.json({ error: selection.error }, { status: 400 });
    }
    nextValue = selection.keys;
  }

  // Validated against the equation table rather than trusted: a key that
  // predicts, or null (blank and the placeholder key are normalised to it)
  // to go back to "formula not chosen yet". Never defaulted to the US
  // equation -- choosing it is a deliberate act, and this is where it is
  // recorded (setting.update, from and to).
  if (key === "six_minute_walk_equation") {
    const choice = normaliseSixMinuteWalkEquationChoice(value);
    if (!choice.ok) {
      return NextResponse.json({ error: choice.error }, { status: 400 });
    }
    nextValue = choice.value;
  }

  // Switched-off lists, normalised against the libraries rather than
  // trusted: every key must be a real test or exercise (a typo must not
  // read as saved), stored once each, sorted. Empty switches everything
  // back on.
  if (key === "check_tests_off" || key === "exercises_off") {
    const list = normaliseKeyList(value, key === "check_tests_off" ? CHECK_TEST_KEYS : EXERCISE_KEYS);
    if (!list.ok) {
      return NextResponse.json({ error: list.error }, { status: 400 });
    }
    nextValue = list.keys;
  }
  if (key === "sternal_precautions_rule") {
    if (typeof value !== "string" || !(STERNAL_RULES as readonly string[]).includes(value)) {
      return NextResponse.json({ error: "Choose strict, or keep your arms in the tube." }, { status: 400 });
    }
  }

  if (BRAND_TEXT_FIELDS.has(key) || LONG_TEXT_FIELDS.has(key) || CONTACT_FIELDS.has(key)) {
    if (typeof value !== "string" || value.trim().length === 0) {
      return NextResponse.json({ error: "value must not be blank" }, { status: 400 });
    }
    const maxLength = BRAND_TEXT_FIELDS.has(key)
      ? MAX_BRAND_TEXT_LENGTH
      : LONG_TEXT_FIELDS.has(key)
        ? MAX_LONG_TEXT_LENGTH
        : MAX_CONTACT_LENGTH;
    if (value.length > maxLength) {
      return NextResponse.json(
        { error: `Please keep this to ${maxLength} characters or fewer.` },
        { status: 400 }
      );
    }
    nextValue = value.trim();
  }

  if (HOME_VISIT_COPY_FIELDS.has(key)) {
    if (typeof value !== "string") {
      return NextResponse.json({ error: "value must be text" }, { status: 400 });
    }
    const maxLength =
      key === "home_visit_page_heading"
        ? MAX_HOME_VISIT_HEADING_LENGTH
        : MAX_HOME_VISIT_SUBHEADING_LENGTH;
    if (value.length > maxLength) {
      return NextResponse.json(
        { error: `Please keep this to ${maxLength} characters or fewer.` },
        { status: 400 }
      );
    }
    nextValue = value.trim();
  }

  // Blank is not allowed: the sheet is a full screen of teal with the
  // brand mark on it, and an empty line makes it look like a failed load
  // rather than a greeting. An admin who wants no splash turns it off.
  if (key === "splash_phrase") {
    if (typeof value !== "string" || value.trim().length === 0) {
      return NextResponse.json({ error: "value must not be blank" }, { status: 400 });
    }
    if (value.trim().length > MAX_SPLASH_PHRASE_LENGTH) {
      return NextResponse.json(
        { error: `Please keep this to ${MAX_SPLASH_PHRASE_LENGTH} characters or fewer.` },
        { status: 400 }
      );
    }
    nextValue = value.trim();
  }

  // The one text setting where blank is a real value rather than an error:
  // an empty brand line means "use the site name", which is how an admin
  // undoes an override without having to retype the site name into it.
  if (key === "splash_brand_line") {
    if (typeof value !== "string") {
      return NextResponse.json({ error: "value must be text" }, { status: 400 });
    }
    if (value.trim().length > MAX_SPLASH_BRAND_LINE_LENGTH) {
      return NextResponse.json(
        { error: `Please keep this to ${MAX_SPLASH_BRAND_LINE_LENGTH} characters or fewer.` },
        { status: 400 }
      );
    }
    nextValue = value.trim();
  }

  if (MISSION_COPY_FIELDS.has(key)) {
    if (typeof value !== "string") {
      return NextResponse.json({ error: "value must be text" }, { status: 400 });
    }
    const maxLength =
      key === "mission_statement" ? MAX_MISSION_LENGTH : MAX_VISION_LENGTH;
    if (value.trim().length > maxLength) {
      return NextResponse.json(
        { error: `Please keep this to ${maxLength} characters or fewer.` },
        { status: 400 }
      );
    }
    nextValue = value.trim();
  }

  // A social link: blank clears it (the footer stops drawing that icon),
  // anything else must be an https link on that network's own domain. The
  // stored value is the cleaned URL, so what the footer renders is exactly
  // what passed this check.
  const socialLink = socialLinkForColumn(key);
  if (socialLink) {
    const result = normaliseSocialUrl(socialLink.platform, value);
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }
    nextValue = result.value;
  }

  if (key === "contact_email") {
    if (typeof value !== "string" || !EMAIL_RE.test(value.trim())) {
      return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
    }
    nextValue = value.trim();
  }

  // The one email setting where blank is a real value: it hides the "Prefer
  // email?" row on /developer/lets-talk, which is how an owner takes an
  // address back down without having to type another one over it.
  if (key === "dev_contact_email") {
    if (typeof value !== "string") {
      return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
    }
    const trimmed = value.trim();
    if (trimmed !== "" && (trimmed.length > MAX_DEV_REACHOUT_EMAIL_LENGTH || !EMAIL_RE.test(trimmed))) {
      return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
    }
    nextValue = trimmed;
  }

  const admin = createAdminClient();

  // Read the value being replaced, then write only while it is still that
  // value. Two things come out of one extra read:
  //
  // 1. **The log records what it was.** This wrote `{ value: nextValue }`
  //    and nothing else, so the one question the settings log gets asked --
  //    "what was the refund window before somebody changed it?" -- had no
  //    answer. That is the same defect `patient.update_contact` was already
  //    corrected for, and the rule is stated in AGENTS.md: record the
  //    values, not that something changed.
  // 2. **A concurrent change is refused rather than silently lost.** Two
  //    admins on the same setting used to be last-write-wins with nothing on
  //    either screen saying so -- and these are rules that decide what
  //    patients are charged and when they may cancel, so quietly discarding
  //    one admin's decision is not a small thing.
  const { data: before, error: readError } = await admin
    .from("site_settings")
    .select(key)
    .eq("id", true)
    .maybeSingle();

  if (readError) {
    // A read that failed is not a value that was absent -- writing anyway
    // would record a `from` we never saw.
    return serverError("admin/update-setting (read)", readError);
  }

  const previousValue = (before as Record<string, unknown> | null)?.[key] ?? null;

  const claim = admin.from("site_settings").update({ [key]: nextValue }).eq("id", true);
  // `.is()` for null and `.eq()` otherwise: PostgREST renders a null filter
  // as `is.null`, and `eq.null` matches nothing at all -- which would refuse
  // every first-time save of a setting that has never been set.
  //
  // A jsonb setting is compared as its **JSON text**, never as the value
  // postgrest-js was handed. Two of these columns hold arrays --
  // `booking_languages` and `enabled_intake_specialties` -- and postgrest-js
  // renders a JS array into a Postgres *array* literal, `{ortho,neuro}`,
  // which Postgres then tries to read as json: `22P02 invalid input syntax
  // for type json, Token "ortho" is invalid`. The route answered **500** and
  // the setting could not be saved at all. `booking_languages` is
  // `not null default '["English"]'`, so its previous value is never null,
  // the `.eq()` branch always ran, and the failure was total rather than
  // occasional. Passing the serialised text keeps the compare-and-swap real
  // -- verified both ways against a live database: the correct text matches
  // the row, and a value the column does not hold still matches nothing, so
  // the stale-write 409 below is unchanged.
  const previousFilterValue =
    typeof previousValue === "object" ? JSON.stringify(previousValue) : previousValue;
  const { data: updated, error } = await (previousValue === null
    ? claim.is(key, null)
    : claim.eq(key, previousFilterValue as never)
  )
    .select("id")
    .maybeSingle();

  if (error) {
    return serverError("admin/update-setting", error);
  }

  if (!updated) {
    // Either somebody else changed this setting in the meantime, or it
    // already holds the value being written. The second is harmless, so it
    // is reported as success rather than as a conflict the admin cannot
    // act on -- a no-op save must not read as a failure.
    if (previousValue === nextValue) {
      return NextResponse.json({ success: true, unchanged: true });
    }
    return NextResponse.json(
      {
        error:
          "Someone else changed this setting a moment ago. Refresh to see what it says now before saving again.",
      },
      { status: 409 }
    );
  }

  // The old on/off switch is still read where site_theme is not (a reader
  // written before it, or a database a step behind): keep it meaning the
  // same thing. Best effort -- site_theme, saved above, is what decides.
  if (key === "site_theme") {
    await admin
      .from("site_settings")
      .update({ follow_device_theme: nextValue === "device" })
      .eq("id", true);
  }

  await recordAdminActivity(admin, adminUser.id, {
    action: "setting.update",
    targetLabel: key,
    // `from` and `to`, which is one of the five pairs readableDetails()
    // already recognises -- so the detail dialog reads this as a change
    // rather than as a bare new value.
    details: { from: previousValue, to: nextValue },
  });

  // /book is ISR-cached (revalidate = 300), so without this an edited
  // language list would take up to five minutes to reach patients. Marks
  // the path stale so the next visitor renders the new list instead.
  // Every setting /book renders at request time. It is ISR-cached
  // (revalidate = 300), so without this an edit sits behind the old page for
  // up to five minutes -- which reads as a save that failed, and on the lead
  // time and the refund window it is worse than that: the picker would go on
  // offering slots, and quoting terms, that the routes have already stopped
  // honouring.
  if (
    key === "booking_languages" ||
    key === "online_booking_lead_time_hours" ||
    key === "online_cancellation_refund_hours" ||
    key === "payment_tries_before_access" ||
    key === "promo_codes_enabled" ||
    key === "promo_codes_first_timers_enabled" ||
    key === "booking_hindi_enabled" ||
    key === "booking_horizon_days"
  ) {
    revalidatePath("/book");
  }
  // The home-visit booking page reads the booking window too.
  if (key === "booking_horizon_days") revalidatePath("/book-home-visit");

  // /home-visit is ISR-cached the same way /book is, and both the master
  // switch and the hero copy change what it renders -- including whether it
  // renders at all. The Navbar's Home Visit link is driven by the same flag
  // from the root layout, so flipping the switch also has to invalidate the
  // layout, not just this one page.
  if (HOME_VISIT_COPY_FIELDS.has(key)) {
    revalidatePath("/home-visit");
  }
  if (key === "home_visit_enabled") {
    revalidatePath("/home-visit");
    revalidatePath("/", "layout");
  }

  // The home page is ISR-cached (revalidate = 300) and reads this value at
  // render time, so without this an admin would change the pace and watch
  // the old one keep running for up to five minutes.
  if (key === "journey_step_seconds") {
    revalidatePath("/");
  }

  // Which home page is live: `/` is ISR-cached, so without this the switch
  // would take up to five minutes to show and read as a save that failed.
  if (key === "home_variant") {
    revalidatePath("/");
  }

  // The mission band on the home page and the whole top of /mission read
  // these, and both pages are ISR-cached (revalidate = 300). Without this an
  // owner rewords the sentence the site leads with and watches the old one
  // stay up for five minutes, which reads as a save that failed.
  if (MISSION_COPY_FIELDS.has(key) || PUBLIC_SECTION_COLUMN_SET.has(key)) {
    revalidatePath("/");
    revalidatePath("/mission");
  }

  // Brand & Contact Details render in the Navbar/Footer, which sit in the
  // root layout wrapping every statically-rendered page -- "layout" scope
  // invalidates the whole site's cache under it in one call, rather than
  // guessing which individual routes need a fresh copy.
  if (
    BRAND_TEXT_FIELDS.has(key) ||
    LONG_TEXT_FIELDS.has(key) ||
    CONTACT_FIELDS.has(key) ||
    key === "contact_email" ||
    // The social icons sit in the footer, in the same root layout.
    socialLink !== undefined ||
    // The developer credit is a line in the footer and two pages under
    // /developer, so it needs the same layout-wide invalidation.
    key === "dev_contact_enabled" ||
    key === "dev_contact_email" ||
    // The sign-out banner's duration is read by the root layout too, so it
    // needs the same layout-wide invalidation -- otherwise the new value
    // reaches nobody until the ISR window expires.
    key === "farewell_banner_seconds" ||
    // The opening splash is read by the root layout too -- and its boot
    // script is inlined into the HTML of every statically-rendered page
    // under it, so nothing short of layout-wide invalidation reaches them.
    key === "splash_enabled" ||
    key === "splash_brand_line" ||
    key === "splash_phrase" ||
    key === "splash_hold_seconds" ||
    key === "splash_revisit_minutes" ||
    // The appearance switch is read by the root layout too: its head script
    // decides light or dark before the first paint of every page.
    key === "follow_device_theme" ||
    key === "site_theme"
  ) {
    revalidatePath("/", "layout");
  }


  return NextResponse.json({ success: true });
}
