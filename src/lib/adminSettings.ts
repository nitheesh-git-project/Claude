import {
  CONDITION_SPECIALTY_KEYS,
  DEFAULT_ENABLED_INTAKE_SPECIALTIES,
  isConditionSpecialty,
  type ConditionSpecialty,
} from "@/lib/conditionSpecialty";

import { normaliseCashLimitPaise } from "@/lib/cashHeldLimit";
import {
  DEFAULT_PROGRAMME_CONFIRMATION_HOURS,
  DEFAULT_PROGRAMME_OFFER_AFTER_HOURS,
  programmeWaitSettings,
} from "@/lib/programmeWait";
import { DEFAULT_PAYMENT_GATEWAY_FEE_PERCENT } from "@/lib/operatingCosts";
import {
  DEFAULT_SPLASH_HOLD_SECONDS,
  DEFAULT_SPLASH_PHRASE,
  DEFAULT_SPLASH_REVISIT_MINUTES,
} from "@/lib/splashScreen";
/** How hard the contact-leak scanner bites. See contactLeakScan.ts. */
export type ContactScanMode = "off" | "flag_only" | "flag_and_block";

export function isContactScanMode(value: unknown): value is ContactScanMode {
  return value === "off" || value === "flag_only" || value === "flag_and_block";
}

export type AdminSettings = {
  /** Read session balances from the credit ledger rather than the legacy counters. */
  entitlementLedgerAuthoritative: boolean;
  /** How long a therapist's recommendation stays purchasable, counted from
   *  the moment it is approved rather than written. */
  carePlanDefaultExpiryDays: number;
  /** Cap on the frequency a clinician may recommend, over the package's own rule. */
  carePlanMaxFrequencyPerWeek: number;
  /** How hard the contact-leak scanner bites on cross-role free text. */
  contactScanMode: ContactScanMode;
  /** Masks a patient's phone and hides their email on therapist surfaces. */
  contactMaskingEnabled: boolean;
  /** Whether the detector sweep runs at all. */
  riskSignalsEnabled: boolean;
  /** Assign a paid session automatically when exactly one therapist is
   *  unambiguously free for it, rather than leaving it in the admin queue.
   *  See src/lib/autoAssignTherapist.ts. */
  autoAssignTherapistEnabled: boolean;
  sessionTimeoutMinutes: number;
  /** Seconds the post-logout banner stays up. 0 = until dismissed. */
  farewellBannerSeconds: number;
  googleMeetEnabled: boolean;
  /** Whether each new session's Meet space is switched to OPEN access, so
   *  neither the patient nor the therapist has to be admitted from a waiting
   *  room. See src/lib/googleMeetSpace.ts. */
  meetOpenAccessEnabled: boolean;
  joinWindowMinutes: number;
  joinWindowAfterMinutes: number;
  // The longer boundary the join control reads: how many minutes after a
  // session's scheduled start it stops offering a call and says "Session
  // Completed" instead. Not the same thing as joinWindowAfterMinutes, which
  // is the short grace period for a late arrival.
  sessionCompletedAfterMinutes: number;
  bookingLanguages: string[];
  packageDefaultValidityDays: number;
  packageTherapistLockEnabled: boolean;
  packageBulkScheduleMax: number;
  packageExpiryReminderDays: number;
  siteName: string;
  siteTagline: string;
  siteDescription: string;
  contactEmail: string;
  whatsappNumber: string;
  contactPhone: string;
  footerCopyrightText: string;
  /** Whether the developer credit in the footer and the /developer pages are
   *  live. See src/lib/devReachout.ts. */
  devContactEnabled: boolean;
  /** The address shown on /developer/lets-talk. Blank hides that row -- no
   *  address is committed to the repo, the owner types the one to publish. */
  devContactEmail: string;
  homeVisitEnabled: boolean;
  homeVisitCashEnabled: boolean;
  homeVisitLeadTimeHours: number;
  homeVisitCancellationRefundHours: number;
  homeVisitDefaultValidityDays: number;
  homeVisitBulkScheduleMax: number;
  homeVisitTravelBufferMinutes: number;
  /** How long a patient has to choose a new time or a refund once the clinic
   *  tells them a paid home visit cannot go ahead (paidUnservableVisit.ts). */
  paidVisitResponseHours: number;
  /** The usual wait for a programme session's physiotherapist, in hours --
   *  said to the patient, and an admin's row turns amber past it. */
  programmeConfirmationHours: number;
  /** The wait after which the patient is offered a new time (programmeWait.ts). */
  programmeOfferAfterHours: number;
  /** Most cash a therapist may hold before it is flagged, in paise; null is
   *  no limit (cashHeldLimit.ts). */
  therapistCashLimitPaise: number | null;
  homeVisitPageHeading: string;
  homeVisitPageSubheading: string;
  // The online equivalents of the two home-visit rules above. They used to
  // be constants in bookingSlots.ts / pricing.ts while the home-visit ones
  // were already settings -- the same decision at two different levels of
  // control, so changing the online refund window needed a deploy. The
  // constants remain as the defaults here, so nothing moves until an admin
  // edits them.
  onlineBookingLeadTimeHours: number;
  onlineCancellationRefundHours: number;
  /** How many payment tries (sheet closed, payment failed, our error) a new
   *  patient from a booking wizard gets before their locked account is
   *  unlocked and the dashboard asks them to pay there. 1-10. */
  paymentTriesBeforeAccess: number;
  /** Days after which a locked booking account that never paid and never
   *  used up its tries is deleted by the maintenance sweep. 1-90. */
  abandonedBookingAccountDays: number;
  /** Minutes before an online session's start after which the patient can
   *  no longer cancel it themselves (src/lib/patientCancelCutoff.ts). 0-1440. */
  patientCancelCutoffMinutes: number;
  /** How many hours before an online session a patient may still move it
   *  themselves (patient_reschedule_cutoff_hours, 1-168). */
  patientRescheduleCutoffHours: number;
  /** How many days ahead a patient may book or move a session
   *  (booking_horizon_days, 1-365, default 15). */
  bookingHorizonDays: number;
  /** Payment-gateway cut of everything collected online, as a percentage.
   *  Drives the automatic cost line on the Money screens. */
  paymentGatewayFeePercent: number;
  // How long each step of the home page's "Booking to recovery" walkthrough
  // holds before the next one takes over. 0 means it doesn't advance on its
  // own -- same "0 is off" convention as sessionTimeoutMinutes.
  /** Which condition specialties triage may offer. Switching one off
   *  removes it from the therapist's onboarding picker only -- an existing
   *  profile carrying that specialty keeps rendering, or turning
   *  pediatrics off would blank live patient charts. */
  enabledIntakeSpecialties: ConditionSpecialty[];
  journeyStepSeconds: number;
  // The opening splash: whether it runs at all, the line it says, how long
  // it holds, and how long a tab must sit in the background before coming
  // back to it earns a second greeting. 0 minutes means "first load only" --
  // there is deliberately no way to configure "every time the tab is
  // focused", see splashScreen.ts.
  splashEnabled: boolean;
  /** Settings -> Public Site -> Appearance. On: the app follows the device's
   *  light/dark setting (dark-theme.css). Off: light, as it has always been. */
  followDeviceTheme: boolean;
  /** The splash's own name line. Blank means "use siteName". */
  splashBrandLine: string;
  splashPhrase: string;
  splashHoldSeconds: number;
  splashRevisitMinutes: number;
};

// The sole hardcoded language in the app, and only as the fallback for an
// unconfigured/emptied list -- the real list is admin-managed in Feature
// Control → Booking Languages. Booking must never present an empty language
// picker, so an empty stored list degrades to this rather than to nothing.
export const DEFAULT_BOOKING_LANGUAGES = ["English"];

// Brand & Contact Details' defaults -- the literal strings the Navbar,
// Footer, and checkout previously hardcoded, kept here as the fallback for
// a database that hasn't run the migration adding these columns yet.
export const DEFAULT_SITE_NAME = "MoveRestore Physiotherapy";
export const DEFAULT_SITE_TAGLINE = "Physiotherapy at home or by video";
export const DEFAULT_SITE_DESCRIPTION =
  "Licensed physiotherapists, by video or at your home, helping you move well again.";
export const DEFAULT_CONTACT_EMAIL = "hello@moverestorephysio.com";
export const DEFAULT_WHATSAPP_NUMBER = "+91 XXXXX XXXXX";
export const DEFAULT_CONTACT_PHONE = "+91 XXXXX XXXXX";
export const DEFAULT_FOOTER_COPYRIGHT_TEXT = "MoveRestore Physiotherapy. All rights reserved.";

// Home Visit's own defaults. The master switch is OFF: this feature needs
// service areas and a package catalogue configured before it means
// anything, so a database that has merely run the migration must not
// suddenly start advertising home visits it cannot staff.
export const DEFAULT_HOME_VISIT_PAGE_HEADING = "Physiotherapy at your doorstep";
export const DEFAULT_HOME_VISIT_PAGE_SUBHEADING =
  "A licensed physiotherapist visits you at home, with the same assessment and recovery plan you would get over video.";

export const DEFAULT_ADMIN_SETTINGS: AdminSettings = {
  // Off until reconciliation has been clean over real traffic.
  entitlementLedgerAuthoritative: false,
  carePlanDefaultExpiryDays: 30,
  carePlanMaxFrequencyPerWeek: 5,
  // Blocking by default. A UPI handle or a payment link in a message to a
  // patient has one purpose, and none of them is clinical.
  contactScanMode: "flag_and_block",
  contactMaskingEnabled: true,
  riskSignalsEnabled: true,
  // Off for one release: it changes what happens to a booking after money
  // has moved, so the previous behaviour stays one click away.
  autoAssignTherapistEnabled: false,
  sessionTimeoutMinutes: 0,
  // Long enough to read a one-line goodbye, short enough that the next
  // person on a shared machine never sees it.
  farewellBannerSeconds: 6,
  googleMeetEnabled: true,
  meetOpenAccessEnabled: true,
  joinWindowMinutes: 15,
  joinWindowAfterMinutes: 15,
  sessionCompletedAfterMinutes: 60,
  bookingLanguages: DEFAULT_BOOKING_LANGUAGES,
  packageDefaultValidityDays: 90,
  packageTherapistLockEnabled: true,
  packageBulkScheduleMax: 8,
  packageExpiryReminderDays: 14,
  siteName: DEFAULT_SITE_NAME,
  siteTagline: DEFAULT_SITE_TAGLINE,
  siteDescription: DEFAULT_SITE_DESCRIPTION,
  contactEmail: DEFAULT_CONTACT_EMAIL,
  whatsappNumber: DEFAULT_WHATSAPP_NUMBER,
  contactPhone: DEFAULT_CONTACT_PHONE,
  footerCopyrightText: DEFAULT_FOOTER_COPYRIGHT_TEXT,
  devContactEnabled: true,
  devContactEmail: "",
  homeVisitEnabled: false,
  homeVisitCashEnabled: true,
  // Deliberately longer than BOOKING_LEAD_TIME_HOURS (12) in
  // src/lib/bookingSlots.ts: an online session only needs a therapist to be
  // free, a home visit needs one who can physically get to the address.
  homeVisitLeadTimeHours: 24,
  homeVisitCancellationRefundHours: 24,
  homeVisitDefaultValidityDays: 90,
  homeVisitBulkScheduleMax: 8,
  homeVisitTravelBufferMinutes: 45,
  paidVisitResponseHours: 24,
  programmeConfirmationHours: DEFAULT_PROGRAMME_CONFIRMATION_HOURS,
  programmeOfferAfterHours: DEFAULT_PROGRAMME_OFFER_AFTER_HOURS,
  therapistCashLimitPaise: null,
  homeVisitPageHeading: DEFAULT_HOME_VISIT_PAGE_HEADING,
  homeVisitPageSubheading: DEFAULT_HOME_VISIT_PAGE_SUBHEADING,
  // Must stay equal to BOOKING_LEAD_TIME_HOURS and
  // CANCELLATION_FULL_REFUND_HOURS in bookingSlots.ts / pricing.ts -- those
  // constants are still the fallback for every caller that has no settings
  // row to hand, so a mismatch here would make the same rule resolve two
  // different ways depending on which path asked.
  onlineBookingLeadTimeHours: 12,
  onlineCancellationRefundHours: 24,
  paymentTriesBeforeAccess: 3,
  abandonedBookingAccountDays: 3,
  patientCancelCutoffMinutes: 15,
  patientRescheduleCutoffHours: 24,
  bookingHorizonDays: 15,
  paymentGatewayFeePercent: DEFAULT_PAYMENT_GATEWAY_FEE_PERCENT,
  // The three original types; Strength and balance care and Heart and lung
  // rehabilitation (phase 6a) are off until an admin switches them on.
  enabledIntakeSpecialties: [...DEFAULT_ENABLED_INTAKE_SPECIALTIES],
  journeyStepSeconds: 4,
  splashEnabled: true,
  followDeviceTheme: false,
  splashBrandLine: "",
  splashPhrase: DEFAULT_SPLASH_PHRASE,
  splashHoldSeconds: DEFAULT_SPLASH_HOLD_SECONDS,
  splashRevisitMinutes: DEFAULT_SPLASH_REVISIT_MINUTES,
};

// The one column list every dashboard page selects from the site_settings
// singleton before calling parseAdminSettings() below. Used to live
// copy-pasted (and slightly drifted) across seven pages -- admin, patient
// x2, therapist x2, hospital x2 -- so a new Feature Control / Session
// Manager setting silently read as its default on whichever page's copy
// forgot to list it. Every one of those pages now imports this constant
// instead. Selecting a couple of columns a given page doesn't render
// (e.g. booking_languages on the therapist dashboard) is a non-issue --
// site_settings is a single-row table, so the extra columns cost nothing
// worth special-casing per page.
// A single literal (no string concatenation) matters here, not just style:
// supabase-js parses a select string's *literal* type to infer the
// returned row shape, and the `+` operator's return type is always the
// widened `string` even when both operands are literals -- concatenating
// pieces (or .join()-ing an array) would make every
// .select(SITE_SETTINGS_SELECT) call fall back to an unusable
// GenericStringError result type instead of a real row shape.
export const SITE_SETTINGS_SELECT =
  "session_timeout_minutes, google_meet_enabled, meet_open_access_enabled, join_window_minutes, join_window_after_minutes, session_completed_after_minutes, booking_languages, package_default_validity_days, package_therapist_lock_enabled, package_bulk_schedule_max, package_expiry_reminder_days, site_name, site_tagline, site_description, contact_email, whatsapp_number, contact_phone, footer_copyright_text, dev_contact_enabled, dev_contact_email, home_visit_enabled, home_visit_cash_enabled, home_visit_lead_time_hours, home_visit_cancellation_refund_hours, home_visit_default_validity_days, home_visit_bulk_schedule_max, home_visit_travel_buffer_minutes, paid_visit_response_hours, programme_confirmation_hours, programme_offer_after_hours, therapist_cash_limit_paise, home_visit_page_heading, home_visit_page_subheading, online_booking_lead_time_hours, online_cancellation_refund_hours, patient_cancel_cutoff_minutes, patient_reschedule_cutoff_hours, booking_horizon_days, payment_tries_before_access, abandoned_booking_account_days, payment_gateway_fee_percent, farewell_banner_seconds, journey_step_seconds, splash_enabled, splash_brand_line, splash_phrase, splash_hold_seconds, splash_revisit_minutes, follow_device_theme, enabled_intake_specialties, entitlement_ledger_authoritative, care_plan_default_expiry_days, care_plan_max_frequency_per_week, contact_scan_mode, contact_masking_enabled, risk_signals_enabled, auto_assign_therapist_enabled";

type SiteSettingsRow = {
  entitlement_ledger_authoritative?: boolean | null;
  care_plan_default_expiry_days?: number | null;
  care_plan_max_frequency_per_week?: number | null;
  contact_scan_mode?: string | null;
  contact_masking_enabled?: boolean | null;
  risk_signals_enabled?: boolean | null;
  auto_assign_therapist_enabled?: boolean | null;
  session_timeout_minutes?: number | null;
  google_meet_enabled?: boolean | null;
  meet_open_access_enabled?: boolean | null;
  join_window_minutes?: number | null;
  join_window_after_minutes?: number | null;
  session_completed_after_minutes?: number | null;
  booking_languages?: unknown;
  package_default_validity_days?: number | null;
  package_therapist_lock_enabled?: boolean | null;
  package_bulk_schedule_max?: number | null;
  package_expiry_reminder_days?: number | null;
  home_visit_enabled?: boolean | null;
  home_visit_cash_enabled?: boolean | null;
  home_visit_lead_time_hours?: number | null;
  paid_visit_response_hours?: number | null;
  programme_confirmation_hours?: number | null;
  programme_offer_after_hours?: number | null;
  therapist_cash_limit_paise?: number | null;
  home_visit_cancellation_refund_hours?: number | null;
  home_visit_default_validity_days?: number | null;
  home_visit_bulk_schedule_max?: number | null;
  home_visit_travel_buffer_minutes?: number | null;
  payment_gateway_fee_percent?: number | null;
  home_visit_page_heading?: string | null;
  home_visit_page_subheading?: string | null;
  online_booking_lead_time_hours?: number | null;
  online_cancellation_refund_hours?: number | null;
  payment_tries_before_access?: number | null;
  abandoned_booking_account_days?: number | null;
  patient_cancel_cutoff_minutes?: number | null;
  patient_reschedule_cutoff_hours?: number | null;
  booking_horizon_days?: number | null;
  farewell_banner_seconds?: number | null;
  journey_step_seconds?: number | null;
  splash_enabled?: boolean | null;
  follow_device_theme?: boolean | null;
  splash_brand_line?: string | null;
  splash_phrase?: string | null;
  splash_hold_seconds?: number | null;
  splash_revisit_minutes?: number | null;
  enabled_intake_specialties?: unknown;
  site_name?: string | null;
  site_tagline?: string | null;
  site_description?: string | null;
  contact_email?: string | null;
  whatsapp_number?: string | null;
  contact_phone?: string | null;
  footer_copyright_text?: string | null;
  dev_contact_enabled?: boolean | null;
  dev_contact_email?: string | null;
};

// Normalizes the stored jsonb array: drops non-strings and blanks, trims,
// and de-duplicates case-insensitively so admin can't create two chips that
// look identical to a patient. Any shape that isn't a usable list falls
// back to DEFAULT_BOOKING_LANGUAGES.
export function parseBookingLanguages(raw: unknown): string[] {
  if (!Array.isArray(raw)) return DEFAULT_BOOKING_LANGUAGES;
  const seen = new Set<string>();
  const languages: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string") continue;
    const trimmed = entry.trim();
    if (!trimmed || seen.has(trimmed.toLowerCase())) continue;
    seen.add(trimmed.toLowerCase());
    languages.push(trimmed);
  }
  return languages.length > 0 ? languages : DEFAULT_BOOKING_LANGUAGES;
}

// Same normalisation shape as parseBookingLanguages, with two extra
// invariants that are not style points: the result is never empty, and it
// always contains ortho. An admin who could switch every specialty off
// would leave the therapist's triage picker with nothing to pick and no
// way to onboard anybody.
export function parseEnabledIntakeSpecialties(raw: unknown): ConditionSpecialty[] {
  if (!Array.isArray(raw)) return DEFAULT_ADMIN_SETTINGS.enabledIntakeSpecialties;
  const seen = new Set<ConditionSpecialty>(["ortho"]);
  for (const entry of raw) {
    if (isConditionSpecialty(entry)) seen.add(entry);
  }
  // Stable order, so the toggles and the triage picker never disagree
  // about which comes first.
  return CONDITION_SPECIALTY_KEYS.filter((s) => seen.has(s));
}

// A stored-but-blank string (e.g. a field an admin cleared and never
// re-filled) should still fall back to the default rather than rendering an
// empty brand name in the Navbar/Footer -- unlike the numeric/boolean
// settings above, `typeof === "string"` alone would accept "".
function stringOrDefault(value: string | null | undefined, fallback: string): string {
  return typeof value === "string" && value.trim().length > 0 ? value : fallback;
}

// Turns the site_settings singleton row's Feature Control / Session
// Manager columns (see schema.sql's "Admin Feature Control" and "Session
// Packages v2" sections) into a typed object, falling back to
// DEFAULT_ADMIN_SETTINGS when the row/columns are missing (e.g. the
// migration hasn't run yet). Every dashboard page calls this with its own
// regular (RLS-scoped) client -- site_settings is publicly readable -- so
// it degrades to defaults rather than erroring, matching this codebase's
// established migration-dependent-query convention.
export function parseAdminSettings(row: SiteSettingsRow | null | undefined): AdminSettings {
  return {
    entitlementLedgerAuthoritative:
      typeof row?.entitlement_ledger_authoritative === "boolean"
        ? row.entitlement_ledger_authoritative
        : DEFAULT_ADMIN_SETTINGS.entitlementLedgerAuthoritative,
    carePlanDefaultExpiryDays:
      typeof row?.care_plan_default_expiry_days === "number"
        ? row.care_plan_default_expiry_days
        : DEFAULT_ADMIN_SETTINGS.carePlanDefaultExpiryDays,
    carePlanMaxFrequencyPerWeek:
      typeof row?.care_plan_max_frequency_per_week === "number"
        ? row.care_plan_max_frequency_per_week
        : DEFAULT_ADMIN_SETTINGS.carePlanMaxFrequencyPerWeek,
    contactScanMode: isContactScanMode(row?.contact_scan_mode)
      ? row.contact_scan_mode
      : DEFAULT_ADMIN_SETTINGS.contactScanMode,
    contactMaskingEnabled:
      typeof row?.contact_masking_enabled === "boolean"
        ? row.contact_masking_enabled
        : DEFAULT_ADMIN_SETTINGS.contactMaskingEnabled,
    riskSignalsEnabled:
      typeof row?.risk_signals_enabled === "boolean"
        ? row.risk_signals_enabled
        : DEFAULT_ADMIN_SETTINGS.riskSignalsEnabled,
    autoAssignTherapistEnabled:
      typeof row?.auto_assign_therapist_enabled === "boolean"
        ? row.auto_assign_therapist_enabled
        : DEFAULT_ADMIN_SETTINGS.autoAssignTherapistEnabled,
    sessionTimeoutMinutes:
      typeof row?.session_timeout_minutes === "number"
        ? row.session_timeout_minutes
        : DEFAULT_ADMIN_SETTINGS.sessionTimeoutMinutes,
    farewellBannerSeconds:
      typeof row?.farewell_banner_seconds === "number"
        ? row.farewell_banner_seconds
        : DEFAULT_ADMIN_SETTINGS.farewellBannerSeconds,
    googleMeetEnabled:
      typeof row?.google_meet_enabled === "boolean"
        ? row.google_meet_enabled
        : DEFAULT_ADMIN_SETTINGS.googleMeetEnabled,
    meetOpenAccessEnabled:
      typeof row?.meet_open_access_enabled === "boolean"
        ? row.meet_open_access_enabled
        : DEFAULT_ADMIN_SETTINGS.meetOpenAccessEnabled,
    joinWindowMinutes:
      typeof row?.join_window_minutes === "number"
        ? row.join_window_minutes
        : DEFAULT_ADMIN_SETTINGS.joinWindowMinutes,
    joinWindowAfterMinutes:
      typeof row?.join_window_after_minutes === "number"
        ? row.join_window_after_minutes
        : DEFAULT_ADMIN_SETTINGS.joinWindowAfterMinutes,
    sessionCompletedAfterMinutes:
      typeof row?.session_completed_after_minutes === "number"
        ? row.session_completed_after_minutes
        : DEFAULT_ADMIN_SETTINGS.sessionCompletedAfterMinutes,
    bookingLanguages: parseBookingLanguages(row?.booking_languages),
    packageDefaultValidityDays:
      typeof row?.package_default_validity_days === "number"
        ? row.package_default_validity_days
        : DEFAULT_ADMIN_SETTINGS.packageDefaultValidityDays,
    packageTherapistLockEnabled:
      typeof row?.package_therapist_lock_enabled === "boolean"
        ? row.package_therapist_lock_enabled
        : DEFAULT_ADMIN_SETTINGS.packageTherapistLockEnabled,
    packageBulkScheduleMax:
      typeof row?.package_bulk_schedule_max === "number"
        ? row.package_bulk_schedule_max
        : DEFAULT_ADMIN_SETTINGS.packageBulkScheduleMax,
    packageExpiryReminderDays:
      typeof row?.package_expiry_reminder_days === "number"
        ? row.package_expiry_reminder_days
        : DEFAULT_ADMIN_SETTINGS.packageExpiryReminderDays,
    siteName: stringOrDefault(row?.site_name, DEFAULT_SITE_NAME),
    siteTagline: stringOrDefault(row?.site_tagline, DEFAULT_SITE_TAGLINE),
    siteDescription: stringOrDefault(row?.site_description, DEFAULT_SITE_DESCRIPTION),
    contactEmail: stringOrDefault(row?.contact_email, DEFAULT_CONTACT_EMAIL),
    whatsappNumber: stringOrDefault(row?.whatsapp_number, DEFAULT_WHATSAPP_NUMBER),
    contactPhone: stringOrDefault(row?.contact_phone, DEFAULT_CONTACT_PHONE),
    footerCopyrightText: stringOrDefault(row?.footer_copyright_text, DEFAULT_FOOTER_COPYRIGHT_TEXT),
    devContactEnabled:
      typeof row?.dev_contact_enabled === "boolean"
        ? row.dev_contact_enabled
        : DEFAULT_ADMIN_SETTINGS.devContactEnabled,
    // Blank is the real default here, not a gap to fill: stringOrDefault would
    // do the same job, but spelled out so nobody "fixes" it into a placeholder.
    devContactEmail: typeof row?.dev_contact_email === "string" ? row.dev_contact_email.trim() : "",
    homeVisitEnabled:
      typeof row?.home_visit_enabled === "boolean"
        ? row.home_visit_enabled
        : DEFAULT_ADMIN_SETTINGS.homeVisitEnabled,
    homeVisitCashEnabled:
      typeof row?.home_visit_cash_enabled === "boolean"
        ? row.home_visit_cash_enabled
        : DEFAULT_ADMIN_SETTINGS.homeVisitCashEnabled,
    paidVisitResponseHours:
      typeof row?.paid_visit_response_hours === "number" && row.paid_visit_response_hours >= 1
        ? row.paid_visit_response_hours
        : DEFAULT_ADMIN_SETTINGS.paidVisitResponseHours,
    programmeConfirmationHours: programmeWaitSettings({
      confirmationHours: row?.programme_confirmation_hours,
      offerAfterHours: row?.programme_offer_after_hours,
    }).confirmationHours,
    programmeOfferAfterHours: programmeWaitSettings({
      confirmationHours: row?.programme_confirmation_hours,
      offerAfterHours: row?.programme_offer_after_hours,
    }).offerAfterHours,
    therapistCashLimitPaise: normaliseCashLimitPaise(row?.therapist_cash_limit_paise),
    homeVisitLeadTimeHours:
      typeof row?.home_visit_lead_time_hours === "number"
        ? row.home_visit_lead_time_hours
        : DEFAULT_ADMIN_SETTINGS.homeVisitLeadTimeHours,
    homeVisitCancellationRefundHours:
      typeof row?.home_visit_cancellation_refund_hours === "number"
        ? row.home_visit_cancellation_refund_hours
        : DEFAULT_ADMIN_SETTINGS.homeVisitCancellationRefundHours,
    homeVisitDefaultValidityDays:
      typeof row?.home_visit_default_validity_days === "number"
        ? row.home_visit_default_validity_days
        : DEFAULT_ADMIN_SETTINGS.homeVisitDefaultValidityDays,
    homeVisitBulkScheduleMax:
      typeof row?.home_visit_bulk_schedule_max === "number"
        ? row.home_visit_bulk_schedule_max
        : DEFAULT_ADMIN_SETTINGS.homeVisitBulkScheduleMax,
    homeVisitTravelBufferMinutes:
      typeof row?.home_visit_travel_buffer_minutes === "number"
        ? row.home_visit_travel_buffer_minutes
        : DEFAULT_ADMIN_SETTINGS.homeVisitTravelBufferMinutes,
    homeVisitPageHeading: stringOrDefault(
      row?.home_visit_page_heading,
      DEFAULT_HOME_VISIT_PAGE_HEADING
    ),
    homeVisitPageSubheading: stringOrDefault(
      row?.home_visit_page_subheading,
      DEFAULT_HOME_VISIT_PAGE_SUBHEADING
    ),
    onlineBookingLeadTimeHours:
      typeof row?.online_booking_lead_time_hours === "number"
        ? row.online_booking_lead_time_hours
        : DEFAULT_ADMIN_SETTINGS.onlineBookingLeadTimeHours,
    onlineCancellationRefundHours:
      typeof row?.online_cancellation_refund_hours === "number"
        ? row.online_cancellation_refund_hours
        : DEFAULT_ADMIN_SETTINGS.onlineCancellationRefundHours,
    paymentTriesBeforeAccess: intInRange(
      row?.payment_tries_before_access,
      1,
      10,
      DEFAULT_ADMIN_SETTINGS.paymentTriesBeforeAccess
    ),
    abandonedBookingAccountDays: intInRange(
      row?.abandoned_booking_account_days,
      1,
      90,
      DEFAULT_ADMIN_SETTINGS.abandonedBookingAccountDays
    ),
    patientCancelCutoffMinutes: intInRange(
      row?.patient_cancel_cutoff_minutes,
      0,
      1440,
      DEFAULT_ADMIN_SETTINGS.patientCancelCutoffMinutes
    ),
    patientRescheduleCutoffHours: intInRange(
      row?.patient_reschedule_cutoff_hours,
      1,
      168,
      DEFAULT_ADMIN_SETTINGS.patientRescheduleCutoffHours
    ),
    bookingHorizonDays: intInRange(row?.booking_horizon_days, 1, 365, DEFAULT_ADMIN_SETTINGS.bookingHorizonDays),
    // A fee of exactly 0 is a real answer (a clinic on a zero-fee plan), so
    // this checks the type rather than truthiness -- `|| default` would
    // silently overwrite a deliberate zero with 2%.
    paymentGatewayFeePercent:
      typeof row?.payment_gateway_fee_percent === "number"
        ? row.payment_gateway_fee_percent
        : DEFAULT_ADMIN_SETTINGS.paymentGatewayFeePercent,
    enabledIntakeSpecialties: parseEnabledIntakeSpecialties(row?.enabled_intake_specialties),
    journeyStepSeconds:
      typeof row?.journey_step_seconds === "number"
        ? row.journey_step_seconds
        : DEFAULT_ADMIN_SETTINGS.journeyStepSeconds,
    splashEnabled: row?.splash_enabled ?? DEFAULT_ADMIN_SETTINGS.splashEnabled,
    followDeviceTheme: row?.follow_device_theme === true,
    // Deliberately not defaulted to the site name here: the admin form has
    // to be able to show this empty, since empty is what "follow the site
    // name" looks like. The root layout does the resolving.
    splashBrandLine: typeof row?.splash_brand_line === "string" ? row.splash_brand_line : "",
    splashPhrase: stringOrDefault(row?.splash_phrase, DEFAULT_ADMIN_SETTINGS.splashPhrase),
    splashHoldSeconds:
      typeof row?.splash_hold_seconds === "number"
        ? row.splash_hold_seconds
        : DEFAULT_ADMIN_SETTINGS.splashHoldSeconds,
    splashRevisitMinutes:
      typeof row?.splash_revisit_minutes === "number"
        ? row.splash_revisit_minutes
        : DEFAULT_ADMIN_SETTINGS.splashRevisitMinutes,
  };
}

/** A whole number inside the column's own CHECK range, or the default. */
function intInRange(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
    ? value
    : fallback;
}
