import { startEarly } from "@/lib/startEarly";
import { refundsByPayment } from "@/lib/paymentRefunds";
import type { Metadata } from "next";
import { buildRecommendationPulse, PAID_UNBOOKED_AFTER_MS, type RecommendationPulseRow } from "@/lib/recommendationPulse";
import AdminRecommendationPulse from "@/components/admin/AdminRecommendationPulse";
import ActivityLogButton from "@/components/admin/ActivityLogButton";
import { after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { moneyFor } from "@/lib/redactMoney";
import { redirect } from "next/navigation";
import { getAdminContextResult } from "@/lib/supabase/requireAdmin";
import AdminAccessUnavailable from "@/components/admin/AdminAccessUnavailable";
import ApproveAccountButton from "@/components/admin/ApproveAccountButton";
import DeclineAccountButton from "@/components/admin/DeclineAccountButton";
import OnboardHospitalForm from "@/components/admin/OnboardHospitalForm";
import AssignReferralForm from "@/components/admin/AssignReferralForm";
import AdminShell, { type AdminScreens } from "@/components/admin/AdminShell";
import DashboardOverview from "@/components/dashboard/DashboardOverview";
import StatStrip from "@/components/dashboard/StatStrip";
import { buildAdminFeed, queueRollup } from "@/lib/dashboardFeed";
import AdminMorningBrief from "@/components/admin/AdminMorningBrief";
import AdminInboxQueues from "@/components/admin/AdminInboxQueues";
import {
  readHomeVisitTimeRequest,
  timeRequestAwaitsClinic,
  type HomeVisitTimeRequest,
  type HomeVisitTimeRequestRow,
} from "@/lib/homeVisitTimeRequest";
import {
  adminReferralLinkNote,
  referralLinkAge,
  referralLinkNeedsFollowUp,
  referralReminderDays,
} from "@/lib/referralReminder";
import { readCarePlanFastTrackEnabled } from "@/lib/carePlanFastTrackServer";
import AdminAllSessionsTab from "@/components/admin/AdminAllSessionsTab";
import AdminRatingsTab from "@/components/admin/AdminRatingsTab";
import AdminNewBookingTab from "@/components/admin/AdminNewBookingTab";
import AdminUserAccessTab, { type AdminRow } from "@/components/admin/AdminUserAccessTab";
import AdminActivityLogTab, { type ActivityRow } from "@/components/admin/AdminActivityLogTab";
import AdminLogsTab from "@/components/admin/AdminLogsTab";
import DeleteAccountButton from "@/components/admin/DeleteAccountButton";
import AdminLogRetentionTab from "@/components/admin/AdminLogRetentionTab";
import MoneyGlossary from "@/components/admin/MoneyGlossary";
import AdminCostsTab from "@/components/admin/AdminCostsTab";
import { istDateKey } from "@/lib/formatSlotRange";
import { formatClinicDate, formatClinicDateTimeWithZone } from "@/lib/formatDateTime";
import { sumDiscountsGiven } from "@/lib/discounts";
import HospitalActiveToggle from "@/components/admin/HospitalActiveToggle";
import ViewAsUserButton from "@/components/admin/ViewAsUserButton";
import PackageSettingsForm from "@/components/admin/PackageSettingsForm";
import RecommendationSettingsForm from "@/components/admin/RecommendationSettingsForm";
import FirstSessionOfferForm from "@/components/admin/FirstSessionOfferForm";
import InviteRewardsForm from "@/components/admin/InviteRewardsForm";
import PromoCodeManager, { type PromoCodeRow } from "@/components/admin/PromoCodeManager";
import { readFirstTimerPromoRules, readInviteSettings, readPromoCodesEnabled } from "@/lib/acquisitionSettings";
import HomeVisitPriceList from "@/components/admin/HomeVisitPriceList";
import HomeVisitAreaManager from "@/components/admin/HomeVisitAreaManager";
import AdminCountryPricingTab from "@/components/admin/AdminCountryPricingTab";
import { readCountryPricingAdmin } from "@/lib/countryPricingServer";
import { DEFAULT_PRICE_ROUNDING, ratesAreStale } from "@/lib/countryPricing";
import { ratesNeedingAttention } from "@/lib/exchangeRatePlan";
import { autoAssignReadiness, therapistsWithHours } from "@/lib/autoAssignReadiness";
import HomeVisitCashLedger from "@/components/admin/HomeVisitCashLedger";
import AdminSystemHealthTab from "@/components/admin/AdminSystemHealthTab";
import { readCheckoutSpeed } from "@/lib/checkoutSpeedServer";
import AdminAdvancedTab from "@/components/admin/AdminAdvancedTab";
import DevReachoutsTab, { type DevReachoutRow } from "@/components/admin/DevReachoutsTab";
import CookieConsentStats from "@/components/admin/CookieConsentStats";
import DataRequestsTab from "@/components/admin/DataRequestsTab";
import AbandonedCheckoutsTab, { type AbandonedCheckoutRow } from "@/components/admin/AbandonedCheckoutsTab";
import DeclinedApplicationsTab from "@/components/admin/DeclinedApplicationsTab";
import PriorDeclineChip from "@/components/admin/PriorDeclineChip";
import { declineReasonLabel, findPriorDecline, type DeclinedApplication } from "@/lib/declineReasons";
import {
  awaitsPatientPayment,
  awaitsPayLaterApproval,
  confirmationIsOverdue,
  needsConfirming,
  needsTherapist,
  missedNeedsFollowUp,
  programmeTherapistFor,
  type ProgrammeLocks,
  type ProgrammePick,
} from "@/lib/sessionAssignQueue";
import { assignabilityFromRoster } from "@/lib/therapistAssignability";
import { groupDevReachoutNotes, type DevReachoutNoteRow } from "@/lib/devReachout";
import SettingsJumpNav, { SettingsSection } from "@/components/admin/SettingsJumpNav";
import AdminHealthBanner from "@/components/admin/AdminHealthBanner";
import AdminDataLoadBanner from "@/components/admin/AdminDataLoadBanner";
import MoneyAlertsStrip from "@/components/admin/MoneyAlertsStrip";
import AdminOwingTab from "@/components/admin/AdminOwingTab";
import {
  readPayLaterAgeSettings,
  readPayLaterCeilingPaise,
  readPayLaterEnabled,
  readPendingPayLaterApprovalIds,
  readPayLaterApprovalRequired,
} from "@/lib/payLaterSettingsServer";
import {
  readPendingSettlementRows,
  readSettlementReconciliation,
  readPayLaterManualRefunds,
  readPayLaterWriteOffs,
  readSettlementsForMoneyIn,
  readUnallocatedSettlements,
  readWriteOffReconciliation,
} from "@/lib/payLaterSettlementServer";
import { readAllShareBases } from "@/lib/frozenTherapistRatesServer";
import { reconcileSettlements, settlementWaitDays } from "@/lib/payLaterSettlement";
import {
  computeClinicReceivable,
  isAgedBalance,
  isOpenPayLaterSession,
  oldestOwedAgeDays,
  unclosedPayLaterSessions,
} from "@/lib/patientBalances";
import { loadAccountingHealth, accountingProblemCount } from "@/lib/accountingHealth";
import { buildSystemHealth, summarizeHealth } from "@/lib/systemHealth";
import { rateLimitIdentifierStats } from "@/lib/rateLimitServer";
import { activityScopeNote, filterActivityForViewer } from "@/lib/activityScope";
import { mergeActivityRows } from "@/lib/userActivity";
import { enrichAdminRows, fetchUserActivityRows, userActivityToRow } from "@/lib/userActivityLog";
import { riskRulesForSections } from "@/lib/riskSignals";
import { googleConnectionCheckedAt } from "@/lib/googleConnectionHealth";
import {
  applyLedgerSessionBalances,
  applyLedgerVisitBalances,
} from "@/lib/ledgerBalances";
import HomeVisitSettingsForm from "@/components/admin/HomeVisitSettingsForm";
import ContactControlsForm from "@/components/admin/ContactControlsForm";
import {
  adminScreenHref,
  pickScreens,
  visibleScreenKeys,
  type InboxGroup,
} from "@/lib/adminNav";
import {
  buildAdminHome,
  orderQueueGroups,
  splitUrgentJobs,
  visibleQueueTotal,
} from "@/lib/adminHome";
import AdminAccessCard from "@/components/admin/AdminAccessCard";
import {
  ADMIN_SCOPE_LABELS,
  parseAdminScope,
  scopeCanManage,
  scopeCanOpen,
  sectionsForScope,
} from "@/lib/adminScope";
import type { SearchEntity } from "@/components/admin/AdminGlobalSearch";
import AdminPayoutsTab from "@/components/admin/AdminPayoutsTab";
import AdminPayoutRequestsTab, { type PayoutRequestRow } from "@/components/admin/AdminPayoutRequestsTab";
import AdminPaymentHistoryTab from "@/components/admin/AdminPaymentHistoryTab";
import { groupSearchRefs } from "@/lib/paymentSearch";
import { loadAdminProgrammes } from "@/lib/adminProgrammesServer";
import AdminRosterTab from "@/components/admin/AdminRosterTab";
import SpecialtyChip from "@/components/SpecialtyChip";
import LeadStatusButtons from "@/components/admin/LeadStatusButtons";
import DeclineReferralButton from "@/components/admin/DeclineReferralButton";
import ReferralCapacityNoteForm from "@/components/admin/ReferralCapacityNoteForm";
import ResetHospitalPasswordButton from "@/components/admin/ResetHospitalPasswordButton";
import EditRevenueShareForm from "@/components/admin/EditRevenueShareForm";
import CopyInviteLinkButton from "@/components/admin/CopyInviteLinkButton";
import TreatmentCategoryManager from "@/components/admin/TreatmentCategoryManager";
import TrustedCodesManager, { type TrustedCodeRow } from "@/components/admin/TrustedCodesManager";
import PromoClaimsList from "@/components/admin/PromoClaimsList";
import { readPromoClaims } from "@/lib/promoClaimsServer";
import { resolveThemeMode, type ThemeMode } from "@/lib/deviceTheme";
import PublicSectionVisibilityToggle from "@/components/admin/PublicSectionVisibilityToggle";
import { readPublicSectionVisibility } from "@/lib/publicSectionVisibilityServer";
import { visitRefundsOnCancel } from "@/lib/homeVisitRefund";
import { clinicWideHomeVisitRate, isHomeVisitPriceRow } from "@/lib/homeVisitRates";
import { formatInr, formatRupees } from "@/lib/formatMoney";
import TestimonialManager from "@/components/admin/TestimonialManager";
import FaqManager from "@/components/admin/FaqManager";
import SiteRatingsVisibilityToggle from "@/components/admin/SiteRatingsVisibilityToggle";
import HomePageWalkthroughForm from "@/components/admin/HomePageWalkthroughForm";
import SplashScreenForm from "@/components/admin/SplashScreenForm";
import AppearanceForm from "@/components/admin/AppearanceForm";
import HomeVariantForm from "@/components/admin/HomeVariantForm";
import { HOME_PREVIEW_COOKIE, resolveHomeVariant, wantsHomePreview, type HomeVariant } from "@/lib/homeVariant";
import { cookies } from "next/headers";
import MissionStatementForm from "@/components/admin/MissionStatementForm";
import MissionPrincipleManager, {
  type MissionPrincipleRecord,
} from "@/components/admin/MissionPrincipleManager";
import { readLastRiskSweep } from "@/lib/riskDetectors";
import BrandContactDetailsForm from "@/components/admin/BrandContactDetailsForm";
import { SOCIAL_LINKS_SELECT, SOCIAL_LINK_COLUMNS } from "@/lib/socialLinks";
import ProfileChangeRequestActions from "@/components/admin/ProfileChangeRequestActions";
import AdminPeopleDirectory from "@/components/admin/AdminPeopleDirectory";
import { readAccountDeletions } from "@/lib/accountDeletionsServer";
import PagedList from "@/components/dashboard/PagedList";
import ReadOnlyDeskNote from "@/components/admin/ReadOnlyDeskNote";
import AdminScreenLink from "@/components/admin/AdminScreenLink";
import HealthProfileReviewsTab from "@/components/admin/HealthProfileReviewsTab";
import { loadHealthProfileReviews } from "@/lib/healthProfileReviewsServer";
import AdminCalendarTab from "@/components/admin/AdminCalendarTab";
import AdminMetricsTab from "@/components/admin/AdminMetricsTab";
import QuestionBankManager from "@/components/admin/QuestionBankManager";
import LicensedMeasureSettings from "@/components/admin/LicensedMeasureSettings";
import CheckLibrarySettings from "@/components/admin/CheckLibrarySettings";
import ProfileWidgetSettings from "@/components/admin/ProfileWidgetSettings";
import EmailSettings from "@/components/admin/EmailSettings";
import WhatsAppSettings from "@/components/admin/WhatsAppSettings";
import PhoneLoginSettings from "@/components/admin/PhoneLoginSettings";
import StatsDoorSettings from "@/components/admin/StatsDoorSettings";
import StatsGoalsSettings from "@/components/admin/StatsGoalsSettings";
import AnnouncementSettings from "@/components/admin/AnnouncementSettings";
import ImpersonationLogSettings from "@/components/admin/ImpersonationLogSettings";
import RefundsSettings from "@/components/admin/RefundsSettings";
import { describePayout } from "@/lib/therapistEarnings";
import SixMinuteWalkEquationSettings from "@/components/admin/SixMinuteWalkEquationSettings";
import { parseAreaPain } from "@/lib/conditionIntake";
import {
  DEFAULT_CONDITION_SPECIALTY,
  parseConditionSpecialty,
} from "@/lib/conditionSpecialty";
import AdminFeatureControlTab from "@/components/admin/AdminFeatureControlTab";
import AvatarThumbnail from "@/components/profile/AvatarThumbnail";
import { formatSlotTime } from "@/lib/formatSlotTime";
import { formatReferralStatus } from "@/lib/referralStatus";
import { SESSION_FEE_PAISE } from "@/lib/pricing";
import { hospitalSessionLine } from "@/lib/hospitalEarnings";
import { PROFILE_FIELD_LABELS, profileChangeValueText } from "@/lib/profileFieldLabels";
import { mergeSessionCodes } from "@/lib/sessionCode";
import { mergeMeetLinks } from "@/lib/meetLink";
import { bookingConfirmationHours } from "@/lib/clinicPromises";
import { computeTherapistPayoutSummary } from "@/lib/therapistPayouts";
import { parseAdminSettings, SITE_SETTINGS_SELECT } from "@/lib/adminSettings";
import { expireDuePackagePurchases } from "@/lib/expirePackagePurchases";
import {
  MAX_MEET_SYNC_AUTO_ATTEMPTS,
  MAX_MEET_ACCESS_AUTO_ATTEMPTS,
  MEET_SYNC_CLAIM_STALE_MS,
} from "@/lib/retryDueMeetSyncs";
import { checkGoogleConnection } from "@/lib/googleConnectionHealth";
import { describeCalendarSync, sessionNeedsCalendarSync } from "@/lib/meetSyncState";
import { readAllRows, readAllRowsAsData, readAllRowsByIds } from "@/lib/supabase/readAllRows";
import { runMaintenanceSweep } from "@/lib/maintenanceSweep";
import RiskSignalsTab from "@/components/admin/RiskSignalsTab";
import SurfaceCard, { EmptyState } from "@/components/dashboard/SurfaceCard";
import AdminCarePlansTab from "@/components/admin/AdminCarePlansTab";
import AdminProgrammesTab from "@/components/admin/AdminProgrammesTab";
import type { AdminCarePlanRow, AuthorableSession } from "@/components/admin/AdminCarePlansTab";
import type { RecommendableOption } from "@/components/therapist/CarePlanFields";
import { loadRecommendableRates } from "@/lib/carePlanServer";
import { readCarePlanRequiresApproval } from "@/lib/carePlanAuthoring";
import AdminBusinessHealthTab from "@/components/admin/AdminBusinessHealthTab";
import AdminFinanceInputsTab from "@/components/admin/AdminFinanceInputsTab";
import { readFinanceSettings } from "@/lib/financeSettingsServer";
import {
  unusedPaidValuePaise,
  type BalanceSheetEntry,
  type CapitalInvestment,
  type FinanceExpenseRow,
  type MarketingCampaign,
} from "@/lib/financeMetrics";
import {
  CARE_PLAN_QUEUE_STALE_HOURS,
  carePlanState,
  isQueueStale,
  parseOfferSnapshot,
  type CarePlanStatus,
} from "@/lib/carePlans";
import type {
  RiskSignalRow,
  RiskReviewRow,
  CommunicationFlagRow,
  ContactRevealRow,
} from "@/components/admin/RiskSignalsTab";
import { summariseFindings, type LeakFinding } from "@/lib/contactLeakScan";
import type { CaseSessionFacts } from "@/lib/riskCases";
import type { RiskSeverity, RiskStatus, RiskSubjectKind } from "@/lib/riskSignals";
import { JoinWindowProvider } from "@/lib/joinWindowContext";
import { CancellationWindowProvider } from "@/lib/cancellationWindowContext";
import { isDebugNavVisible } from "@/lib/debugNavVisible";
import { readReferralAttributionHealth } from "@/lib/referralAttribution";
import { readRefundHealth } from "@/lib/refundHealthServer";
import { readStorageReconciliation } from "@/lib/storageReconciliation";
import { countAwaitingFirstBooking } from "@/lib/unscheduledPurchases";
import { readUnassignedRescueHours } from "@/lib/rescueHoursServer";
import { readBookingHindiEnabled } from "@/lib/bookingHindiServer";
import { readForgivenPaise } from "@/lib/payLaterForgivenServer";
import { referralIsAssignable, referralNotAssignableMessage } from "@/lib/referralAssignable";
import {
  readHomeVisitAreaCommitments,
  readHomeVisitCommitmentTotal,
} from "@/lib/homeVisitAreaCommitments";

export const metadata: Metadata = {
  title: "Admin Dashboard",
};

// A plain module-level helper (not called inline in the component body) so
// it can carry a single Date.now() read down to AdminMetricsTab as a prop --
// see that component's nowMs comment for why the client side must not read
// its own Date.now() for this.
function nowTimestamp() {
  return Date.now();
}

export default async function AdminDashboardPage({
  searchParams,
}: {
  // Read here rather than only in the client shell so a deep link
  // (?section=money&tab=summary) server-renders that screen directly. The
  // shell still syncs the URL after hydration; without this, a shared link
  // painted Today first and jumped once the client effect ran.
  searchParams: Promise<{ section?: string; tab?: string; sub?: string }>;
}) {
  const { section: sectionParam, tab: tabParam, sub: subParam } = await searchParams;

  // The page proves for itself that this caller is an active admin, rather
  // than trusting the proxy to have done it.
  //
  // Two reasons it cannot be left to src/proxy.ts alone. The proxy guards a
  // *matcher* -- a path list in one file -- so any admin surface added
  // outside it is unguarded on the day it ships, and nothing fails loudly
  // when that happens. And the failure here is not "an unauthorised person
  // sees an empty screen": `viewerScope` below is derived by looking this
  // user's id up in the admin-scope map, and `parseAdminScope` answers an
  // absent value with "full" -- correct for an admin predating scopes, and
  // catastrophic for a non-admin, who would render as Master Admin with
  // every section open. The guard has to come first.
  //
  // All three outcomes are kept apart, per the rule that a check which
  // could not be run is not a check that came back negative:
  const adminGuard = await getAdminContextResult();

  if (!adminGuard.ok) {
    if (adminGuard.reason === "unauthenticated") {
      // The real admin's way in. An unauthenticated visitor is the one
      // caller for whom naming this door costs nothing -- they cannot be
      // told apart from the admin who has simply been signed out.
      redirect("/admin/login");
    }
    if (adminGuard.reason === "unavailable") {
      // Signed in, and we could not establish what they are. Never a
      // redirect: bouncing a Master Admin off the back office because a
      // profile read blipped is the exact misreport this branch exists for.
      return <AdminAccessUnavailable />;
    }
    // `forbidden`. /get-started, never /admin/login -- redirecting a
    // signed-in non-admin to the admin login page confirms the back office
    // exists and names its door, which is the rule this app already holds
    // for the proxy's own admin branch.
    redirect("/get-started");
  }

  const user = adminGuard.user;
  const authoritativeScope = adminGuard.context.scope;

  const supabase = await createClient();
  const admin = createAdminClient();
  // Isolated (rescueHoursServer): a database without the column keeps 4.
  const unassignedRescueHoursRead = readUnassignedRescueHours(admin);
  const bookingHindiEnabledRead = readBookingHindiEnabled(admin);
  // People deleted with their records kept, for the "Deleted user" tag on the
  // People lists. Started now, awaited where the lists are built.
  const accountDeletionsRead = readAccountDeletions(admin);
  // Confirmed pay-later payments, for Money in and the receipts log. Started
  // now, awaited where Payment History is built.
  const settlementsForMoneyInRead = readSettlementsForMoneyIn(admin);
  // Completed sessions priced abroad: the therapist's share is taken on the
  // Indian list price (shareBase.ts). Started now, awaited at the merge.
  const shareBasesRead = readAllShareBases(admin);
  // Pay-later bookings waiting for an admin's approval (owner's decision).
  const pendingPayLaterApprovalsRead = readPendingPayLaterApprovalIds(admin);
  const payLaterApprovalRequiredRead = readPayLaterApprovalRequired(admin);
  // A referral's consent, age and email (newest columns on patient_referrals):
  // their own read, so an unmigrated database costs this line, not the list.
  const referralFactsRead = (async () => {
    const r = await readAllRowsAsData<{
      id: string;
      patient_age: number | null;
      patient_email: string | null;
      patient_consent_at: string | null;
    }>(() =>
      admin
        .from("patient_referrals")
        .select("id, patient_age, patient_email, patient_consent_at")
        .order("id", { ascending: true })
    );
    return new Map((r.error ? [] : r.data ?? []).map((row) => [row.id, row]));
  })();

  // Runs before the big read below so this same request already sees any
  // purchase this sweep just flipped to 'expired' -- see the helper's own
  // comment for why this is a lazy sweep rather than a scheduled job.
  await expireDuePackagePurchases(admin);

  // Same lazy-sweep pattern, but deliberately *not* awaited before the read
  // below: this one calls the Google Calendar API, and even capped (a few
  // appointments per sweep, a wall-clock timeout each, a per-appointment
  // attempt limit) that is seconds of external latency this page would otherwise pay
  // before its first query. after() runs it once the response has been sent,
  // so a slow or hanging Google costs the admin nothing.
  //
  // The tradeoff is one render of staleness: a session this sweep fixes shows
  // as fixed on the *next* render rather than this one. That is the right way
  // round -- the panel exists for failures that have already been sitting
  // there, so one more render makes no difference, while a blocked page is
  // felt on every single admin request.
  after(async () => {
    await runMaintenanceSweep(admin);
  });

  // All of these are independent reads -- none needs another query's data,
  // only fixed filters -- so they run as one parallel batch instead of the
  // ~25 sequential round trips this page used to make one at a time. That
  // used to matter on every single admin button click, not just page load:
  // router.refresh() re-runs this entire Server Component, so every prior
  // query's latency was paid again before the next one even started.
  // Comments on each query explain the
  // isolation/migration-dependent reasoning for that particular fetch, same
  // as before this was parallelized.

  // Two reads that are started here and awaited much further down.
  //
  // Both stay their own queries for the reason their own comments give --
  // each touches a newer column or table, and an unknown-column error
  // inside the big Promise.all below would blank every screen rather than
  // one control. But being *separate* never required being *serial*, and
  // that is what they were: each sat at its point of use, hundreds of
  // lines down, so neither could begin until the ~40-query wave below had
  // completely finished, despite depending on nothing in it. Two more
  // round-trips to Supabase, strictly one after another.
  //
  // Started here they overlap the wave that follows, and by the time the
  // code that needs them is reached the answers are already in hand.
  // Deliberately not awaited here: `await` is the thing that makes a
  // promise serial. `authoringDataPromise` further down is the same
  // pattern, already in use in this file.
  //
  // A Supabase query is lazy: it is sent when something awaits it, not when
  // it is built. These two were built here and awaited at their use, so
  // until they went through startEarly() neither actually left before then.
  const conditionSpecialtyPromise = startEarly(
    admin.from("patient_condition_profiles").select("patient_id, specialty")
  );

  // The rows behind Today -> Health Profile reviews, started with the rest of
  // the early reads and awaited where the screen is built. Every desk can open
  // People (Finance at view), so this is read for all; the buttons are what
  // follow people:manage.
  const healthReviewsPromise = loadHealthProfileReviews(admin);

  // The claims count that follows this one at its use site genuinely does
  // depend on the result -- it is narrowed to the ids returned here -- so
  // that query stays where it is and is simply reached sooner.
  const promoCodesPromise = startEarly(
    admin
      .from("promo_codes")
      .select(
        "id, code, kind, value, active, starts_at, ends_at, max_redemptions, max_per_patient, min_spend_paise, first_session_only, description"
      )
      .order("created_at", { ascending: false })
  );

  // How many bookings and purchases claimed each promo code, and which codes
  // are valid on programmes: all need only the codes' ids, so they are read
  // the moment the code list arrives rather than where the screen is built.
  const promoClaimsEarly = startEarly(
    promoCodesPromise.then(({ data }) => {
      const codeIds = ((data ?? []) as { id: string }[]).map((row) => row.id);
      if (codeIds.length === 0) return null;
      return Promise.all([
        readAllRows<{ promo_code_id: string | null }>(() =>
          admin.from("appointments").select("promo_code_id").in("promo_code_id", codeIds)
        ),
        Promise.all(
          (["patient_package_purchases", "home_visit_package_purchases"] as const).map((table) =>
            readAllRows<{ promo_code_id: string | null }>(() =>
              admin.from(table).select("promo_code_id").in("promo_code_id", codeIds)
            )
          )
        ),
        admin.from("promo_codes").select("id, valid_on_programmes").in("id", codeIds),
      ]);
    })
  );

  // Refunds Razorpay reported that need a person (Money -> Refunds), for
  // that screen's badge. A failed read is no badge, never a wrong one.
  const refundsNeedingPersonRead = startEarly(
    admin
      .from("razorpay_refunds")
      .select("razorpay_refund_id", { count: "exact", head: true })
      .is("reviewed_at", null)
      .or("applied.eq.needs_review,and(status.eq.failed,source.eq.app)")
  );

  // Which service booking opens on (the "Default on booking" switch), for
  // Catalog. Its own tolerant read: without the column the switch is simply
  // not drawn. Started here with the other early reads; awaited where the
  // Catalog screen is built.
  // Every refund Razorpay has reported, for the Refunded column on Money ->
  // Transactions (sessions, programmes and home-visit packs alike). Started
  // here, awaited where that screen is built.
  const paymentRefundRowsRead = startEarly(
    admin
      .from("razorpay_refunds")
      .select(
        "razorpay_refund_id, razorpay_payment_id, amount_paise, status, source, processed_at, failed_at, gateway_created_at, first_seen_at"
      )
      .order("first_seen_at", { ascending: false })
      .limit(5000)
  );

  const defaultServiceRead = (async () => {
    try {
      const { data, error } = await admin
        .from("treatment_categories")
        .select("id")
        .eq("is_default", true)
        .limit(1);
      return error ? undefined : ((data?.[0]?.id as string | undefined) ?? null);
    } catch {
      return undefined;
    }
  })();

  // The locked accounts the booking wizards made (People -> Abandoned
  // checkouts). Read beside the batch below because the approvals queue is
  // narrowed by it: nobody reviews these accounts -- they open on a payment
  // or when their tries run out -- so they never belong in Pending Approvals.
  // `null` is a read that failed, which leaves the queue unfiltered rather
  // than empty.
  const abandonedCheckoutsPromise: Promise<AbandonedCheckoutRow[] | null> = (async () => {
    // With the reason an account is being kept, when it is. A database that
    // has not applied that function yet falls back to the plain list.
    const withReasons = await admin.rpc("abandoned_checkout_accounts", { p_try_limit: null });
    if (!withReasons.error) return (withReasons.data ?? []) as AbandonedCheckoutRow[];
    const { data, error } = await admin.rpc("abandoned_booking_accounts");
    return error ? null : ((data ?? []) as AbandonedCheckoutRow[]);
  })().catch(() => null);

  // People -> Declined, and the "declined before" chips on Approvals and the
  // B2B leads. `null` is a read that failed: the tab says so, and the chips
  // are simply not shown rather than claiming nobody was declined.
  const declinedApplicationsPromise: Promise<DeclinedApplication[] | null> = (async () => {
    const { data, error } = await readAllRowsAsData(() =>
      admin
        .from("declined_applications")
        .select(
          "id, kind, source_id, full_name, email, phone, details, applied_at, reason_code, reason_note, declined_by, declined_at"
        )
        .order("declined_at", { ascending: false })
        .order("id", { ascending: true })
    );
    return error ? null : ((data ?? []) as DeclinedApplication[]);
  })().catch(() => null);

  // Home visits whose patient asked for a new time (homeVisitTimeRequest.ts).
  // Its own read, keyed by appointment and merged onto the visit rows below:
  // the columns are newer than the Visits queue's select, and an unknown
  // column there would blank every home visit on this dashboard.
  const timeRequestsPromise: Promise<Map<string, HomeVisitTimeRequest>> = (async () => {
    const { data, error } = await admin
      .from("appointments")
      .select(
        "id, home_visit_time_request_slots, home_visit_time_request_note, home_visit_time_requested_at, home_visit_time_request_reply, home_visit_time_request_replied_at"
      )
      .eq("visit_mode", "home_visit")
      .not("home_visit_time_requested_at", "is", null)
      .limit(1000);
    const out = new Map<string, HomeVisitTimeRequest>();
    if (error) return out;
    for (const row of data ?? []) {
      const reading = readHomeVisitTimeRequest(row as HomeVisitTimeRequestRow);
      if (reading) out.set(row.id as string, reading);
    }
    return out;
  })().catch(() => new Map<string, HomeVisitTimeRequest>());

  // When each referral's registration link went out (referralReminder.ts).
  // Isolated like timeRequestsPromise: a database without the column loses
  // the link-age notes and the follow-up queue, never the referral list.
  // Null means unreadable, which the queue treats as "could not check".
  const inviteSentAtPromise: Promise<Map<string, string | null> | null> = (async () => {
    const { data, error } = await readAllRowsAsData<{ id: string; invite_sent_at: string | null }>(() =>
      admin
        .from("patient_referrals")
        .select("id, invite_sent_at")
        .eq("status", "invite_sent")
        .order("id", { ascending: true })
    );
    if (error) return null;
    return new Map((data ?? []).map((r) => [r.id, r.invite_sent_at]));
  })().catch(() => null);

  const [
    { data: pendingAccountsAll },
    { data: pendingProfileChanges },
    { data: approvedTherapists },
    { data: appointments, error: appointmentsError, truncated: appointmentsTruncated },
    { data: packagePurchases },
    { data: paymentFailures },
    { data: payoutBatches },
    { data: appointmentExtraColumns },
    { data: settingsRow },
    { data: syncAttemptRows },
    { data: meetAccessRows },
    { data: availabilityTemplateRows },
    { data: availabilityOverrideRows },
    { data: scheduleStateRows },
    { data: onLeaveRows },
    { data: leaveDetailRows },
    { data: b2bLeads },
    { data: referrals },
    { data: capacityNoteRows },
    { data: referralPhoneRows },
    { data: allProfiles, error: allProfilesError },
    { data: roleCodeRows },
    { data: treatmentCategories },
    { data: packages },
    { data: packagePurchaseSummaries },
    { data: testimonials },
    { data: faqs },
    { data: siteSettings, error: siteSettingsError },
    { data: payoutRequests },
    { data: conditionProfiles },
    { count: conditionRequestsPendingCount },
    { count: conditionAccessPendingCount },
    { data: homeVisitPackages },
    { data: homeVisitAreas },
    { data: homeVisitWaitlist },
    { data: homeVisitAreaUsage },
    { data: homeVisitAppointments },
    { data: homeVisitShareRows },
    { data: homeVisitPurchases },
    { data: adminScopeRows },
    { data: activityLogRows, error: activityLogError },
    { data: businessExpenseRows },

  ] = await Promise.all([
    // Both self-serve roles wait on admin approval, so this one query feeds
    // the single "Pending Approvals" list -- therapist applications and
    // patient registrations together, newest first. Hospital-referred
    // patients never show up here: that route creates them already approved
    // (the admin vetted them when issuing the invite).
    readAllRowsAsData(() =>
      admin
        .from("profiles")
        // specialization comes along because an application now carries one:
        // "who is this person for?" is half of the credentials check this
        // queue exists to make, and it was answerable only by approving them
        // first and opening their profile.
        .select("id, role, full_name, email, phone, credentials, specialization, avatar_url, created_at")
        .in("role", ["therapist", "patient"])
        .eq("approved", false)
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
    ),

    admin
      .from("profile_change_requests")
      .select("id, user_id, changes, created_at")
      .eq("status", "pending")
      .order("created_at", { ascending: false }),

    // Includes suspended (active: false) therapists deliberately - the
    // reassign-existing-session form (EditBookingForm, used by the Calendar
    // and Session Story tabs) must always be able to show whoever a session
    // is CURRENTLY assigned to, even if they were suspended after the fact,
    // or its <select> silently mismatches its own state. Brand-new-assignment
    // pickers (AssignTherapistForm/AssignReferralForm below) filter this down
    // to active-only themselves, since they have no existing assignment to
    // preserve.
    readAllRowsAsData(() =>
      admin
        .from("profiles")
        // specialization rides along so every picker built from this list can
        // say what each therapist takes -- a dropdown of eight names is not
        // enough to choose between them for a stroke patient.
        .select("id, full_name, active, specialization")
        .eq("role", "therapist")
        .eq("approved", true)
        .order("full_name")
        .order("id", { ascending: true })
    ),

    // Read in pages, because PostgREST caps a response at `max_rows` (1,000
    // on this project) and answers 200 with no error when it truncates. This
    // array is what every Money figure sums over, so a silent cap does not
    // make the dashboard slow -- it makes revenue quietly understated by
    // however many rows fell off the end, agreeing with itself on every
    // screen. `readAllRows` walks to the end and *says* when it could not.
    readAllRows(() =>
      admin
        .from("appointments")
        .select(
          "id, slot_time, timezone, concern, status, payment_status, amount_paid_paise, duration_minutes, category_id, patient_id, therapist_id, notes, created_at, paid_at, razorpay_payment_id, patient_rating, patient_feedback, patient_rating_excluded, therapist_rating, therapist_feedback, therapist_rating_excluded, cancellation_reason, refund_status, refund_amount_paise, preferred_therapist_id, package_purchase_id, therapist_payout_paid_at, therapist_payout_amount_paise, therapist_payout_method, therapist_payout_note, no_show"
        )
        .order("created_at", { ascending: false })
    ).then((r) => ({ data: r.rows, error: r.error, truncated: r.truncated })),

    // Feeds the Payment History tab's Patient section -- a package purchase
    // is its own real payment event (own razorpay_payment_id), separate from
    // any individual session, so it needs its own fetch rather than being
    // inferred from appointments.
    readAllRowsAsData(() =>
      admin
        .from("patient_package_purchases")
        .select("id, patient_id, category_id, session_count, payment_status, amount_paid_paise, paid_at, razorpay_payment_id")
        .order("paid_at", { ascending: false })
        .order("id", { ascending: true })
    ),

    // Feeds the Payment History tab's new Receipts section. Both isolated
    // from the queries above for the same reason as the roster tables --
    // new, migration-dependent, and a missing migration should only empty
    // out the Receipts section rather than take down the rest of this page.
    readAllRowsAsData(() =>
      admin
        .from("payment_failure_log")
        .select(
          "id, patient_id, appointment_id, package_purchase_id, amount_paise, error_code, error_reason, error_description, created_at, razorpay_payment_id, razorpay_order_id"
        )
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
    ),

    readAllRowsAsData(() =>
      admin
        .from("therapist_payout_batches")
        .select("id, therapist_id, amount_paise, method, note, created_at")
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
    ),

    // Four columns that live on appointments but are kept out of the big
    // shared select above: that select feeds Overview, Calendar, Session
    // Story and Metrics, so a missing-column error there (on a database the
    // migration hasn't reached) would blank all of those at once rather than
    // just the sections these four feed.
    //
    // They were four separate queries, one per column, which meant four full
    // scans of the fastest-growing table on this page every render. They are
    // one query now: the isolation that matters is from the *big* select, not
    // from each other, and all four columns have been live long enough that
    // the failure they are isolated against is a fresh-database case, where
    // they would all be missing together anyway. A genuinely new column still
    // gets its own call (see google_calendar_sync_attempts below) until it
    // has settled.
    readAllRowsAsData(() =>
      admin
        .from("appointments")
        .select("id, therapist_payout_batch_id, session_code, meet_link, google_calendar_sync_error")
        .order("id", { ascending: true })
    ),

    // Feature Control tab (Feature 16) -- these site_settings columns are
    // also new/migration-dependent, same isolation reasoning as the queries
    // above: a missing migration degrades to DEFAULT_ADMIN_SETTINGS rather
    // than blanking the whole dashboard.
    admin
      .from("site_settings")
      .select(SITE_SETTINGS_SELECT)
      .maybeSingle(),

    // The auto-retry attempt counter is newer than the error column above,
    // so it gets its own isolated call rather than joining it -- a database
    // that hasn't had this migration applied yet would otherwise fail that
    // query too and blank the whole Sync Health panel, instead of just
    // losing the "gave up" flag. Same convention as the settled columns above.
    readAllRowsAsData(() =>
      admin
        .from("appointments")
        .select("id, google_calendar_sync_attempts, google_calendar_sync_claimed_at")
        .order("id", { ascending: true })
    ),

    // The Meet waiting-room columns, newest of all and isolated for the same
    // reason: a database this migration has not reached loses the Waiting
    // Room panel and nothing else.
    readAllRowsAsData(() =>
      admin.from("appointments").select("id, meet_access_open, meet_access_error, meet_access_attempts")
        .order("id", { ascending: true })
    ),

    // Feeds the Manage Roster tab. Both queries can legitimately return
    // nothing (or error, if the migration hasn't been applied to this
    // database yet) -- the tab renders an empty-but-correct grid either way,
    // it never crashes the rest of the dashboard over this.
    //
    // Paged, like the override read beside it. It was the one roster read
    // left as a bare `.select()`, so it stopped at PostgREST's 1,000-row cap
    // -- about eight therapists' worth of full weeks (up to 126 rows each).
    // A schedule saved after that point is written past the end of what the
    // page reads (a delete-and-insert puts the new rows at the heap's tail),
    // so a therapist who had just been given hours still read "Has not
    // filled in a working schedule yet" on the programme pick in All
    // Sessions however often the screen was refreshed (QA F-20).
    readAllRowsAsData(() =>
      admin
        .from("therapist_availability_template")
        .select("therapist_id, day_of_week, hour")
        .order("id", { ascending: true })
    ),
    readAllRowsAsData(() =>
      admin
        .from("therapist_availability_override")
        .select("therapist_id, date, hour, available, note")
        // A unique order, or the pages are not a partition: therapist_id
        // alone ties on every row of one therapist, PostgREST may return
        // those in any order per page, and a range read then skips some rows
        // and repeats others. An exception that was saved (and logged) went
        // missing from Upcoming exceptions and from the roster this way.
        .order("id", { ascending: true })
    ),

    // The version each therapist's schedule is at, so an editor opened on
    // this screen can be rejected rather than silently overwrite an edit
    // made in another tab. Newest table in the file, so it gets the same
    // isolated treatment as the two above: without it, the roster editor
    // just sends no version and behaves as it did before.
    admin.from("therapist_schedule_state").select("therapist_id, version"),

    // Deliberately its own query rather than folded into the allProfiles
    // select below -- on_leave is new and migration-dependent same as the two
    // tables above, and allProfiles feeds nearly every other tab on this page.
    // An unknown-column error on one shared query would take all of them down;
    // keeping it isolated means only the roster tab's on_leave badges degrade.
    readAllRowsAsData(() =>
      admin.from("profiles").select("id, on_leave")
        .order("id", { ascending: true })
    ),

    // Leave dates and reason -- newer than on_leave itself and isolated for
    // the same reason. They annotate the flag; nothing computes
    // availability from them.
    readAllRowsAsData(() =>
      admin.from("profiles").select("id, on_leave_from, on_leave_to, on_leave_reason")
        .order("id", { ascending: true })
    ),

    admin
      .from("b2b_leads")
      .select("id, name, phone, email, source, org_details, status, created_at")
      .order("created_at", { ascending: false }),

    readAllRowsAsData(() =>
      admin
        .from("patient_referrals")
        .select(
          "id, hospital_id, patient_name, preferred_language, medical_issue, treatment_needed, status, assigned_therapist_id, assigned_slot_time, invite_token, created_at, visit_mode, pincode"
        )
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
    ),

    // capacity_note is new/migration-dependent -- kept isolated (same
    // reasoning as roleCodeRows/sessionCodeLinks elsewhere on this page) so a
    // missing migration only blanks this one note, not the whole referrals list.
    readAllRowsAsData(() =>
      admin.from("patient_referrals").select("id, capacity_note")
        .order("id", { ascending: true })
    ),

    // patient_phone is newer still (end of schema.sql) and gets its own call
    // for the same reason: an unknown-column error must cost the admin the
    // phone number on the card, not the capacity note beside it and not the
    // referral list itself.
    readAllRowsAsData(() =>
      admin.from("patient_referrals").select("id, patient_phone")
        .order("id", { ascending: true })
    ),

    readAllRowsAsData(() =>
      admin
        .from("profiles")
        .select(
          "id, full_name, email, role, organization_name, referral_code, revenue_share_percent, referred_by_hospital_id, avatar_url, date_of_birth, gender, credentials, specialization, years_experience, active, phone, created_at, approved, timezone"
        )
        .order("id", { ascending: true })
    ),

    // patient_code/therapist_code/hospital_code are new/migration-dependent --
    // kept isolated for the same reason as onLeaveRows above (allProfiles
    // feeds nearly every tab on this page; an unknown-column error here should
    // only degrade these ID badges, not take down the rest of the dashboard).
    readAllRowsAsData(() =>
      admin.from("profiles").select("id, patient_code, therapist_code, hospital_code")
        .order("id", { ascending: true })
    ),

    admin
      .from("treatment_categories")
      .select(
        "id, title, description, points, price_paise, duration_minutes, cta_label, display_order, active"
      )
      .order("display_order", { ascending: true })
      .order("id", { ascending: true }),

    // Titles for Catalog -> Purchases. The Session Packages editor is gone
    // (recommendations are priced per session from each condition), but old
    // purchases still point at these rows and are named by them.
    admin
      .from("treatment_category_packages")
      .select("id, title")
      // Course rows are the hidden anchors per-session recommendations
      // hang off (carePlanServer.ts), not programmes anyone edits.
      .eq("care_plan_course", false)
      .order("display_order", { ascending: true })
      .order("id", { ascending: true }),

    // Session Manager's Purchases section -- the view already derives
    // completed/scheduled/pending; names are resolved below via the
    // allProfiles/roleCodeMap lookups this page already has, same
    // avoid-a-blocked-RLS-join reasoning as the view's own comment in
    // schema.sql.
    readAllRowsAsData(() =>
      admin
        .from("package_purchase_summary")
        .select(
          "id, purchase_code, patient_id, package_id, category_id, session_count, sessions_used, amount_paid_paise, payment_status, status, locked_therapist_id, expires_at, paid_at, created_at, completed_count, scheduled_count, pending_count"
        )
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
    ),

    admin
      .from("testimonials")
      .select("id, patient_name, quote, rating, condition_label, display_order, active")
      .order("display_order", { ascending: true })
      .order("id", { ascending: true }),

    admin
      .from("faqs")
      .select("id, question, answer, display_order, active")
      .order("display_order", { ascending: true })
      .order("id", { ascending: true }),

    admin.from("site_settings").select("ratings_visible_publicly").eq("id", true).single(),

    // therapist_payout_requests is new/migration-dependent -- kept isolated
    // (it's its own brand-new table, so this is inherently its own query
    // already) so an unknown-table error here only empties this one tab, not
    // the rest of the dashboard.
    readAllRowsAsData(() =>
      admin
        .from("therapist_payout_requests")
        .select("id, therapist_id, requested_amount_paise, status, requested_at, completed_at")
        .order("requested_at", { ascending: false })
        .order("id", { ascending: true })
    ),

    // Patient Care Intake / Pain Map -- new/migration-dependent tables,
    // same isolation reasoning as therapist_payout_requests above: an
    // unknown-table error here only empties the Patient Conditions tab and
    // its badge, not the rest of the dashboard.
    readAllRowsAsData(() =>
      admin.from("patient_condition_profiles").select("patient_id, status, updated_at, data")
        .order("patient_id", { ascending: true })
    ),
    admin
      .from("condition_change_requests")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending"),
    admin
      .from("condition_access_grants")
      .select("id", { count: "exact", head: true })
      .eq("status", "requested"),

    // Home Visit tab. These four tables are new, so on a database that
    // hasn't re-run schema.sql each query fails on its own and comes back
    // as null -- emptying only the Home Visit tab, not the rest of this
    // page, same reasoning as the condition tables above.
    // Two readers: Catalog -> Purchases names old purchases by these rows,
    // and Catalog -> Conditions -> Home visits reads the price rows among
    // them (one visit, active -- src/lib/homeVisitRates.ts).
    admin
      .from("home_visit_packages")
      .select(
        "id, title, category_id, visit_count, price_paise, visit_duration_minutes, travel_fee_included, active, created_at"
      )
      .eq("care_plan_course", false)
      .order("display_order", { ascending: true })
      .order("id", { ascending: true }),
    admin
      .from("home_visit_areas")
      .select("id, city, area_name, pincode, travel_fee_paise, notes, active")
      .order("city", { ascending: true })
      .order("pincode", { ascending: true }),
    readAllRowsAsData(() =>
      admin
        .from("home_visit_waitlist")
        .select("id, name, phone, email, pincode, city, note, status, created_at")
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
    ),
    // Which areas are actually referenced by a booked visit. Drives whether
    // the Service Areas row offers Delete at all -- deleting an area that a
    // past visit points at would strip the fee context off that visit, so
    // the UI offers Deactivate instead. The route enforces this too (on the
    // foreign key); this is only so the button isn't shown to be refused.
    readAllRowsAsData(() =>
      admin.from("appointments").select("visit_area_id").not("visit_area_id", "is", null)
        .order("id", { ascending: true })
    ),

    // The Visits queue. Its own query rather than a filter over the page's
    // main appointments read: that select predates the visit_ columns, and
    // adding them there would let one unknown column blank every session
    // list on this dashboard.
    readAllRowsAsData(() =>
      admin
        .from("appointments")
        .select(
          "id, session_code, slot_time, timezone, concern, status, duration_minutes, patient_id, therapist_id, payment_status, amount_paid_paise, travel_fee_paise, no_show, visit_address_line1, visit_address_line2, visit_landmark, visit_city, visit_state, visit_pincode, visit_latitude, visit_longitude, visit_contact_phone, visit_access_notes, cash_collected_at, cash_collected_amount_paise, cash_remitted_at, payment_method, home_visit_purchase_id, refund_status, refund_amount_paise"
        )
        .eq("visit_mode", "home_visit")
        .order("slot_time", { ascending: true })
        .order("id", { ascending: true })
    ),

    // The Payouts tab needs each therapist's home-visit-specific rate. Its
    // own isolated query, same reasoning as roleCodeRows -- this column
    // postdates the big shared profiles select, and an unknown-column error
    // there would blank the whole page, not just this one figure.
    readAllRowsAsData(() =>
      admin.from("profiles").select("id, home_visit_revenue_share_percent").eq("role", "therapist")
        .order("id", { ascending: true })
    ),

    // The Programmes sub-tab -- every home-visit purchase, not just the
    // current admin's session. No completed_count/scheduled_count view
    // exists for this table the way package_purchase_summary does for the
    // online side, so those are derived below from homeVisitAppointments
    // (already loaded, one purchase's visits are a handful of rows at
    // most) rather than adding a schema-level view for it.
    readAllRowsAsData(() =>
      admin
        .from("home_visit_package_purchases")
        .select(
          "id, purchase_code, patient_id, package_id, visit_count, visits_used, amount_paid_paise, payment_mode, payment_status, status, locked_therapist_id, expires_at, created_at"
        )
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
    ),

    // Team & access. admin_scope is new/migration-dependent, so it's its own
    // query rather than a column on the big allProfiles select -- an
    // unknown-column error there would blank every tab on this page, and
    // parseAdminScope() treats a missing value as 'full', which is exactly
    // how every admin behaved before scopes existed.
    readAllRowsAsData(() =>
      admin.from("profiles").select("id, admin_scope").eq("role", "admin")
        .order("id", { ascending: true })
    ),

    // Activity log -- brand-new table, so an unknown-table error here empties
    // only this one screen. Capped rather than unbounded: this table grows
    // forever by design, and the screen filters within what it loads.
    //
    // 200 rather than 500 because every row carries a jsonb `details` blob
    // and this is the largest payload on a page that loads all six sections
    // at once, for a screen almost nobody opens on a given day. Older
    // entries are still in the table; this is what the screen shows.
    admin
      .from("admin_activity_log")
      .select("id, actor_id, action, target_id, target_label, amount_paise, details, created_at")
      .order("created_at", { ascending: false })
      .limit(200),

    // The clinic's own running costs. Its own isolated query because
    // business_expenses is a new table -- before the migration lands, an
    // unknown-table error here must cost the Money screens their cost lines
    // and nothing else, the same convention session_notes and session_code
    // already follow.
    readAllRowsAsData(() =>
      admin
        .from("business_expenses")
        .select("id, incurred_on, category, description, amount_paise")
        .order("incurred_on", { ascending: false })
        .order("id", { ascending: true })
    ),
  ]);

  const abandonedCheckouts = await abandonedCheckoutsPromise;
  const declinedApplications = await declinedApplicationsPromise;
  const abandonedIds = new Set((abandonedCheckouts ?? []).map((a) => a.id));
  const pendingAccounts = pendingAccountsAll
    ? pendingAccountsAll.filter((p) => !abandonedIds.has(p.id))
    : pendingAccountsAll;

  // Resolved here rather than beside the admin-team list further down,
  // because the screens built below gate their own money controls on it. A
  // control a viewer's scope can't call must not render: the routes now
  // enforce scope (requireAdminScope), so an ungated button would be a 403
  // the admin can see but never explain. The session controls need no
  // equivalent flag here -- they only ever render inside the Sessions
  // section, which a viewer reaching them can open by definition. The
  // person pages are the exception, and compute their own (see
  // PatientDetailContent).
  const adminScopeById = new Map((adminScopeRows ?? []).map((r) => [r.id, r.admin_scope]));
  // The viewer's own scope comes from the guard above, not from this map.
  // The map is a bulk read of every admin row and is what the team list and
  // the activity feed render other people from; if it fails, or if it simply
  // does not contain this id, the lookup falls through parseAdminScope to
  // "full". That is the right default for a *row that exists* with no scope
  // set, and the wrong one for "we did not find you" -- so the viewer is
  // resolved once, by the guard, from their own profile.
  const viewerScope = authoritativeScope;
  const allowedSections = sectionsForScope(viewerScope);
  // The subset they can act in. Queues and quick actions read this rather
  // than `allowedSections`: a queue is a piece of work, and finance reads
  // Sessions without being able to assign one, so an unassigned session is
  // not waiting on them. Counting it there would put a figure on their Today
  // screen that nothing they can do would ever bring down.
  const workableSections = allowedSections.filter((sec) => scopeCanManage(viewerScope, sec));
  const canSeeMoney = scopeCanOpen(viewerScope, "money");
  // Sessions is the one section granted at `view` to anybody (finance), so
  // this is not the same question as "can they open it". Every mutating
  // control under Sessions keys off this, and requireAdminScope("sessions")
  // refuses them regardless -- the flag is what stops a 403 being the way
  // they find out.
  const canManageSessions = scopeCanManage(viewerScope, "sessions");
  // People is held at `view` by Finance, and every control that changes a
  // person, an application or a partner is requireAdminScope("people"). The
  // Approvals and Partners screens key their buttons off this so a read-only
  // desk sees the queue as text and a sentence saying who can act, not a
  // button that answers 403.
  const canManagePeople = scopeCanManage(viewerScope, "people");
  // Programmes: every recommendation and the purchase it became, joined into
  // one row each with one ID and its progress (PED_PKG001-2/6). Started here
  // and awaited where it is used, so its reads run inside the rest of the
  // page's latency. The same read hands back the ID keyed by appointment and
  // by purchase, which is how All Sessions, the session drawer and Money's
  // rows can say which programme a row belongs to. A failure is null: the
  // screen says it could not load, and the other screens lose only the tag.
  const canSeeProgrammes = scopeCanOpen(viewerScope, "programmes");
  const canManageProgrammes = scopeCanManage(viewerScope, "programmes");
  const programmesRead = canSeeProgrammes
    ? loadAdminProgrammes(admin, {
        nowMs: nowTimestamp(),
        canSeeMoney,
        canSeeClinical: scopeCanManage(viewerScope, "programmes"),
      }).catch((err) => {
        console.error("Admin dashboard: the Programmes read failed", err);
        return null;
      })
    : Promise.resolve(null);
  // Each condition's short code (PED), the first half of every programme ID.
  // New with programme IDs, so its own tolerant read: a database without the
  // column loses the code field on Catalog, never the catalog.
  const conditionCodesRead = (async () => {
    try {
      const { data, error } = await admin.from("treatment_categories").select("id, short_code");
      return error ? null : ((data ?? []) as { id: string; short_code: string | null }[]);
    } catch {
      return null;
    }
  })();

  // Three groups the page reads much further down -- Today -> Risk, the
  // recommendations queue, and the everyone-activity feed -- each needing
  // nothing but the viewer's scope. Started here so they overlap everything
  // in between instead of waiting for it (startEarly.ts); each is awaited,
  // and its errors handled, exactly where it was before.
  const viewerRiskRules = riskRulesForSections(workableSections);
  const viewerCanSeeRisk = viewerScope === "full" || viewerRiskRules.length > 0;
  // Four reads that need nothing from each other, so they go together. They
  // were four awaits in a row, which on this host is four round trips of
  // latency (~320ms each) inside a page render that already has its data --
  // the "isolated is not the same as sequential" rule, in the block where it
  // cost the most. Each one keeps its own guard and its own empty fallback,
  // so the isolation is unchanged and only the waiting is gone.
  // Open signals are read in full and only the closed history is capped:
  // one newest-200 read across every status hid an older open signal behind
  // two hundred decided ones -- the queue said less was waiting than was.
  // The two evidence trails keep their newest-200 window, and the screen
  // says when it is showing a window rather than everything (see
  // RiskSignalsTab). Every read's error is kept: a failed read is said,
  // never drawn as an empty list.
  const RISK_SIGNAL_COLUMNS =
    "id, rule_key, subject_kind, subject_id, severity, summary, evidence, status, detected_at";
  const RISK_TRAIL_WINDOW = 200;
  const RISK_CASE_SESSION_COLUMNS =
    "id, session_code, status, slot_time, completed_at, payment_status, payment_terms, package_purchase_id, home_visit_purchase_id, cash_collected_at, cash_collected_amount_paise, visit_mode, patient_id, therapist_id";
  const riskFirstWaveEarly = startEarly(
    Promise.all([
      viewerCanSeeRisk
        ? readAllRowsAsData<RiskSignalQueryRow>(() =>
            admin
              .from("risk_signals")
              .select(RISK_SIGNAL_COLUMNS)
              .in("status", ["open", "reviewing"])
              .order("detected_at", { ascending: false })
              .order("id", { ascending: true })
          )
        : Promise.resolve({ data: [] as RiskSignalQueryRow[], error: null }),
      viewerCanSeeRisk
        ? admin
            .from("risk_signals")
            .select(RISK_SIGNAL_COLUMNS)
            .in("status", ["dismissed", "actioned", "resolved"])
            .order("detected_at", { ascending: false })
            .limit(RISK_TRAIL_WINDOW)
        : Promise.resolve({ data: [] as RiskSignalQueryRow[], error: null }),
      viewerCanSeeRisk
        ? admin
            .from("risk_rules")
            .select("rule_key, label, description, enabled, config")
            .order("rule_key")
        : Promise.resolve({ data: [] as RiskRuleQueryRow[] }),
      // The evidence itself, read only for a Master Admin (the only scope
      // shown the trails, see canSeeRiskTrails below) -- a desk that is not
      // shown them must not be sent them either, since every prop reaches the
      // browser. On its own so a database without the tables renders an empty
      // panel rather than blanking the dashboard.
      viewerScope === "full"
        ? admin
            .from("communication_flags")
            .select(
              "id, surface, author_id, patient_id, tier, findings, blocked, content, created_at"
            )
            .order("created_at", { ascending: false })
            .limit(RISK_TRAIL_WINDOW)
        : Promise.resolve({ data: [] as CommunicationFlagQueryRow[], error: null }),
      viewerScope === "full"
        ? admin
            .from("contact_reveal_log")
            .select("id, therapist_id, patient_id, field, reason, created_at")
            .order("created_at", { ascending: false })
            .limit(RISK_TRAIL_WINDOW)
        : Promise.resolve({ data: [] as ContactRevealQueryRow[], error: null }),
      viewerCanSeeRisk
        ? readLastRiskSweep(admin)
        : Promise.resolve({ report: null, readFailed: false }),
    ])
  );
  const CARE_PLAN_COLUMNS =
    "id, patient_id, therapist_id, status, category_id, current_version_id, created_at";
  const carePlansFirstEarly = canSeeProgrammes
    ? startEarly(
        Promise.all([
        readAllRowsAsData<AdminCarePlanQueryRow>(() =>
          admin
            .from("care_plans")
            .select(CARE_PLAN_COLUMNS)
            .eq("status", "pending_review")
            .order("created_at", { ascending: false })
            .order("id", { ascending: true })
        ),
        admin
          .from("care_plans")
          .select(CARE_PLAN_COLUMNS)
          .neq("status", "pending_review")
          .order("created_at", { ascending: false })
          .limit(200),
        ])
      )
    : null;
  const userActivityEarly =
    viewerScope === "full" ? startEarly(fetchUserActivityRows(admin, { limit: 200 })) : null;

  // The second batch: everything the migration-tolerance rule keeps OUT of
  // the big Promise.all above.
  //
  // Each of these is an isolated read because it touches a column or a table
  // a live database may not have yet, so one unknown-column error costs its
  // own panel rather than blanking the dashboard. Isolated is not the same
  // as sequential, and they were sequential -- eleven round trips, one after
  // another, on page load AND on every router.refresh() any admin button
  // fires. That is the wait this dashboard was being blamed for.
  //
  // Isolation is kept exactly as it was: every entry either swallows its own
  // errors already (the read* helpers, loadAccountingHealth) or is wrapped
  // here, so this Promise.all cannot reject and one missing column still
  // costs only its own value.
  const guard = <T,>(run: () => Promise<T>, fallback: T): Promise<T> =>
    run().catch(() => fallback);

  // System Health's Checkout speed. Started here, beside the batch below,
  // and awaited where the checks are built -- a new table, so isolated, and
  // a failed read is null ("could not check"), never "fast".
  const checkoutSpeedRead = guard(() => readCheckoutSpeed(admin, nowTimestamp()), null);

  // Catalog -> Countries & currency. Its own read beside the batch, like
  // checkout speed: a new table, so a failure costs this screen and nothing
  // else, and says so rather than showing every country switched off.
  const countryPricingRead = guard(() => readCountryPricingAdmin(admin), null);

  // Catalog -> FAQ's topic per question. A new column, so its own read beside
  // the batch: a database without it still lists and edits every question,
  // and the editor offers "Automatic" (faqTopics.ts) for each.
  const faqTopicsRead = guard(async () => {
    const { data, error } = await admin.from("faqs").select("id, topic");
    if (error) throw error;
    return new Map(((data ?? []) as { id: string; topic: string | null }[]).map((r) => [r.id, r.topic]));
  }, null as Map<string, string | null> | null);

  // People -> Patients search by Razorpay payment / order id. The payments
  // ledger is the one table holding every checkout attempt for every purpose
  // (session, programme, home visit, owed balance), so it is the read that
  // finds a pasted pay_... whatever it paid for. Money scope only: the ids
  // reach the browser with the directory whether or not anyone searches,
  // and a scope that cannot open Money is not shown them anywhere else. A
  // failed read loses the payment matches and nothing else -- session and
  // programme codes still match from rows this page already has.
  const paymentRefsRead = guard(async () => {
    if (!canSeeMoney) return [];
    const result = await readAllRowsAsData(() =>
      admin
        .from("payments")
        .select("id, patient_id, razorpay_order_id, razorpay_payment_id, amount_paise, status, created_at")
        .order("id", { ascending: true })
    );
    return (result.data ?? []) as {
      patient_id: string | null;
      razorpay_order_id: string | null;
      razorpay_payment_id: string | null;
      amount_paise: number | null;
      status: string | null;
      created_at: string | null;
    }[];
  }, []);

  const [
    accountingHealth,
    suggestionsToggleRow,
    carePlanRequiresApproval,
    carePlanFastTrackEnabled,
    discountRows,
    offerRow,
    promoCodesEnabled,
    inviteSettings,
    firstTimerPromo,
    categoryImageRows,
    categorySpecialtyRows,
    categoryFocalRows,
    categoryFeaturedRows,
    testimonialAvatarRows,
    testimonialConsentRows,
    refundDetailRows,
    googleConnection,
    syncModeRows,
    expenseClassRows,
    capitalInvestments,
    marketingCampaigns,
    balanceSheetEntries,
    appointmentPromoRows,
    financeSettings,
    missionCopyRow,
    socialLinksRow,
    activityGapsRead,
    missionPrincipleRows,
    payLaterAgeSetting,
    payLaterFeatureEnabled,
    payLaterPatients,
    payLaterRows,
    completionRateRows,
    payLaterSettlementRows,
    payLaterReconciliation,
    payLaterPoolRows,
    payLaterManualRefunds,
    payLaterWrittenOff,
    payLaterWriteOffReconciliation,
    referralAttributionHealth,
    refundHealth,
    areaCommitments,
    homeVisitCommitmentTotal,
    payLaterCeilingPaise,
    storageHealth,
    settlementDisagreements,
    settlementsRecorded,
    devReachoutRows,
  ] = await Promise.all([
    loadAccountingHealth(admin),
    guard(
      async () =>
        (
          await supabase
            .from("site_settings")
            .select("therapist_suggestions_enabled")
            .maybeSingle()
        ).data,
      null as { therapist_suggestions_enabled: boolean | null } | null
    ),
    readCarePlanRequiresApproval(admin),
    readCarePlanFastTrackEnabled(admin),
    guard(
      async () =>
        (await readAllRowsAsData(() =>
            admin
            .from("appointments")
            .select("id, list_price_paise, discount_paise, discount_source, discount_reason")
            .gt("discount_paise", 0)
              .order("id", { ascending: true })
          )).data,
      null as Record<string, unknown>[] | null
    ),
    guard(
      async () =>
        (
          await admin
            .from("site_settings")
            .select(
              "first_session_offer_enabled, first_session_offer_type, first_session_offer_value"
            )
            .maybeSingle()
        ).data,
      null as Record<string, unknown> | null
    ),
    readPromoCodesEnabled(admin),
    readInviteSettings(admin),
    readFirstTimerPromoRules(admin),
    guard(
      async () => (await admin.from("treatment_categories").select("id, image_url")).data,
      null as { id: string; image_url: string | null }[] | null
    ),
    guard(
      async () => (await admin.from("treatment_categories").select("id, specialty")).data,
      null as { id: string; specialty: string | null }[] | null
    ),
    // Its own call rather than folded into the image_url read above, even
    // though both are covers: these columns are newer than that one, and
    // sharing a query would mean a database mid-migration losing the
    // photographs as well as their positions. Apart they degrade separately,
    // which is the whole point of the rule.
    guard(
      async () =>
        (
          await admin
            .from("treatment_categories")
            .select("id, image_focal_x, image_focal_y")
        ).data,
      null as { id: string; image_focal_x: number | null; image_focal_y: number | null }[] | null
    ),
    // Which conditions lead the home page. Its own entry in this batch for
    // the reason every other one is here: `featured` is the newest column on
    // the table, and an unknown-column error inside the ~40-query Promise.all
    // would blank the dashboard rather than cost the curation.
    guard(
      async () => (await admin.from("treatment_categories").select("id, featured")).data,
      null as { id: string; featured: boolean | null }[] | null
    ),
    guard(
      async () => (await admin.from("testimonials").select("id, avatar_url")).data,
      null as { id: string; avatar_url: string | null }[] | null
    ),
    // Consent to publish each story (testimonialTrust.ts), isolated for the
    // same reason: newer columns cost the badge, never the screen.
    guard(
      async () => (await admin.from("testimonials").select("id, consent_recorded_at, consent_note")).data,
      null as { id: string; consent_recorded_at: string | null; consent_note: string | null }[] | null
    ),
    // The refund detail the session drawer shows -- when it went back, why,
    // and the gateway's own reference. Isolated because `refunded_at` and
    // `refunded_by` are the newest columns on `appointments`: on a database
    // that has not applied them, this loses the detail line under the refund
    // chip rather than blanking every session on the page.
    guard(
      async () =>
        (await readAllRowsAsData(() =>
            admin
            .from("appointments")
            .select("id, refunded_at, refund_reason, refund_id")
            .not("refund_status", "is", null)
              .order("id", { ascending: true })
          )).data,
      null as {
        id: string;
        refunded_at: string | null;
        refund_reason: string | null;
        refund_id: string | null;
      }[] | null
    ),
    // One outbound call to Google, memoized for ten minutes, so the System
    // Health screen can say whether the account is still connected rather
    // than leaving an owner to infer it from a list of per-session failures.
    // It sits in this batch for the batch's own reason: it must cost its own
    // panel and never the dashboard, and it must not add a round trip to the
    // chain.
    checkGoogleConnection(),
    // What Sync Health needs to tell a home visit from an online session, and
    // an existing event from none. Isolated for the usual reason: without
    // these the panel falls back to its old meet_link-only test rather than
    // the whole dashboard failing.
    guard(
      async () => (await readAllRowsAsData(() =>
            admin.from("appointments").select("id, visit_mode, google_event_id, payment_method, home_visit_purchase_id")
              .order("id", { ascending: true })
          )).data,
      null as
        | {
            id: string;
            visit_mode: string | null;
            google_event_id: string | null;
            payment_method: string | null;
            home_visit_purchase_id: string | null;
          }[]
        | null
    ),
    // Business Health's own reads, every one of them in this batch for the
    // batch's own reason: three brand-new tables and one brand-new column, on
    // a page that must keep working against a database the migration has not
    // reached. Without them that screen says which figure it cannot work out;
    // without this isolation they would blank the dashboard.
    //
    // `cost_class` is read apart from the expense rows themselves so a
    // database missing the column still lists every cost -- merged back in
    // below, the same two-query shape `sessionCode.ts` uses.
    guard(
      async () => (await readAllRowsAsData(() =>
            admin.from("business_expenses").select("id, cost_class")
              .order("id", { ascending: true })
          )).data,
      null as { id: string; cost_class: string | null }[] | null
    ),
    guard(
      async () =>
        (
          await admin
            .from("capital_investments")
            .select(
              "id, label, invested_on, amount_paise, present_value_paise, present_value_as_of, useful_life_months, write_off_as, notes"
            )
            .order("invested_on", { ascending: false })
        ).data as CapitalInvestment[] | null,
      null as CapitalInvestment[] | null
    ),
    guard(
      async () =>
        (
          await admin
            .from("marketing_campaigns")
            .select(
              "id, name, channel, starts_on, ends_on, spend_paise, promo_code_id, attributed_revenue_paise, notes"
            )
            .order("starts_on", { ascending: false })
        ).data as MarketingCampaign[] | null,
      null as MarketingCampaign[] | null
    ),
    guard(
      async () =>
        (
          await admin
            .from("balance_sheet_entries")
            .select("id, as_of, side, label, amount_paise, notes")
            .order("as_of", { ascending: false })
        ).data as BalanceSheetEntry[] | null,
      null as BalanceSheetEntry[] | null
    ),
    // Which booking claimed which promo code -- the whole of the advertising
    // attribution, and the reason a return on ad spend can be a fact rather
    // than an estimate. Filtered to the rows that carry one, since every
    // other booking contributes nothing to it.
    guard(
      async () =>
        (await readAllRowsAsData(() =>
            admin
            .from("appointments")
            .select("id, promo_code_id")
            .not("promo_code_id", "is", null)
              .order("id", { ascending: true })
          )).data,
      null as { id: string; promo_code_id: string | null }[] | null
    ),
    readFinanceSettings(admin),
    // The mission and vision an admin may have rewritten. Its own read for
    // the usual reason -- these are the newest columns on site_settings, and
    // the helper swallows its own errors, falling back to the lines in
    // mission.ts rather than to blanks.
    guard(
      async () =>
        (
          await supabase
            .from("site_settings")
            .select("mission_statement, vision_statement")
            .maybeSingle()
        ).data,
      null as { mission_statement: string | null; vision_statement: string | null } | null
    ),
    // The footer's social links (Settings -> Brand & Contact). Newest
    // columns on site_settings, so their own guarded read: a database that
    // has not run that part of schema.sql shows them blank, nothing else.
    guard(
      async () =>
        (await supabase.from("site_settings").select(SOCIAL_LINKS_SELECT).maybeSingle())
          .data as Record<string, string | null> | null,
      null as Record<string, string | null> | null
    ),
    // Admin actions the activity log could not record (see
    // recordAdminActivity). Read on its own and never swallowed into an
    // empty list: `null` means "couldn't tell", which System Health shows as
    // not checked rather than as a complete history.
    (async () => {
      const since = new Date(nowTimestamp() - 30 * 86_400_000).toISOString();
      const { data, count, error } = await admin
        .from("admin_activity_gaps")
        .select("id, actor_id, action, target_label, amount_paise, error, created_at", { count: "exact" })
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) return null;
      return { rows: data ?? [], count: count ?? (data ?? []).length };
    })(),
    // The promises and the limits. Read with the admin client rather than the
    // page's own, because the public policy shows active rows only and an
    // admin who hides one has to still be able to find it. Isolated for the
    // usual reason -- the table is newer than this screen.
    guard(
      async () =>
        (
          await admin
            .from("mission_principles")
            .select("id, kind, title, body, icon, display_order, active")
            .order("display_order", { ascending: true })
            .order("title", { ascending: true })
        ).data,
      null as MissionPrincipleRecord[] | null
    ),
    // How long a balance may sit before the clinic calls it worth chasing.
    // Its own read, and the helper falls back to the constant, so a database
    // without the column behaves exactly as it did.
    readPayLaterAgeSettings(admin),
    readPayLaterEnabled(admin),
    // Who is actually on terms. Its own read for the usual reason, and the
    // one figure the check needs that the appointments above cannot give:
    // a patient granted terms who has not yet had a session appears in no
    // appointment row at all.
    guard(
      async () =>
        (await readAllRowsAsData(() =>
            admin
            .from("profiles")
            .select("id")
            .eq("role", "patient")
            .eq("pay_later_enabled", true)
              .order("id", { ascending: true })
          )).data,
      null as { id: string }[] | null
    ),
    // The pay-later columns on the appointment. Their own read, and merged
    // below rather than selected with the row: they are the newest columns on
    // that table, and that select feeds Overview, Calendar, All Sessions and
    // every money figure -- an unknown column there blanks the dashboard
    // where here it costs one screen. Absent, every session reads `prepaid`,
    // which is what they all were before the column existed.
    guard(
      async () =>
        (await readAllRowsAsData(() =>
            admin
            .from("appointments")
            .select("id, payment_terms, amount_due_paise, pay_later_outcome")
              .order("id", { ascending: true })
          )).data,
      null as
        | {
            id: string;
            payment_terms: string | null;
            amount_due_paise: number | null;
            pay_later_outcome: string | null;
          }[]
        | null
    ),
    // The revenue-split rates frozen onto each session when it was
    // delivered. Its own isolated read for the usual reason -- these are the
    // newest columns on `appointments`, and folding them into the shared
    // select would blank every money figure on a database that has not run
    // the migration. Absent, every session falls back to the live
    // percentage, which is exactly how all of them behaved before.
    guard(
      async () =>
        (await readAllRowsAsData(() =>
            admin
            .from("appointments")
            .select(
              "id, therapist_share_percent_at_completion, hospital_share_percent_at_completion, hospital_id_at_completion"
            )
            .eq("status", "completed")
              .order("id", { ascending: true })
          )).data,
      null as
        | {
            id: string;
            therapist_share_percent_at_completion: number | null;
            hospital_share_percent_at_completion: number | null;
            hospital_id_at_completion: string | null;
          }[]
        | null
    ),
    // Payments a patient says they have made, waiting to be checked. Its own
    // read, like everything else in this block: `pay_later_payments` is the
    // newest table in the app, and a database without it loses this one panel
    // rather than the screen.
    readPendingSettlementRows(admin),
    // Money in against money accounted for. Null when it could not be asked,
    // which the check reports as "could not be checked" rather than as
    // agreement -- a read that failed is not a read that came back empty.
    readSettlementReconciliation(admin),
    // Money received and not yet covering a whole session. Netted off the
    // owed figure the same way the patient's own widget nets it, or the two
    // screens disagree about what is owed and the patient's is the right one.
    readUnallocatedSettlements(admin),
    // Refunds agreed and not yet handed over, and sessions the clinic has
    // stopped chasing. Both are their own isolated reads for the usual
    // reason, and both answer `[]` on a database without the columns.
    readPayLaterManualRefunds(admin),
    readPayLaterWriteOffs(admin),
    // Written-off sessions against the bad debt recorded for them. Null when
    // it cannot be asked, which the check reports as "could not be checked".
    readWriteOffReconciliation(admin),
    // Referred patients whose account does not name the partner who sent
    // them. Its own read for the usual reason, and it answers null when it
    // could not be asked so the check reports that rather than agreement.
    readReferralAttributionHealth(admin),
    // Whether every refund sent to Razorpay has a recorded outcome. Its own
    // read, and null when it could not be asked -- a database without
    // `refund_attempts` reports "not applied yet" rather than agreement.
    readRefundHealth(admin),
    // Visits already paid for that the clinic still has to drive to, per
    // area. A purchase is honoured whatever happens to the catchment, so
    // deactivating an area cancels nothing -- and an admin was doing it with
    // no idea what was still owed. Null when it could not be asked, which
    // the row reports rather than showing as zero.
    readHomeVisitAreaCommitments(admin),
    // The same question asked of the whole service, for the master switch --
    // which is the wider version of deactivating one area and had the same
    // blind spot. It counts purchases whose address carries no area too, so
    // it is its own read rather than a sum of the map above.
    readHomeVisitCommitmentTotal(admin),
    // The clinic's own ceiling on what one patient may owe. Null is no
    // ceiling, which is the default and how the feature shipped.
    readPayLaterCeilingPaise(admin),
    // Patient files against the rows describing them. Its own read, null
    // when it could not be asked -- the one reconciliation on that screen
    // whose subject is a medical record rather than a number.
    readStorageReconciliation(admin),
    // The settlement record against the derivation every money figure still
    // reads. Its own call, null on a database without the table -- "could not
    // be checked" is not the same fact as "nothing disagrees", and on a money
    // reconciliation that difference is the whole point.
    admin
      .rpc("verify_settlement_agreement")
      .then((r) => (r.error ? null : ((r.data ?? []) as unknown[]).length))
      .then(
        (n) => n,
        () => null
      ),
    // How many settlements exist at all. Its own read, because zero is the
    // one state the disagreement count above cannot distinguish: with no rows
    // there is nothing to compare, so it finds nothing and would read as
    // agreement -- on a write-only table whose broken writer has no other
    // symptom anywhere.
    admin
      .from("session_settlements")
      .select("id", { count: "exact", head: true })
      .then((r) => (r.error ? null : r.count ?? 0))
      .then(
        (n) => n,
        () => null
      ),
    // The developer's own inbox, behind Settings -> Developer messages. Read only
    // for a viewer whose scope can open Settings: anything in this response
    // reaches the browser whether or not the screen is drawn, and these rows
    // are a stranger's name, email and number. Guarded for the usual reason --
    // a database that has not applied the table yet loses this screen, not the
    // dashboard. Newest first, capped: the screen pages what it is given.
    // The notes thread is a second read, so a database that has not applied
    // `dev_reachout_notes` yet still shows the inbox; a failed notes read is
    // `notes: null` ("could not load"), never an empty thread.
    guard(async () => {
      if (!scopeCanOpen(viewerScope, "settings")) return null;
      const rows = (
        await admin
          .from("dev_reachouts")
          .select("id, name, email, phone, message, status, contacted_at, created_at")
          .order("created_at", { ascending: false })
          .limit(500)
      ).data as Omit<DevReachoutRow, "notes">[] | null;
      if (!rows) return null;
      const notes = await readAllRowsByIds(
        rows.map((r) => r.id),
        (chunk) =>
          admin
            .from("dev_reachout_notes")
            .select("id, reachout_id, body, created_at, edited_at, author:profiles(full_name)")
            .in("reachout_id", chunk)
            .order("created_at", { ascending: true })
            .order("id", { ascending: true })
      ).catch(() => null);
      const byReachout = groupDevReachoutNotes(
        notes && !notes.error ? (notes.rows as unknown as DevReachoutNoteRow[]) : null
      );
      return rows.map((r) => ({ ...r, notes: byReachout ? (byReachout.get(r.id) ?? []) : null }));
    }, null as DevReachoutRow[] | null),
  ]);

  const activeApprovedTherapists = (approvedTherapists ?? []).filter(
    (t) => t.active !== false
  );

  // One query, four merges. Each consumer below still sees exactly the shape
  // it saw when these were four separate fetches.
  const appointmentExtras = appointmentExtraColumns ?? [];
  const payoutBatchIdByAppointmentId = new Map(
    appointmentExtras.map((a) => [a.id, a.therapist_payout_batch_id])
  );

  const adminSettings = parseAdminSettings(settingsRow);

  // When the ledger is authoritative, every balance on this page comes from
  // it instead of from sessions_used / visits_used. Applied to the rows
  // once, here, rather than to the ~8 components that read them -- they all
  // consume the same `session_count` / `sessions_used` shape, so replacing
  // the number on the row flips all of them at once. A no-op while the flag
  // is off.
  // Both at once: they read different tables and neither needs the other's
  // answer, so running them one after the other was a round trip of pure
  // waiting on every admin render.
  const ledgerAuthoritative = adminSettings.entitlementLedgerAuthoritative;
  const [packagePurchasesForDisplay, homeVisitPurchasesForDisplay] = await Promise.all([
    applyLedgerSessionBalances(admin, packagePurchaseSummaries ?? [], {
      authoritative: ledgerAuthoritative,
    }),
    applyLedgerVisitBalances(admin, homeVisitPurchases ?? [], {
      authoritative: ledgerAuthoritative,
    }),
  ]);

  // Read in the batch above, not as part of SITE_SETTINGS_SELECT: this
  // column is newer than the rest, and a database that hasn't run the latest
  // schema.sql should leave the feature off rather than blank every other
  // setting.
  const therapistSuggestionsEnabled =
    suggestionsToggleRow?.therapist_suggestions_enabled === true;

  // Same reasoning again, and through the same helper the submit route uses
  // so the screen and the rule cannot disagree about what the switch says --
  // read in the batch above.

  // The discount columns, in their own call for the same reason: they are
  // the newest columns on `appointments`, and an unknown-column error must
  // cost the goodwill control rather than every session on the screen.
  const discountByAppointment = new Map<
    string,
    { listPricePaise: number | null; discountPaise: number; source: string | null; reason: string | null }
  >();
  {
    for (const row of discountRows ?? []) {
      const r = row as {
        id: string;
        list_price_paise: number | null;
        discount_paise: number | null;
        discount_source: string | null;
        discount_reason: string | null;
      };
      discountByAppointment.set(r.id, {
        listPricePaise: r.list_price_paise,
        discountPaise: r.discount_paise ?? 0,
        source: r.discount_source,
        reason: r.discount_reason,
      });
    }
  }

  // What discounting has cost, summed from the same isolated read the
  // drawer uses. Reported, never deducted -- see sumDiscountsGiven.
  const discountsGivenTotals = sumDiscountsGiven(
    [...discountByAppointment.values()].map((d) => ({
      discount_paise: d.discountPaise,
      discount_source: d.source,
    }))
  );

  // The acquisition offer, in its own call for the same reason -- the newest
  // columns on site_settings, and losing them must cost this one control
  // rather than every setting on the page.
  let firstSessionOffer: { enabled: boolean; type: "fixed" | "percent"; value: number } = {
    enabled: false,
    type: "fixed",
    value: 0,
  };
  {
    if (offerRow) {
      const row = offerRow as {
        first_session_offer_enabled?: unknown;
        first_session_offer_type?: unknown;
        first_session_offer_value?: unknown;
      };
      firstSessionOffer = {
        enabled: row.first_session_offer_enabled === true,
        type: row.first_session_offer_type === "percent" ? "percent" : "fixed",
        value:
          typeof row.first_session_offer_value === "number"
            ? row.first_session_offer_value
            : 0,
      };
    }
  }

  // Promo codes and invites, in their own calls for the same reason -- the
  // newest columns on site_settings and a table a database one apply behind
  // does not have at all. Both fail to "off" and an empty list, which costs
  // these two controls and nothing else on the page.

  let promoCodeRows: PromoCodeRow[] = [];
  try {
    const { data: codes } = await promoCodesPromise;
    const rows = (codes ?? []) as {
      id: string;
      code: string;
      kind: string;
      value: number;
      active: boolean;
      starts_at: string | null;
      ends_at: string | null;
      max_redemptions: number | null;
      max_per_patient: number;
      min_spend_paise: number;
      first_session_only: boolean;
      description: string | null;
    }[];
    // How many bookings claimed each one. Counted from the appointments
    // themselves rather than a redemptions table, because the claim is
    // recorded on the booking -- one place, which cannot disagree with the
    // money. Delete is only offered where this is zero.
    const claims = new Map<string, number>();
    let validOnProgrammesRead: { data: unknown[] | null; error: unknown } | null = null;
    if (rows.length > 0) {
      // Paged through readAllRows, and narrowed to the codes actually on
      // screen.
      //
      // This used to be a bare `.select()` over every appointment holding a
      // promo code. PostgREST caps a response at 1,000 rows and says
      // nothing about it (see readAllRows.ts), so past the thousandth
      // claimed booking this count silently stopped growing -- and because
      // Delete is only offered where the count is zero, a code with real
      // claims behind the cap could be offered for deletion. Undercounting
      // in the direction that unlocks a destructive control is the worst
      // way round for this particular number to be wrong.
      //
      // The `.in()` is the performance half: it uses the existing
      // (promo_code_id, promo_claimed_at desc) index and reads only rows
      // belonging to a code being displayed, rather than every promo-coded
      // appointment the clinic has ever taken.
      const codeIds = rows.map((row) => row.id);
      // The claims on bookings, the two purchase walks and the "valid on
      // programmes" switches all need only these ids, so they are read
      // together rather than one after another.
      // Read early (promoClaimsEarly), against the same list of codes.
      const claimsRead = await promoClaimsEarly;
      if (!claimsRead) throw new Error("promo claims were not read");
      const [{ rows: claimed, truncated }, walks, switchesRead] = claimsRead;
      validOnProgrammesRead = switchesRead;
      for (const row of claimed) {
        if (!row.promo_code_id) continue;
        claims.set(row.promo_code_id, (claims.get(row.promo_code_id) ?? 0) + 1);
      }
      // A code valid on programmes can also be claimed by a recommended
      // programme's purchase, so those count too. Each table in its own
      // walk: a database one apply behind has no promo_code_id on them
      // (42703), which is a real zero rather than an unread count.
      let purchaseWalkFailed = false;
      for (const walked of walks) {
        if (walked.error) {
          if ((walked.error as { code?: string }).code !== "42703") purchaseWalkFailed = true;
          continue;
        }
        for (const row of walked.rows) {
          if (!row.promo_code_id) continue;
          claims.set(row.promo_code_id, (claims.get(row.promo_code_id) ?? 0) + 1);
        }
        if (walked.truncated) purchaseWalkFailed = true;
      }
      // A walk that hit its bound (or failed) has produced a floor, not a
      // count. Every code is marked as claimed rather than reporting a
      // number that is too low, because the only decision this feeds is
      // whether deleting is safe, and "we could not finish counting" must
      // answer that the same way "it has claims" does.
      if (truncated || purchaseWalkFailed) {
        for (const id of codeIds) {
          if (!claims.has(id)) claims.set(id, 1);
        }
      }
    }
    // "Valid on recommended programmes", read on its own: the newest column
    // on promo_codes, so a database one apply behind loses this one switch
    // (read as off, which is its default) rather than the whole list.
    const validOnProgrammes = new Set<string>();
    if (rows.length > 0 && validOnProgrammesRead) {
      const { data: switches, error: switchError } = validOnProgrammesRead;
      if (!switchError) {
        for (const row of (switches ?? []) as { id: string; valid_on_programmes: boolean | null }[]) {
          if (row.valid_on_programmes === true) validOnProgrammes.add(row.id);
        }
      }
    }
    promoCodeRows = rows.map((row) => ({
      id: row.id,
      code: row.code,
      kind: row.kind === "percent_off" ? "percent_off" : "amount_off",
      value: row.value,
      active: row.active,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      maxRedemptions: row.max_redemptions,
      maxPerPatient: row.max_per_patient,
      minSpendPaise: row.min_spend_paise,
      firstSessionOnly: row.first_session_only,
      validOnProgrammes: validOnProgrammes.has(row.id),
      description: row.description,
      claims: claims.get(row.id) ?? 0,
    }));
  } catch {
    // No table yet -- the manager renders empty rather than blanking Costs.
  }

  // Same reasoning as the toggle above: treatment_categories.image_url is the
  // newest column on that table, and the batch it would otherwise join is one
  // Promise.all of ~40 queries -- an unknown-column error there would blank
  // the whole dashboard rather than one cover photo.
  const categoryImageById = new Map(
    (categoryImageRows ?? []).map((row) => [row.id, row.image_url as string | null])
  );
  const categoryFocalById = new Map(
    (categoryFocalRows ?? []).map((row) => [
      row.id,
      { image_focal_x: row.image_focal_x, image_focal_y: row.image_focal_y },
    ])
  );

  const categoryFeaturedById = new Map(
    (categoryFeaturedRows ?? []).map((row) => [row.id, row.featured === true])
  );

  // And the condition type, newer still, in its own call for the same
  // reason -- losing it costs the therapist's picker its grouping, never the
  // dashboard.
  const categorySpecialtyById = new Map<string, string | null>(
    (categorySpecialtyRows ?? []).map((row) => [row.id, row.specialty ?? null])
  );

  // testimonials.avatar_url is migration-dependent too, so it stays out of
  // the ~40-query Promise.all above for the reason the category covers do.
  const testimonialConsentById = new Map((testimonialConsentRows ?? []).map((row) => [row.id, row]));
  const testimonialAvatarById = new Map(
    (testimonialAvatarRows ?? []).map((row) => [row.id, row.avatar_url as string | null])
  );

  const refundDetailById = new Map((refundDetailRows ?? []).map((r) => [r.id, r]));
  const payLaterById = new Map((payLaterRows ?? []).map((r) => [r.id, r]));
  const completionRatesById = new Map(
    (completionRateRows ?? []).map((r) => [r.id, r])
  );

  const shareBases = await shareBasesRead;
  const pendingPayLaterApprovals = await pendingPayLaterApprovalsRead;
  const payLaterApprovalRequired = await payLaterApprovalRequiredRead;
  const referralFacts = await referralFactsRead;
  // Paise forgiven on pay-later sessions that closed under a rupee short, in
  // their own read (the column is the newest on the table).
  const forgivenPaiseById = await readForgivenPaise(admin);
  const paidHowById = new Map((syncModeRows ?? []).map((r) => [r.id, r]));
  const appointmentsWithSessionCode = mergeMeetLinks(
    mergeSessionCodes(
      appointments ?? [],
      appointmentExtras.map((a) => ({ id: a.id, session_code: a.session_code }))
    ),
    appointmentExtras.map((a) => ({ id: a.id, meet_link: a.meet_link }))
  ).map((row) => {
    // How it was paid and which visit purchase it belongs to, off the same
    // isolated read the calendar check uses.
    const paidHow = paidHowById.get(row.id);
    const a = {
      ...row,
      payment_method: paidHow?.payment_method ?? null,
      home_visit_purchase_id: paidHow?.home_visit_purchase_id ?? null,
    };
    // Merged in from the isolated read above rather than selected with the
    // row, so a database missing these columns loses the goodwill note and
    // nothing else.
    const discount = discountByAppointment.get(a.id);
    // Same treatment for the refund detail: `refunded_at` is the newest
    // column on this table, so it is read separately and merged rather than
    // selected with the row.
    const refund = refundDetailById.get(a.id);
    // And the same again for the pay-later columns, which are newer still.
    const terms = payLaterById.get(a.id);
    // And the frozen revenue-split rates, newer again. Merged rather than
    // selected so a missing migration costs the freeze and nothing else --
    // the money maths falls back to the live percentage per row.
    const frozenRates = completionRatesById.get(a.id);
    const withTerms = terms
      ? {
          ...a,
          payment_terms: terms.payment_terms,
          amount_due_paise: terms.amount_due_paise,
          pay_later_outcome: terms.pay_later_outcome,
        }
      : a;
    const withRatesBase = frozenRates
      ? {
          ...withTerms,
          therapist_share_percent_at_completion:
            frozenRates.therapist_share_percent_at_completion,
          hospital_share_percent_at_completion:
            frozenRates.hospital_share_percent_at_completion,
          hospital_id_at_completion: frozenRates.hospital_id_at_completion,
          ...(shareBases.get(a.id) ?? {}),
        }
      : withTerms;
    // Merged onto every row, not just the frozen ones: an approval is waited
    // on before completion. confirmsOnAssign and the queues read it.
    const withApproval = pendingPayLaterApprovals.has(a.id)
      ? { ...withRatesBase, pay_later_approval: "pending" as const }
      : withRatesBase;
    const withRefund = refund
      ? {
          ...withApproval,
          refunded_at: refund.refunded_at,
          refund_reason: refund.refund_reason,
          refund_id: refund.refund_id,
        }
      : withApproval;
    const withDiscount = discount
      ? {
          ...withRefund,
          list_price_paise: discount.listPricePaise,
          discount_paise: discount.discountPaise,
          discount_source: discount.source,
          discount_reason: discount.reason,
        }
      : withRefund;
    // Paise forgiven when this pay-later session closed under a rupee short.
    const forgiven = forgivenPaiseById.get(a.id);
    return forgiven ? { ...withDiscount, pay_later_forgiven_paise: forgiven } : withDiscount;
  });

  const settlementsForMoneyIn = await settlementsForMoneyInRead;
  const appointmentsWithPayoutBatch = appointmentsWithSessionCode.map((a) => ({
    ...a,
    therapist_payout_batch_id: payoutBatchIdByAppointmentId.get(a.id) ?? null,
  }));

  const onLeaveMap = new Map((onLeaveRows ?? []).map((r) => [r.id, r.on_leave]));
  // This single query feeds Overview, Calendar, Session Story, and Metrics
  // all at once - if it fails (e.g. a column referenced here doesn't exist
  // yet because a schema.sql update wasn't re-run), every one of those tabs
  // would otherwise silently render as "no bookings" with no indication
  // anything is actually wrong. Log it loudly instead of swallowing it.
  if (appointmentsError) {
    console.error("Admin dashboard: failed to load appointments", appointmentsError);
  }

  // ...and say so on the screen, not only in a log nobody reads. See
  // AdminDataLoadBanner for why an empty panel and a failed read must not
  // look the same. These three are the reads whose absence changes what
  // every other panel says, so they are the ones worth a banner; a panel
  // with its own failed read still degrades to empty on its own.
  const failedCoreReads: string[] = [];
  if (appointmentsError) failedCoreReads.push("sessions and bookings");
  if (allProfilesError) {
    console.error("Admin dashboard: failed to load profiles", allProfilesError);
    failedCoreReads.push("the people directory");
  }
  if (siteSettingsError) {
    console.error("Admin dashboard: failed to load site settings", siteSettingsError);
    failedCoreReads.push("your settings (defaults are being shown)");
  }

  const nowForReferrals = nowTimestamp();
  // Registration links nobody has used (referralReminder.ts): one rule for
  // the card's note, the "Link not used" chip and the Needs-you count.
  const inviteSentAtMap = await inviteSentAtPromise;
  // No settings column yet: the default threshold.
  const referralReminderDaysSetting = referralReminderDays();
  const referralLinkStale = (r: { id: string; status: string }) =>
    !!inviteSentAtMap &&
    referralLinkNeedsFollowUp(
      referralLinkAge(r.status, inviteSentAtMap.get(r.id) ?? null, nowForReferrals),
      referralReminderDaysSetting
    );
  const referralLinksUnused = (referrals ?? []).filter(referralLinkStale).length;

  const capacityNoteMap = new Map((capacityNoteRows ?? []).map((r) => [r.id, r.capacity_note]));
  const referralPhoneMap = new Map(
    (referralPhoneRows ?? []).map((r) => [r.id, r.patient_phone])
  );

  const profileMap = new Map((allProfiles ?? []).map((p) => [p.id, p]));
  const adminProfile = profileMap.get(user.id);

  const roleCodeMap = new Map((roleCodeRows ?? []).map((r) => [r.id, r]));

  // Sync health panel (Feature Control tab): confirmed sessions that either
  // never got a Meet link or recorded a sync error -- surfaces silent
  // Calendar-API failures in-app instead of only in server logs.
  const syncErrorById = new Map(
    appointmentExtras.map((r) => [r.id, r.google_calendar_sync_error])
  );
  const syncAttemptsById = new Map(
    (syncAttemptRows ?? []).map((r) => [r.id, r.google_calendar_sync_attempts])
  );
  const meetAccessById = new Map((meetAccessRows ?? []).map((r) => [r.id, r]));
  // A home visit has no Meet link by design, so the old `!a.meet_link` test
  // listed every one of them here for ever -- and the Retry button that
  // offered could only ever mint a duplicate calendar event. See
  // src/lib/meetSyncState.ts.
  const syncModeById = new Map((syncModeRows ?? []).map((r) => [r.id, r]));
  // The claim column rides in the same isolated select as the attempt
  // counter: both arrived with the sweep, so they are one migration and
  // splitting them would buy tolerance for a state that cannot exist.
  const syncClaimById = new Map(
    (syncAttemptRows ?? []).map((r) => [r.id, r.google_calendar_sync_claimed_at ?? null])
  );
  const syncNowMs = nowTimestamp();
  const googleMeetSyncIssues = appointmentsWithSessionCode
    // Still to come (or under way): a link for a session that is over helps
    // nobody, and counting it kept last week's sessions in "most urgent".
    .filter(
      (a) =>
        a.status === "confirmed" &&
        (!a.slot_time ||
          Date.parse(a.slot_time) + (a.duration_minutes ?? 45) * 60_000 > syncNowMs)
    )
    .map((a) => ({
      ...a,
      google_calendar_sync_error: syncErrorById.get(a.id) ?? null,
      google_calendar_sync_attempts: syncAttemptsById.get(a.id) ?? 0,
    }))
    .filter((a) => {
      const mode = syncModeById.get(a.id);
      return (
        sessionNeedsCalendarSync({
          visit_mode: mode?.visit_mode,
          meet_link: a.meet_link,
          google_event_id: mode?.google_event_id,
        }) || a.google_calendar_sync_error
      );
    })
    .map((a) => ({
      id: a.id,
      sessionCode: a.session_code ?? null,
      slotTime: a.slot_time,
      patientName: profileMap.get(a.patient_id)?.full_name ?? "Unknown patient",
      therapistName: a.therapist_id ? profileMap.get(a.therapist_id)?.full_name ?? "Unknown therapist" : null,
      error: a.google_calendar_sync_error,
      // Separates "the automatic sweep hasn't got to this yet" from "the
      // sweep has given up and this needs a person" -- without it every row
      // in the panel looks equally like something the system might still fix
      // on its own, and the genuinely stuck ones never get looked at.
      autoRetryExhausted:
        (a.google_calendar_sync_attempts ?? 0) >= MAX_MEET_SYNC_AUTO_ATTEMPTS,
      autoRetryAttempts: a.google_calendar_sync_attempts ?? 0,
      // The same facts as one named state, so the card reads a word rather
      // than recombining four columns at the point of render -- and so the
      // claim column, which reached no screen at all, can say "trying now"
      // instead of looking identical to "the sweep has not got here yet".
      syncState: describeCalendarSync(
        {
          visit_mode: syncModeById.get(a.id)?.visit_mode,
          meet_link: a.meet_link,
          google_event_id: syncModeById.get(a.id)?.google_event_id,
          google_calendar_sync_error: a.google_calendar_sync_error,
          google_calendar_sync_attempts: a.google_calendar_sync_attempts,
          google_calendar_sync_claimed_at: syncClaimById.get(a.id) ?? null,
        },
        {
          maxAttempts: MAX_MEET_SYNC_AUTO_ATTEMPTS,
          claimStaleMs: MEET_SYNC_CLAIM_STALE_MS,
          nowMs: syncNowMs,
        }
      ),
    }));

  // Waiting Room panel (Settings -> System Health): confirmed sessions whose
  // Meet space could not be switched to OPEN, so both the patient and the
  // therapist will be held until somebody admits them. Deliberately a
  // separate list from the sync issues above even though both render on the
  // same screen: these sessions have a working link and a working invite,
  // and the fix is a different call (see /api/admin/open-meet-access).
  const meetWaitingRoomIssues = appointmentsWithSessionCode
    .filter((a) => a.status === "confirmed")
    .map((a) => ({ ...a, access: meetAccessById.get(a.id) }))
    .filter((a) => a.meet_link && a.access?.meet_access_open === false)
    .map((a) => ({
      id: a.id,
      sessionCode: a.session_code ?? null,
      slotTime: a.slot_time,
      patientName: profileMap.get(a.patient_id)?.full_name ?? "Unknown patient",
      therapistName: a.therapist_id
        ? profileMap.get(a.therapist_id)?.full_name ?? "Unknown therapist"
        : null,
      error: a.access?.meet_access_error ?? null,
      autoRetryExhausted:
        (a.access?.meet_access_attempts ?? 0) >= MAX_MEET_ACCESS_AUTO_ATTEMPTS,
      autoRetryAttempts: a.access?.meet_access_attempts ?? 0,
    }));

  const accountDeletions = await accountDeletionsRead;
  const hospitals = (allProfiles ?? []).filter((p) => p.role === "hospital");
  const patients = (allProfiles ?? [])
    .filter((p) => p.role === "patient")
    .sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  const allTherapists = (allProfiles ?? [])
    .filter((p) => p.role === "therapist")
    .sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );


  // Revenue rollup per hospital, line for line what the partner's own
  // Earnings screen shows (src/lib/hospitalDashboardData.ts): sessions of the
  // patients this hospital referred (either channel - invite-link or
  // self-serve code, both set referred_by_hospital_id) that were DELIVERED and
  // earned, net of processed refunds, at the rate frozen when each was
  // completed -- through `hospitalSessionLine`, the same function, so the two
  // screens cannot quote two numbers for one referral.
  //
  // It used to count every *paid* session at the partner's *live* rate with
  // no refunds netted off, so the card showed a commission on sessions not yet
  // held, on money already returned, and at a renegotiated rate the partner's
  // own screen correctly did not use (e2e/hospital-referral-revenue.spec.ts).
  const hospitalShareById = new Map(
    (allProfiles ?? [])
      .filter((p) => p.role === "hospital")
      .map((p) => [p.id, p.revenue_share_percent ?? 0] as const)
  );
  const hospitalRevenue = new Map<
    string,
    { deliveredSessions: number; netRevenuePaise: number; partnerCutPaise: number }
  >();
  for (const appt of appointmentsWithSessionCode) {
    const hospitalId = profileMap.get(appt.patient_id)?.referred_by_hospital_id;
    if (!hospitalId) continue;
    const line = hospitalSessionLine(appt, hospitalId, hospitalShareById.get(hospitalId) ?? 0);
    if (!line) continue;
    const entry = hospitalRevenue.get(hospitalId) ?? {
      deliveredSessions: 0,
      netRevenuePaise: 0,
      partnerCutPaise: 0,
    };
    entry.deliveredSessions += 1;
    entry.netRevenuePaise += line.netPaise;
    entry.partnerCutPaise += line.partnerCutPaise;
    hospitalRevenue.set(hospitalId, entry);
  }

  // Referral-to-registration conversion per hospital: how many of the
  // referrals a hospital has submitted actually turned into a registered
  // patient, vs. still pending/declined. The raw counts already existed on
  // this tab (via `referrals`) -- just wasn't turned into a ratio yet.
  const hospitalReferralStats = new Map<string, { total: number; converted: number }>();
  for (const r of referrals ?? []) {
    const entry = hospitalReferralStats.get(r.hospital_id) ?? { total: 0, converted: 0 };
    entry.total += 1;
    if (r.status === "converted") entry.converted += 1;
    hospitalReferralStats.set(r.hospital_id, entry);
  }

  // Per-category performance: how many bookings each condition category
  // has gotten, and how much revenue it's actually brought in - useful now
  // that price varies by category instead of every booking being worth
  // the same flat fee.
  const categoryStats = new Map<
    string,
    { totalBookings: number; paidBookings: number; totalRevenue: number; packageCashCollected: number }
  >();
  for (const appt of appointments ?? []) {
    if (!appt.category_id) continue;
    const entry = categoryStats.get(appt.category_id) ?? {
      totalBookings: 0,
      paidBookings: 0,
      totalRevenue: 0,
      packageCashCollected: 0,
    };
    entry.totalBookings += 1;
    if (appt.payment_status === "paid") {
      entry.paidBookings += 1;
      // A package-covered session's own amount_paid_paise is its slice of
      // the bundle price, so this already recognizes package revenue one
      // session at a time as sessions get scheduled -- see
      // packageRevenueInRange's comment in adminMetrics.ts for why that's
      // deliberately not the same number as packageCashCollected below.
      entry.totalRevenue += (appt.amount_paid_paise ?? SESSION_FEE_PAISE) / 100;
    }
    categoryStats.set(appt.category_id, entry);
  }
  // Full package purchase amounts, collected up front regardless of how
  // many of that purchase's sessions have been scheduled yet -- see
  // packageRevenueInRange's own comment for why this is kept separate from
  // totalRevenue rather than merged into it.
  for (const p of packagePurchaseSummaries ?? []) {
    if (p.payment_status !== "paid") continue;
    const entry = categoryStats.get(p.category_id) ?? {
      totalBookings: 0,
      paidBookings: 0,
      totalRevenue: 0,
      packageCashCollected: 0,
    };
    entry.packageCashCollected += (p.amount_paid_paise ?? 0) / 100;
    categoryStats.set(p.category_id, entry);
  }

  // The two queues that wait on a human decision: new signups, and requests
  // to change a profile. This used to carry a third card, a full "All
  // Bookings" list -- one of the four duplicate session lists the
  // reorganisation exists to remove. Sessions live in Sessions -> All
  // Sessions now, and nowhere else.
  const approvalsTab = (
    <>
      {!canManagePeople && <ReadOnlyDeskNote className="mb-6" />}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 mb-8">
        <h2 className="font-display font-bold text-lg text-slate-800 mb-4 flex items-center gap-2">
          Pending Approvals
          {pendingAccounts && pendingAccounts.length > 0 && (
            <span className="text-xs font-bold text-amber-700 bg-amber-100 px-2 py-1 rounded-full">
              {pendingAccounts.length}
            </span>
          )}
        </h2>
        {/* What this queue is actually deciding, since the two halves of it
            are not the same decision. A therapist is a credential check --
            that is the real judgement here. A patient in this list is
            someone who registered at /patient/register without booking. A
            patient who starts a booking is never here: their account is
            unlocked by a payment or by running out of tries (see
            approvePatientAfterPayment and /api/patient/payment-try), and
            until then it is listed under People -> Abandoned checkouts. */}
        <p className="-mt-2 mb-4 max-w-2xl text-xs leading-relaxed text-slate-500">
          Therapists here are waiting on a credentials check. Patients here registered without
          booking. A patient who starts a booking is unlocked by paying (or after their payment
          tries run out) and is never listed here; approving one from this list only affects what
          they can see, never whether they can pay.
        </p>
        {!pendingAccounts || pendingAccounts.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            No pending applications or registrations.
          </p>
        ) : (
          <PagedList
            noun="application"
            storageKey="admin-pending-accounts"
            className="space-y-3"
            filters={[
              { key: "therapist", label: "Therapists" },
              { key: "patient", label: "Patients" },
            ]}
            items={pendingAccounts.map((p) => {
              const isTherapist = p.role === "therapist";
              return {
                id: p.id,
                group: isTherapist ? "therapist" : "patient",
                node: (
                <div className="flex items-center justify-between gap-4 p-4 rounded-xl border border-slate-200 text-xs">
                  <div className="flex items-center gap-3">
                    <AvatarThumbnail
                      url={p.avatar_url}
                      name={p.full_name ?? (isTherapist ? "T" : "P")}
                      size={36}
                    />
                    <div>
                      <p className="font-bold text-slate-900 flex items-center gap-2">
                        {p.full_name}
                        <span
                          className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full ${
                            isTherapist
                              ? "text-purple-700 bg-purple-100"
                              : "text-teal-700 bg-teal-100"
                          }`}
                        >
                          {isTherapist ? "Therapist" : "Patient"}
                        </span>
                      </p>
                      <p className="text-slate-500 mt-1">{p.email}</p>
                      {p.phone && <p className="text-slate-500 mt-1">{p.phone}</p>}
                      {isTherapist && p.credentials && (
                        <p className="text-slate-500 mt-1">{p.credentials}</p>
                      )}
                      {isTherapist && (
                        <span className="mt-1.5 block">
                          <SpecialtyChip specialization={p.specialization} />
                        </span>
                      )}
                      {/* How long they have waited. The query has always
                          ordered on this column and never printed it, so the
                          one queue whose rows get more urgent the longer they
                          sit was the one with no date on it. */}
                      <p className="text-slate-500 mt-1">
                        Registered {formatClinicDateTimeWithZone(p.created_at)}
                      </p>
                      {/* Somebody turned away before, back with the same
                          email or phone. Their earlier account was deleted,
                          so without this they look brand new. */}
                      {(() => {
                        const prior = declinedApplications
                          ? findPriorDecline(p, declinedApplications, ["patient", "therapist"])
                          : null;
                        return prior ? <PriorDeclineChip decline={prior} /> : null;
                      })()}
                    </div>
                  </div>
                  {canManagePeople ? (
                  <div className="flex items-center gap-2">
                    <DeclineAccountButton
                      userId={p.id}
                      role={isTherapist ? "therapist" : "patient"}
                      name={p.full_name ?? p.email ?? (isTherapist ? "this therapist" : "this patient")}
                    />
                    <ApproveAccountButton
                      userId={p.id}
                      therapist={
                        isTherapist
                          ? {
                              name: p.full_name ?? p.email ?? "this therapist",
                              email: p.email,
                              phone: p.phone,
                              credentials: p.credentials,
                              specialization: p.specialization,
                            }
                          : undefined
                      }
                      canSetRevenueShare={scopeCanManage(viewerScope, "money")}
                      homeVisitEnabled={adminSettings.homeVisitEnabled}
                      canOpenRoster={scopeCanOpen(viewerScope, "sessions")}
                    />
                  </div>
                  ) : (
                    <p className="text-[11px] font-semibold text-amber-700">Waiting for approval</p>
                  )}
                </div>
              ),
              };
            })}
          />
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 mb-8">
        <h2 className="font-display font-bold text-lg text-slate-800 mb-4 flex items-center gap-2">
          Profile Change Requests
          {pendingProfileChanges && pendingProfileChanges.length > 0 && (
            <span className="text-xs font-bold text-amber-700 bg-amber-100 px-2 py-1 rounded-full">
              {pendingProfileChanges.length}
            </span>
          )}
        </h2>
        {!pendingProfileChanges || pendingProfileChanges.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            No pending profile change requests.
          </p>
        ) : (
          <PagedList
            noun="request"
            storageKey="admin-change-requests"
            className="space-y-3"
            items={pendingProfileChanges.map((r) => {
              const requester = profileMap.get(r.user_id);
              const changes = (r.changes ?? {}) as Record<string, unknown>;
              return {
                id: r.id,
                node: (
                <div className="flex items-center justify-between gap-4 p-4 rounded-xl border border-slate-200 text-xs flex-wrap">
                  <div>
                    <p className="font-bold text-slate-900">
                      {requester?.full_name ?? "Unknown user"}{" "}
                      <span className="font-normal text-slate-500 capitalize">
                        ({requester?.role ?? "unknown"})
                      </span>
                    </p>
                    <ul className="mt-1 space-y-0.5 text-slate-600">
                      {Object.entries(changes).map(([field, value]) => {
                        const oldValue = (requester as Record<string, unknown> | undefined)?.[
                          field
                        ];
                        return (
                          <li key={field}>
                            <span className="text-slate-500">
                              {PROFILE_FIELD_LABELS[field] ?? field}:
                            </span>{" "}
                            {/* The bio is not in this page's profile read
                                (it can run to pages), so only the new
                                text is shown; the live one is on /team. */}
                            {field !== "bio" && (
                              <>
                                <span className="line-through text-slate-500">
                                  {profileChangeValueText(field, oldValue)}
                                </span>{" "}
                                →{" "}
                              </>
                            )}
                            <strong>{value === null ? "(cleared)" : profileChangeValueText(field, value)}</strong>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                  {canManagePeople ? (
                    <ProfileChangeRequestActions requestId={r.id} />
                  ) : (
                    <p className="text-[11px] font-semibold text-amber-700">Waiting for a decision</p>
                  )}
                </div>
              ),
              };
            })}
          />
        )}
      </div>

    </>
  );

  // The three counts a partner desk opens People -> Partners to find, ahead of
  // three long lists: new leads, partners, and referrals nobody has triaged.
  // The two that are work link to the rows they counted (?view=); the screen's
  // lists apply the preset on arrival.
  const newLeadCount = b2bLeads?.filter((l) => l.status === "new").length ?? 0;
  const referralsToTriageCount =
    referrals?.filter((r) => r.status === "pending_review").length ?? 0;
  const partnersSummaryStrip = (
    <div className="mb-6" data-testid="partners-summary">
      <StatStrip
        cells={[
          {
            label: "Referrals to triage",
            value: String(referralsToTriageCount),
            accent: referralsToTriageCount > 0 ? "bg-amber-500" : "bg-slate-300",
            note: "Hospitals waiting on an answer",
            href:
              referralsToTriageCount > 0
                ? adminScreenHref("people", "partners", "triage")
                : undefined,
          },
          {
            label: "New leads",
            value: String(newLeadCount),
            accent: newLeadCount > 0 ? "bg-amber-500" : "bg-slate-300",
            note: "Organisations that asked about partnering",
            href:
              newLeadCount > 0 ? adminScreenHref("people", "partners", "new_leads") : undefined,
          },
          {
            label: "Partners",
            value: String(hospitals.length),
            accent: "bg-teal-500",
            note: `${hospitals.filter((h) => h.active !== false).length} active`,
          },
        ]}
      />
    </div>
  );

  const healthReviews = await healthReviewsPromise;
  const healthReviewsTab = (
    <HealthProfileReviewsTab reviews={healthReviews} canManage={canManagePeople} nowMs={nowTimestamp()} />
  );

  const b2bPartners = (
    <>
      {partnersSummaryStrip}
      {!canManagePeople && <ReadOnlyDeskNote className="mb-6" />}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 mb-8">
        <h2 className="font-display font-bold text-lg text-slate-800 mb-4 flex items-center gap-2">
          Hospital enquiries
          {b2bLeads &&
            b2bLeads.filter((l) => l.status === "new").length > 0 && (
              <span className="text-xs font-bold text-amber-700 bg-amber-100 px-2 py-1 rounded-full">
                {b2bLeads.filter((l) => l.status === "new").length} new
              </span>
            )}
        </h2>
        {!b2bLeads || b2bLeads.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            No hospital enquiries yet.
          </p>
        ) : (
          <PagedList
            noun="lead"
            storageKey="admin-leads"
            viewPresets={{ new_leads: "new" }}
            className="space-y-3"
            filters={[
              { key: "new", label: "New" },
              { key: "contacted", label: "Contacted" },
              { key: "onboarded", label: "Onboarded" },
              { key: "declined", label: "Declined" },
            ]}
            items={b2bLeads.map((lead) => ({
              id: lead.id,
              group: lead.status,
              node: (
              <div className="p-4 rounded-xl border border-slate-200 text-xs space-y-3">
                <div className="flex items-start justify-between flex-wrap gap-2">
                  <p className="font-bold text-slate-900">{lead.name}</p>
                  <span className="capitalize font-semibold text-teal-700 bg-teal-50 px-3 py-1 rounded-full">
                    {lead.status}
                  </span>
                </div>
                {/* Each answer on its own labelled row, and the enquiry itself
                    with its line breaks intact.
                    
                    `org_details` is written by a **textarea** on the public
                    form, so somebody typing an organisation, a role and an
                    official email on three lines had all three joined onto one
                    with "Source:" in front of them -- the whole enquiry read as
                    a single run-on sentence on the screen the clinic decides
                    whether to onboard them from. `whitespace-pre-line` is what
                    keeps what they typed. */}
                <dl className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-1.5">
                  <dt className="font-semibold text-slate-500">Phone</dt>
                  <dd className="text-slate-800">{lead.phone || "-"}</dd>
                  <dt className="font-semibold text-slate-500">Email</dt>
                  <dd className="text-slate-800 break-all">{lead.email || "-"}</dd>
                  <dt className="font-semibold text-slate-500">Source</dt>
                  <dd className="text-slate-800">{lead.source}</dd>
                  <dt className="font-semibold text-slate-500">Received</dt>
                  <dd className="text-slate-800">
                    {formatClinicDateTimeWithZone(lead.created_at)}
                  </dd>
                  {lead.org_details && (
                    <>
                      <dt className="font-semibold text-slate-500">Details</dt>
                      <dd className="whitespace-pre-line text-slate-800">{lead.org_details}</dd>
                    </>
                  )}
                  {/* Why it was declined, from the record People -> Declined
                      lists. A lead declined before reasons were asked has
                      none, and shows none. */}
                  {(() => {
                    const own =
                      lead.status === "declined"
                        ? declinedApplications?.find(
                            (d) => d.kind === "hospital" && d.source_id === lead.id
                          )
                        : undefined;
                    return own ? (
                      <>
                        <dt className="font-semibold text-slate-500">Declined</dt>
                        <dd className="text-slate-800">
                          {declineReasonLabel(own.reason_code)}
                          {own.reason_note ? ` - ${own.reason_note}` : ""}
                        </dd>
                      </>
                    ) : null;
                  })()}
                </dl>
                {lead.status !== "declined" &&
                  (() => {
                    const prior = declinedApplications
                      ? findPriorDecline(lead, declinedApplications, ["hospital"])
                      : null;
                    return prior ? <PriorDeclineChip decline={prior} /> : null;
                  })()}
                {lead.status !== "onboarded" && canManagePeople && (
                  <div className="flex items-center gap-3 flex-wrap">
                    <OnboardHospitalForm
                      lead={{
                        id: lead.id,
                        name: lead.name,
                        email: lead.email,
                        org_details: lead.org_details,
                      }}
                    />
                    <LeadStatusButtons leadId={lead.id} status={lead.status} name={lead.name} />
                  </div>
                )}
              </div>
              ),
            }))}
          />
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 mb-8">
        <h2 className="font-display font-bold text-lg text-slate-800 mb-4">
          Hospital Partners
        </h2>
        {hospitals.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            No hospital partners onboarded yet.
          </p>
        ) : (
          <PagedList
            noun="partner"
            nounPlural="partners"
            storageKey="admin-partners"
            focusPrefix="partner:"
            className="space-y-3"
            filters={[
              { key: "active", label: "Active" },
              { key: "suspended", label: "Suspended" },
            ]}
            items={hospitals.map((h) => {
              const revenue = hospitalRevenue.get(h.id) ?? {
                deliveredSessions: 0,
                netRevenuePaise: 0,
                partnerCutPaise: 0,
              };
              const sharePercent = h.revenue_share_percent ?? 0;
              const isSuspended = h.active === false;
              // The commission each session earned at the rate frozen when it
              // was delivered -- the figure the partner's own screen shows.
              const hospitalCut = revenue.partnerCutPaise / 100;
              const companyCut = (revenue.netRevenuePaise - revenue.partnerCutPaise) / 100;
              const referralStats = hospitalReferralStats.get(h.id) ?? { total: 0, converted: 0 };
              const conversionRate =
                referralStats.total > 0 ? (referralStats.converted / referralStats.total) * 100 : null;
              return {
                id: h.id,
                group: isSuspended ? "suspended" : "active",
                node: (
                  <div className="p-4 rounded-xl border border-slate-200 text-xs space-y-2">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <p className="font-bold text-slate-900">
                          {h.organization_name}
                        </p>
                        {roleCodeMap.get(h.id)?.hospital_code && (
                          <span className="text-[10px] font-mono font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full">
                            {roleCodeMap.get(h.id)?.hospital_code}
                          </span>
                        )}
                      </div>
                      {/* Labelled rows rather than a run-on line. "Dr V.
                          Sharma • dr.sharma@hospital.com" reads as one field
                          somebody typed a bullet into, and the onboarding
                          stamp had nothing naming it at all -- the same
                          complaint the lead card above it answers.
                          
                          The creation stamp itself was missing entirely until
                          now, although the query has always selected the
                          column: "when did we onboard them" was answerable
                          only from the audit log, since patients and
                          therapists read theirs off the People directory and
                          that has no Partners view. */}
                      <dl className="mt-1 grid grid-cols-[5rem_1fr] gap-x-3 gap-y-1">
                        <dt className="font-semibold text-slate-500">Contact</dt>
                        <dd className="text-slate-800">{h.full_name ?? "-"}</dd>
                        <dt className="font-semibold text-slate-500">Email</dt>
                        <dd className="text-slate-800 break-all">{h.email ?? "-"}</dd>
                        <dt className="font-semibold text-slate-500">Onboarded</dt>
                        <dd className="text-slate-800">
                          {formatClinicDateTimeWithZone(h.created_at)}
                        </dd>
                      </dl>
                    </div>
                    <div className="flex items-center gap-2">
                      <ActivityLogButton personId={h.id} name={h.full_name ?? "Hospital"} />
                      <span className="font-mono font-bold text-slate-700 bg-slate-100 px-2.5 py-1 rounded-lg">
                        {h.referral_code}
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-2 border-t border-slate-100">
                    {/* Editing a partner's commercial terms is a money
                        capability (update-hospital-revenue-share takes
                        requireAdminScope("money")), but this card sits on
                        People -- which operations and clinical scopes both
                        open. Rendering it to them is the 403-with-nothing-
                        to-explain-it case, the same reason
                        TherapistDetailContent hides its own share form. */}
                    {canSeeMoney && (
                      <div>
                        <p className="text-slate-500">Revenue Share</p>
                        <EditRevenueShareForm
                          hospitalId={h.id}
                          currentPercent={sharePercent}
                        />
                      </div>
                    )}
                    <div>
                      {/* "Sessions delivered", as on the partner's own
                          screen: a commission is earned on delivery, so a
                          paid session not yet held is not counted here. */}
                      <p className="text-slate-500">Sessions delivered</p>
                      <p className="font-bold text-slate-900">
                        {revenue.deliveredSessions}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Conversion Rate</p>
                      <p className="font-bold text-slate-900">
                        {conversionRate === null ? "-" : `${conversionRate.toFixed(0)}%`}
                      </p>
                      <p className="text-slate-500">
                        {referralStats.converted}/{referralStats.total} referrals
                      </p>
                    </div>
                    {/* Same rule for the two figures the share produces:
                        what a partner is owed and what the clinic keeps is
                        the money a non-money scope is not shown on any
                        other person's page either. The referral counts
                        beside them are operational and stay. */}
                    {canSeeMoney && (
                      <>
                        <div>
                          <p className="text-slate-500">Partner&apos;s share</p>
                          <p className="font-bold text-teal-700">
                            ₹{hospitalCut.toFixed(2)}
                          </p>
                          {isSuspended && (
                            <p className="text-red-600">Stopped - suspended</p>
                          )}
                        </div>
                        <div>
                          <p className="text-slate-500">Clinic&apos;s share</p>
                          <p className="font-bold text-slate-900">
                            ₹{companyCut.toFixed(2)}
                          </p>
                        </div>
                      </>
                    )}
                  </div>
                  <div className="flex flex-wrap items-start justify-between gap-3 pt-2 border-t border-slate-100">
                    {/* A hospital's own dashboard is where their referrals
                        and their earnings read from, so "the referral I sent
                        is not showing" is a question about this screen and
                        not about the Partners card. Master Admin only, and
                        the route checks that again. */}
                    {viewerScope === "full" && (
                      <ViewAsUserButton
                        userId={h.id}
                        userName={h.full_name ?? "this hospital"}
                      />
                    )}
                    {canManagePeople && <ResetHospitalPasswordButton hospitalId={h.id} />}
                    {/* Same rule as the button above: Master Admin only,
                        re-checked by the route. A partner with referrals on
                        file is refused and offered the suspend toggle
                        beside it. */}
                    {viewerScope === "full" && (
                      <DeleteAccountButton
                        userId={h.id}
                        name={h.full_name ?? "this hospital"}
                        compact
                      />
                    )}
                    {canManagePeople ? (
                      <HospitalActiveToggle
                        hospitalId={h.id}
                        active={h.active !== false}
                        sharePercent={sharePercent}
                      />
                    ) : (
                      <span className="text-xs font-semibold text-slate-600">
                        {h.active === false ? "Suspended" : "Active"}
                      </span>
                    )}
                  </div>
                  </div>
                ),
              };
            })}
          />
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <h2 className="font-display font-bold text-lg text-slate-800 mb-4 flex items-center gap-2">
          Patient Referrals
          {referrals &&
            referrals.filter((r) => r.status === "pending_review").length >
              0 && (
              <span className="text-xs font-bold text-amber-700 bg-amber-100 px-2 py-1 rounded-full">
                {referrals.filter((r) => r.status === "pending_review").length}{" "}
                pending
              </span>
            )}
        </h2>
        {!referrals || referrals.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            No patient referrals yet.
          </p>
        ) : (
          <PagedList
            noun="referral"
            storageKey="admin-referrals"
            className="space-y-3"
            viewPresets={{ triage: "pending_review", link_unused: "invite_unused" }}
            filters={[
              { key: "pending_review", label: "Needs triage" },
              { key: "therapist_assigned", label: "Therapist assigned" },
              { key: "invite_sent", label: "Invite sent" },
              { key: "invite_unused", label: "Link not used" },
              { key: "converted", label: "Booked" },
              { key: "declined", label: "Declined" },
              { key: "withdrawn", label: "Withdrawn" },
            ]}
            items={referrals.map((r) => {
              const hospital = profileMap.get(r.hospital_id);
              const assignedTherapist = r.assigned_therapist_id
                ? profileMap.get(r.assigned_therapist_id)
                : null;
              // Only meaningful once a slot actually exists and the referral
              // has moved past triage -- a pending_review referral has no
              // slot yet, and a declined one's slot was never going to happen
              // anyway.
              const slotHasPassed =
                (r.status === "invite_sent" || r.status === "converted") &&
                !!r.assigned_slot_time &&
                new Date(r.assigned_slot_time).getTime() < nowForReferrals;
              const referralPhone = referralPhoneMap.get(r.id) ?? null;
              return {
                id: r.id,
                // The status is the group, which is what makes the chips
                // above this list appear at all: the filters were declared
                // and no row carried a group, so they never rendered.
                // A link out longer than the reminder threshold gets its own
                // chip, so "Referral links not used" opens exactly the rows
                // it counted (referralReminder.ts).
                group: referralLinkStale(r) ? "invite_unused" : r.status,
                node: (
                <div className="p-4 rounded-xl border border-slate-200 text-xs space-y-2">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div>
                      <p className="font-bold text-slate-900">
                        {r.patient_name}
                      </p>
                      {/* Beside the name, not buried under the medical issue:
                          an admin rings this patient to agree a time BEFORE
                          the registration link goes out, so the number and
                          the language they want to be spoken to in are part
                          of identifying the referral, not detail about it.
                          Referrals taken before the hospital form asked for a
                          number say so rather than rendering an empty line. */}
                      <p className="flex items-center gap-2 flex-wrap">
                        {referralPhone ? (
                          <a
                            href={`tel:${referralPhone}`}
                            className="font-semibold text-teal-700 hover:underline"
                          >
                            <i
                              aria-hidden="true"
                              className="fa-solid fa-phone text-[10px] mr-1"
                            />
                            {referralPhone}
                          </a>
                        ) : (
                          <span className="text-slate-500">No phone on file</span>
                        )}
                        <span className="text-slate-500">
                          <i
                            aria-hidden="true"
                            className="fa-solid fa-language text-[10px] mr-1"
                          />
                          {r.preferred_language?.trim() || "Language not stated"}
                        </span>
                      </p>
                      {(() => {
                        const facts = referralFacts.get(r.id);
                        return (
                          <p className="text-slate-500 flex flex-wrap gap-x-3">
                            {facts?.patient_age !== null && facts?.patient_age !== undefined && (
                              <span>Age {facts.patient_age}</span>
                            )}
                            {facts?.patient_email && <span>{facts.patient_email}</span>}
                            <span className={facts?.patient_consent_at ? "text-teal-700" : "text-amber-700"}>
                              {facts?.patient_consent_at
                                ? `Patient consent confirmed by the hospital, ${formatClinicDate(facts.patient_consent_at)}`
                                : "No consent recorded - referred before the form asked"}
                            </span>
                          </p>
                        );
                      })()}
                      <p className="text-slate-500">
                        Referred by:{" "}
                        {hospital?.full_name ?? "Unknown partner"}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {r.visit_mode === "home_visit" && (
                        <span className="font-semibold text-teal-700 bg-teal-50 px-3 py-1 rounded-full">
                          Home Visit{r.pincode ? ` · ${r.pincode}` : ""}
                        </span>
                      )}
                      <span className="font-semibold text-blue-700 bg-blue-50 px-3 py-1 rounded-full">
                        {formatReferralStatus(r.status)}
                      </span>
                    </div>
                  </div>
                  <p className="text-slate-600">
                    <strong>{r.medical_issue}</strong>
                    {r.treatment_needed && <> - {r.treatment_needed}</>}
                  </p>
                  {assignedTherapist ? (
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <p className="text-slate-500 flex items-center gap-2 flex-wrap">
                        Assigned to:{" "}
                        <strong>{assignedTherapist.full_name}</strong> -{" "}
                        {formatSlotTime(r.assigned_slot_time, "Asia/Kolkata")}
                        {slotHasPassed && (
                          <span className="font-bold uppercase text-red-700 bg-red-100 px-2 py-0.5 rounded-full text-[10px]">
                            Slot Passed
                          </span>
                        )}
                      </p>
                      {r.status === "invite_sent" && inviteSentAtMap && (() => {
                        const note = adminReferralLinkNote(
                          referralLinkAge(r.status, inviteSentAtMap.get(r.id) ?? null, nowForReferrals),
                          referralReminderDaysSetting
                        );
                        return note ? (
                          <span
                            data-testid="admin-referral-link-age"
                            className={`text-[11px] ${referralLinkStale(r) ? "font-semibold text-amber-800" : "text-slate-500"}`}
                          >
                            {note}
                          </span>
                        ) : null;
                      })()}
                      {r.status === "invite_sent" && r.invite_token && canManagePeople && (
                        <CopyInviteLinkButton inviteToken={r.invite_token} />
                      )}
                    </div>
                  ) : canManagePeople && !referralIsAssignable(r.status) ? (
                    // Declined (or past the invite): nothing to assign, and
                    // no form that the route would only refuse.
                    <p className="text-slate-500" data-testid="referral-not-assignable">
                      {referralNotAssignableMessage(r.status)}
                    </p>
                  ) : canManagePeople ? (
                    <div className="space-y-2">
                      <div className="flex items-center gap-3 flex-wrap">
                        <AssignReferralForm
                          referralId={r.id}
                          therapists={activeApprovedTherapists}
                          leadTimeHours={adminSettings.onlineBookingLeadTimeHours}
                        />
                        {r.status !== "declined" && (
                          <DeclineReferralButton referralId={r.id} />
                        )}
                      </div>
                      {r.status === "pending_review" && (
                        <ReferralCapacityNoteForm
                          referralId={r.id}
                          currentNote={capacityNoteMap.get(r.id) ?? null}
                        />
                      )}
                    </div>
                  ) : (
                    <p className="text-slate-500">Not assigned to a therapist yet.</p>
                  )}
                </div>
              ),
              };
            })}
          />
        )}
      </div>
    </>
  );

  // Severity signal for the Patients tab -- surfacing what the patient
  // self-reported right where admin already manages patients, rather than
  // requiring a separate trip to Patient Conditions to see it. Not a
  // recommendation engine (that's a bigger product decision on its own) --
  // just visibility of the existing signal at the point admin is already
  // looking.
  const conditionSignalByPatientId = new Map(
    (conditionProfiles ?? []).map((c) => {
      const data = (c.data ?? {}) as Record<string, string>;
      const severity = data.severity ? Number(data.severity) : null;
      const areaCount = parseAreaPain(data.area_pain).length;
      return [c.patient_id, { severity, areaCount }];
    })
  );

  const conditionStatusByPatientId = new Map(
    (conditionProfiles ?? []).map((c) => [c.patient_id, c.status as string])
  );

  // "Has anyone written a record for this patient" -- keyed off the data
  // rather than off the specialty column, which defaults to ortho and so
  // is never null. An autosaved draft creates the row before anyone has
  // decided anything, which a null check would misread as a finished
  // chart.
  const onboardedPatientIds = new Set(
    (conditionProfiles ?? [])
      .filter((c) =>
        Object.values((c.data ?? {}) as Record<string, string>).some(
          (v) => typeof v === "string" && v.trim()
        )
      )
      .map((c) => c.patient_id as string)
  );

  // `specialty` is a new column, so it is read in its own query and
  // merged in. The dashboard's main Promise.all is ~40 queries deep and
  // an unknown-column error inside it would blank every screen rather
  // than one chip -- the rule treatment_categories.image_url documents.
  //
  // Launched before the page's main query wave (see
  // conditionSpecialtyPromise), so this await is almost always already
  // settled: the isolation is kept, the extra serial round-trip is not.
  const { data: conditionSpecialtyRows } = await conditionSpecialtyPromise;
  const conditionSpecialtyByPatientId = new Map(
    (conditionSpecialtyRows ?? []).map((c) => [
      c.patient_id as string,
      parseConditionSpecialty(c.specialty),
    ])
  );

  // What a patient can be found by without it being on their card: session
  // and programme codes for every scope, Razorpay ids for a Money scope only
  // (see paymentRefsRead). The appointment and purchase rows' own payment ids
  // cover payments taken before the payments ledger existed.
  const paymentRefRows = await paymentRefsRead;
  // Awaited here: People search is the first reader of the programme IDs,
  // then the session screens below.
  const programmesData = await programmesRead;
  const searchRefsByPatientId = groupSearchRefs([
    // Every programme's ID, so pasting PED_PKG001 (or PED_PKG001-2/6) into
    // People -> Patients finds whose it is. The old SP/HS codes stay below.
    ...(programmesData?.rows ?? []).map((r) => ({
      patientId: r.patientId,
      kind: "programme" as const,
      value: r.code,
    })),
    ...appointmentsWithSessionCode.flatMap((a) => [
      { patientId: a.patient_id, kind: "session" as const, value: a.session_code },
      ...(canSeeMoney
        ? [{ patientId: a.patient_id, kind: "payment" as const, value: a.razorpay_payment_id }]
        : []),
    ]),
    ...(packagePurchaseSummaries ?? []).map((p) => ({
      patientId: p.patient_id,
      kind: "programme" as const,
      value: p.purchase_code,
    })),
    ...(homeVisitPurchases ?? []).map((p) => ({
      patientId: p.patient_id,
      kind: "programme" as const,
      value: p.purchase_code,
    })),
    ...(canSeeMoney
      ? (packagePurchases ?? []).map((p) => ({
          patientId: p.patient_id,
          kind: "payment" as const,
          value: p.razorpay_payment_id,
        }))
      : []),
    ...paymentRefRows.flatMap((r) => [
      { patientId: r.patient_id, kind: "payment" as const, value: r.razorpay_payment_id },
      { patientId: r.patient_id, kind: "order" as const, value: r.razorpay_order_id },
    ]),
  ]);

  const patientsTab = (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
      <h2 className="font-display font-bold text-lg text-slate-800 mb-1">
        Patients
        <span className="ml-2 text-xs font-normal text-slate-500">
          {patients.length} total
        </span>
      </h2>
      <p className="text-xs text-slate-500 mb-4">
        Each patient&apos;s Health Profile status and condition type is on their card.
        {(conditionRequestsPendingCount ?? 0) + (conditionAccessPendingCount ?? 0) > 0 && (
          <>
            {" "}
            <AdminScreenLink
              href={adminScreenHref("today", "health-reviews")}
              className="font-semibold text-teal-700 hover:underline"
            >
              {(conditionRequestsPendingCount ?? 0) + (conditionAccessPendingCount ?? 0)} waiting on review
            </AdminScreenLink>
            .
          </>
        )}
        {/* The question wording is a clinic setting, not a patient fact: it
            lived in a fold-out on this list, which every desk could open and
            only Master Admin can save. Settings is where it is edited. */}
        {scopeCanOpen(viewerScope, "settings") && (
          <>
            {" "}
            <AdminScreenLink
              href={adminScreenHref("settings", "clinical")}
              className="font-semibold text-teal-700 hover:underline"
            >
              Edit questions in Settings → Clinical Questions
            </AdminScreenLink>
            .
          </>
        )}
      </p>
      {patients.length === 0 ? (
        <p className="text-xs text-slate-500 py-4 text-center">
          No patients have signed up yet.
        </p>
      ) : (
        <AdminPeopleDirectory
          basePath="/admin/dashboard/patients"
          noun="patient"
          storageKey="admin-patients"
          people={patients.map((p) => {
            const signal = conditionSignalByPatientId.get(p.id);
            const signalText =
              signal && (signal.severity != null || signal.areaCount > 0)
                ? [
                    signal.severity != null ? `Severity ${signal.severity}/10` : null,
                    signal.areaCount > 0 ? `${signal.areaCount} pain area${signal.areaCount > 1 ? "s" : ""}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : null;
            return {
              id: p.id,
              full_name: p.full_name,
              subtitle: signalText ? `${p.email} · ${signalText}` : p.email,
              avatar_url: p.avatar_url,
              active: p.active,
              approved: p.approved,
              created_at: p.created_at,
              code: roleCodeMap.get(p.id)?.patient_code ?? null,
              // One row per patient: the Health Profile's state rides on the
              // directory instead of a second list of the same people. A
              // patient no therapist has written a record for yet is
              // "awaiting first record" -- the question that list answered.
              careStatus: onboardedPatientIds.has(p.id)
                ? conditionStatusByPatientId.get(p.id) ?? "not_started"
                : "awaiting_onboarding",
              conditionType: onboardedPatientIds.has(p.id)
                ? conditionSpecialtyByPatientId.get(p.id) ?? DEFAULT_CONDITION_SPECIALTY
                : null,
              searchRefs: searchRefsByPatientId.get(p.id),
              deletion: accountDeletions.get(p.id) ?? null,
            };
          })}
        />
      )}
    </div>
  );

  const therapistsTab = (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
      <h2 className="font-display font-bold text-lg text-slate-800 mb-4">
        Therapists
        <span className="ml-2 text-xs font-normal text-slate-500">
          {allTherapists.length} total
        </span>
      </h2>
      {allTherapists.length === 0 ? (
        <p className="text-xs text-slate-500 py-4 text-center">
          No therapists have applied yet.
        </p>
      ) : (
        <AdminPeopleDirectory
          basePath="/admin/dashboard/therapists"
          noun="therapist"
          storageKey="admin-therapists"
          people={allTherapists.map((t) => ({
            id: t.id,
            full_name: t.full_name,
            subtitle: t.credentials,
            avatar_url: t.avatar_url,
            active: t.active,
            approved: t.approved,
            created_at: t.created_at,
            code: roleCodeMap.get(t.id)?.therapist_code ?? null,
            // Passing it at all is what puts the specialisation filter and
            // column on this directory rather than the patients one.
            specialization: t.specialization ?? null,
            deletion: accountDeletions.get(t.id) ?? null,
          }))}
        />
      )}
    </div>
  );

  const allPeople = (allProfiles ?? []).map((p) => ({ id: p.id, full_name: p.full_name }));
  const categoriesForReassign = (treatmentCategories ?? []).map((c) => ({
    id: c.id,
    title: c.title,
    price_paise: c.price_paise,
    duration_minutes: c.duration_minutes,
    active: c.active,
  }));

  // The home-visit half of a session, resolved once and handed to both
  // screens that can open a session -- the calendar and the All Sessions
  // list -- so a visit shows the same detail whichever one it was opened
  // from. Names come from the profile map this page already builds, the same
  // avoid-a-blocked-RLS-join approach used everywhere else here.
  const timeRequestById = await timeRequestsPromise;
  // Which visits were bought on their own, so cancelling one refunds it
  // (homeVisitRefund.ts) and the drawer's Cancel dialog says so.
  const deliveredByVisitPurchase = new Map<string, number>();
  for (const v of homeVisitAppointments ?? []) {
    if (v.status === "completed" && v.home_visit_purchase_id) {
      const id = v.home_visit_purchase_id as string;
      deliveredByVisitPurchase.set(id, (deliveredByVisitPurchase.get(id) ?? 0) + 1);
    }
  }
  const refundableVisitPurchases = new Set(
    (homeVisitPurchases ?? [])
      .filter((p) => visitRefundsOnCancel(p, deliveredByVisitPurchase.get(p.id as string) ?? 0))
      .map((p) => p.id as string)
  );
  const homeVisitRows = (homeVisitAppointments ?? []).map((v) => ({
    ...v,
    refunds_on_cancel:
      !!v.home_visit_purchase_id && refundableVisitPurchases.has(v.home_visit_purchase_id as string),
    time_request: timeRequestById.get(v.id) ?? null,
    patientName: profileMap.get(v.patient_id)?.full_name ?? "Unknown patient",
    patientCode: roleCodeMap.get(v.patient_id)?.patient_code ?? null,
    therapistName: v.therapist_id
      ? profileMap.get(v.therapist_id)?.full_name ?? "Unknown therapist"
      : null,
  }));

  // Programme sessions reach the admin with their therapist pre-picked.
  // Every session booked against a programme (the patient's own, an
  // accepted suggestion, a visit on a home-visit programme) lands in
  // "Sessions with no therapist" unassigned; the purchase's locked therapist
  // is offered as one tap -- or, when the roster this page already holds
  // says they can no longer take that time, named as no longer free.
  // Everything is computed from rows already loaded here (no new table, so
  // nothing new for ADMIN_REALTIME_TABLES); the assign route re-checks.
  const programmeLocks: ProgrammeLocks = {
    packagePurchases: new Map(
      (packagePurchaseSummaries ?? []).map((p) => [p.id as string, (p.locked_therapist_id as string | null) ?? null])
    ),
    homeVisitPurchases: new Map(
      (homeVisitPurchases ?? []).map((p) => [p.id as string, (p.locked_therapist_id as string | null) ?? null])
    ),
  };
  const homeVisitPurchaseByAppointment = new Map(
    (homeVisitAppointments ?? []).map((v) => [v.id as string, (v.home_visit_purchase_id as string | null) ?? null])
  );
  const activeTherapistIds = new Set(
    (approvedTherapists ?? []).filter((t) => t.active !== false).map((t) => t.id as string)
  );
  const leaveDatesById = new Map(
    (leaveDetailRows ?? []).map((r) => [
      r.id as string,
      { from: (r.on_leave_from as string | null) ?? null, to: (r.on_leave_to as string | null) ?? null },
    ])
  );
  const programmePicks: Record<string, ProgrammePick> = {};
  for (const a of appointmentsWithSessionCode) {
    if (!a.slot_time) continue;
    const isVisit = homeVisitPurchaseByAppointment.has(a.id);
    const therapistId = programmeTherapistFor(
      {
        therapist_id: a.therapist_id ?? null,
        status: a.status,
        package_purchase_id: a.package_purchase_id ?? null,
        home_visit_purchase_id: homeVisitPurchaseByAppointment.get(a.id) ?? null,
      },
      programmeLocks
    );
    if (!therapistId) continue;
    const blocks = activeTherapistIds.has(therapistId)
      ? assignabilityFromRoster({
          slotTime: a.slot_time,
          durationMinutes: a.duration_minutes ?? null,
          bufferMinutes: isVisit ? adminSettings.homeVisitTravelBufferMinutes : 0,
          excludeAppointmentId: a.id,
          onLeave: onLeaveMap.get(therapistId) === true,
          leaveFrom: leaveDatesById.get(therapistId)?.from ?? null,
          leaveTo: leaveDatesById.get(therapistId)?.to ?? null,
          template: (availabilityTemplateRows ?? []).filter((r) => r.therapist_id === therapistId),
          overrides: (availabilityOverrideRows ?? []).filter((r) => r.therapist_id === therapistId),
          bookings: appointmentsWithSessionCode.filter((b) => b.therapist_id === therapistId),
        }).map((b) => b.message)
      : ["Is no longer an active, approved therapist."];
    programmePicks[a.id] = {
      therapistId,
      therapistName: profileMap.get(therapistId)?.full_name ?? "Programme therapist",
      blocks,
    };
  }

  const programmeTagsByAppointment = programmesData?.tagsByAppointment ?? {};

  // A desk without Money is not sent the books' side of a session: hiding a
  // column still serialises the prop (redactMoney.ts).
  const sessionScreenAppointments = moneyFor(appointmentsWithSessionCode, canSeeMoney);
  const sessionScreenHomeVisits = moneyFor(homeVisitRows, canSeeMoney);

  const calendarTab = (
    <AdminCalendarTab
      canSeeMoney={canSeeMoney}
      canManageSessions={canManageSessions}
      appointments={sessionScreenAppointments}
      people={allPeople}
      categories={categoriesForReassign}
      therapists={approvedTherapists ?? []}
      homeVisits={sessionScreenHomeVisits}
      programmePicks={programmePicks}
      programmeTags={programmeTagsByAppointment}
    />
  );

  const allSessionsTab = (
    <AdminAllSessionsTab
      canSeeMoney={canSeeMoney}
      canManageSessions={canManageSessions}
      appointments={sessionScreenAppointments}
      homeVisits={sessionScreenHomeVisits}
      people={allPeople}
      patientOptions={patients.map((p) => ({ id: p.id, full_name: p.full_name }))}
      categories={categoriesForReassign}
      therapists={approvedTherapists ?? []}
      programmePicks={programmePicks}
      programmeTags={programmeTagsByAppointment}
    />
  );

  const newBookingTab = (
    <AdminNewBookingTab
      patients={patients.map((p) => ({ id: p.id, full_name: p.full_name, email: p.email }))}
      therapists={activeApprovedTherapists.map((t) => ({
        id: t.id,
        full_name: t.full_name,
        specialization: t.specialization ?? null,
      }))}
      categories={categoriesForReassign}
      leadTimeHours={adminSettings.onlineBookingLeadTimeHours}
    />
  );

  // therapistId -> revenue-share %, only where an admin has actually set
  // one -- the Metrics tab's revenue breakdown treats a missing entry as
  // "can't compute a split," never as 0%, matching PatientProfitChart's
  // same rule for the identical reason (0% would understate a real payout
  // that just hasn't been configured yet).
  const therapistSharePercent = Object.fromEntries(
    allTherapists
      .filter((t) => t.revenue_share_percent !== null && t.revenue_share_percent !== undefined)
      .map((t) => [t.id, t.revenue_share_percent as number])
  );

  // patientId -> the referring hospital's revenue-share %, only for
  // patients actually referred by a hospital that has one set. Resolved
  // here (not in the client component) since both `patients` and
  // `hospitals` are already in scope from the same allProfiles fetch.
  const hospitalSharePercentById = new Map(
    hospitals
      .filter((h) => h.revenue_share_percent !== null && h.revenue_share_percent !== undefined)
      .map((h) => [h.id, h.revenue_share_percent as number])
  );
  // A suspended hospital stops earning revenue share going forward -- the
  // booking still counts in full toward gross revenue and clinic share
  // (see moneyByBucketFor), it's just the platform's 100% instead of a
  // split. Kept as an explicit 0% here (not left undefined) so it isn't
  // mistaken for the "share never configured" case, which excludes the
  // booking from the calc entirely instead of splitting it. Same live-view
  // convention as an ordinary revenue_share_percent edit -- applies to
  // every render going forward, not partitioned by suspension date.
  const hospitalActiveById = new Map(hospitals.map((h) => [h.id, h.active !== false]));
  const patientHospitalSharePercent = Object.fromEntries(
    patients
      .filter(
        (p) => p.referred_by_hospital_id && hospitalSharePercentById.has(p.referred_by_hospital_id)
      )
      .map((p) => {
        const hospitalId = p.referred_by_hospital_id as string;
        const configuredShare = hospitalSharePercentById.get(hospitalId) as number;
        const isActive = hospitalActiveById.get(hospitalId) ?? true;
        return [p.id, isActive ? configuredShare : 0];
      })
  );
  const hospitalReferredPatientIds = Object.fromEntries(
    patients.filter((p) => p.referred_by_hospital_id).map((p) => [p.id, true as const])
  );

  // One component, two screens: Summary answers "how much money", Performance
  // answers "how well did it go". The maths is identical and lives in
  // adminMetrics.ts either way -- see AdminMetricsTab's `view` prop.
  // Enriches the page's main appointments array with the home-visit columns
  // needed for correct payout math (visit_mode, travel_fee_paise, and the
  // cash collection/remittance pair the net-off reads). Left-joined via a
  // map rather than adding these columns to the shared select above -- that
  // select feeds Overview/Calendar/Session Story/Metrics too, so an
  // unknown-column error there would blank all of those, not just Payouts.
  const homeVisitPayoutDetailById = new Map(
    (homeVisitAppointments ?? []).map((v) => [
      v.id,
      {
        visit_mode: "home_visit" as const,
        travel_fee_paise: v.travel_fee_paise,
        payment_method: v.payment_method,
        cash_collected_at: v.cash_collected_at,
        cash_collected_amount_paise: v.cash_collected_amount_paise,
        cash_remitted_at: v.cash_remitted_at,
      },
    ])
  );
  // Built on the merged array, not the raw select: the money maths needs the
  // pay-later columns (a delivered session on terms is earned) and the rate
  // frozen at completion (what a session pays its therapist), and the raw
  // `appointments` rows carry neither -- so Payouts, Summary and Business
  // Health were working from the live rate and dropping pay-later sessions
  // that the request and settle routes count.
  const appointmentsForPayouts = appointmentsWithSessionCode.map((a) => ({
    ...a,
    ...(homeVisitPayoutDetailById.get(a.id) ?? {
      visit_mode: "online" as const,
      // Kept from the row: an admin can mark a video session paid in cash,
      // and a card fee charged on cash is a cost nobody paid.
      payment_method: a.payment_method ?? null,
    }),
  }));
  const homeVisitShareById = new Map(
    (homeVisitShareRows ?? []).map((r) => [r.id, r.home_visit_revenue_share_percent])
  );

  // Same map as homeVisitShareById, keyed for the Money screens' own
  // Record<string, number> props -- a therapist with no separate visit rate
  // is simply absent, which is what "fall back to the online share" means to
  // every consumer of it.
  const therapistHomeVisitSharePercent: Record<string, number> = {};
  for (const [id, percent] of homeVisitShareById) {
    if (percent !== null && percent !== undefined) therapistHomeVisitSharePercent[id] = percent;
  }

  // --- Business Health -----------------------------------------------------
  //
  // The seven standard finance figures, and the screen that takes the handful
  // of numbers this app cannot know. Everything else on them is derived from
  // the same rows the Money summary reads, so the two cannot disagree about
  // what the clinic earned.

  // `cost_class` arrives from its own query and is merged in here, so a
  // database that has not applied the column lists every cost and reads each
  // of them as a running cost -- which is exactly what they all were before
  // the column existed.
  const expenseClassById = new Map(
    (expenseClassRows ?? []).map((row) => [row.id, row.cost_class])
  );
  const businessExpensesWithClass: FinanceExpenseRow[] = (businessExpenseRows ?? []).map(
    (expense) => ({
      ...expense,
      cost_class: expenseClassById.get(expense.id) ?? null,
    })
  );

  const promoCodeIdByAppointmentId: Record<string, string> = {};
  for (const row of appointmentPromoRows ?? []) {
    if (row.promo_code_id) promoCodeIdByAppointmentId[row.id] = row.promo_code_id;
  }
  const promoCodeNameById: Record<string, string> = Object.fromEntries(
    promoCodeRows.map((code) => [code.id, code.code])
  );

  // Money taken for treatment nobody has had yet -- a real current liability,
  // and the one an owner reading their bank balance counts twice. Both
  // catalogues have the same shape (a count bought, a count claimed, what was
  // paid), so one helper serves them.
  const unusedPaidSessionsPaise =
    unusedPaidValuePaise(
      packagePurchasesForDisplay.map((purchase) => ({
        paidPaise: purchase.amount_paid_paise ?? 0,
        total: purchase.session_count ?? 0,
        used: purchase.sessions_used ?? 0,
        status: purchase.status ?? "",
        paymentStatus: purchase.payment_status ?? "",
      }))
    ) +
    unusedPaidValuePaise(
      homeVisitPurchasesForDisplay.map((purchase) => ({
        paidPaise: purchase.amount_paid_paise ?? 0,
        total: purchase.visit_count ?? 0,
        used: purchase.visits_used ?? 0,
        status: purchase.status ?? "",
        paymentStatus: purchase.payment_status ?? "",
      }))
    );

  const businessHealthTab = (
    <AdminBusinessHealthTab
      /* The payout-enriched array, for the reason the Money summary takes it:
         without the home-visit columns every travel reimbursement drops out of
         the therapists' share and reappears as profit. */
      appointments={appointmentsForPayouts}
      therapists={allTherapists}
      categories={(treatmentCategories ?? []).map((c) => ({ id: c.id, title: c.title }))}
      patients={patients.map((p) => ({ id: p.id, full_name: p.full_name }))}
      expenses={businessExpensesWithClass}
      gatewayFeePercent={adminSettings.paymentGatewayFeePercent}
      therapistSharePercent={therapistSharePercent}
      therapistHomeVisitSharePercent={therapistHomeVisitSharePercent}
      patientHospitalSharePercent={patientHospitalSharePercent}
      hospitalReferredPatientIds={hospitalReferredPatientIds}
      investments={capitalInvestments ?? []}
      campaigns={marketingCampaigns ?? []}
      balanceEntries={balanceSheetEntries ?? []}
      promoCodeIdByAppointmentId={promoCodeIdByAppointmentId}
      promoCodeNameById={promoCodeNameById}
      unusedPaidSessionsPaise={unusedPaidSessionsPaise}
      settings={financeSettings}
      canManageMoney={scopeCanManage(viewerScope, "money")}
      nowMs={nowTimestamp()}
    />
  );

  const financeInputsTab = (
    <AdminFinanceInputsTab
      investments={capitalInvestments ?? []}
      campaigns={marketingCampaigns ?? []}
      balanceEntries={balanceSheetEntries ?? []}
      promoCodes={promoCodeRows.map((code) => ({ id: code.id, code: code.code }))}
      settings={financeSettings}
      todayIso={istDateKey(new Date(nowTimestamp()).toISOString())}
    />
  );

  const moneySummaryTab = (
    <>
      <div className="mt-6">
      <AdminMetricsTab
        view="summary"
        /* The payout-enriched array, not the plain one: without visit_mode,
           travel_fee_paise and the cash columns, every home visit's travel
           reimbursement drops out of the therapists' share and reappears as
           clinic share, and the "owed to therapists" balance ignores cash
           the therapist is already holding. */
        appointments={appointmentsForPayouts}
        packagePurchases={(packagePurchaseSummaries ?? []).map((p) => ({
          category_id: p.category_id,
          payment_status: p.payment_status,
          amount_paid_paise: p.amount_paid_paise,
          paid_at: p.paid_at,
        }))}
        therapists={allTherapists}
        categories={(treatmentCategories ?? []).map((c) => ({ id: c.id, title: c.title }))}
        patients={patients.map((p) => ({ id: p.id, full_name: p.full_name }))}
        expenses={businessExpenseRows ?? []}
        gatewayFeePercent={adminSettings.paymentGatewayFeePercent}
        therapistSharePercent={therapistSharePercent}
        therapistHomeVisitSharePercent={therapistHomeVisitSharePercent}
        patientHospitalSharePercent={patientHospitalSharePercent}
        hospitalReferredPatientIds={hospitalReferredPatientIds}
        nowMs={nowTimestamp()}
      />

      </div>
    </>
  );

  // Operating quality, under Sessions rather than Money. Same component and
  // the same one-pass maths as the money views -- only the slice differs.
  // Delivery shows counts and rates only, so a desk without Money gets no
  // amount, cost or share at all (redactMoney.ts) -- the component computes
  // the money figures in the same pass but never renders them here.
  const deliveryTab = (
    <AdminMetricsTab
      view="delivery"
      appointments={moneyFor(appointmentsForPayouts, canSeeMoney, "all")}
      packagePurchases={(packagePurchaseSummaries ?? []).map((p) => ({
        category_id: p.category_id,
        payment_status: p.payment_status,
        amount_paid_paise: canSeeMoney ? p.amount_paid_paise : null,
        paid_at: p.paid_at,
      }))}
      therapists={
        canSeeMoney
          ? allTherapists
          : allTherapists.map((t) => ({ ...t, revenue_share_percent: null }))
      }
      categories={(treatmentCategories ?? []).map((c) => ({ id: c.id, title: c.title }))}
      patients={patients.map((p) => ({ id: p.id, full_name: p.full_name }))}
      expenses={canSeeMoney ? businessExpenseRows ?? [] : []}
      gatewayFeePercent={adminSettings.paymentGatewayFeePercent}
      therapistSharePercent={canSeeMoney ? therapistSharePercent : {}}
      therapistHomeVisitSharePercent={canSeeMoney ? therapistHomeVisitSharePercent : {}}
      patientHospitalSharePercent={canSeeMoney ? patientHospitalSharePercent : {}}
      hospitalReferredPatientIds={hospitalReferredPatientIds}
      nowMs={nowTimestamp()}
    />
  );

  const moneyBreakdownTab = (
    <>
      <AdminMetricsTab
        view="breakdown"
        appointments={appointmentsForPayouts}
        packagePurchases={(packagePurchaseSummaries ?? []).map((p) => ({
          category_id: p.category_id,
          payment_status: p.payment_status,
          amount_paid_paise: p.amount_paid_paise,
          paid_at: p.paid_at,
        }))}
        therapists={allTherapists}
        categories={(treatmentCategories ?? []).map((c) => ({ id: c.id, title: c.title }))}
        patients={patients.map((p) => ({ id: p.id, full_name: p.full_name }))}
        expenses={businessExpenseRows ?? []}
        gatewayFeePercent={adminSettings.paymentGatewayFeePercent}
        therapistSharePercent={therapistSharePercent}
        therapistHomeVisitSharePercent={therapistHomeVisitSharePercent}
        patientHospitalSharePercent={patientHospitalSharePercent}
        hospitalReferredPatientIds={hospitalReferredPatientIds}
        nowMs={nowTimestamp()}
      />

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 mt-8">
        <h2 className="font-display font-bold text-lg text-slate-800">
          Category Performance
        </h2>
        {/* The date range above filters the tables above it; this card counts
            every booking ever made, and said nothing about it -- it read as a
            filter that did not work. */}
        <p className="text-[11px] text-slate-500 mb-4" data-testid="category-performance-scope">
          All time. This card does not follow the date range above.
        </p>
        {!treatmentCategories || treatmentCategories.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            No categories yet - add one in Site Content to start tracking bookings.
          </p>
        ) : (
          <PagedList
            noun="category"
            nounPlural="categories"
            storageKey="admin-categories"
            className="space-y-3"
            items={treatmentCategories.map((c) => {
              const stats = categoryStats.get(c.id) ?? {
                totalBookings: 0,
                paidBookings: 0,
                totalRevenue: 0,
                packageCashCollected: 0,
              };
              return {
                id: c.id,
                node: (
                <div className="p-4 rounded-xl border border-slate-200 text-xs">
                  <p className="font-bold text-slate-900 mb-2">{c.title}</p>
                  {/* Two across on a phone: four columns of 70px could not hold a
                      six-figure rupee amount, which ran out of its box. */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <p className="text-slate-500">Bookings</p>
                      <p className="font-bold text-slate-900">
                        {stats.totalBookings}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Paid</p>
                      <p className="font-bold text-slate-900">
                        {stats.paidBookings}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Session revenue</p>
                      <p className="font-bold text-teal-700">
                        ₹{stats.totalRevenue.toLocaleString("en-IN")}
                      </p>
                    </div>
                    <div title="Package purchases paid for under this category, collected up front. Session revenue to the left recognises the same money gradually instead, one session at a time as they get scheduled -- so the two are deliberately different figures, not a discrepancy.">
                      <p className="text-slate-500">Package cash collected</p>
                      <p className="font-bold text-teal-700">
                        ₹{stats.packageCashCollected.toLocaleString("en-IN")}
                      </p>
                    </div>
                  </div>
                </div>
              ),
              };
            })}
          />
        )}
      </div>
    </>
  );

  const payoutsTab = (
    <AdminPayoutsTab
      therapists={allTherapists.map((t) => ({
        id: t.id,
        full_name: t.full_name,
        revenue_share_percent: t.revenue_share_percent,
        home_visit_revenue_share_percent: homeVisitShareById.get(t.id) ?? null,
      }))}
      appointments={appointmentsForPayouts}
      patients={patients.map((p) => ({ id: p.id, full_name: p.full_name }))}
      openRequests={(payoutRequests ?? [])
        .filter((r) => r.status === "pending" || r.status === "reviewing")
        .map((r) => ({
          therapistId: r.therapist_id,
          amountPaise: r.requested_amount_paise,
          requestedAt: r.requested_at,
          status: r.status,
        }))}
      lastPayouts={Array.from(
        (payoutBatches ?? []).reduce((latest, b) => {
          const prev = latest.get(b.therapist_id);
          if (!prev || b.created_at > prev.created_at) latest.set(b.therapist_id, b);
          return latest;
        }, new Map<string, NonNullable<typeof payoutBatches>[number]>())
      ).map(([therapistId, b]) => ({
        therapistId,
        amountPaise: b.amount_paise,
        paidAt: b.created_at,
        via: describePayout(b.method, b.note),
      }))}
      categories={(treatmentCategories ?? []).map((c) => ({ id: c.id, title: c.title }))}
      nowMs={nowTimestamp()}
    />
  );

  const payoutRequestRows: PayoutRequestRow[] = (payoutRequests ?? []).map((r) => {
    const therapist = profileMap.get(r.therapist_id);
    const summary =
      r.status === "pending" || r.status === "reviewing"
        ? computeTherapistPayoutSummary(
            r.therapist_id,
            therapist?.revenue_share_percent ?? null,
            appointmentsForPayouts.filter((a) => a.therapist_id === r.therapist_id),
            nowTimestamp(),
            homeVisitShareById.get(r.therapist_id) ?? null
          )
        : null;
    return {
      id: r.id,
      therapistId: r.therapist_id,
      therapistName: therapist?.full_name ?? "Unknown therapist",
      therapistCode: roleCodeMap.get(r.therapist_id)?.therapist_code ?? null,
      requestedAmountPaise: r.requested_amount_paise,
      requestedAt: r.requested_at,
      status: r.status as "pending" | "reviewing" | "completed",
      completedAt: r.completed_at,
      currentlyOwedPaise: summary?.owedPaise ?? 0,
      cashHeldPaise: summary?.cashHeldPaise ?? 0,
      shareSet: (therapist?.revenue_share_percent ?? null) !== null,
    };
  });
  const payoutRequestsBadgeCount = payoutRequestRows.filter(
    (r) => r.status === "pending" || r.status === "reviewing"
  ).length;

  // The open requests lead the Payouts screen and the history follows the
  // balances table, so the work is above the fold on a phone.
  const payoutRequestsOpenTab = <AdminPayoutRequestsTab requests={payoutRequestRows} part="open" />;
  const payoutRequestsCompletedTab = (
    <AdminPayoutRequestsTab requests={payoutRequestRows} part="completed" />
  );

  const paymentRefundRows = await paymentRefundRowsRead;
  const paymentRefundMap = refundsByPayment(
    paymentRefundRows.error
      ? []
      : (paymentRefundRows.data ?? []).map((r) => ({
          razorpay_refund_id: r.razorpay_refund_id,
          razorpay_payment_id: r.razorpay_payment_id,
          amount_paise: r.amount_paise,
          status: r.status,
          source: r.source,
          at: r.processed_at ?? r.failed_at ?? r.gateway_created_at ?? r.first_seen_at,
        })),
    appointmentsWithPayoutBatch
  );

  const paymentHistoryTab = (
    <AdminPaymentHistoryTab
      refundsByPaymentId={Object.fromEntries(paymentRefundMap)}
      refundRecordsUnreadable={!!paymentRefundRows.error}
      patients={patients.map((p) => ({
        id: p.id,
        full_name: p.full_name,
        code: roleCodeMap.get(p.id)?.patient_code ?? null,
      }))}
      therapists={allTherapists.map((t) => ({
        id: t.id,
        full_name: t.full_name,
        code: roleCodeMap.get(t.id)?.therapist_code ?? null,
      }))}
      appointments={appointmentsWithPayoutBatch}
      settlements={settlementsForMoneyIn?.settlements ?? []}
      settledBy={settlementsForMoneyIn?.settledBy ?? {}}
      settlementsUnreadable={settlementsForMoneyIn === null}
      packagePurchases={packagePurchases ?? []}
      paymentFailures={paymentFailures ?? []}
      payoutBatches={payoutBatches ?? []}
      categories={(treatmentCategories ?? []).map((c) => ({ id: c.id, title: c.title }))}
      programmeTagsByPurchase={programmesData?.tagsByPurchase ?? {}}
      programmeTagsByAppointment={programmeTagsByAppointment}
    />
  );

  const leaveDetailById = new Map(
    (leaveDetailRows ?? []).map((r) => [
      r.id,
      {
        from: (r.on_leave_from as string | null) ?? null,
        to: (r.on_leave_to as string | null) ?? null,
        reason: (r.on_leave_reason as string | null) ?? null,
      },
    ])
  );

  const rosterTab = (
    <AdminRosterTab
      therapists={allTherapists.map((t) => ({
        id: t.id,
        full_name: t.full_name,
        specialization: t.specialization ?? null,
        timezone: t.timezone,
        on_leave: onLeaveMap.get(t.id) ?? false,
        on_leave_from: leaveDetailById.get(t.id)?.from ?? null,
        on_leave_to: leaveDetailById.get(t.id)?.to ?? null,
        on_leave_reason: leaveDetailById.get(t.id)?.reason ?? null,
        approved: t.approved ?? null,
        active: t.active ?? null,
      }))}
      templateRows={availabilityTemplateRows ?? []}
      overrideRows={availabilityOverrideRows ?? []}
      scheduleVersions={Object.fromEntries(
        (scheduleStateRows ?? []).map((r) => [r.therapist_id as string, r.version as number])
      )}
      // Only what the roster needs to warn about hours being removed from
      // under a booking -- the same array every other session screen on this
      // page already has, not a second fetch.
      appointments={appointmentsWithPayoutBatch.map((a) => ({
        id: a.id,
        therapist_id: a.therapist_id ?? null,
        slot_time: a.slot_time ?? null,
        status: a.status ?? null,
        patientName: profileMap.get(a.patient_id)?.full_name ?? "Unknown patient",
      }))}
      todayKey={istDateKey(new Date(nowTimestamp()).toISOString())}
      // The schedule and exception routes are `sessions`; leave is `people`.
      // Every scope that can open this section holds both today, but the
      // flags are computed rather than assumed -- a scope table change must
      // hide the control, not produce a 403 with nothing explaining it.
      canManageSchedule={canManageSessions}
      canManageLeave={scopeCanOpen(viewerScope, "people")}
    />
  );

  const b2bBadgeCount =
    (b2bLeads?.filter((l) => l.status === "new").length ?? 0) +
    (referrals?.filter((r) => r.status === "pending_review").length ?? 0);

  const packageTitleMap = new Map((packages ?? []).map((p) => [p.id, p.title]));
  const categoryTitleMap = new Map((treatmentCategories ?? []).map((c) => [c.id, c.title]));
  const packagePurchaseRows = packagePurchasesForDisplay.map((p) => ({
    id: p.id,
    purchaseCode: p.purchase_code,
    patientId: p.patient_id,
    patientName: profileMap.get(p.patient_id)?.full_name ?? "Unknown patient",
    patientCode: roleCodeMap.get(p.patient_id)?.patient_code ?? null,
    packageId: p.package_id,
    // A purchase made from a per-session recommendation hangs off a hidden
    // course row the catalog list leaves out, so it is named for its condition.
    packageTitle:
      packageTitleMap.get(p.package_id) ??
      (categoryTitleMap.get(p.category_id)
        ? `${categoryTitleMap.get(p.category_id)} - recommended course`
        : "Session Package"),
    categoryId: p.category_id,
    categoryTitle: categoryTitleMap.get(p.category_id) ?? "-",
    therapistId: p.locked_therapist_id,
    therapistName: p.locked_therapist_id ? profileMap.get(p.locked_therapist_id)?.full_name ?? "Unknown therapist" : null,
    sessionCount: p.session_count,
    sessionsUsed: p.sessions_used,
    completedCount: p.completed_count,
    scheduledCount: p.scheduled_count,
    pendingCount: p.pending_count,
    amountPaidPaise: p.amount_paid_paise,
    paymentStatus: p.payment_status,
    status: p.status,
    expiresAt: p.expires_at,
    createdAt: p.created_at,
  }));

  // An area is "in use" if any visit already points at it. patient_addresses
  // also reference areas, but an address is editable by its owner and never
  // needs the historical fee context a delivered visit does, so a visit is
  // the thing that makes an area permanent.
  const usedAreaIds = new Set(
    (homeVisitAreaUsage ?? []).map((a) => a.visit_area_id as string).filter(Boolean)
  );

  const homeVisitPackageTitleMap = new Map((homeVisitPackages ?? []).map((p) => [p.id, p]));
  const homeVisitNowMs = nowTimestamp();
  const homeVisitCompletedByPurchase = new Map<string, number>();
  const homeVisitScheduledByPurchase = new Map<string, number>();
  for (const v of homeVisitAppointments ?? []) {
    if (!v.home_visit_purchase_id) continue;
    if (v.status === "completed") {
      homeVisitCompletedByPurchase.set(
        v.home_visit_purchase_id,
        (homeVisitCompletedByPurchase.get(v.home_visit_purchase_id) ?? 0) + 1
      );
    } else if (
      (v.status === "requested" || v.status === "confirmed") &&
      v.slot_time &&
      new Date(v.slot_time).getTime() > homeVisitNowMs
    ) {
      homeVisitScheduledByPurchase.set(
        v.home_visit_purchase_id,
        (homeVisitScheduledByPurchase.get(v.home_visit_purchase_id) ?? 0) + 1
      );
    }
  }
  const homeVisitPurchaseRows = homeVisitPurchasesForDisplay.map((p) => {
    const completedCount = homeVisitCompletedByPurchase.get(p.id) ?? 0;
    const scheduledCount = homeVisitScheduledByPurchase.get(p.id) ?? 0;
    return {
      id: p.id,
      purchaseCode: p.purchase_code,
      patientId: p.patient_id,
      patientName: profileMap.get(p.patient_id)?.full_name ?? "Unknown patient",
      patientCode: roleCodeMap.get(p.patient_id)?.patient_code ?? null,
      packageId: p.package_id,
      packageTitle: homeVisitPackageTitleMap.get(p.package_id)?.title ?? "Recommended home visits",
      therapistId: p.locked_therapist_id,
      therapistName: p.locked_therapist_id
        ? profileMap.get(p.locked_therapist_id)?.full_name ?? "Unknown therapist"
        : null,
      visitCount: p.visit_count,
      visitsUsed: p.visits_used,
      completedCount,
      scheduledCount,
      pendingCount: Math.max(p.visit_count - p.visits_used, 0),
      amountPaidPaise: p.amount_paid_paise,
      paymentMode: p.payment_mode,
      paymentStatus: p.payment_status,
      status: p.status,
      expiresAt: p.expires_at,
      createdAt: p.created_at,
    };
  });

  // Purchases somebody paid for, or agreed at the door, and never booked a
  // single appointment against. The one state where the clinic has taken a
  // decision from a patient and delivered nothing at all -- and until this,
  // every mechanism pointing at it pointed at the *patient*: the balance on
  // their Programmes screen, an unbooked-sessions item pinned to their own
  // dashboard. Which is the failure, since the patient is exactly who has
  // already stopped. Both kinds are counted together, because the work is
  // one phone call either way.
  const purchasesUnscheduled =
    countAwaitingFirstBooking(packagePurchaseRows, nowTimestamp()) +
    countAwaitingFirstBooking(homeVisitPurchaseRows, nowTimestamp());

  // Programmes -> All Programmes: every recommendation and the purchase it
  // became, as one row each (src/lib/adminProgrammesServer.ts). Replaces
  // Catalog -> Purchases and the reading half of Sessions -> Recommendations.
  const programmesAllTab = (
    <AdminProgrammesTab
      rows={programmesData?.rows ?? []}
      conditions={programmesData?.conditions ?? []}
      therapists={programmesData?.therapists ?? []}
      allTherapists={activeApprovedTherapists.map((t) => ({ id: t.id, full_name: t.full_name }))}
      canManage={canManageProgrammes}
      canSeeMoney={canSeeMoney}
      failed={programmesData?.failed ?? []}
      loadFailed={canSeeProgrammes && !programmesData}
      idsMissing={programmesData?.idsMissing ?? false}
      nowMs={nowTimestamp()}
    />
  );

  const catalogAreasTab = (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
      <h2 className="font-display font-bold text-lg text-slate-800 mb-1">Service Areas</h2>
      <p className="text-xs text-slate-500 mb-4">
        Which pincodes home visits can be sold in, and the travel fee each one carries. The
        waitlist below is demand from outside those areas - a request for this list to grow.
      </p>
      <HomeVisitAreaManager
        areas={(homeVisitAreas ?? []).map((a) => ({
          ...a,
          in_use: usedAreaIds.has(a.id),
          pending_visits:
            areaCommitments === null ? null : areaCommitments.get(a.id)?.visits ?? 0,
        }))}
        waitlist={homeVisitWaitlist ?? []}
      />
    </div>
  );

  // Site Content used to be one tab holding four unrelated things. Its
  // categories are what we sell (Catalog); its brand strings, public-page
  // content and ratings switch are configuration (Settings).
  // What is actually on sale right now, above the editor -- Catalog is the
  // one section where the question is "what does a patient see?", and that
  // was only answerable by opening all four tabs and counting.
  const activeCategoryCount = (treatmentCategories ?? []).filter((c) => c.active).length;
  const homeVisitPriceRows = (homeVisitPackages ?? []).filter(isHomeVisitPriceRow);
  const clinicWideVisit = clinicWideHomeVisitRate(homeVisitPriceRows);
  const countryPricing = await countryPricingRead;
  const faqTopics = await faqTopicsRead;
  const catalogCountriesTab = countryPricing ? (
    <AdminCountryPricingTab
      rows={countryPricing.rows.map((r) => ({
        code: r.code,
        enabled: r.enabled,
        markupPercent: r.markupPercent,
        unitsPerInr: r.unitsPerInr,
        rounding: r.rounding ?? DEFAULT_PRICE_ROUNDING,
        pendingUnitsPerInr: countryPricing.extras?.get(r.code)?.pendingUnitsPerInr ?? null,
        pendingRateFetchedAt: countryPricing.extras?.get(r.code)?.pendingRateFetchedAt ?? null,
      }))}
      roundingAvailable={countryPricing.extras !== null}
      settings={countryPricing.settings}
      ratesFetchedAt={countryPricing.ratesFetchedAt}
      samples={(treatmentCategories ?? [])
        .filter((c) => c.active && typeof c.price_paise === "number" && c.price_paise > 0)
        .map((c) => ({ id: c.id, title: c.title, pricePaise: c.price_paise as number }))}
      canManage={workableSections.includes("catalog")}
      nowMs={nowTimestamp()}
    />
  ) : (
    <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
      Countries &amp; currency couldn&apos;t be loaded. Nothing has changed - every visitor is still
      priced as before. Try Refresh in a moment.
    </div>
  );

  const catalogStrip = (
    <div className="mb-5">
      <StatStrip
        cells={[
          {
            label: "Conditions on sale",
            value: String(activeCategoryCount),
            note:
              (treatmentCategories ?? []).length > activeCategoryCount
                ? `${(treatmentCategories ?? []).length - activeCategoryCount} hidden from patients`
                : "All of them are live",
            accent: "bg-teal-500",
          },
          {
            label: "Home visit price",
            value: clinicWideVisit ? formatInr(clinicWideVisit.pricePaise) : "Not set",
            note: !adminSettings.homeVisitEnabled
              ? "Home visits are switched off"
              : clinicWideVisit
                ? "Clinic-wide, one visit"
                : "Set it under Home visits below",
            accent: clinicWideVisit && adminSettings.homeVisitEnabled ? "bg-amber-500" : "bg-slate-400",
          },
          {
            label: "Service areas",
            value: String((homeVisitAreas ?? []).length),
            note: adminSettings.homeVisitEnabled ? "Pincodes a therapist will travel to" : "Home visits are switched off",
            accent: adminSettings.homeVisitEnabled ? "bg-emerald-500" : "bg-slate-400",
          },
          {
            label: "Programmes sold",
            value: String(packagePurchaseRows.length),
            note: "Package purchases on record",
            accent: "bg-slate-400",
          },
        ]}
      />
    </div>
  );

  // Conditions is the one catalogue: each condition is sold as one video
  // session at its own price, and as one home visit at its home-visit price.
  // Which service booking opens on: defaultServiceRead, started with the
  // early reads at the top.
  // A course of either is a therapist's recommendation, priced from these
  // same figures -- which is why the old Packages screen went.
  // Null when the column is not there yet: the form then hides the field.
  const conditionCodeRows = await conditionCodesRead;
  const defaultServiceId = await defaultServiceRead;
  const conditionCodeById = conditionCodeRows
    ? new Map(conditionCodeRows.map((r) => [r.id, r.short_code]))
    : null;
  const catalogConditionsTab = (
    <div className="space-y-8">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <h2 className="font-display font-bold text-xl text-slate-800 mb-1">Conditions</h2>
        <p className="text-xs text-slate-500">
          What we treat, and what one session of each costs - online and at home. A course of
          sessions is never set here: a therapist recommends one after seeing the patient, at
          these same prices.
        </p>
        <nav aria-label="Conditions sections" className="mt-3 flex flex-wrap gap-2 text-xs font-semibold">
          <a href="#catalog-online" className="rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-teal-800 hover:border-teal-400">
            Online sessions
          </a>
          <a href="#catalog-home-visits" className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-amber-800 hover:border-amber-400">
            Home visits
          </a>
        </nav>
      </div>

      <section id="catalog-online" className="scroll-mt-24 bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <h3 className="font-display font-bold text-lg text-slate-800 mb-1">Online sessions</h3>
        <p className="text-xs text-slate-500 mb-4">
          One video session per condition, at the price shown. Controls what shows on the public
          /conditions page, and what patients can pick (and get charged) in the booking wizard.
        </p>
        <TreatmentCategoryManager
          defaultServiceId={defaultServiceId}
          categories={(treatmentCategories ?? []).map((c) => ({
            ...c,
            image_url: categoryImageById.get(c.id) ?? null,
            ...(categoryFocalById.get(c.id) ?? {}),
            specialty: categorySpecialtyById.get(c.id) ?? null,
            short_code: conditionCodeById?.get(c.id) ?? null,
            featured: categoryFeaturedById.get(c.id) ?? false,
            points: Array.isArray(c.points) ? (c.points as string[]) : [],
          }))}
        />
      </section>

      <section id="catalog-home-visits" className="scroll-mt-24 bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <h3 className="font-display font-bold text-lg text-slate-800 mb-1">Home visits</h3>
        <p className="text-xs text-slate-500 mb-4">
          {"One visit at the patient's address. Every condition uses the clinic-wide price unless you set its own."}
        </p>
        <HomeVisitPriceList
          canManage={workableSections.includes("catalog")}
          homeVisitEnabled={adminSettings.homeVisitEnabled}
          priceRows={homeVisitPriceRows}
          conditions={(treatmentCategories ?? [])
            .filter((c) => c.active)
            .map((c) => ({ id: c.id, title: c.title }))}
        />
      </section>
    </div>
  );

  // This page hides the shared Navbar entirely, so it needs the debug
  // bar's own top offset for its fixed sidebar. See AdminShell's offsetTop prop.
  const showDebugNav = isDebugNavVisible();

  const settingsBrandTab = (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
      <BrandContactDetailsForm
        details={{
          siteName: adminSettings.siteName,
          siteTagline: adminSettings.siteTagline,
          siteDescription: adminSettings.siteDescription,
          contactEmail: adminSettings.contactEmail,
          whatsappNumber: adminSettings.whatsappNumber,
          contactPhone: adminSettings.contactPhone,
          footerCopyrightText: adminSettings.footerCopyrightText,
          socialLinks: Object.fromEntries(
            SOCIAL_LINK_COLUMNS.map((column) => [column, socialLinksRow?.[column] ?? ""])
          ),
        }}
      />
    </div>
  );

  // Long enough to need a map of itself -- see SettingsJumpNav. The blocks
  // are in the order an owner reads the site: what visitors are shown, then
  // what it says, then what it says about itself, then other people's words.
  // Three show/hide switches for public sections, in their own isolated read
  // (new columns: a database without them shows all three and draws them on).
  const publicSectionsShown = scopeCanOpen(viewerScope, "settings")
    ? await readPublicSectionVisibility()
    : null;

  // site_theme in its own read for the same reason: a database a step behind
  // still shows the old switch's answer (deviceTheme.ts).
  const themeMode: ThemeMode = scopeCanOpen(viewerScope, "settings")
    ? await (async () => {
        const { data, error } = await supabase.from("site_settings").select("site_theme").maybeSingle();
        return resolveThemeMode(error ? null : (data as { site_theme?: unknown } | null)?.site_theme, adminSettings.followDeviceTheme);
      })()
    : resolveThemeMode(null, adminSettings.followDeviceTheme);

  // home_variant in its own read too: a database without the column shows
  // the current home as live, which is what the public site does then.
  // The preview switch is this browser's cookie, not a setting.
  const homeVariantLive: HomeVariant = scopeCanOpen(viewerScope, "settings")
    ? await (async () => {
        const { data, error } = await supabase.from("site_settings").select("home_variant").maybeSingle();
        return resolveHomeVariant(error ? null : (data as { home_variant?: unknown } | null)?.home_variant);
      })()
    : "classic";
  const homePreviewOn = wantsHomePreview((await cookies()).get(HOME_PREVIEW_COOKIE)?.value);

  // Who claimed which promo code, for the list under the codes. Money scope
  // only -- the screen is a Money one and names patients.
  // Trusted-patient codes, listed under the promo codes. Their own read: a
  // new table, so a database without it shows "could not be loaded" there
  // and nothing else changes.
  const trustedCodes: TrustedCodeRow[] | null = scopeCanOpen(viewerScope, "money")
    ? await (async () => {
        const { data, error } = await admin
          .from("trusted_patient_codes")
          .select("id, code, patient_name, reason, note, match_email, match_phone, status, created_at, redeemed_at, redeemed_by")
          .order("created_at", { ascending: false })
          .limit(200);
        if (error) return null;
        const redeemerIds = [...new Set((data ?? []).map((r) => r.redeemed_by).filter((v): v is string => !!v))];
        const { data: people } = redeemerIds.length
          ? await admin.from("profiles").select("id, full_name").in("id", redeemerIds)
          : { data: [] as { id: string; full_name: string | null }[] };
        const nameOf = new Map((people ?? []).map((p) => [p.id, p.full_name ?? "Patient"]));
        return (data ?? []).map((r) => ({
          id: r.id as string,
          code: r.code as string,
          patientName: r.patient_name as string,
          reason: r.reason as string,
          note: (r.note as string | null) ?? null,
          matchEmail: (r.match_email as string | null) ?? null,
          matchPhone: (r.match_phone as string | null) ?? null,
          status: r.status as TrustedCodeRow["status"],
          createdAt: r.created_at as string,
          redeemedAt: (r.redeemed_at as string | null) ?? null,
          redeemedBy: r.redeemed_by ? { id: r.redeemed_by as string, name: nameOf.get(r.redeemed_by as string) ?? "Patient" } : null,
        }));
      })().catch(() => null)
    : [];

  const promoClaims = scopeCanOpen(viewerScope, "money")
    ? await readPromoClaims(
        admin,
        promoCodeRows.map((c) => ({ id: c.id, code: c.code, description: c.description ?? null }))
      ).catch(() => null)
    : [];

  const settingsPublicSiteTab = (
    <div className="space-y-8">
      <SettingsJumpNav
        offsetTop={showDebugNav}
        sections={[
          { id: "public-ratings", label: "Ratings" },
          { id: "public-walkthrough", label: "Home page walkthrough" },
          { id: "public-mission", label: "Mission & vision" },
          { id: "public-promises", label: "Promises" },
          { id: "public-limits", label: "Limits" },
          { id: "public-splash", label: "Opening splash" },
          { id: "public-appearance", label: "Appearance" },
          { id: "public-home-page", label: "Home page" },
          { id: "public-testimonials", label: "Testimonials" },
          { id: "public-faq", label: "FAQ" },
        ]}
      />

      <SettingsSection id="public-ratings">
        <SiteRatingsVisibilityToggle visible={siteSettings?.ratings_visible_publicly ?? true} />
      </SettingsSection>

      <SettingsSection id="public-walkthrough">
        <HomePageWalkthroughForm seconds={adminSettings.journeyStepSeconds} />
      </SettingsSection>

      <SettingsSection id="public-mission">
        <MissionStatementForm
          mission={missionCopyRow?.mission_statement ?? ""}
          vision={missionCopyRow?.vision_statement ?? ""}
        />
      </SettingsSection>

      <SettingsSection id="public-promises">
        {publicSectionsShown && (
          <PublicSectionVisibilityToggle section="promises" visible={publicSectionsShown.promises} />
        )}
        <MissionPrincipleManager
          kind="promise"
          rows={missionPrincipleRows ?? []}
          heading="What We Promise"
          blurb="The four cards under your mission, on the Home page as headlines and in full on Our Mission. Each one should be something a patient could hold you to - a rule the platform actually keeps, not an intention."
          noun="promise"
        />
      </SettingsSection>

      <SettingsSection id="public-limits">
        {publicSectionsShown && (
          <PublicSectionVisibilityToggle section="limits" visible={publicSectionsShown.limits} />
        )}
        <MissionPrincipleManager
          kind="limit"
          rows={missionPrincipleRows ?? []}
          heading="What We Will Not Do"
          blurb="The band at the foot of Our Mission. Saying plainly what the clinic will not do is believed where a page that claims everything is not - so keep these real, and keep them ones you would repeat on the phone."
          noun="limit"
        />
      </SettingsSection>

      <SettingsSection id="public-splash">
        <SplashScreenForm
          enabled={adminSettings.splashEnabled}
          brandLine={adminSettings.splashBrandLine}
          siteName={adminSettings.siteName}
          phrase={adminSettings.splashPhrase}
          holdSeconds={adminSettings.splashHoldSeconds}
          revisitMinutes={adminSettings.splashRevisitMinutes}
        />
      </SettingsSection>

      <SettingsSection id="public-appearance">
        <AppearanceForm mode={themeMode} />
      </SettingsSection>

      <SettingsSection id="public-home-page">
        <HomeVariantForm live={homeVariantLive} previewOn={homePreviewOn} />
      </SettingsSection>

      <SettingsSection id="public-testimonials">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
          <h2 className="font-display font-bold text-lg text-slate-800 mb-1">Testimonials</h2>
          <p className="text-xs text-slate-500 mb-4">
            Controls the patient-story band on the Home page and Our Mission.
          </p>
          {publicSectionsShown && (
            <PublicSectionVisibilityToggle section="testimonials" visible={publicSectionsShown.testimonials} />
          )}
          <TestimonialManager
            testimonials={(testimonials ?? []).map((t) => ({
              ...t,
              avatar_url: testimonialAvatarById.get(t.id) ?? null,
              consent_recorded_at: testimonialConsentById.get(t.id)?.consent_recorded_at ?? null,
              consent_note: testimonialConsentById.get(t.id)?.consent_note ?? null,
            }))}
          />
        </div>
      </SettingsSection>

      <SettingsSection id="public-faq">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
          <h2 className="font-display font-bold text-lg text-slate-800 mb-1">FAQ</h2>
          <p className="text-xs text-slate-500 mb-4">Controls what shows on the public /faq page.</p>
          <FaqManager
            faqs={(faqs ?? []).map((f) => ({ ...f, topic: faqTopics?.get(f.id) ?? null }))}
            topicsReadable={faqTopics !== null}
          />
        </div>
      </SettingsSection>
    </div>
  );

  // When a single session may be booked, cancelled and joined -- and nothing
  // else. This screen used to carry six unrelated stacks with no heading
  // between them: these rules, the two acquisition discounts, the
  // recommendation rules, the programme rules and the nine home-visit
  // settings. An owner opening it to change a refund window scrolled past
  // the discount that decides what every new patient pays, so the other two
  // groups are their own screens now (Offers & Discounts, Programmes & Home
  // Visits) and each one says what it is in the header.
  const unassignedRescueHours = await unassignedRescueHoursRead;
  const bookingHindiEnabled = await bookingHindiEnabledRead;
  const settingsBookingTab = (
    <AdminFeatureControlTab
      settings={adminSettings}
      adminEmail={adminProfile?.email ?? user.email ?? ""}
      view="booking"
      unassignedRescueHours={unassignedRescueHours}
      bookingHindiEnabled={bookingHindiEnabled}
    />
  );

  // The two discounts a patient can end up with by themselves. The third and
  // fourth -- promo codes and a goodwill adjustment -- deliberately are not
  // here: a promo campaign sits on Money -> Costs beside the figure it costs,
  // and goodwill is applied to one named session rather than configured. The
  // note says so, because "where is the promo code screen" is the question
  // this split otherwise creates.
  const settingsOffersTab = (
    <div className="space-y-8">
      <FirstSessionOfferForm
        enabled={firstSessionOffer.enabled}
        type={firstSessionOffer.type}
        value={firstSessionOffer.value}
        promoOpenToNewPatients={promoCodesEnabled && firstTimerPromo.firstTimersEnabled}
        stacking={firstTimerPromo.stacking}
        sampleListPricePaise={
          (treatmentCategories ?? []).find((c) => c.active)?.price_paise ?? null
        }
      />
      <InviteRewardsForm settings={inviteSettings} />
      <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
        <h2 className="font-display text-sm font-bold text-slate-800">
          Looking for promo codes?
        </h2>
        <p className="mt-1 text-xs text-slate-600">
          A promo code is a campaign you run for a while, so it lives on{" "}
          <span className="font-semibold text-slate-700">Money &rarr; Costs</span>, next to
          the figure showing what your discounts cost. Taking money off one
          patient&rsquo;s unpaid session is not set up here either &mdash; open that session
          and apply a goodwill discount to it.
        </p>
      </div>
    </div>
  );

  // A programme is a course of sessions a therapist recommends; a home visit
  // is a session delivered at the patient's address. Both are "more than one
  // appointment, arranged in advance", which is why they read as one screen
  // and neither belongs beside the rule for a single video booking.
  const settingsProgrammesTab = (
    <div className="space-y-8">
      <SettingsJumpNav
        offsetTop={showDebugNav}
        sections={[
          { id: "prog-recommendations", label: "Recommendations" },
          { id: "prog-programmes", label: "Programmes" },
          { id: "prog-home-visits", label: "Home visits" },
        ]}
      />
      <SettingsSection id="prog-recommendations">
        <RecommendationSettingsForm
          settings={adminSettings}
          requiresApproval={carePlanRequiresApproval}
          // Null (unreadable) shows as off and the control is disabled.
          fastTrackEnabled={carePlanFastTrackEnabled}
        />
      </SettingsSection>
      <SettingsSection id="prog-programmes">
        <PackageSettingsForm
          settings={adminSettings}
          therapistSuggestionsEnabled={therapistSuggestionsEnabled}
          autoAssignEnabled={adminSettings.autoAssignTherapistEnabled}
          autoAssignReadiness={
            availabilityTemplateRows
              ? autoAssignReadiness(therapistsWithHours(allTherapists, availabilityTemplateRows))
              : undefined
          }
        />
      </SettingsSection>
      <SettingsSection id="prog-home-visits">
        <HomeVisitSettingsForm
          settings={adminSettings}
          areaCount={(homeVisitAreas ?? []).length}
          priceCount={homeVisitPriceRows.length}
          commitment={homeVisitCommitmentTotal}
        />
      </SettingsSection>
    </div>
  );

  const settingsClinicalTab = (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
      <h2 className="font-display font-bold text-lg text-slate-800 mb-1">Clinical Questions</h2>
      <p className="text-xs text-slate-500 mb-4">
        The Health Profile question sets and the Pain Map templates. Editing these changes
        what patients and therapists are asked from here on; answers already submitted are
        untouched.
      </p>
      <QuestionBankManager />
      {/* The licensed-scale switch lives here and only here: Settings is
          Master Admin only, the route it calls (update-setting) is
          requireAdminScope("settings"), and the Patient Conditions screen
          that also shows the question banks is open to other scopes. */}
      <div className="mt-6 border-t border-slate-100 pt-6">
        <LicensedMeasureSettings />
      </div>
      {/* Same screen and the same reasoning: a clinical rule the Master
          Admin sets through update-setting ("settings" scope). */}
      <div className="mt-6 border-t border-slate-100 pt-6">
        <SixMinuteWalkEquationSettings />
      </div>
      {/* "Check, find, treat": the clinic's test and exercise switches and
          the sternal rule -- update-setting, "settings" scope, as above. */}
      <div className="mt-6 border-t border-slate-100 pt-6">
        <CheckLibrarySettings />
      </div>
    </div>
  );

  // In-process counters, not a query: whether this server can tell callers
  // apart is a fact about the hosting rather than about any one request, so
  // it costs nothing and is read where the health checks are built.
  const rateLimitIdentity = rateLimitIdentifierStats();
  const checkoutSpeed = await checkoutSpeedRead;
  // The open Risk cases, so a System Health finding links to its case only
  // where one exists. The same early read the Risk screen awaits below;
  // awaiting it here as well costs nothing extra.
  const [{ data: openRiskRowsForHealth }] = await riskFirstWaveEarly;
  const healthRiskCaseIds = [
    ...new Set(
      ((openRiskRowsForHealth ?? []) as RiskSignalQueryRow[])
        .filter((r) => r.subject_kind === "appointment")
        // Only cases this desk's Risk screen will show.
        .filter((r) => viewerScope === "full" || (viewerRiskRules as readonly string[]).includes(r.rule_key))
        .map((r) => r.subject_id)
    ),
  ];

  const settingsHealthTab = (
    <AdminSystemHealthTab
      riskCaseSubjectIds={viewerCanSeeRisk ? healthRiskCaseIds : []}
      syncIssues={googleMeetSyncIssues}
      waitingRoomIssues={meetWaitingRoomIssues}
      // Read here rather than in the component: this is a server-only
      // secret, and only its presence crosses to the browser.
      webhookSecretConfigured={!!process.env.RAZORPAY_WEBHOOK_SECRET}
      googleConnection={googleConnection}
      googleCheckedAt={googleConnectionCheckedAt()}
      accounting={accountingHealth}
      openAccessEnabled={adminSettings.meetOpenAccessEnabled}
      rateLimitIdentity={rateLimitIdentity}
      checkoutSpeed={checkoutSpeed}
      canFix={scopeCanManage(viewerScope, "settings")}
      renderedAt={nowTimestamp()}
    />
  );

  // The technical shelf. One switch, deliberately alone: see
  // AdminAdvancedTab for why it is not on Programmes & Home Visits.
  const settingsAdvancedTab = (
    <AdminAdvancedTab ledgerAuthoritative={adminSettings.entitlementLedgerAuthoritative} />
  );

  const settingsDevReachoutsTab = (
    <DevReachoutsTab
      reachouts={devReachoutRows ?? []}
      devContactEnabled={adminSettings.devContactEnabled}
      devContactEmail={adminSettings.devContactEmail}
    />
  );

  const settingsSecurityTab = (
    <>
      <AdminFeatureControlTab
        settings={adminSettings}
        adminEmail={adminProfile?.email ?? user.email ?? ""}
        view="security"
      />
      {/* Self-fetching; its route is requireAdminScope("settings"). */}
      <PhoneLoginSettings />
      {/* Self-fetching; its route is requireAdminScope("settings"). */}
      <StatsDoorSettings />
      {/* Self-fetching; its route is requireAdminScope("settings"). */}
      <StatsGoalsSettings />
    </>
  );

  const adminRows: AdminRow[] = (allProfiles ?? [])
    .filter((p) => p.role === "admin")
    .map((p) => ({
      id: p.id,
      fullName: p.full_name,
      email: p.email,
      scope: parseAdminScope(adminScopeById.get(p.id)),
      // `active` is the suspension flag getAdminUser and the proxy already
      // refuse on; until now nothing in the product could set it for an
      // admin. Null on an older row means active, same reading every other
      // role's screens give it.
      active: p.active !== false,
      isSelf: p.id === user.id,
    }))
    // By name, because a directory of people with no stated order has one
    // anyway -- whatever Postgres hands back, which can differ between two
    // renders of the same screen. That is invisible while everyone fits on
    // one page and becomes a real fault the moment they do not: this list
    // pages at ten, so an unordered read decides *who is on page one*, and
    // an owner looking for somebody finds them somewhere different each
    // time. Unnamed rows sort last rather than being called "Unnamed admin"
    // here -- that wording belongs to the surfaces that render it.
    .sort((a, b) => {
      const an = a.fullName?.trim() ?? "";
      const bn = b.fullName?.trim() ?? "";
      // An empty string sorts before every name, so the absence is tested
      // first rather than leaned on -- nameless rows go to the end, and two
      // of them fall back to the email, which every account has.
      if (!an !== !bn) return an ? -1 : 1;
      return (
        an.localeCompare(bn, "en", { sensitivity: "base" }) ||
        (a.email ?? "").localeCompare(b.email ?? "", "en", { sensitivity: "base" })
      );
    });

  // Who can reach this dashboard and what they get when they do, plus the
  // one access question that is about a therapist rather than an admin: how
  // much of a patient's contact details they are handed by default. Both are
  // "who may see what", which is why they read as one screen.
  const settingsAccessTab = (
    <div className="space-y-8">
      <AdminUserAccessTab admins={adminRows} viewerScope={viewerScope} />
      <ContactControlsForm settings={adminSettings} />
    </div>
  );

  const allActivityRows: ActivityRow[] = (activityLogRows ?? []).map((r) => ({
    id: r.id,
    actorName: profileMap.get(r.actor_id)?.full_name ?? "Unknown admin",
    action: r.action,
    targetId: r.target_id,
    targetLabel: r.target_label,
    amountPaise: r.amount_paise,
    details: (r.details ?? null) as Record<string, unknown> | null,
    createdAt: r.created_at,
    // Which desk the acting admin sits at. Null for an actor whose scope
    // cannot be resolved, which `canReadActivity` treats as "not this desk".
    actorScope: parseAdminScope(adminScopeById.get(r.actor_id)),
  }));

  // What this desk may read. A Master Admin's list is untouched; the three
  // limited desks see their own domain, performed by their own scope -- see
  // src/lib/activityScope.ts for both halves of that and what the actor test
  // costs. Filtered once here so the Today feed, the Activity screen and the
  // Settings log cannot disagree about what this reader is allowed.
  const activityRows = filterActivityForViewer(
    { scope: viewerScope, workableSections },
    allActivityRows
  );
  // Its enrichment (sessions, programmes, names) is three short reads of
  // its own; started now rather than after the screens below are built.
  const enrichedAdminEarly =
    viewerScope === "full" ? startEarly(enrichAdminRows(admin, activityRows)) : null;

  // Read on its own rather than inside the ~40-query batch above, per the
  // migration-dependent rule: a database that has not applied the risk
  // tables yet renders an empty queue instead of blanking every screen on
  // this page.
  // The whole queue, not merely the ability to close a row, is full-access
  // only: a signal names a colleague and quotes what they wrote. A scoped
  // admin's render does not even fetch it.
  type RiskSignalQueryRow = {
    id: string;
    rule_key: string;
    subject_kind: string;
    subject_id: string;
    severity: string;
    summary: string;
    evidence: unknown;
    status: string;
    detected_at: string;
  };
  type RiskCaseSessionRow = {
    id: string;
    session_code: string | null;
    status: string | null;
    slot_time: string | null;
    completed_at: string | null;
    payment_status: string | null;
    payment_terms: string | null;
    package_purchase_id: string | null;
    home_visit_purchase_id: string | null;
    cash_collected_at: string | null;
    cash_collected_amount_paise: number | null;
    visit_mode: string | null;
    patient_id: string | null;
    therapist_id: string | null;
  };
  type AdminCarePlanQueryRow = {
    id: string;
    patient_id: string;
    therapist_id: string;
    status: string;
    category_id: string | null;
    current_version_id: string | null;
    created_at: string;
  };
  type CommunicationFlagQueryRow = {
    id: string;
    surface: string;
    author_id: string | null;
    patient_id: string | null;
    tier: string;
    findings: unknown;
    blocked: boolean;
    content: string | null;
    created_at: string;
  };
  type ContactRevealQueryRow = {
    id: string;
    therapist_id: string;
    patient_id: string;
    field: string;
    reason: string | null;
    created_at: string;
  };
  type RiskRuleQueryRow = {
    rule_key: string;
    label: string;
    description: string;
    enabled: boolean;
    config: unknown;
  };
  // Every desk with at least one rule of its own now reads this queue --
  // see RISK_RULE_DOMAIN. A desk with none (nobody, today) still pays
  // nothing: the two queries below are skipped entirely.
  // Started here rather than where it is read, three blocks further down.
  // Nothing in the risk or recommendation blocks feeds it -- it needs only
  // the viewer's scope and the clock -- and it is the longest of the three
  // chains, so kicking it off first is what lets the other two run inside
  // its latency instead of after it. Awaited at the point of use, so the
  // code that consumes it is unchanged.
  // Recommendations moved to Programmes with the purchases they become, so
  // the section that decides who reads them is Programmes now.
  const canSeeCarePlans = canSeeProgrammes;
  const authoringDataPromise = (async () => {
    const [{ data: authorableRows }, recommendablePackages] = await Promise.all([
      canSeeCarePlans
        ? admin
            .from("appointments")
            .select("id, patient_id, therapist_id, session_code, slot_time, category_id")
            .eq("status", "completed")
            .not("therapist_id", "is", null)
            .gte("slot_time", new Date(nowTimestamp() - 60 * 86_400_000).toISOString())
            .order("slot_time", { ascending: false })
            .limit(60)
        : Promise.resolve({
            data: [] as {
              id: string;
              patient_id: string;
              therapist_id: string | null;
              session_code: string | null;
              slot_time: string;
              category_id: string | null;
            }[],
          }),
      canSeeCarePlans ? loadRecommendableRates(admin) : Promise.resolve([]),
    ]);
    // The one lookup that has to wait, since it is keyed on ids the query
    // above returns.
    const authorableIds = [
      ...new Set(
        (authorableRows ?? [])
          .flatMap((a) => [a.patient_id, a.therapist_id])
          .filter((id): id is string => !!id)
      ),
    ];
    const { data: authorablePeople } = authorableIds.length
      ? await admin.from("profiles").select("id, full_name").in("id", authorableIds)
      : { data: [] as { id: string; full_name: string }[] };
    return { authorableRows, recommendablePackages, authorablePeople };
  })();
  // Starting a promise and awaiting it later leaves a window in which a
  // rejection has no handler attached, which Node reports as an unhandled
  // rejection and some runtimes treat as fatal. This marks it handled without
  // swallowing anything: the await below still throws the real error, exactly
  // as it did when these reads sat inline.
  authoringDataPromise.catch(() => {});

  const [
    { data: openRiskSignalRows, error: openRiskSignalsError },
    { data: closedRiskSignalRows, error: closedRiskSignalsError },
    { data: riskRuleRows },
    { data: flagRows, error: flagRowsError },
    { data: revealRows, error: revealRowsError },
    lastRiskSweep,
  ] = await riskFirstWaveEarly;
  // A Master Admin reads the whole queue; every other desk reads the rules
  // it can act on. Filtered before anything is looked up from the rows, so a
  // desk is never sent the names, sessions or reviews behind another desk's
  // signals -- hiding them in the component would still serialise them.
  const readableRuleKeys = new Set<string>(viewerRiskRules);
  const riskSignalRows: RiskSignalQueryRow[] = [
    ...((openRiskSignalRows ?? []) as RiskSignalQueryRow[]),
    ...((closedRiskSignalRows ?? []) as RiskSignalQueryRow[]),
  ].filter((r) => viewerScope === "full" || readableRuleKeys.has(r.rule_key));

  // A signal names a subject by id and kind. Resolving that to something an
  // admin recognises needs the admin client, since a therapist's or a
  // patient's name is not readable through the caller's own RLS -- the same
  // one lookup every other cross-role surface makes.
  const riskRuleLabels = new Map((riskRuleRows ?? []).map((r) => [r.rule_key, r.label]));

  // Second wave: everything that needs an id out of the first. A signal names
  // its subject by id and kind, and resolving that to something an admin
  // recognises needs the admin client, since another person's name is not
  // readable through the caller's own RLS -- the same one lookup every other
  // cross-role surface makes. One name query covers the flags and the reveal
  // log together.
  const riskSignalIds = (riskSignalRows ?? []).map((r) => r.id);
  const riskPersonIds = [
    ...new Set(
      (riskSignalRows ?? [])
        .filter((r) => r.subject_kind !== "appointment")
        .map((r) => r.subject_id)
    ),
  ];
  const riskAppointmentIds = [
    ...new Set(
      (riskSignalRows ?? [])
        .filter((r) => r.subject_kind === "appointment")
        .map((r) => r.subject_id)
    ),
  ];
  const evidencePersonIds = [
    ...new Set(
      [
        ...(flagRows ?? []).flatMap((f) => [f.author_id, f.patient_id]),
        ...(revealRows ?? []).flatMap((r) => [r.therapist_id, r.patient_id]),
      ].filter((id): id is string => !!id)
    ),
  ];
  const [
    { data: riskReviewRows },
    { data: riskPeople },
    { data: riskAppointments },
    { data: evidencePeople },
  ] = await Promise.all([
    riskSignalIds.length
      ? admin
          .from("risk_reviews")
          .select("id, signal_id, reviewer_id, outcome, note, created_at")
          .in("signal_id", riskSignalIds)
          .order("created_at", { ascending: true })
      : Promise.resolve({
          data: [] as {
            id: string;
            signal_id: string;
            reviewer_id: string | null;
            outcome: string;
            note: string;
            created_at: string;
          }[],
        }),
    riskPersonIds.length
      ? admin.from("profiles").select("id, full_name").in("id", riskPersonIds)
      : Promise.resolve({ data: [] as { id: string; full_name: string }[] }),
    riskAppointmentIds.length
      ? admin.from("appointments").select(RISK_CASE_SESSION_COLUMNS).in("id", riskAppointmentIds)
      : Promise.resolve({ data: [] as RiskCaseSessionRow[] }),
    evidencePersonIds.length
      ? admin.from("profiles").select("id, full_name").in("id", evidencePersonIds)
      : Promise.resolve({ data: [] as { id: string; full_name: string }[] }),
  ]);
  const riskSubjectNames = new Map<string, string>();
  for (const p of riskPeople ?? []) riskSubjectNames.set(p.id, p.full_name ?? "Unknown");
  for (const a of riskAppointments ?? [])
    riskSubjectNames.set(a.id, a.session_code ?? `Session ${a.id.slice(0, 8)}`);
  const evidenceNames = new Map(
    (evidencePeople ?? []).map((p) => [p.id, p.full_name ?? "Unknown"])
  );
  // What each session case is explained from (riskCases.explainSignal), and
  // the names its evidence ids are shown as.
  const riskSessionFacts: Record<string, CaseSessionFacts> = {};
  const riskEvidenceNames: Record<string, string> = {};
  for (const [id, name] of riskSubjectNames) riskEvidenceNames[id] = name;
  for (const a of (riskAppointments ?? []) as RiskCaseSessionRow[]) {
    const patientName = a.patient_id ? profileMap.get(a.patient_id)?.full_name ?? null : null;
    const therapistName = a.therapist_id ? profileMap.get(a.therapist_id)?.full_name ?? null : null;
    if (a.patient_id && patientName) riskEvidenceNames[a.patient_id] = patientName;
    if (a.therapist_id && therapistName) riskEvidenceNames[a.therapist_id] = therapistName;
    riskSessionFacts[a.id] = {
      id: a.id,
      code: a.session_code ?? null,
      status: a.status ?? null,
      slotTime: a.slot_time ?? null,
      completedAt: a.completed_at ?? null,
      paymentStatus: a.payment_status ?? null,
      paymentTerms: a.payment_terms ?? null,
      packagePurchaseId: a.package_purchase_id ?? null,
      homeVisitPurchaseId: a.home_visit_purchase_id ?? null,
      cashCollectedAt: a.cash_collected_at ?? null,
      cashCollectedAmountPaise: a.cash_collected_amount_paise ?? null,
      visitMode: a.visit_mode ?? null,
      patientId: a.patient_id ?? null,
      patientName,
      therapistId: a.therapist_id ?? null,
      therapistName,
    };
  }

  const riskFlags: CommunicationFlagRow[] = (flagRows ?? []).map((f) => ({
    id: f.id,
    surface: f.surface,
    authorName: f.author_id ? evidenceNames.get(f.author_id) ?? "Unknown" : "Unknown",
    patientName: f.patient_id ? evidenceNames.get(f.patient_id) ?? null : null,
    tier: f.tier,
    blocked: f.blocked,
    summary: summariseFindings(
      Array.isArray(f.findings) ? (f.findings as LeakFinding[]) : []
    ),
    content: f.content,
    createdAt: f.created_at,
  }));
  const riskReveals: ContactRevealRow[] = (revealRows ?? []).map((r) => ({
    id: r.id,
    therapistName: evidenceNames.get(r.therapist_id) ?? "Unknown",
    patientName: evidenceNames.get(r.patient_id) ?? "Unknown",
    field: r.field,
    reason: r.reason,
    createdAt: r.created_at,
  }));

  const riskSignals: RiskSignalRow[] = (riskSignalRows ?? [])
    .map((r) => ({
    id: r.id,
    ruleKey: r.rule_key,
    subjectKind: r.subject_kind as RiskSubjectKind,
    subjectId: r.subject_id,
    severity: r.severity as RiskSeverity,
    summary: r.summary,
    evidence: (r.evidence ?? {}) as Record<string, unknown>,
    status: r.status as RiskStatus,
    detectedAt: r.detected_at,
    ruleLabel: riskRuleLabels.get(r.rule_key) ?? r.rule_key,
    subjectName: riskSubjectNames.get(r.subject_id) ?? "Unknown",
  }));
  const riskReviews: RiskReviewRow[] = (riskReviewRows ?? []).map((r) => ({
    id: r.id,
    signalId: r.signal_id,
    // No reviewer is the sweep closing a case whose cause was fixed.
    reviewerName: r.reviewer_id
      ? profileMap.get(r.reviewer_id)?.full_name ?? "An admin"
      : "Automatic check",
    outcome: r.outcome,
    note: r.note,
    createdAt: r.created_at,
  }));

  // The findings are scoped by desk; the *evidence trails* are not. A
  // flagged message quotes what a therapist wrote and the reveal log names
  // every patient contact they opened, which is the reading the whole queue
  // used to be closed for -- so those two panels, and the thresholds that
  // decide what fires at all, stay with the Master Admin while each desk
  // works its own signals.
  const canSeeRisk = viewerCanSeeRisk;
  const canSeeRiskTrails = viewerScope === "full";
  const openRiskCount = canSeeRisk
    ? riskSignals.filter((r) => r.status === "open").length
    : 0;

  const todayRiskTab = !canSeeRisk ? (
    <SurfaceCard title="Risk signals" icon="fa-triangle-exclamation">
      <EmptyState
        icon="fa-lock"
        title="Nothing here for your desk"
        body="Risk signals are grouped by the desk that can act on them, and none of the rules belong to yours."
      />
    </SurfaceCard>
  ) : (
    <RiskSignalsTab
      signals={riskSignals}
      reviews={riskReviews}
      // The thresholds stay with the Master Admin (the Rules panel renders
      // for them alone); a desk is sent its own rules' names and wording only.
      rules={(riskRuleRows ?? [])
        .filter((r) => viewerScope === "full" || readableRuleKeys.has(r.rule_key))
        .map((r) => ({
          ruleKey: r.rule_key,
          label: r.label,
          description: r.description,
          enabled: r.enabled,
          config: viewerScope === "full" ? ((r.config ?? {}) as Record<string, unknown>) : {},
        }))}
      sessionFacts={riskSessionFacts}
      evidenceNames={riskEvidenceNames}
      flags={riskFlags}
      reveals={riskReveals}
      detectorsEnabled={adminSettings.riskSignalsEnabled}
      sweep={lastRiskSweep}
      readIssues={{
        openSignals: !!openRiskSignalsError,
        closedSignals: !!closedRiskSignalsError,
        closedSignalsWindowed: (closedRiskSignalRows ?? []).length >= RISK_TRAIL_WINDOW,
        flags: !!flagRowsError,
        flagsWindowed: (flagRows ?? []).length >= RISK_TRAIL_WINDOW,
        reveals: !!revealRowsError,
        revealsWindowed: (revealRows ?? []).length >= RISK_TRAIL_WINDOW,
        windowSize: RISK_TRAIL_WINDOW,
      }}
      // The review route takes full scope only; a control it would refuse
      // does not render.
      canReview={viewerScope === "full"}
      canSeeTrails={canSeeRiskTrails}
      scopeNote={
        viewerScope === "full"
          ? null
          : "Only the signals your desk can act on are shown here."
      }
    />
  );

  // Every recommendation, on its own call for the usual
  // migration-tolerance reason. Sessions scope, matching the withdraw route
  // and the section it sits in.
  //
  // Two reads, not one. This was the newest 200 across every status, so a
  // recommendation still waiting for review but older than the 200th
  // decided one simply vanished from the review queue -- nobody could
  // approve what nobody could see. Everything waiting is read in full
  // (paged); the decided history keeps its window of the newest 200.
  const [pendingCarePlans, recentCarePlans] = carePlansFirstEarly
    ? await carePlansFirstEarly
    : [
        { data: [] as AdminCarePlanQueryRow[], error: null },
        { data: [] as AdminCarePlanQueryRow[], error: null },
      ];
  if (pendingCarePlans.error) {
    console.error("Admin dashboard: failed to load care plans waiting for review", pendingCarePlans.error);
    failedCoreReads.push("recommendations waiting for review");
  }
  if (recentCarePlans.error) {
    console.error("Admin dashboard: failed to load decided care plans", recentCarePlans.error);
    failedCoreReads.push("decided recommendations");
  }
  const adminCarePlanRows: AdminCarePlanQueryRow[] = [
    ...((pendingCarePlans.data ?? []) as AdminCarePlanQueryRow[]),
    ...((recentCarePlans.data ?? []) as AdminCarePlanQueryRow[]),
  ].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));

  const adminPlanVersionIds = (adminCarePlanRows ?? [])
    .map((p) => p.current_version_id)
    .filter((id): id is string => !!id);
  const carePlanPersonIds = [
    ...new Set(
      (adminCarePlanRows ?? []).flatMap((p) => [p.patient_id, p.therapist_id])
    ),
  ];
  const carePlanIds = (adminCarePlanRows ?? []).map((p) => p.id);

  // All three need only `adminCarePlanRows`, which the first batch already
  // resolved, so they need nothing from each other and go together.
  // `submitted_at` still gets its own guard: it arrived with the review step,
  // later than the rows it sits on, so an unknown-column error must cost the
  // queue its ordering rather than cost the screen every recommendation on it.
  const [{ data: adminPlanVersions }, { data: carePlanPeople }, submittedRowsResult] =
    await Promise.all([
      adminPlanVersionIds.length
        ? admin
            .from("care_plan_versions")
            .select(
              "id, offer_snapshot, offer_kind, session_package_id, home_visit_package_id, clinical_rationale, instructions, hands_on_required, frequency_per_week, expires_at, authored_at"
            )
            .in("id", adminPlanVersionIds)
        : Promise.resolve({
            data: [] as {
              id: string;
              offer_snapshot: unknown;
              offer_kind: string;
              session_package_id: string | null;
              home_visit_package_id: string | null;
              clinical_rationale: string | null;
              instructions: string | null;
              hands_on_required: boolean;
              frequency_per_week: number | null;
              expires_at: string | null;
              authored_at: string;
            }[],
          }),
      carePlanPersonIds.length
        ? admin.from("profiles").select("id, full_name").in("id", carePlanPersonIds)
        : Promise.resolve({ data: [] as { id: string; full_name: string }[] }),
      carePlanIds.length
        ? admin
            .from("care_plans")
            .select("id, submitted_at")
            .in("id", carePlanIds)
            .then(
              (r) => r,
              () => ({ data: null as { id: string; submitted_at?: string | null }[] | null })
            )
        : Promise.resolve({
            data: [] as { id: string; submitted_at?: string | null }[],
          }),
    ]);
  const adminPlanVersionById = new Map((adminPlanVersions ?? []).map((v) => [v.id, v]));
  const carePlanNames = new Map(
    (carePlanPeople ?? []).map((p) => [p.id, p.full_name ?? "Unknown"])
  );
  const submittedAtByPlan = new Map<string, string>();
  for (const row of submittedRowsResult.data ?? []) {
    const at = (row as { submitted_at?: string | null }).submitted_at;
    if (at) submittedAtByPlan.set(row.id, at);
  }

  // What the patient already owns, for the patients in the queue only.
  //
  // The single commonest reason to turn a recommendation down is that this
  // patient still has sessions they have not used, and an admin could not
  // see that from the card -- they would have had to leave the queue, find
  // the patient, come back, and by then have lost their place. Its own
  // query, scoped to the queued patients, so a screen with an empty queue
  // pays nothing for it.
  const queuedPatientIds = [
    ...new Set(
      (adminCarePlanRows ?? [])
        .filter((p) => p.status === "pending_review")
        .map((p) => p.patient_id)
    ),
  ];
  const unusedSessionsByPatient = new Map<string, number>();
  if (queuedPatientIds.length > 0) {
    try {
      const [{ data: openPurchases }, { data: openVisits }] = await Promise.all([
        admin
          .from("patient_package_purchases")
          .select("id, patient_id, session_count, sessions_used, status, payment_status")
          .in("patient_id", queuedPatientIds)
          .eq("payment_status", "paid")
          .eq("status", "active"),
        admin
          .from("home_visit_package_purchases")
          .select("id, patient_id, visit_count, visits_used, status, payment_status")
          .in("patient_id", queuedPatientIds)
          .eq("status", "active"),
      ]);

      // Through the same helper every other balance surface uses. Reading
      // `sessions_used` raw would make this figure disagree with the
      // Purchases screen the moment an admin flips the ledger switch --
      // which is the "the list disagrees with the number" bug in the one
      // place it would be read as a reason to refuse someone treatment.
      const [sessionRows, visitRows] = await Promise.all([
        applyLedgerSessionBalances(admin, openPurchases ?? [], {
          authoritative: ledgerAuthoritative,
        }),
        applyLedgerVisitBalances(admin, openVisits ?? [], {
          authoritative: ledgerAuthoritative,
        }),
      ]);

      const add = (patientId: string, left: number) => {
        if (left <= 0) return;
        unusedSessionsByPatient.set(
          patientId,
          (unusedSessionsByPatient.get(patientId) ?? 0) + left
        );
      };
      for (const p of sessionRows) {
        add(p.patient_id, (p.session_count ?? 0) - (p.sessions_used ?? 0));
      }
      // Home visits count too: a recommendation can be for either, and a
      // patient with visits left is in exactly the position this line
      // exists to surface.
      for (const p of visitRows) {
        add(p.patient_id, (p.visit_count ?? 0) - (p.visits_used ?? 0));
      }
    } catch {
      // Losing this costs the card a warning line, never the queue.
    }
  }

  const adminCarePlans: AdminCarePlanRow[] = (adminCarePlanRows ?? []).map((p) => {
    const version = p.current_version_id
      ? adminPlanVersionById.get(p.current_version_id)
      : undefined;
    const snapshot = parseOfferSnapshot(version?.offer_snapshot);
    return {
      id: p.id,
      patientName: carePlanNames.get(p.patient_id) ?? "Unknown",
      therapistName: carePlanNames.get(p.therapist_id) ?? "Unknown",
      title: snapshot?.title ?? "Treatment programme",
      sessionCount: snapshot?.sessionCount ?? 0,
      pricePaise: snapshot?.pricePaise ?? 0,
      isHomeVisit: version?.offer_kind === "home_visit_package",
      state: carePlanState(
        { status: p.status as CarePlanStatus },
        { expires_at: version?.expires_at ?? null },
        nowTimestamp()
      ),
      status: p.status,
      authoredAt: version?.authored_at ?? p.created_at,
      expiresAt: version?.expires_at ?? null,
      rationale: version?.clinical_rationale ?? null,
      // Only the queue uses these. They are what an edit-and-approve starts
      // from: an admin changing a recommendation begins from what the
      // therapist wrote, not from an empty form.
      instructions: version?.instructions ?? null,
      handsOnRequired: version?.hands_on_required === true,
      frequencyPerWeek: version?.frequency_per_week ?? null,
      offerKind:
        version?.offer_kind === "home_visit_package"
          ? "home_visit_package"
          : "session_package",
      packageId:
        version?.session_package_id ?? version?.home_visit_package_id ?? null,
      categoryId: snapshot?.categoryId ?? p.category_id ?? null,
      perSessionPaise: snapshot?.perSessionPaise ?? null,
      // What the queue is ordered and aged by. Falls back to the row's own
      // creation time for a plan written before the column existed, so an
      // old row sorts sensibly rather than to one end.
      submittedAt: submittedAtByPlan.get(p.id) ?? p.created_at,
      unusedSessions: unusedSessionsByPatient.get(p.patient_id) ?? 0,
      programmeCode: programmesData?.codesByPlan[p.id] ?? null,
    };
  });

  // ---- Recommendation pulse (Today) --------------------------------------
  // What each recommendation is doing now -- paid, declined, lapsing, paid
  // with nothing booked -- for the Recommendations card on Today and the
  // Activity feed (src/lib/recommendationPulse.ts). Built over the same rows
  // the Recommendations screen lists, so the card and the screen agree.
  //
  // The answer columns are their own call (they arrived after the rows), and
  // the purchases behind accepted plans are read only for those plans. Any
  // failure costs the card its detail, never Today.
  const programmeRowByPlan = new Map(
    (programmesData?.rows ?? []).filter((r) => r.carePlanId).map((r) => [r.carePlanId as string, r])
  );
  let recommendationPulseRows: RecommendationPulseRow[] = [];
  if (canSeeCarePlans && adminCarePlanRows.length > 0) {
    try {
      const { data: answerRows } = await admin
        .from("care_plans")
        .select("id, accepted_at, accepted_version_id, declined_at, decline_reason")
        .in("id", carePlanIds);
      const answers = new Map(
        ((answerRows ?? []) as {
          id: string;
          accepted_at: string | null;
          accepted_version_id: string | null;
          declined_at: string | null;
          decline_reason: string | null;
        }[]).map((r) => [r.id, r])
      );
      const acceptedVersionIds = [
        ...new Set(
          adminCarePlanRows
            .filter((p) => p.status === "accepted")
            .flatMap((p) => [answers.get(p.id)?.accepted_version_id, p.current_version_id])
            .filter((id): id is string => !!id)
        ),
      ];
      const purchaseByVersion = new Map<string, { amountPaise: number | null; paidAt: string | null; booked: number }>();
      if (acceptedVersionIds.length > 0) {
        const [{ data: sessionBuys }, { data: visitBuys }] = await Promise.all([
          admin
            .from("patient_package_purchases")
            .select("id, care_plan_version_id, amount_paid_paise, paid_at, session_count, sessions_used, payment_status")
            .in("care_plan_version_id", acceptedVersionIds)
            .eq("payment_status", "paid"),
          admin
            .from("home_visit_package_purchases")
            .select("id, care_plan_version_id, amount_paid_paise, paid_at, visit_count, visits_used, payment_status")
            .in("care_plan_version_id", acceptedVersionIds),
        ]);
        // Through the ledger helper, like every other balance on this page.
        const [sessionRows, visitRows] = await Promise.all([
          applyLedgerSessionBalances(admin, sessionBuys ?? [], { authoritative: ledgerAuthoritative }),
          applyLedgerVisitBalances(admin, visitBuys ?? [], { authoritative: ledgerAuthoritative }),
        ]);
        for (const b of sessionRows) {
          if (b.care_plan_version_id)
            purchaseByVersion.set(b.care_plan_version_id, {
              amountPaise: b.amount_paid_paise ?? null,
              paidAt: b.paid_at ?? null,
              booked: b.sessions_used ?? 0,
            });
        }
        for (const b of visitRows) {
          if (b.care_plan_version_id && b.payment_status !== "unpaid" && b.payment_status !== "failed")
            purchaseByVersion.set(b.care_plan_version_id, {
              amountPaise: b.amount_paid_paise ?? null,
              paidAt: b.paid_at ?? null,
              booked: b.visits_used ?? 0,
            });
        }
      }
      recommendationPulseRows = adminCarePlans.map((p) => {
        const a = answers.get(p.id);
        const versionId = a?.accepted_version_id ?? adminCarePlanRows.find((r) => r.id === p.id)?.current_version_id ?? null;
        return {
          id: p.id,
          status: p.status,
          patientName: p.patientName,
          therapistName: p.therapistName,
          conditionTitle: p.title,
          sessionCount: p.sessionCount,
          pricePaise: p.pricePaise || null,
          isHomeVisit: p.isHomeVisit,
          createdAt: p.authoredAt,
          submittedAt: p.submittedAt,
          acceptedAt: a?.accepted_at ?? null,
          declinedAt: a?.declined_at ?? null,
          declineReason: a?.decline_reason ?? null,
          expiresAt: p.expiresAt,
          purchase: versionId ? purchaseByVersion.get(versionId) ?? null : null,
          programmeDisplay: programmeRowByPlan.get(p.id)?.display ?? null,
          programmeCode: programmeRowByPlan.get(p.id)?.code ?? null,
        };
      });
    } catch (err) {
      console.error("Admin dashboard: could not build the recommendation pulse", err);
    }
  }
  // Today's pulse links into Programmes: each event to its own programme,
  // one waiting on the clinic to the approval queue (or, for a desk that
  // only reads Programmes, to that stage of the list).
  const recommendationsHref = canSeeProgrammes ? adminScreenHref("programmes", "all") : undefined;
  const recommendationPulse = buildRecommendationPulse(recommendationPulseRows, nowTimestamp(), {
    href: recommendationsHref ?? "",
    hrefFor: (row, kind) => {
      if (!canSeeProgrammes) return undefined;
      if (kind === "review") {
        return canManageProgrammes
          ? adminScreenHref("programmes", "review")
          : adminScreenHref("programmes", "all", "stage:waiting_approval");
      }
      return row.programmeCode
        ? adminScreenHref("programmes", "all", `code:${row.programmeCode}`)
        : recommendationsHref;
    },
    showMoney: canSeeMoney,
  });
  if (!recommendationsHref) for (const e of recommendationPulse.events) delete e.href;

  // Completed sessions an admin could write a recommendation against:
  // recent, and only where that patient has no live plan already, since a
  // second one would lose the one-active-plan race anyway and offering it
  // would be an invitation to a 409.
  // Either open state counts. A patient with a recommendation still in the
  // clinic's own queue cannot take a second one either -- the unique index
  // covers both, so offering it would be an invitation to a 409.
  const patientsWithLivePlan = new Set(
    (adminCarePlanRows ?? [])
      .filter((p) => p.status === "active" || p.status === "pending_review")
      .map((p) => p.patient_id)
  );
  // Started above the risk block, so by here it has usually already landed.
  const { authorableRows, recommendablePackages, authorablePeople } =
    await authoringDataPromise;
  const authorableNames = new Map(
    (authorablePeople ?? []).map((p) => [p.id, p.full_name ?? "Unknown"])
  );

  const authorableSessions: AuthorableSession[] = (authorableRows ?? [])
    .filter((a) => a.therapist_id && !patientsWithLivePlan.has(a.patient_id))
    .map((a) => ({
      appointmentId: a.id,
      patientId: a.patient_id,
      patientName: authorableNames.get(a.patient_id) ?? "Unknown",
      therapistName: authorableNames.get(a.therapist_id!) ?? "Unknown",
      sessionCode: a.session_code,
      slotTime: a.slot_time,
      categoryId: a.category_id ?? null,
    }));

  const adminPackageOptions: RecommendableOption[] = recommendablePackages;

  const programmesReviewTab = (
    <AdminCarePlansTab
      nowMs={nowTimestamp()}
      plans={adminCarePlans}
      authorable={authorableSessions}
      packageOptions={adminPackageOptions}
      canWithdraw={canSeeCarePlans}
    />
  );

  // The same rows, named, for the two activity screens -- a history that is
  // missing entries says which, at the top, rather than reading as complete.
  const activityGaps = (activityGapsRead?.rows ?? []).map((g) => ({
    id: g.id as string,
    actorName: adminRows.find((a) => a.id === g.actor_id)?.fullName ?? "An admin",
    action: g.action as string,
    targetLabel: (g.target_label as string | null) ?? null,
    createdAt: g.created_at as string,
  }));
  const activityGapsTotal = activityGapsRead?.count ?? 0;

  // The whole log, for a Master Admin. Fed the same rows as the desk screen
  // below -- unfiltered, since `filterActivityForViewer` leaves a full
  // scope's list untouched -- plus a search, a category filter, and older
  // pages fetched on demand rather than carried in every render.
  //
  // Master Admin only, so the extra reads below are not spent on the three
  // limited desks. Admin entries get their patient / therapist / programme /
  // condition resolved from the row each one named; the patients',
  // therapists' and hospitals' side comes from user_activity_log. The two
  // are merged newest-first and cut to the same 200 the admin log alone was.
  let everyoneRows = activityRows;
  let everyoneUnavailable = false;
  if (viewerScope === "full") {
    const [userFeed, enrichedAdminRows] = await Promise.all([
      userActivityEarly ?? fetchUserActivityRows(admin, { limit: 200 }),
      enrichedAdminEarly ?? enrichAdminRows(admin, activityRows),
    ]);
    everyoneUnavailable = !userFeed.ok;
    everyoneRows = mergeActivityRows(
      [enrichedAdminRows, userFeed.rows.map((r) => userActivityToRow(r, true))],
      200
    );
  }
  const logsTab = (
    <AdminLogsTab
      rows={everyoneRows}
      conditions={(treatmentCategories ?? []).map((c) => c.title)}
      everyoneUnavailable={everyoneUnavailable}
      adminUnavailable={!!activityLogError}
      gaps={activityGaps}
      gapsTotal={activityGapsTotal}
    />
  );

  const activityLogTab = (
    <AdminActivityLogTab
      rows={activityRows}
      gaps={activityGaps}
      gapsTotal={activityGapsTotal}
      actors={adminRows.map((a) => ({ id: a.id, name: a.fullName ?? "Unnamed admin" }))}
      // Null for a Master Admin, who is reading everything. For the other
      // three the screen says so, because a filtered list that looks
      // complete is worse than one that says what it is.
      scopeNote={activityScopeNote(viewerScope)}
    />
  );

  // Derived from the rows the Recommendations screen already loaded, rather
  // than a count query of its own: the figure and the list it links to have
  // to agree, and a second query is a second chance for them not to.
  const carePlansPendingCount = adminCarePlans.filter(
    (p) => p.state === "pending_review"
  ).length;
  // Urgent means late, not merely present. Marking the row urgent whenever
  // anything is queued makes it permanently red on a clinic that is keeping
  // up, and a badge that is always on is a badge nobody reads -- which is
  // how the one queue with a patient waiting behind it stops being looked
  // at. Same threshold the cards themselves colour on.
  const carePlansStaleCount = adminCarePlans.filter(
    (p) => p.state === "pending_review" && isQueueStale(p.submittedAt, nowTimestamp())
  ).length;

  // ---- Today's action inbox -------------------------------------------
  // Every count here already existed somewhere on this page; what didn't
  // exist was one place to read them all. Nothing new is computed.
  const todayKeyIST = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const sessionsToday = appointmentsWithSessionCode.filter(
    (a) =>
      a.slot_time &&
      a.status !== "cancelled" &&
      new Date(a.slot_time).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }) ===
        todayKeyIST
  );
  // Committed sessions only: an online booking nobody has paid for is not
  // the admin's to staff -- it assigns itself once paid, when the roster has
  // one clear answer (src/lib/sessionAssignQueue.ts).
  const homeVisitIds = new Set(homeVisitRows.map((v) => v.id));
  const queueNowMsEarly = nowTimestamp();
  const unassignedToday = sessionsToday.filter((a) =>
    needsTherapist(a, homeVisitIds.has(a.id), queueNowMsEarly)
  ).length;
  const unassignedTotal = appointmentsWithSessionCode.filter((a) =>
    needsTherapist(a, homeVisitIds.has(a.id), queueNowMsEarly)
  ).length;
  // Its time came with nobody on it: a follow-up (refund or a new time),
  // never "assign a therapist" (sessionPatientActions.ts).
  const missedUnassignedTotal = appointmentsWithSessionCode.filter((a) =>
    missedNeedsFollowUp(a, homeVisitIds.has(a.id), queueNowMsEarly)
  ).length;
  // Starts within the rescue window and still nobody on it: the patient is
  // already being offered a refund or a new time.
  const unassignedAtRiskTotal = appointmentsWithSessionCode.filter(
    (a) =>
      needsTherapist(a, homeVisitIds.has(a.id), queueNowMsEarly) &&
      !!a.slot_time &&
      Date.parse(a.slot_time) - queueNowMsEarly < unassignedRescueHours * 3_600_000
  ).length;
  const awaitingPaymentTotal = appointmentsWithSessionCode.filter((a) =>
    awaitsPatientPayment(a, homeVisitIds.has(a.id), queueNowMsEarly)
  ).length;
  // Assigned and committed but still `requested` (sessionAssignQueue.ts):
  // the rows that used to fall between "no therapist" and "waiting on
  // payment". Late once past the clinic's confirm-within promise.
  const needsConfirmingRows = appointmentsWithSessionCode.filter((a) => needsConfirming(a));
  const confirmPromiseHours = bookingConfirmationHours();
  const queueNowMs = nowTimestamp();
  const needsConfirmingOverdue = needsConfirmingRows.filter((a) =>
    confirmationIsOverdue(a.created_at, confirmPromiseHours, queueNowMs)
  ).length;
  const payLaterApprovalRows = appointmentsWithSessionCode.filter((a) => awaitsPayLaterApproval(a));
  const payLaterApprovalOverdue = payLaterApprovalRows.filter((a) =>
    confirmationIsOverdue(a.created_at, confirmPromiseHours, queueNowMs)
  ).length;
  const cashOwedByTherapists = homeVisitRows.filter(
    (v) => v.cash_collected_at && !v.cash_remitted_at
  ).length;
  // Counted over the appointments read alone, which is every session
  // including the home visits -- `homeVisitRows` is the *same* table with a
  // visit_mode filter, so adding the two counted every cash visit twice and
  // put a figure on the Money strip that the Cash Ledger beneath it
  // disagreed with. refund_status lives on the appointment for both modes:
  // a cash home visit reaches manual_pending through cancelAppointment like
  // any other session, and nothing writes it on a purchase row.
  //
  // Split by terms, because the two are worked on different screens. A
  // cancelled cash visit is handed back from the Cash Ledger on Payouts,
  // which lists home visits; a session a trusted patient had already settled
  // is handed back from the list on Owed by Patients. Counting both in one
  // row would put a figure on the strip that the screen it opens cannot
  // bring down -- the same "a count links to the rows it counted" rule the
  // double-counting comment above is about. The two still sum to every
  // `manual_pending` refund there is.
  // Read off the isolated pay-later map rather than the merged row: the
  // merge widens a union and only some of its branches carry the column, and
  // a database without it leaves the map empty -- which reads every refund as
  // the cash-visit kind, exactly what this count was before pay later
  // existed.
  const manualPendingRefunds = appointmentsWithSessionCode.filter(
    (a) => a.refund_status === "manual_pending"
  );
  const payLaterRefundsPending = manualPendingRefunds.filter(
    (a) => payLaterById.get(a.id)?.payment_terms === "pay_later"
  ).length;
  const manualRefundsPending = manualPendingRefunds.length - payLaterRefundsPending;
  // A refund the gateway refused. Nothing in this app was watching these at
  // all -- the patient's own screen now tells them to contact the clinic,
  // so the clinic needs the same list.
  const refundsFailed = appointmentsWithSessionCode.filter(
    (a) => a.refund_status === "failed"
  ).length;

  const exchangeRateAttention = countryPricing
    ? ratesNeedingAttention({
        internationalEnabled: countryPricing.settings.internationalEnabled,
        rows: countryPricing.rows.map((r) => ({
          code: r.code,
          enabled: r.enabled,
          pendingUnitsPerInr: countryPricing.extras?.get(r.code)?.pendingUnitsPerInr ?? null,
        })),
        stale: ratesAreStale(countryPricing.ratesFetchedAt, nowTimestamp()),
      })
    : { count: 0, pending: 0, stale: false };

  const homeVisitTimeRequestRows = homeVisitRows.filter((v) =>
    timeRequestAwaitsClinic(v.status as string, v.time_request)
  );
  const homeVisitTimeRequestCount = homeVisitTimeRequestRows.length;
  // Urgent once a visit asking to move is within a day of its current time.
  const homeVisitTimeRequestSoon = homeVisitTimeRequestRows.some(
    (v) => !!v.slot_time && Date.parse(v.slot_time as string) - nowTimestamp() < 24 * 3_600_000
  );
  const inboxGroups: InboxGroup[] = [
    {
      title: "Approvals",
      icon: "fa-user-check",
      domain: "approvals",
      items: [
        {
          label: "Accounts waiting to be approved",
          count: pendingAccounts?.length ?? 0,
          section: "today",
          tab: "approvals",
          // Today opens it, People:manage works it (approve-account,
          // approve-profile-change): a read-only desk is not waiting on it.
          workSection: "people",
          hint: "Patients and therapists who signed up themselves.",
        },
        {
          label: "Profile change requests",
          count: pendingProfileChanges?.length ?? 0,
          section: "today",
          tab: "approvals",
          // Today opens it, People:manage works it (approve-account,
          // approve-profile-change): a read-only desk is not waiting on it.
          workSection: "people",
          hint: "Someone wants a detail on their profile changed.",
        },
      ],
    },
    {
      title: "Risk",
      icon: "fa-triangle-exclamation",
      domain: "risk",
      items: [
        {
          label: "Signals nobody has looked at",
          count: openRiskCount,
          section: "today",
          tab: "risk",
          hint: "Patterns worth a person's attention. Nothing acts on them by itself.",
          urgent:
            canSeeRisk &&
            riskSignals.some((r) => r.status === "open" && r.severity === "high"),
        },
      ],
    },
    {
      title: "Scheduling",
      icon: "fa-calendar-day",
      domain: "scheduling",
      items: [
        {
          label: "Sessions with no therapist",
          count: unassignedTotal,
          section: "sessions",
          tab: "all",
          // Opens All Sessions already filtered to exactly these rows --
          // the count and the list it links to have to agree.
          view: "unassigned",
          hint:
            unassignedAtRiskTotal > 0
              ? `${unassignedAtRiskTotal} start${unassignedAtRiskTotal === 1 ? "s" : ""} within ${unassignedRescueHours} hours - the patient is being offered a refund or a new time. Assign now to keep it.`
              : "Booked and nobody is assigned to run them yet. Programme sessions have their therapist pre-picked - one tap to assign.",
          urgent: unassignedToday > 0 || unassignedAtRiskTotal > 0,
        },
        {
          // A home visit is moved by the clinic; the patient asked for one
          // of their preferred times (homeVisitTimeRequest.ts). Moving the
          // visit or replying clears it.
          label: "Home visits asking for a new time",
          count: homeVisitTimeRequestCount,
          section: "sessions",
          tab: "all",
          view: "time_request",
          hint: "The patient picked up to three times that suit them. Move the visit, or reply if none can work.",
          urgent: homeVisitTimeRequestCount > 0 && homeVisitTimeRequestSoon,
        },
        {
          label: "Missed: no therapist was assigned",
          count: missedUnassignedTotal,
          section: "sessions",
          tab: "all",
          view: "missed_unassigned",
          hint: "Their time passed with nobody on them. The patient can take a refund or a new time; refund or move it here if they haven't.",
          urgent: missedUnassignedTotal > 0,
        },
        {
          // Owner's decision: the clinic approves every pay-later booking.
          // Money scope works it -- agreeing to treat before payment is a
          // money decision wherever the button sits.
          label: "Pay-later bookings to approve",
          count: payLaterApprovalRows.length,
          section: "sessions",
          tab: "all",
          view: "pay_later_approval",
          workSection: "money",
          hint:
            payLaterApprovalOverdue > 0
              ? `A patient asked to pay after the session. ${payLaterApprovalOverdue} ${
                  payLaterApprovalOverdue === 1 ? "is" : "are"
                } past the ${confirmPromiseHours}-hour promise.`
              : "A patient asked to pay after the session. Open it to approve or decline.",
          urgent: payLaterApprovalOverdue > 0,
        },
        {
          label: "Assigned, not confirmed",
          count: needsConfirmingRows.length,
          section: "sessions",
          tab: "all",
          // Opens All Sessions filtered to exactly these rows.
          view: "needs_confirming",
          hint:
            needsConfirmingOverdue > 0
              ? `A therapist is on it but nobody confirmed it. ${needsConfirmingOverdue} ${
                  needsConfirmingOverdue === 1 ? "is" : "are"
                } past the ${confirmPromiseHours}-hour promise.`
              : "A therapist is on it but nobody confirmed it. Open the session and tap Confirm.",
          urgent: needsConfirmingOverdue > 0,
        },
        {
          // Never urgent: nothing is owed to these patients yet. Listed so
          // the clinic can see who is mid-checkout, apart from the queue of
          // sessions somebody has committed to.
          label: "Waiting on the patient's payment",
          count: awaitingPaymentTotal,
          section: "sessions",
          tab: "all",
          view: "awaiting_payment",
          hint: "Not paid yet. A therapist is assigned automatically once they pay.",
        },
        {
          label: "Referrals waiting on triage",
          count: referrals?.filter((r) => r.status === "pending_review").length ?? 0,
          section: "people",
          tab: "partners",
          // Opens the referral list on "Needs triage" -- exactly the rows
          // this figure counted, not the leads and partners above them.
          view: "triage",
          hint: "A hospital sent a patient and is waiting on an answer.",
        },
        {
          // A registration link the patient has not used after the
          // reminder threshold (referralReminder.ts). The app sends no
          // email, so the follow-up is the Copy link button on these rows.
          label: "Referral links not used",
          count: referralLinksUnused,
          section: "people",
          tab: "partners",
          view: "link_unused",
          hint: `Sent ${referralReminderDaysSetting}+ days ago and the patient hasn't registered. Copy the link and send it again.`,
        },
      ],
    },
    {
      title: "Clinical",
      icon: "fa-notes-medical",
      domain: "clinical",
      items: [
        {
          // First in the clinical group and marked urgent, because it is the
          // only queue in the app with a patient on the other side of it who
          // has been told nothing at all. Everything else here is waiting on
          // a decision; this is waiting on a decision after a session that
          // has already ended.
          label: "Recommendations waiting for approval",
          count: carePlansPendingCount,
          section: "programmes",
          tab: "review",
          hint:
            carePlansStaleCount > 0
              ? `A therapist recommended a programme. ${carePlansStaleCount} ${
                  carePlansStaleCount === 1 ? "has" : "have"
                } been waiting over ${CARE_PLAN_QUEUE_STALE_HOURS} hours, and the patient cannot see it yet.`
              : "A therapist recommended a programme. The patient cannot see it yet.",
          urgent: carePlansStaleCount > 0,
        },
        {
          // Money taken for treatment that is not happening: the patient
          // paid for a recommendation and has booked nothing for two days
          // (recommendationPulse.ts). Always urgent -- it only counts once
          // it is late.
          label: "Programmes paid with nothing booked",
          count: recommendationPulse.counts.paidUnbooked,
          section: "programmes",
          tab: "all",
          // The same two days the pulse counts by, so the list opens on
          // exactly these rows.
          view: `late:${PAID_UNBOOKED_AFTER_MS / 3_600_000}`,
          hint: "The patient paid for a recommendation and hasn't booked a session. Ring them to schedule.",
          urgent: true,
        },
        {
          label: "Health Profile answers to review",
          count: conditionRequestsPendingCount ?? 0,
          // The screen that lists exactly these rows, with Approve and
          // Decline on each -- the patients directory listed everyone.
          section: "today",
          tab: "health-reviews",
          workSection: "people",
          hint: "Patient answers waiting to go live on their Health Profile.",
        },
        {
          label: "Therapist access requests",
          count: conditionAccessPendingCount ?? 0,
          section: "today",
          tab: "health-reviews",
          workSection: "people",
          hint: "A therapist wants to edit a patient's Health Profile.",
        },
      ],
    },
    {
      title: "Money",
      icon: "fa-sack-dollar",
      domain: "money",
      items: [
        {
          label: "Payout requests open",
          count: payoutRequestsBadgeCount,
          section: "money",
          tab: "payouts",
          hint: "A therapist has asked to be paid.",
        },
        {
          label: "Refunds to hand back",
          count: manualRefundsPending,
          section: "money",
          tab: "payouts",
          hint: "Money a patient is owed with no card payment to reverse - hand it over, then confirm it here.",
          urgent: true,
        },
        {
          // Its own row rather than folded into the one above, for the same
          // reason the counts are split: these are handed back from Owed by
          // Patients, and a row linking somewhere the work is not visible is
          // a row nobody can clear.
          label: "Refunds owed to trusted patients",
          count: payLaterRefundsPending,
          section: "money",
          tab: "owing",
          hint: "A session they had already settled, refunded and not yet sent back. Send it, then confirm it here.",
          urgent: true,
        },
        {
          label: "Refunds that failed",
          count: refundsFailed,
          section: "sessions",
          // Opens Sessions, worked with Money: every refund route is `money`.
          workSection: "money",
          tab: "all",
          view: "refund_failed",
          hint: "The gateway refused the refund. The patient is still out of pocket and has been told to contact you.",
          urgent: true,
        },
        {
          // Catalog works it (the rates screen is catalog scope), but it is
          // money: a stale or held rate is what a patient abroad is charged.
          label: "Exchange rates to check",
          count: exchangeRateAttention.count,
          section: "catalog",
          tab: "countries",
          hint: exchangeRateAttention.stale
            ? "The stored rates are more than a week old, and switched-on countries are priced from them. Refresh them."
            : "A new rate would move a price more than 10%, so it is waiting for you. Use it or keep the current one.",
          urgent: exchangeRateAttention.stale,
        },
        {
          label: "Cash collected, not remitted",
          count: cashOwedByTherapists,
          section: "money",
          tab: "payouts",
          hint: "Money the business is owed, currently with a therapist.",
        },
      ],
    },
    {
      title: "Growth",
      icon: "fa-seedling",
      domain: "growth",
      items: [
        {
          label: "New hospital enquiries",
          count: b2bLeads?.filter((l) => l.status === "new").length ?? 0,
          section: "people",
          tab: "partners",
          view: "new_leads",
          hint: "An organisation asked about partnering.",
        },
        {
          label: "Out-of-area visit requests",
          count: homeVisitWaitlist?.filter((w) => w.status === "new").length ?? 0,
          section: "catalog",
          tab: "areas",
          hint: "Demand for a pincode home visits aren't sold in yet.",
        },
      ],
    },
    {
      title: "Health",
      icon: "fa-heart-pulse",
      domain: "health",
      items: [
        {
          label: "Calendar / Meet sync failures",
          count: googleMeetSyncIssues.length,
          section: "settings",
          tab: "health",
          hint: "Confirmed sessions with no Meet link - the patient has no way in.",
          urgent: true,
        },
        {
          label: "Accounting checks needing a look",
          count: accountingProblemCount(accountingHealth),
          section: "settings",
          tab: "health",
          hint: "Balances that disagree, money nothing is attached to, or a delivered session with nothing behind it.",
          // Money is either unaccounted for or a session was delivered
          // without it, so this reads red for the same reason the cash
          // refund queue does.
          urgent: true,
        },
      ],
    },
  ];

  // Read by the global search below, which links into these two sections.
  const canOpenSessionsSection = allowedSections.includes("sessions");

  // The queues this admin can actually open, their own domain first, and
  // what they add up to. The strip's "Needs you" figure reads this same
  // total rather than summing every group: before, a clinical admin was
  // told 23 things were waiting over a list showing four, which is the
  // "the list disagrees with the number" failure in the first place
  // anybody looks.
  const scopedInboxGroups = orderQueueGroups(inboxGroups, viewerScope);
  const inboxTotal = visibleQueueTotal(inboxGroups, workableSections);

  const adminFeed = buildAdminFeed({
    activity: activityRows.slice(0, 10).map((r) => ({
      id: r.id,
      action: r.action,
      created_at: r.createdAt,
      actor_name: r.actorName,
      summary: r.targetLabel,
    })),
    // Each queue carries the oldest waiting row's own date, not the moment
    // this page rendered. These three used to stamp themselves `now`, so a
    // signup that had been waiting three days read as "Just now" after every
    // realtime refresh -- see queueRollup.
    pendingApprovals: queueRollup(pendingAccounts),
    pendingRequests: queueRollup(pendingProfileChanges),
    failedSyncs: queueRollup(googleMeetSyncIssues, (s) => s.slotTime),
    // Every recommendation event, the two urgent kinds pinned (see
    // recommendationPulse.ts).
    recommendations: recommendationPulse.events,
    allowedSections,
  });

  // All-time and net of cash held -- the figure the Payouts screen shows and
  // the Pay button transfers, never date-scoped (see the balance rule in
  // AGENTS.md). Computed only for a scope that may open Money: a pass over
  // every appointment to produce a number nobody on this dashboard may read
  // is pure cost. Grouped by therapist first so this is one pass rather than
  // one per therapist over the whole array.
  let owedToTherapistsPaise: number | null = null;
  if (canSeeMoney) {
    const byTherapist = new Map<string, typeof appointmentsForPayouts>();
    for (const a of appointmentsForPayouts) {
      if (!a.therapist_id) continue;
      const list = byTherapist.get(a.therapist_id);
      if (list) list.push(a);
      else byTherapist.set(a.therapist_id, [a]);
    }
    const payoutNowMs = nowTimestamp();
    owedToTherapistsPaise = allTherapists.reduce((sum, t) => {
      // A therapist with no revenue share configured has no computable cut
      // -- 0, not "nothing owed" -- so they are skipped rather than added
      // as zero, the same rule the Payouts table and the metrics split use.
      if (t.revenue_share_percent === null || t.revenue_share_percent === undefined) return sum;
      const theirs = byTherapist.get(t.id);
      if (!theirs) return sum;
      return (
        sum +
        computeTherapistPayoutSummary(
          t.id,
          t.revenue_share_percent,
          theirs,
          payoutNowMs,
          homeVisitShareById.get(t.id) ?? null
        ).netOwedPaise
      );
    }, 0);
  }

  // One module decides what each of the four scopes opens on -- the
  // greeting, the four figures, the actions and the queue order -- so the
  // dashboards cannot drift into four different answers to "what needs me
  // today", and so every link on this screen lands somewhere the viewer may
  // actually go. See src/lib/adminHome.ts.
  // The one "is anything wrong with the money" answer, at the top of all
  // five Money screens -- an admin should not have to open each of them and
  // know what a wrong figure looks like. Built once here for the same reason
  // the health checks are: five copies would be five answers.
  // Pay later: what trusted patients owe, read off the same appointments array
  // every other money figure on this page uses. A patient owing for a week is
  // ordinary; the same amount owed for months is the thing the ageing count
  // exists to surface -- and with no ceiling on what a patient may owe, it is
  // the only automatic warning there is.
  const payLaterBalances = computeClinicReceivable(appointmentsWithSessionCode);
  // One judgement, three readers -- this count, the total's colour and each
  // patient card's amber -- so the figure on Today agrees with the rows the
  // screen it links to actually paints. With the warning switched off it is
  // zero rather than hidden: an alert row nothing can bring down is worse
  // than no row.
  const patientsOwingAged = payLaterBalances.balances.filter((b) => {
    const rows = appointmentsWithSessionCode.filter(
      (a) => a.patient_id === b.patientId && isOpenPayLaterSession(a)
    );
    return isAgedBalance(oldestOwedAgeDays(rows, nowTimestamp()), {
      days: payLaterAgeSetting.days,
      enabled: payLaterAgeSetting.enabled,
    });
  }).length;

  // The pay-later check's input, derived from the same rows Money -> Owed by
  // Patients renders. Null when the columns have not been applied, which is
  // what makes an unapplied migration a line on System Health rather than a
  // surprise later: `payLaterRows` is the isolated read that returns null on
  // an unknown column.
  const payLaterHealth =
    payLaterRows === null
      ? null
      : {
          patientsOnTerms: payLaterPatients?.length ?? 0,
          featureEnabled: payLaterFeatureEnabled,
          totalOwedPaise: payLaterBalances.totalPaise,
          patientsOwing: payLaterBalances.balances.length,
          oldestOwedAgeDays: oldestOwedAgeDays(appointmentsWithSessionCode, nowTimestamp()),
          agedAfterDays: payLaterAgeSetting.days,
          ageWarningEnabled: payLaterAgeSetting.enabled,
          patientsOwingAged,
          unclosedSessions: unclosedPayLaterSessions(
            appointmentsWithSessionCode,
            nowTimestamp()
          ).length,
          settlementsWaiting: payLaterSettlementRows?.length ?? 0,
        purchasesUnscheduled,
          oldestSettlementWaitDays: settlementWaitDays(
            // Arrives oldest first from the server, so the first row is the
            // one that has waited longest.
            payLaterSettlementRows?.[0]?.declared_at ?? null,
            nowTimestamp()
          ),
          settlementDifferencePaise:
            payLaterReconciliation === null
              ? // Could not be asked. Deliberately NOT zero: the check reads
                // null as "we could not check" and zero as "the books agree",
                // and those are opposite facts.
                null
              : reconcileSettlements(payLaterReconciliation).differencePaise,
          refundsToHandBack: payLaterManualRefunds?.length ?? 0,
          refundsToHandBackPaise: (payLaterManualRefunds ?? []).reduce(
            (sum, r) => sum + Math.max(0, r.refund_amount_paise ?? 0),
            0
          ),
          // Every written-off session should carry one Bad debt cost. Same
          // null-is-not-zero rule as the settlement figure above it.
          writeOffDifferencePaise:
            payLaterWriteOffReconciliation === null
              ? null
              : payLaterWriteOffReconciliation.writtenOffPaise -
                payLaterWriteOffReconciliation.badDebtPaise,
        };

  const moneyAlerts = (
    <MoneyAlertsStrip
      patientsOweTotalPaise={payLaterBalances.totalPaise}
      counts={{
        payoutRequestsOpen: payoutRequestsBadgeCount,
        cashToRemitVisits: cashOwedByTherapists,
        manualRefundsPending,
        payLaterRefundsPending,
        refundsFailed,
        unmatchedPayments: accountingHealth.unmatchedPayments.length,
        patientsOwingAged,
        settlementsWaiting: payLaterSettlementRows?.length ?? 0,
      }}
      // Workable, not merely open: every row on this strip is a job. A failed
      // refund opens on Sessions but is sent with Money, so it carries
      // `workSection` and is Finance's to clear, not Operations'.
      reachableSections={workableSections}
    />
  );

  // One derivation, three readers: the System Health screen, that tab's
  // sidebar badge, and the red line Today carries. Three copies of this
  // would be three answers to "is the clinic healthy".
  const systemHealthChecks = buildSystemHealth({
    webhookSecretConfigured: !!process.env.RAZORPAY_WEBHOOK_SECRET,
    google: googleConnection,
    syncIssues: googleMeetSyncIssues,
    waitingRoomIssues: meetWaitingRoomIssues,
    accounting: accountingHealth,
    openAccessEnabled: adminSettings.meetOpenAccessEnabled,
    rateLimitIdentity,
    payLater: payLaterHealth,
    referralAttribution: referralAttributionHealth,
    refunds: refundHealth,
    settlementDisagreements: settlementDisagreements,
    settlementsRecorded: settlementsRecorded,
    storage: storageHealth,
    activityLog: activityGapsRead
      ? {
          gapsLast30Days: activityGapsRead.count,
          latestGapAt: activityGapsRead.rows[0]?.created_at ?? null,
        }
      : null,
    checkoutSpeed,
  });


  const home = buildAdminHome(viewerScope, {
    sessionsToday: sessionsToday.length,
    unassignedToday,
    unassignedTotal,
    pendingAccounts: pendingAccounts?.length ?? 0,
    pendingProfileChanges: pendingProfileChanges?.length ?? 0,
    carePlansPending: carePlansPendingCount,
    carePlansStale: carePlansStaleCount,
    conditionRequestsPending: conditionRequestsPendingCount ?? 0,
    conditionAccessPending: conditionAccessPendingCount ?? 0,
    payoutRequestsOpen: payoutRequestsBadgeCount,
    cashToRemitVisits: cashOwedByTherapists,
    manualRefundsPending,
    needsYouTotal: inboxTotal,
    owedToTherapistsPaise,
  });

  const todayJobs = splitUrgentJobs(scopedInboxGroups, workableSections);
  const adminOverviewTab = (
    <DashboardOverview
      // Only an admin who can open System Health is shown its warning: the
      // banner is a link, and an action for a section this scope cannot
      // reach would land them somewhere else via findTab's fallback.
      banner={
        <>
          <AdminDataLoadBanner
            missing={failedCoreReads}
            truncated={appointmentsTruncated ? ["sessions"] : []}
          />
          {allowedSections.includes("settings") ? (
            <AdminHealthBanner checks={systemHealthChecks} />
          ) : null}
        </>
      }
      greeting={home.greeting}
      headline={home.headline}
      brief={
        <AdminMorningBrief
          jobs={todayJobs.urgent}
          nowMs={nowTimestamp()}
          sessions={sessionsToday.map((a) => {
            const homeVisit = homeVisitIds.has(a.id);
            const therapist = a.therapist_id ? profileMap.get(a.therapist_id) : null;
            return {
              id: a.id,
              slotTime: a.slot_time as string,
              patient: profileMap.get(a.patient_id)?.full_name ?? "A patient",
              therapist: therapist ? therapist.full_name ?? "A therapist" : null,
              homeVisit,
              needsTherapist: needsTherapist(a, homeVisit),
              completed: a.status === "completed",
            };
          })}
        />
      }
      cells={home.cells}
      spotlight={
        canSeeCarePlans ? (
          <AdminRecommendationPulse
            counts={recommendationPulse.counts}
            events={recommendationPulse.events}
            href={recommendationsHref}
            showMoney={canSeeMoney}
          />
        ) : null
      }
      feed={adminFeed}
      feedTitle="Activity"
      feedEmptyBody="Admin actions and anything waiting on a person appear here."
      // Its own block rather than `aside`: on a phone "what needs you" is
      // read before the activity feed, and from a laptop up it still sits
      // under the quick actions as before.
      queues={
        <>
          <AdminInboxQueues groups={todayJobs.rest} othersAbove={todayJobs.urgent.length > 0} />
          {home.accessNote && <AdminAccessCard note={home.accessNote} />}
        </>
      }
      actions={home.actions}
    />
  );

  // ---- Global search ---------------------------------------------------
  // Built from data this page already loaded, so the box costs one pass over
  // arrays that are already in memory rather than a new query.
  //
  // Scope-filtered for the same reason the quick actions are: a result is a
  // link, and a clinical admin who searches a purchase code and lands back
  // on Today (findTab's fallback) has been told the code does not exist.
  // Patient and therapist results are person pages, which every scope may
  // open -- People is in all four scopes' section lists.
  const searchEntities: SearchEntity[] = [
    ...patients.map((p) => ({
      id: p.id,
      label: p.full_name ?? "Unnamed patient",
      terms: [p.email ?? "", p.phone ?? "", roleCodeMap.get(p.id)?.patient_code ?? ""],
      kind: "Patient" as const,
      href: `/admin/dashboard/patients/${p.id}`,
      hint: p.email,
    })),
    ...allTherapists.map((t) => ({
      id: t.id,
      label: t.full_name ?? "Unnamed therapist",
      terms: [t.email ?? "", t.phone ?? "", roleCodeMap.get(t.id)?.therapist_code ?? ""],
      kind: "Therapist" as const,
      href: `/admin/dashboard/therapists/${t.id}`,
      hint: t.credentials ?? t.email,
    })),
    ...hospitals.map((h) => ({
      id: h.id,
      label: h.organization_name ?? h.full_name ?? "Partner",
      terms: [h.email ?? "", h.referral_code ?? "", roleCodeMap.get(h.id)?.hospital_code ?? ""],
      kind: "Partner" as const,
      // The exact partner, not the list it is somewhere in.
      href: adminScreenHref("people", "partners", `partner:${h.id}`),
      hint: h.full_name,
    })),
    ...(canOpenSessionsSection ? appointmentsWithSessionCode : [])
      .filter((a) => a.session_code)
      .map((a) => ({
        id: a.id,
        label: a.session_code as string,
        terms: [
          profileMap.get(a.patient_id)?.full_name ?? "",
          a.therapist_id ? profileMap.get(a.therapist_id)?.full_name ?? "" : "",
          a.concern ?? "",
          programmeTagsByAppointment[a.id]?.code ?? "",
        ],
        kind: "Session" as const,
        // Opens All Sessions on this session's own row and drawer.
        href: adminScreenHref("sessions", "all", `session:${a.session_code}`),
        hint: `${profileMap.get(a.patient_id)?.full_name ?? "Unknown"} · ${a.status}`,
      })),
    // One entry per programme, under its ID with progress. The old SP/HS
    // code and the condition are search terms, so either finds it.
    // A Razorpay payment or order ID finds the payment itself: who paid,
    // how much, and a link that opens Transactions filtered to it. Money
    // scope only, like the ids themselves (paymentRefsRead).
    ...(canSeeMoney ? paymentRefRows : [])
      .filter((r) => r.razorpay_payment_id || r.razorpay_order_id)
      .map((r) => {
        const ref = (r.razorpay_payment_id ?? r.razorpay_order_id) as string;
        const who = r.patient_id ? profileMap.get(r.patient_id)?.full_name ?? "Unknown patient" : "No patient matched";
        return {
          id: `payment-${ref}`,
          label: ref,
          terms: [r.razorpay_order_id ?? "", r.razorpay_payment_id ?? "", who],
          kind: "Payment" as const,
          href: adminScreenHref("money", "transactions", `ref:${ref}`),
          hint: [
            who,
            r.amount_paise !== null ? formatRupees(r.amount_paise) : null,
            r.status,
            r.created_at ? formatClinicDate(r.created_at) : null,
          ]
            .filter(Boolean)
            .join(" \u00b7 "),
        };
      }),
    ...(canSeeProgrammes ? programmesData?.rows ?? [] : []).map((r) => ({
      id: r.key,
      label: r.display,
      terms: [r.code ?? "", ...r.otherCodes, r.patientName, r.conditionTitle, r.therapistName ?? ""],
      kind: "Programme" as const,
      href: r.code
        ? adminScreenHref("programmes", "all", `code:${r.code}`)
        : adminScreenHref("programmes", "all"),
      hint: `${r.patientName} · ${r.conditionTitle}`,
    })),
  ];

  // Every screen, keyed "<section>:<tab>" exactly as ADMIN_SECTIONS defines
  // them, or "<section>:<tab>/<sub>" for each chip of a tab that holds
  // several (AdminTabDef.subs). The shell only decides which key is visible.
  const screens: AdminScreens = {
    "today:overview": adminOverviewTab,
    "today:todo/approvals": approvalsTab,
    "today:todo/health-reviews": healthReviewsTab,
    "today:risk": todayRiskTab,
    "sessions:schedule": calendarTab,
    "sessions:all": allSessionsTab,
    "sessions:ratings": <AdminRatingsTab canManageSessions={canManageSessions} />,
    "sessions:roster": rosterTab,
    "sessions:new": newBookingTab,
    "people:patients": patientsTab,
    "people:therapists": therapistsTab,
    "people:partners": b2bPartners,
    "people:requests/declined": (
      <DeclinedApplicationsTab
        rows={scopeCanOpen(viewerScope, "people") ? declinedApplications : []}
        adminNames={Object.fromEntries(
          (allProfiles ?? [])
            .filter((p) => p.role === "admin")
            .map((p) => [p.id, p.full_name ?? p.email ?? "An admin"])
        )}
      />
    ),
    // Self-fetching; its routes are requireAdminScope("people"), and a desk
    // that can only read People sees the cases without the buttons.
    "people:requests/data-requests": <DataRequestsTab canManage={scopeCanManage(viewerScope, "people")} />,
    "people:requests/abandoned": (
      <AbandonedCheckoutsTab
        rows={scopeCanOpen(viewerScope, "people") ? abandonedCheckouts : []}
        deleteAfterDays={adminSettings.abandonedBookingAccountDays}
        tryLimit={adminSettings.paymentTriesBeforeAccess}
      />
    ),
    // Every Money screen ends with the same glossary. It used to sit on
    // Summary alone, which is the one screen whose labels are self-evident
    // -- an admin reading "Net payable" on Payouts or "Session revenue" on
    // Performance is the one who needs it.
    "money:summary/summary": (
      <>
        {moneyAlerts}
        {moneySummaryTab}
        <div className="mt-8">
          <MoneyGlossary />
        </div>
      </>
    ),
    // Self-fetching; Money scope.
    "money:transactions/refunds": <RefundsSettings canManage={scopeCanManage(viewerScope, "money")} />,
    "money:transactions/transactions": (
      <>
        {moneyAlerts}
        {paymentHistoryTab}
        <div className="mt-8">
          <MoneyGlossary />
        </div>
      </>
    ),
    "money:payouts": (
      <div className="space-y-8">
        {moneyAlerts}
        {payoutRequestsOpenTab}
        {payoutsTab}
        {payoutRequestsCompletedTab}
        <HomeVisitCashLedger visits={homeVisitRows} nowMs={nowTimestamp()} />
        <MoneyGlossary />
      </div>
    ),
    "money:owing": (
      <div className="space-y-8">
        {moneyAlerts}
        <AdminOwingTab
          appointments={appointmentsWithSessionCode}
          patientNameById={
            new Map(
              Array.from(profileMap.entries()).map(([id, p]) => [
                id,
                p.full_name ?? "Unknown patient",
              ])
            )
          }
          nowMs={nowTimestamp()}
          ageSetting={payLaterAgeSetting}
          ceilingPaise={payLaterCeilingPaise}
          approvalRequired={payLaterApprovalRequired}
          payments={payLaterPoolRows ?? []}
          settlements={payLaterSettlementRows ?? []}
          manualRefunds={payLaterManualRefunds ?? []}
          writtenOff={payLaterWrittenOff ?? []}
          canManageMoney={scopeCanManage(viewerScope, "money")}
          featureEnabled={payLaterFeatureEnabled}
          canManageSettings={scopeCanManage(viewerScope, "settings")}
          trustedCodeByPatient={
            new Map(
              (trustedCodes ?? [])
                .filter((c) => c.status === "redeemed" && c.redeemedBy)
                .map((c) => [c.redeemedBy!.id, c.code])
            )
          }
        />
      </div>
    ),
    "money:costs": (
      <>
        {moneyAlerts}
        {/* Promo codes sit beside the figure they cost, which is the whole
            reason this screen exists -- and is what Settings -> Offers, the
            README and the QA plan have always said. They were rendered on
            Summary instead, so an admin following that note arrived at a
            screen with no promo codes on it and no way to tell whether the
            feature existed. */}
        <div className="mb-8 space-y-6">
          <PromoCodeManager
            codes={promoCodeRows}
            enabled={promoCodesEnabled}
            firstTimersEnabled={firstTimerPromo.firstTimersEnabled}
            stacking={firstTimerPromo.stacking}
            firstSessionOffer={firstSessionOffer}
            samplePricePaise={(treatmentCategories ?? []).find((c) => c.active)?.price_paise ?? null}
            nowIso={new Date(nowTimestamp()).toISOString()}
          />
          {scopeCanManage(viewerScope, "money") && (
            <TrustedCodesManager codes={trustedCodes} payLaterEnabled={payLaterFeatureEnabled} />
          )}
          <PromoClaimsList claims={promoClaims} codes={promoCodeRows.map((c) => ({ id: c.id, code: c.code }))} />
        </div>
        <AdminCostsTab
          discountsGiven={{
            totalPaise: discountsGivenTotals.totalPaise,
            count: discountsGivenTotals.count,
            bySource: discountsGivenTotals.bySource,
          }}
          expenses={businessExpensesWithClass}
          gatewayFeePercent={adminSettings.paymentGatewayFeePercent}
          todayIso={istDateKey(new Date(nowTimestamp()).toISOString())}
        />
        <div className="mt-8">
          <MoneyGlossary />
        </div>
      </>
    ),
    "money:health/health": (
      <>
        {moneyAlerts}
        {businessHealthTab}
        <div className="mt-8">
          <MoneyGlossary />
        </div>
      </>
    ),
    "money:health/inputs": financeInputsTab,
    "money:summary/breakdown": (
      <>
        {moneyAlerts}
        {moneyBreakdownTab}
        <div className="mt-8">
          <MoneyGlossary />
        </div>
      </>
    ),
    "sessions:programmes/all": programmesAllTab,
    "sessions:programmes/review": programmesReviewTab,
    "sessions:delivery": deliveryTab,
    "catalog:conditions": (
      <>
        {catalogStrip}
        {catalogConditionsTab}
      </>
    ),
    "catalog:areas": (
      <>
        {catalogStrip}
        {catalogAreasTab}
      </>
    ),
    "catalog:countries": (
      <>
        {catalogStrip}
        {catalogCountriesTab}
      </>
    ),
    "settings:website/brand": settingsBrandTab,
    "settings:website/public": settingsPublicSiteTab,
    // Self-fetching; its route is requireAdminScope("settings").
    "settings:website/cookies": <CookieConsentStats />,
    "settings:clinic/booking": settingsBookingTab,
    "settings:clinic/offers": settingsOffersTab,
    "settings:clinic/programmes": settingsProgrammesTab,
    "settings:clinic/clinical": settingsClinicalTab,
    // Self-fetching; Settings is Master Admin only and its route is
    // requireAdminScope("settings").
    "settings:clinic/profile-layout": <ProfileWidgetSettings canManagePeople={canManagePeople} />,
    // Self-fetching, for the same reason; its routes are
    // requireAdminScope("settings") too.
    "settings:clinic/announcements": <AnnouncementSettings />,
    "settings:access/access": settingsAccessTab,
    "settings:technical/health": settingsHealthTab,
    // Self-fetching; its routes are requireAdminScope("settings").
    "settings:technical/emails": <EmailSettings />,
    // Self-fetching; its route is requireAdminScope("settings").
    "settings:technical/whatsapp": <WhatsAppSettings />,
    "settings:technical/advanced": settingsAdvancedTab,
    "settings:technical/reachouts": settingsDevReachoutsTab,
    // The three limited desks' own history, on Today because they cannot
    // open the Logs section at all -- without it, their record is whatever
    // fits in the Today feed. Hidden from a Master Admin, who reads the
    // whole log under Logs.
    "today:activity": activityLogTab,
    "settings:history/all": logsTab,
    "settings:history/retention": <AdminLogRetentionTab />,
    // Self-fetching; Logs is Master Admin only.
    "settings:history/signed-in-as": <ImpersonationLogSettings />,
    "settings:access/security": settingsSecurityTab,
  };

  // Badges, keyed the same way. A section's own badge is the sum of its
  // tabs', computed inside the shell so the two can never disagree.
  const refundsNeedingPerson = await refundsNeedingPersonRead.then(
    (r) => (r.error ? 0 : r.count ?? 0),
    () => 0
  );
    const badges: Record<string, number> = {
    "today:overview": inboxTotal,
    "sessions:all": unassignedTotal,
    // Waiting on the clinic's decision, and paid with nothing booked: the
    // two programme states that are somebody's job right now.
    "sessions:programmes/review": carePlansPendingCount,
    "sessions:programmes/all": recommendationPulse.counts.paidUnbooked,
    "today:todo/approvals": (pendingAccounts?.length ?? 0) + (pendingProfileChanges?.length ?? 0),
    "today:risk": openRiskCount,
    "today:todo/health-reviews": (conditionRequestsPendingCount ?? 0) + (conditionAccessPendingCount ?? 0),
    "people:partners": b2bBadgeCount,
    "people:requests/abandoned": abandonedCheckouts?.length ?? 0,
    "money:payouts": payoutRequestsBadgeCount + manualRefundsPending,
    "money:transactions/refunds": refundsNeedingPerson,
    "catalog:areas": homeVisitWaitlist?.filter((w) => w.status === "new").length ?? 0,
    // Checks asking for a person, not rows -- so the badge, the verdict at
    // the top of that screen and the chips under it are all the same number.
    // Counting rows hid the two failures with no rows behind them at all: a
    // missing webhook secret (money arriving against unpaid bookings) and a
    // dead Google credential both badged zero.
    "settings:technical/health": summarizeHealth(systemHealthChecks).needsPerson,
    // Messages nobody has answered yet.
    "settings:technical/reachouts": (devReachoutRows ?? []).filter((r) => r.status === "new").length,
  };

  // Only the screens this scope reaches leave the server. AdminShell hides
  // the rest, but hiding is presentation: anything in these props is in the
  // response, and a limited admin could read a Money or Settings screen's
  // data out of it without ever opening the section.
  const reachableScreens = visibleScreenKeys(allowedSections, workableSections, viewerScope !== "full");

  return (
    <JoinWindowProvider
      beforeMinutes={adminSettings.joinWindowMinutes}
      afterMinutes={adminSettings.joinWindowAfterMinutes}
      completedAfterMinutes={adminSettings.sessionCompletedAfterMinutes}
    >
      <CancellationWindowProvider
        onlineHours={adminSettings.onlineCancellationRefundHours}
        homeVisitHours={adminSettings.homeVisitCancellationRefundHours}
      >
      <AdminShell
        initialSection={sectionParam ?? null}
        initialTab={tabParam ?? null}
        initialSub={subParam ?? null}
        screens={pickScreens(screens, reachableScreens)}
        badges={pickScreens(badges, reachableScreens)}
        searchEntities={searchEntities}
        allowedSections={allowedSections}
        manageSections={workableSections}
        limitedScope={viewerScope !== "full"}
        adminName={adminProfile?.full_name ?? "Admin"}
        adminEmail={adminProfile?.email ?? user.email ?? ""}
        adminAvatarUrl={adminProfile?.avatar_url ?? null}
        scopeLabel={ADMIN_SCOPE_LABELS[viewerScope]}
        offsetTop={showDebugNav}
      />
      </CancellationWindowProvider>
    </JoinWindowProvider>
  );
}
