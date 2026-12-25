import {
  readHomeVisitTimeRequest,
  type HomeVisitTimeRequest,
  type HomeVisitTimeRequestRow,
} from "@/lib/homeVisitTimeRequest";
import { hasBeenSeen, pickHomeProgramme, pickSameAgain } from "@/lib/patientHomeCards";
import { visitRefundsOnCancel } from "@/lib/homeVisitRefund";
import { startEarly } from "@/lib/startEarly";
import "server-only";
import { readProgrammeCodes, tagsForPurchases } from "@/lib/programmeTagsServer";
import { readAllRowsAsData } from "@/lib/supabase/readAllRows";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadActiveCarePlan, loadCarePlanHistory } from "@/lib/carePlanServer";
import { parseOfferSnapshot, summariseVersion } from "@/lib/carePlans";
import { buildSuggestedTeaser } from "@/lib/suggestedTeaser";
import { loadLiveCheckSession, loadLiveDisplay } from "@/lib/assessmentRunServer";
import { liveCheckBanner } from "@/lib/liveCheckBanner";
import { companionMoment } from "@/lib/companionScreen";
import {
  applyLedgerSessionBalances,
  applyLedgerVisitBalances,
} from "@/lib/ledgerBalances";
import { parseAdminSettings, SITE_SETTINGS_SELECT } from "@/lib/adminSettings";
import { readUnassignedRescueHours } from "@/lib/rescueHoursServer";
import { mergeSessionCodes } from "@/lib/sessionCode";
import { mergeMeetLinks } from "@/lib/meetLink";
import { countAnswered, countedQuestions, patientIntakeGate, questionsForSpecialty } from "@/lib/conditionIntake";
import { parseConditionSpecialty } from "@/lib/conditionSpecialty";
import { buildPatientFeed, type HomeExercisesFeedInput } from "@/lib/dashboardFeed";
import { loadActiveExercisePlan } from "@/lib/exercisePlanServer";
import { loadPatientPrep } from "@/lib/sessionPrepServer";
import { sessionRecap, type Recap } from "@/lib/sessionRecap";
import { exercisePlanView } from "@/lib/exercisePlan";
import { isBookedAwaitingTherapist } from "@/lib/sessionRowStatus";
import { countPaidSessions } from "@/lib/paidSessions";
import { computePackageCounts } from "@/lib/packageProgress";
import { buildPatientNavItems } from "@/lib/dashboardNavItems";
import { expireDueHomeVisitPurchases } from "@/lib/expireHomeVisitPurchases";
import { expireDuePackagePurchases } from "@/lib/expirePackagePurchases";
import { painTrendSeries } from "@/lib/healthProfileSummary";
import type { PainAssessmentRow } from "@/lib/painMap";
import { trendSentence } from "@/lib/tabSummaries";
import { homeVisitRatesFor, type HomeVisitPriceRow } from "@/lib/homeVisitRates";
import { loadHomeVisitPriceRows } from "@/lib/homeVisitRatesServer";
import { readInviteSettings } from "@/lib/acquisitionSettings";
import { ensureInviteCode, readInviteSummary } from "@/lib/inviteRewardsServer";
import type { InviteSettings } from "@/lib/inviteRewards";
import { loadPatientPayLater } from "@/lib/payLaterSettlementServer";
import type { UpcomingPayLaterSession } from "@/lib/patientBalances";
import type { ReceiptSettlement } from "@/lib/receipts";
import { loadConditionCovers } from "@/lib/catalogImageServer";
import { programmeDisplay, type ProgrammeDisplay } from "@/lib/programmeDisplay";
import { SESSION_SUMMARY_SELECT, type SessionSummaryRow } from "@/lib/sessionSummary";
import { hasBookingHistory } from "@/lib/patientOverviewCopy";
import { pickJoinSession } from "@/lib/joinHeadline";

// Everything the patient dashboard's screens read, loaded once per
// request.
//
// The dashboard used to be a single page whose sections were anchors on
// one enormous scroll, with the sidebar highlighting whichever section
// happened to be nearest the top. That made the nav feel like it was
// choosing for you. Each section is now its own route (/book, /sessions,
// /packages, ...), so a nav item is a real page you land on -- and this
// module is what stops seven routes growing seven slightly different
// copies of the same twenty queries.
//
// Server-only: it holds an admin-client read (therapist names, category
// prices) that must never reach the browser.

// A plain module-level helper rather than a bare Date.now() inside a
// Server Component's render -- same reasoning as the admin dashboard's
// nowTimestamp(): render must stay pure.
function nowTimestamp() {
  return Date.now();
}

// Row shapes for the two Book-a-Session queries. Spelled out because the
// placeholder used when a screen doesn't need them has to carry the same
// shape the hub component expects, and an inferred `never` would not.
type HubCategoryRow = {
  id: string;
  title: string;
  description: string | null;
  points?: unknown;
  price_paise: number;
  duration_minutes: number | null;
  cta_label: string | null;
};


/** Stands in for a query this screen doesn't need, so the destructuring
 *  below stays positional and every caller still gets the same shape. */
function emptyRows<T>(): Promise<{ data: T[] }> {
  return Promise.resolve({ data: [] as T[] });
}

/** Which screen is asking. Each route passes its own, and the loader
 *  skips the queries that screen cannot render -- switching tabs is a
 *  server round trip now, so a tab must not pay for the whole dashboard's
 *  data to show one list. Everything the sidebar needs to decide which
 *  entries exist stays in the always-loaded core, or the nav would change
 *  shape as you move between screens. */
export type PatientScreen =
  | "overview"
  | "book"
  // Chat to book: the Book hub's catalog, plus the names "Same again?" offers.
  | "chat"
  | "sessions"
  | "home-visits"
  | "packages"
  | "receipts"
  | "suggested"
  // The two stand-alone pages (Health Profile, Edit Profile): the core only,
  // so they carry the same shell, bars and banner as their siblings.
  | "health-profile"
  | "profile";

export async function loadPatientDashboard(screen: PatientScreen = "overview") {
  const needHub = screen === "book" || screen === "chat";
  const needReceipts = screen === "receipts";
  const needPackageDetail = screen === "packages";
  const needFeed = screen === "overview";
  // Home names the programme too, by the same name as My programme.
  const needProgrammeNames = needPackageDetail || needFeed;
  // Session cards name their therapist; so does the Overview's feed.
  const needTherapistNames =
    screen === "overview" || screen === "sessions" || screen === "home-visits" || screen === "chat";
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    // Callers are all behind the dashboard proxy, so this only happens if
    // a session evaporates mid-request. Throwing keeps the return type
    // non-nullable for every screen rather than making each one re-check.
    throw new Error("No signed-in patient");
  }

  // Runs before the big read below so this same request already sees any
  // of this patient's purchases this sweep just flipped to 'expired' --
  // see the helper's own comment for why this is a lazy sweep rather than
  // a scheduled job. This admin client instance is reused further down for
  // the category/therapist/package-info lookups that already needed one.
  const admin = createAdminClient();
  // Isolated (rescueHoursServer): the "no physiotherapist in time" window.
  const unassignedRescueHoursRead = readUnassignedRescueHours(admin);
  // The two sweeps touch different tables, so they run together.
  await Promise.all([expireDuePackagePurchases(admin), expireDueHomeVisitPurchases(admin)]);

  // Reads that need nothing but who is signed in, started now and awaited
  // where the code below uses them -- see startEarly.ts. Each keeps its own
  // error handling (or its helper's) at its await.
  const activeCarePlanEarly = startEarly(loadActiveCarePlan(admin, user.id));
  const carePlanHistoryEarly = screen === "suggested" ? startEarly(loadCarePlanHistory(admin, user.id)) : null;
  const suggestionRowsEarly = startEarly(
    supabase
      .from("session_suggestions")
      .select("id, purchase_id, therapist_id, slot_time, note")
      .eq("patient_id", user.id)
      .eq("status", "pending")
      .order("slot_time", { ascending: true })
  );
  const conditionSpecialtyEarly = startEarly(
    supabase.from("patient_condition_profiles").select("specialty").eq("patient_id", user.id).maybeSingle()
  );
  const exercisePlanEarly = needFeed ? startEarly(loadActiveExercisePlan(supabase, user.id)) : null;
  // Their own pain scores (RLS), for Home's progress line. Started before the
  // condition is known; an unreadable one shows no figure.
  const painExamsEarly = needFeed
    ? startEarly(supabase.from("pain_assessments").select("region, side, pain_percent, created_at, submitted_by_role").eq("patient_id", user.id))
    : null;
  // The get-ready list before a video session (guided check, phase 2, P1).
  const sessionPrepEarly = needFeed ? startEarly(loadPatientPrep(supabase, user.id, Date.now())) : null;
  // The newest summary shared with the patient, for the recap card (P6): the
  // patient's OWN client, so RLS (session_summaries_select_own_patient) is
  // the gate. A failed read shows no recap.
  const latestSummaryEarly = needFeed
    ? startEarly(
        supabase
          .from("session_summaries")
          .select(SESSION_SUMMARY_SELECT)
          .eq("patient_id", user.id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()
      )
    : null;
  const inviteSettingsEarly = needFeed ? startEarly(readInviteSettings(admin)) : null;
  const payLaterEarly = needFeed || needReceipts ? startEarly(loadPatientPayLater(admin, user.id)) : null;
  // How many times each session has been moved by the patient (one is the
  // limit -- patientReschedule.ts). Its own read, started now: the column is
  // newer than the shared select, and absent it every count reads as zero,
  // which the reschedule route then re-checks before it moves anything.
  // A home visit's "Ask for a new time" (homeVisitTimeRequest.ts). Its own
  // read for the same reason as the counts below: the columns are newer than
  // the shared select, and a database without them must cost this card its
  // request line, never the session list.
  const timeRequestsEarly = startEarly(
    (async () => {
      try {
        const { data, error } = await supabase
          .from("appointments")
          .select(
            "id, home_visit_time_request_slots, home_visit_time_request_note, home_visit_time_requested_at, home_visit_time_request_reply, home_visit_time_request_replied_at"
          )
          .eq("patient_id", user.id)
          .eq("visit_mode", "home_visit")
          .in("status", ["requested", "confirmed"]);
        if (error) return new Map<string, HomeVisitTimeRequest>();
        const out = new Map<string, HomeVisitTimeRequest>();
        for (const row of data ?? []) {
          const reading = readHomeVisitTimeRequest(row as HomeVisitTimeRequestRow);
          if (reading) out.set(row.id as string, reading);
        }
        return out;
      } catch {
        return new Map<string, HomeVisitTimeRequest>();
      }
    })()
  );
  const rescheduleCountsEarly = startEarly(
    (async () => {
      try {
        const { data, error } = await supabase
          .from("appointments")
          .select("id, patient_reschedule_count, pay_later_approval")
          .eq("patient_id", user.id)
          .in("status", ["requested", "confirmed"]);
        if (error) return new Map<string, { count: number; approval: string | null }>();
        return new Map(
          (data ?? []).map((r) => [
            r.id as string,
            {
              count: (r.patient_reschedule_count as number | null) ?? 0,
              approval: (r.pay_later_approval as string | null) ?? null,
            },
          ])
        );
      } catch {
        return new Map<string, { count: number; approval: string | null }>();
      }
    })()
  );
  const liveReadEarly = startEarly(loadLiveDisplay(supabase, user.id));
  // The session cards' summaries and the plans they may link to (Sessions
  // and Home visits only).
  const summariesWanted = screen === "sessions" || screen === "home-visits";
  const summariesEarly = summariesWanted
    ? startEarly(
        readAllRowsAsData(() =>
          supabase
            .from("session_summaries")
            .select(SESSION_SUMMARY_SELECT)
            .eq("patient_id", user.id)
            .order("created_at", { ascending: false })
            .order("id", { ascending: true })
        )
      )
    : null;
  const ownPlansEarly = summariesWanted
    ? startEarly(admin.from("care_plans").select("id, status").eq("patient_id", user.id))
    : null;

  // All of these are independent of each other -- run in parallel instead
  // of one at a time, since router.refresh() re-runs this whole page on
  // every button click (Pay Now, Cancel Session, feedback, package
  // purchase) and this is the single most-hit page in the app. See
  // admin/dashboard/page.tsx's identical Promise.all for the reasoning.
  // categoryPrices and therapists further below stay sequential -- they
  // genuinely need appointments/allPackagePurchases to resolve first.
  const [
    { data: profile },
    { data: settingsRow },
    { data: patientCodeRow },
    { data: rawAppointments, error: appointmentsError },
    { data: sessionCodeLinks },
    { data: meetLinkRows },
    { data: refundDetailRows },
    { data: payLaterTermRows },
    { data: allPackagePurchases },
    { data: paymentFailures },
    { data: activeCategories },
    { data: ownedPackages },
    { data: conditionProfile },
    { data: conditionRequests },
    { data: visitDetailRows },
    homeVisitPriceRows,
    { data: ownedHomeVisitPackages },
    { data: bookableCategories },
    { data: hubCategoryImages },
    { data: hubCategoryFocals },
    { data: hubCategorySlugs },
  ] = await Promise.all([
    supabase.from("profiles").select("full_name, email, avatar_url").eq("id", user.id).single(),

    // These site_settings columns are new/migration-dependent -- isolated
    // so a missing migration only disables Feature Control's effects, not
    // the whole page.
    supabase
      .from("site_settings")
      .select(SITE_SETTINGS_SELECT)
      .maybeSingle(),

    // patient_code is new and migration-dependent -- its own isolated query
    // (rather than folded into the select above) so a missing-column error
    // before the migration runs only hides this one badge, not the whole
    // profile fetch this page's header depends on.
    supabase.from("profiles").select("patient_code").eq("id", user.id).maybeSingle(),

    // Every appointment read below is paged (readAllRowsAsData). PostgREST
    // stops a plain select at 1,000 rows, and these are merged by id -- so a
    // patient past that lost Meet links, session codes, refund lines and
    // payment terms on whichever sessions fell off the end of one read but
    // not another.
    readAllRowsAsData(() =>
      supabase
        .from("appointments")
        .select(
          "id, slot_time, timezone, concern, status, payment_status, amount_paid_paise, paid_at, razorpay_payment_id, category_id, duration_minutes, therapist_id, patient_rating, patient_feedback, refund_status, package_purchase_id, no_show, therapist_payout_paid_at, created_at, preferred_language"
        )
        .eq("patient_id", user.id)
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
    ),

    // session_code is also new/migration-dependent -- same isolation
    // reasoning as patientCodeRow above.
    readAllRowsAsData(() =>
      supabase.from("appointments").select("id, session_code").eq("patient_id", user.id).order("id")
    ),

    // meet_link is also new/migration-dependent -- same isolation reasoning
    // as sessionCodeLinks above.
    readAllRowsAsData(() =>
      supabase.from("appointments").select("id, meet_link").eq("patient_id", user.id).order("id")
    ),

    // What came back and when. refunded_at is the newest column on this
    // table, so this is isolated for the usual reason -- without it a
    // database missing the migration would lose every session on this
    // dashboard rather than one line on a refunded one.
    readAllRowsAsData(() =>
      supabase
        .from("appointments")
        .select("id, refund_amount_paise, refund_reason, refunded_at")
        .eq("patient_id", user.id)
        .order("id")
    ),

    // Whether each session is one this patient settles afterwards.
    //
    // The feed needs this and had no way to know it: `payment_terms` was
    // never on the shared select above and nothing merged it in, so
    // `buildPatientFeed` saw `undefined` on every row and took the prepaid
    // branch every time. The result was the exact sentence this column
    // exists to prevent -- a delivered session on terms pinned to the top of
    // a trusted patient's own dashboard as "Payment not completed. This
    // session isn't booked until payment goes through." The widget below it
    // was meanwhile showing them what they owed for that same session.
    //
    // Isolated rather than added to the shared select for the usual reason:
    // absent, this costs one feed item's wording rather than every session
    // on the screen.
    readAllRowsAsData(() =>
      supabase.from("appointments").select("id, payment_terms").eq("patient_id", user.id).order("id")
    ),

    // Full purchase history (not just currently-usable packages -- that's
    // ownedPackages below, filtered to paid ones with sessions remaining) so
    // the Receipts section can show a payment-confirmed receipt for every
    // package ever bought, same as every other paid appointment.
    needReceipts
      ? supabase
          .from("patient_package_purchases")
          .select("id, category_id, session_count, payment_status, amount_paid_paise, paid_at, razorpay_payment_id")
          .eq("patient_id", user.id)
          .order("created_at", { ascending: false })
      : emptyRows<{
          id: string;
          category_id: string | null;
          session_count: number;
          payment_status: string;
          amount_paid_paise: number | null;
          paid_at: string | null;
          razorpay_payment_id: string | null;
        }>(),

    needReceipts
      ? supabase
          .from("payment_failure_log")
          .select(
            "id, patient_id, appointment_id, package_purchase_id, amount_paise, error_code, error_reason, error_description, created_at, razorpay_payment_id, razorpay_order_id"
          )
          .eq("patient_id", user.id)
          .order("created_at", { ascending: false })
      : emptyRows<{
          id: string;
          patient_id: string;
          appointment_id: string | null;
          package_purchase_id: string | null;
          amount_paise: number | null;
          error_code: string | null;
          error_reason: string | null;
          error_description: string | null;
          created_at: string;
        }>(),

    supabase.from("treatment_categories").select("id, title").eq("active", true),

    supabase
      .from("patient_package_purchases")
      .select(
        "id, package_id, category_id, purchase_code, session_count, sessions_used, status, locked_therapist_id, expires_at, paid_at, created_at"
      )
      .eq("patient_id", user.id)
      .eq("payment_status", "paid")
      .order("created_at", { ascending: false }),

    // patient_condition_profiles.status is migration-dependent -- kept
    // isolated so an unknown-column error only hides the health-profile
    // reminder banner, not the whole dashboard. (The first-visit tutorial
    // reads onboarding_seen_at itself, in TutorialGate.)
    supabase
      .from("patient_condition_profiles")
      .select("status, data, draft_data")
      .eq("patient_id", user.id)
      .maybeSingle(),
    // Feeds the Overview's notification list. Isolated from the profile
    // read above so a migration-dependent column on either table can only
    // blank its own half.
    needFeed
      ? supabase
          .from("condition_change_requests")
          .select("id, status, admin_notes, submitted_by_role, created_at")
          .eq("patient_id", user.id)
          .order("created_at", { ascending: false })
          .limit(5)
      : emptyRows<{
          id: string;
          status: string;
          admin_notes: string | null;
          submitted_by_role: string | null;
          created_at: string;
        }>(),

    // The home-visit columns for this patient's own appointments. Isolated
    // from the main appointments select above for the same reason as
    // everywhere else: that select feeds every session card, the calendar
    // and the receipts, so one unknown column there would blank the page.
    readAllRowsAsData(() =>
      supabase
        .from("appointments")
        .select(
          "id, visit_mode, visit_address_line1, visit_address_line2, visit_landmark, visit_city, visit_state, visit_pincode, visit_latitude, visit_longitude, visit_access_notes, travel_fee_paise, home_visit_purchase_id"
        )
        .eq("patient_id", user.id)
        .order("id")
    ),

    // The Book a Session hub's home-visit group: the home-visit price rows
    // (Catalog -> Conditions -> Home visits), priced onto the conditions
    // below by src/lib/homeVisitRates.ts.
    needHub ? loadHomeVisitPriceRows(supabase) : Promise.resolve([] as HomeVisitPriceRow[]),

    // Cash-on-visit purchases legitimately sit at payment_status 'unpaid'
    // for the life of the programme (see home_visit_package_purchases'
    // own schema comment) -- filtering on payment_status alone, the way
    // the online packages query does, would hide every cash programme
    // from the patient's own widget. A purchase counts as "owned" here
    // when it's either a settled prepaid purchase or any cash purchase
    // that made it past checkout.
    supabase
      .from("home_visit_package_purchases")
      .select(
        "id, package_id, purchase_code, visit_count, visits_used, status, locked_therapist_id, expires_at, travel_fee_paise, payment_mode, payment_status, amount_paid_paise"
      )
      .eq("patient_id", user.id)
      .or("payment_status.eq.paid,payment_mode.eq.cash_on_visit")
      .order("created_at", { ascending: false }),

    // Single online consultations for the hub. activeCategories above is
    // only id+title (it resolves names on existing bookings); the hub needs
    // the price and length it is selling.
    needHub
      ? supabase
          .from("treatment_categories")
          .select("id, title, description, points, price_paise, duration_minutes, cta_label")
          .eq("active", true)
          .order("display_order", { ascending: true })
          .order("id", { ascending: true })
      : emptyRows<HubCategoryRow>(),

    // Covers for the hub's cards, in their own calls for the usual
    // migration-tolerance reason -- and split from each other because the
    // focal columns are newer than image_url, so sharing one query would
    // lose the photographs as well as their positions on a database
    // mid-migration. The hub renders the same card the public pages do, and
    // a patient who has already signed up should not meet a plainer
    // catalogue than a stranger does.
    needHub
      ? supabase.from("treatment_categories").select("id, image_url").eq("active", true)
      : emptyRows<{ id: string; image_url: string | null }>(),
    needHub
      ? supabase
          .from("treatment_categories")
          .select("id, image_focal_x, image_focal_y")
          .eq("active", true)
      : emptyRows<{ id: string; image_focal_x: number | null; image_focal_y: number | null }>(),
    // Each condition's readable link name (?category=back-pain), on its own
    // for the same reason: without the column, the hub's links carry the id.
    needHub
      ? supabase.from("treatment_categories").select("id, slug").eq("active", true)
      : emptyRows<{ id: string; slug: string | null }>(),
  ]);

  const adminSettings = parseAdminSettings(settingsRow);

  // Balances the patient sees come from the ledger once it is
  // authoritative. Substituted on the rows here, so the package widget, the
  // Packages screen and the suggestion cards all move together -- they read
  // the same `session_count` / `sessions_used` shape. A no-op while the
  // flag is off.
  const ledgerAuthoritative = adminSettings.entitlementLedgerAuthoritative;
  const [ownedPackagesForDisplay, ownedHomeVisitPackagesForDisplay] = await Promise.all([
    applyLedgerSessionBalances(admin, ownedPackages ?? [], { authoritative: ledgerAuthoritative }),
    applyLedgerVisitBalances(admin, ownedHomeVisitPackages ?? [], { authoritative: ledgerAuthoritative }),
  ]);

  // The live recommendation, on every screen: each one carries a short
  // "your therapist recommended..." line linking to Suggested Sessions, and
  // the sidebar decides from it whether Suggested exists at all -- read on
  // two screens only, that entry came and went as the patient moved around.
  // The history stays Suggested-only. Both helpers swallow their own
  // errors, so a database without the tables loses the recommendation
  // rather than the dashboard.
  const activeCarePlan = await activeCarePlanEarly;
  // Its condition's cover as it is today, for that line's thumbnail: the plan's
  // own copy of the picture is a frozen address with no position.
  const suggestedCategoryId =
    screen === "suggested" ? null : parseOfferSnapshot(activeCarePlan?.version?.offerSnapshot)?.categoryId ?? null;
  const suggestedCover = suggestedCategoryId
    ? loadConditionCovers(admin, [suggestedCategoryId]).then((c) => c.get(suggestedCategoryId) ?? null).catch(() => null)
    : Promise.resolve(null);
  const carePlanHistory = carePlanHistoryEarly ? await carePlanHistoryEarly : [];

  // What came off a session, for the Receipts screen only.
  //
  // Its own call, per the migration-dependent-column rule: these are the
  // newest columns on `appointments`, and losing them must cost a receipt
  // its "you were given this" line rather than costing the patient their
  // whole payment history.
  const discountByAppointment = new Map<
    string,
    { listPricePaise: number | null; discountPaise: number; source: string | null }
  >();
  if (needReceipts) {
    try {
      const { data: discountRows } = await readAllRowsAsData(() =>
        admin
          .from("appointments")
          .select("id, list_price_paise, discount_paise, discount_source")
          .eq("patient_id", user.id)
          .gt("discount_paise", 0)
          .order("id")
      );
      for (const row of discountRows ?? []) {
        const r = row as {
          id: string;
          list_price_paise: number | null;
          discount_paise: number | null;
          discount_source: string | null;
        };
        discountByAppointment.set(r.id, {
          listPricePaise: r.list_price_paise,
          discountPaise: r.discount_paise ?? 0,
          source: r.discount_source,
        });
      }
    } catch {
      // The receipt still renders, showing what was charged.
    }
  }

  // Which sessions this patient settles afterwards. Absent on a database
  // without the column, and every row then reads as prepaid -- which is what
  // every row was before the column existed.
  const payLaterTermsById = new Map(
    (payLaterTermRows ?? []).map((r) => [r.id as string, r.payment_terms as string | null])
  );

  const refundDetailById = new Map(
    (refundDetailRows ?? []).map((r) => [
      r.id,
      {
        refund_amount_paise: r.refund_amount_paise as number | null,
        refund_reason: r.refund_reason as string | null,
        refunded_at: r.refunded_at as string | null,
      },
    ])
  );

  const rescheduleCountById = await rescheduleCountsEarly;
  const timeRequestById = await timeRequestsEarly;
  const appointments = mergeMeetLinks(
    mergeSessionCodes(rawAppointments ?? [], sessionCodeLinks),
    meetLinkRows
  ).map((a) => {
    const discount = discountByAppointment.get(a.id);
    // Merged unconditionally rather than only where a row came back, so
    // every appointment carries the same shape: a union of "with refund
    // columns" and "without" would make every consumer narrow before it
    // could read one, and the absent case is exactly the null these mean.
    const withRefund = {
      ...a,
      refund_amount_paise: null as number | null,
      refund_reason: null as string | null,
      refunded_at: null as string | null,
      ...refundDetailById.get(a.id),
      // Whether this is a session the patient settles afterwards. Merged
      // onto the row rather than at one call site, because three surfaces
      // need it and each of them said the wrong thing without it: the feed
      // scolded a trusted patient for a session that was booked, and the
      // session card offered them a Pay Now button that checkout refuses.
      payment_terms: payLaterTermsById.get(a.id) ?? null,
      patient_reschedule_count: rescheduleCountById.get(a.id)?.count ?? 0,
      // A pay-later booking still waiting for the clinic's approval, so the
      // feed and the card can say that rather than "waiting for a therapist".
      pay_later_approval: rescheduleCountById.get(a.id)?.approval ?? null,
      home_visit_time_request: timeRequestById.get(a.id) ?? null,
    };
    return discount
      ? {
          ...withRefund,
          list_price_paise: discount.listPricePaise,
          discount_paise: discount.discountPaise,
          discount_source: discount.source,
        }
      : withRefund;
  });

  // Unpaid bookings won't have amount_paid_paise set yet (that's only
  // recorded once a payment order is created), so fall back to the linked
  // category's price, or the flat base fee if there's no category. Looked
  // up via the admin client (not the active-only public policy) so this
  // always matches what /api/razorpay/create-order will actually charge,
  // even for a category that's since been deactivated. Also covers
  // packages' category ids, so the Receipts section can show a package's
  // category title even after it's been deactivated or renamed.
  const categoryIds = [
    ...new Set(
      [
        ...(appointments ?? []).map((a) => a.category_id),
        ...(allPackagePurchases ?? []).map((p) => p.category_id),
      ].filter(Boolean)
    ),
  ];
  // The summaries this patient's therapists wrote for them, for the session
  // cards (Sessions and its calendar). Read with the patient's own client,
  // so RLS (session_summaries_select_own_patient) is the authorization as
  // well as the filter -- and from its own table, so nothing of the private
  // session note can come back with it. Its own tolerant read: a failure is
  // remembered, and the cards say the summary could not be loaded rather
  // than that none was written.
  const needSummaries = screen === "sessions" || screen === "home-visits";
  const summaryByAppointmentId = new Map<string, SessionSummaryRow>();
  let summariesLoadFailed = false;
  // Which completed sessions led to a programme recommendation the patient
  // may see, so the summary links to that plan instead of repeating it.
  const planSourceRows: { sourceAppointmentId: string | null; planStatus: string }[] = [];
  if (needSummaries) {
    try {
      const { data: summaryRows, error: summaryError } = await (summariesEarly as NonNullable<typeof summariesEarly>);
      if (summaryError) throw summaryError;
      for (const r of (summaryRows ?? []) as SessionSummaryRow[]) summaryByAppointmentId.set(r.appointment_id, r);
    } catch (error) {
      console.error("Patient dashboard: could not read session summaries", error);
      summariesLoadFailed = true;
    }
    // Best-effort: losing it costs a link, never a card.
    try {
      const completedIds = (appointments ?? []).filter((a) => a.status === "completed").map((a) => a.id);
      if (completedIds.length > 0) {
        const { data: plans } = await (ownPlansEarly as NonNullable<typeof ownPlansEarly>);
        const statusByPlan = new Map((plans ?? []).map((p) => [p.id as string, p.status as string]));
        if (statusByPlan.size > 0) {
          const { data: versions } = await admin
            .from("care_plan_versions")
            .select("care_plan_id, source_appointment_id")
            .in("care_plan_id", [...statusByPlan.keys()]);
          const completed = new Set(completedIds);
          for (const v of versions ?? []) {
            if (!completed.has(v.source_appointment_id as string)) continue;
            planSourceRows.push({
              sourceAppointmentId: v.source_appointment_id as string,
              planStatus: statusByPlan.get(v.care_plan_id as string) ?? "pending_review",
            });
          }
        }
      }
    } catch {
      // The summary still renders, without the link.
    }
  }

  // A patient can read their own appointment rows via RLS, but not the
  // linked therapist's profile (that policy only allows a user to read
  // their own row) - so the assigned therapist's name has to be looked up
  // here via the admin client, same pattern as the therapist dashboard
  // looking up its patients' names.
  const therapistIds = [
    ...new Set(
      [
        ...(appointments ?? []).map((a) => a.therapist_id),
        ...ownedPackagesForDisplay.map((p) => p.locked_therapist_id),
        ...ownedHomeVisitPackagesForDisplay.map((p) => p.locked_therapist_id),
        // Whoever wrote a summary, which is normally the session's own
        // therapist -- but is named from the summary, not assumed.
        ...[...summaryByAppointmentId.values()].map((r) => r.therapist_id),
      ].filter(Boolean)
    ),
  ];
  // Owned packages can reference a package that's since been deactivated
  // or hidden (visible_in_dashboard flipped off), so this is its own
  // admin-client lookup, same reasoning as categoryPrices below.
  const ownedPackageIds = [
    ...new Set(ownedPackagesForDisplay.map((p) => p.package_id).filter(Boolean)),
  ];
  const ownedHomeVisitPackageIds = [
    ...new Set(ownedHomeVisitPackagesForDisplay.map((p) => p.package_id).filter(Boolean)),
  ];
  const [{ data: categoryPrices }, { data: therapists }, { data: ownedPackageInfo }, { data: ownedHomeVisitPackageInfo }] =
    await Promise.all([
      categoryIds.length > 0
        ? admin.from("treatment_categories").select("id, price_paise, title").in("id", categoryIds as string[])
        : Promise.resolve({ data: [] as { id: string; price_paise: number; title: string }[] }),
      therapistIds.length > 0 && needTherapistNames
        ? admin.from("profiles").select("id, full_name").in("id", therapistIds as string[])
        : Promise.resolve({ data: [] as { id: string; full_name: string }[] }),
      ownedPackageIds.length > 0 && needProgrammeNames
        ? admin
            .from("treatment_category_packages")
            // The two scheduling rules come along with the title: the
            // scheduler proposes a run of dates and would otherwise propose
            // one the booking route then refuses, which is a refusal for a
            // schedule the app itself suggested.
            .select("id, title, image_url, category_id, min_gap_hours, max_sessions_per_week")
            .in("id", ownedPackageIds as string[])
        : Promise.resolve({
            data: [] as {
              id: string;
              title: string;
              image_url: string | null;
              category_id: string | null;
              min_gap_hours: number | null;
              max_sessions_per_week: number | null;
            }[],
          }),
      ownedHomeVisitPackageIds.length > 0 && needProgrammeNames
        ? admin
            .from("home_visit_packages")
            .select("id, title, image_url, category_id")
            .in("id", ownedHomeVisitPackageIds as string[])
        : Promise.resolve({
            data: [] as { id: string; title: string; image_url: string | null; category_id: string | null }[],
          }),
    ]);
  const categoryPriceMap = new Map(
    (categoryPrices ?? []).map((c) => [c.id, c.price_paise])
  );
  const categoryTitleMap = new Map((categoryPrices ?? []).map((c) => [c.id, c.title]));
  const therapistMap = new Map((therapists ?? []).map((t) => [t.id, t.full_name]));
  const activeCategoryMap = new Map((activeCategories ?? []).map((c) => [c.id, c.title]));
  const ownedPackageInfoMap = new Map((ownedPackageInfo ?? []).map((p) => [p.id, p]));
  const ownedHomeVisitPackageInfoMap = new Map((ownedHomeVisitPackageInfo ?? []).map((p) => [p.id, p]));

  // Your Programmes' names and photos (src/lib/programmeDisplay.ts). Which
  // rows are recommendation courses is its own call: care_plan_course is
  // newer than the rest of these columns, and a database one apply behind
  // should lose the friendlier name, not the screen.
  const programmeDisplayByPurchase = new Map<string, ProgrammeDisplay>();
  if (needProgrammeNames && (ownedPackageIds.length > 0 || ownedHomeVisitPackageIds.length > 0)) {
    const [{ data: courseSessionRows }, { data: courseVisitRows }, covers] = await Promise.all([
      ownedPackageIds.length > 0
        ? admin.from("treatment_category_packages").select("id, care_plan_course").in("id", ownedPackageIds as string[])
        : Promise.resolve({ data: [] as { id: string; care_plan_course: boolean | null }[] }),
      ownedHomeVisitPackageIds.length > 0
        ? admin.from("home_visit_packages").select("id, care_plan_course").in("id", ownedHomeVisitPackageIds as string[])
        : Promise.resolve({ data: [] as { id: string; care_plan_course: boolean | null }[] }),
      loadConditionCovers(admin, [
        ...ownedPackagesForDisplay.map((p) => p.category_id),
        ...(ownedPackageInfo ?? []).map((p) => p.category_id),
        ...(ownedHomeVisitPackageInfo ?? []).map((p) => p.category_id),
      ]),
    ]);
    const courseIds = new Set(
      [...(courseSessionRows ?? []), ...(courseVisitRows ?? [])]
        .filter((r) => r.care_plan_course === true)
        .map((r) => r.id)
    );
    for (const p of ownedPackagesForDisplay) {
      const info = ownedPackageInfoMap.get(p.package_id);
      const categoryId = p.category_id ?? info?.category_id ?? null;
      programmeDisplayByPurchase.set(
        p.id,
        programmeDisplay({
          kind: "session",
          packageTitle: info?.title ?? activeCategoryMap.get(p.category_id) ?? null,
          packageImageUrl: info?.image_url ?? null,
          isCourse: courseIds.has(p.package_id),
          condition: categoryId ? covers.get(categoryId) : null,
        })
      );
    }
    for (const p of ownedHomeVisitPackagesForDisplay) {
      const info = ownedHomeVisitPackageInfoMap.get(p.package_id);
      programmeDisplayByPurchase.set(
        p.id,
        programmeDisplay({
          kind: "home_visit",
          packageTitle: info?.title ?? null,
          packageImageUrl: info?.image_url ?? null,
          isCourse: courseIds.has(p.package_id),
          condition: info?.category_id ? covers.get(info.category_id) : null,
        })
      );
    }
  }
  const purchaseCodeById = new Map(ownedPackagesForDisplay.map((p) => [p.id, p.purchase_code]));

  // How often the clinician said, per purchase.
  //
  // Read in its own call for two reasons: `care_plan_version_id` is a newer
  // column, and this is the one number that turns an empty calendar into a
  // proposal. Losing it costs the patient a pre-filled rhythm, never the
  // screen -- they fall back to weekly, which is what an unanswered
  // frequency means anyway.
  const frequencyByPurchase = new Map<string, number>();
  if (needPackageDetail && ownedPackagesForDisplay.length > 0) {
    try {
      const { data: linked } = await admin
        .from("patient_package_purchases")
        .select("id, care_plan_version_id")
        .in(
          "id",
          ownedPackagesForDisplay.map((p) => p.id)
        );
      const versionIds = (linked ?? [])
        .map((r) => (r as { care_plan_version_id?: string | null }).care_plan_version_id)
        .filter((id): id is string => !!id);
      if (versionIds.length > 0) {
        const { data: versions } = await admin
          .from("care_plan_versions")
          .select("id, frequency_per_week")
          .in("id", versionIds);
        const freqByVersion = new Map(
          (versions ?? []).map((v) => [v.id, v.frequency_per_week as number | null])
        );
        for (const row of linked ?? []) {
          const versionId = (row as { care_plan_version_id?: string | null }).care_plan_version_id;
          const freq = versionId ? freqByVersion.get(versionId) : null;
          if (freq) frequencyByPurchase.set(row.id, freq);
        }
      }
    } catch {
      // Falls back to weekly, which is what "they did not say" means.
    }
  }

  // Times this patient's therapist has suggested and they haven't answered.
  // Read in its own call for the usual migration tolerance: without the
  // table, the cards are absent and the rest of the dashboard is unaffected.
  // Nothing is scheduled and no session is spent until one is accepted, so
  // these are deliberately not folded into the package counts below.
  // Read on every screen, for the same reason as the recommendation above:
  // the teaser and the sidebar both need to know a proposed time is waiting.
  // They used to render on Overview only, which meant a proposed time was
  // invisible from every other screen.
  const { data: suggestionRows } = await suggestionRowsEarly;

  const pendingSuggestions = (suggestionRows ?? []).flatMap((row) => {
    const purchase = ownedPackagesForDisplay.find((p) => p.id === row.purchase_id);
    if (!purchase) return [];
    return [
      {
        id: row.id as string,
        slotTime: row.slot_time as string,
        note: (row.note as string) ?? null,
        therapistName: therapistMap.get(row.therapist_id as string) ?? "Your therapist",
        packageTitle:
          programmeDisplayByPurchase.get(purchase.id)?.title ??
          activeCategoryMap.get(purchase.category_id) ??
          "Your programme",
        // The session this would become: one past what is already claimed.
        sessionNumber: Math.min(purchase.sessions_used + 1, purchase.session_count),
        sessionCount: purchase.session_count,
      },
    ];
  });

  // completed/scheduled per purchase, derived from the appointments already
  // loaded above rather than a fresh query -- same counter semantics as
  // package_purchase_summary (schema.sql), just computed in memory since
  // this page already has every one of this patient's appointments.
  const nowMsForPackages = nowTimestamp();
  const completedCountByPurchase = new Map<string, number>();
  const scheduledCountByPurchase = new Map<string, number>();
  for (const a of appointments ?? []) {
    if (!a.package_purchase_id) continue;
    if (a.status === "completed") {
      completedCountByPurchase.set(
        a.package_purchase_id,
        (completedCountByPurchase.get(a.package_purchase_id) ?? 0) + 1
      );
    } else if (
      (a.status === "requested" || a.status === "confirmed") &&
      a.slot_time &&
      new Date(a.slot_time).getTime() > nowMsForPackages
    ) {
      scheduledCountByPurchase.set(
        a.package_purchase_id,
        (scheduledCountByPurchase.get(a.package_purchase_id) ?? 0) + 1
      );
    }
  }

  const hasOwnedPackages = ownedPackagesForDisplay.length > 0;

  const visitDetailById = new Map((visitDetailRows ?? []).map((r) => [r.id, r]));
  const onlineAppointments = appointments.filter(
    (a) => visitDetailById.get(a.id)?.visit_mode !== "home_visit"
  );
  const homeVisitAppointments = appointments.filter(
    (a) => visitDetailById.get(a.id)?.visit_mode === "home_visit"
  );

  // Same completed/scheduled derivation as completedCountByPurchase above,
  // keyed by home_visit_purchase_id instead -- that column lives on
  // visitDetailRows (isolated, migration-dependent), not the main
  // appointments select, so this loop has to wait until visitDetailById
  // exists.
  const completedCountByHomeVisitPurchase = new Map<string, number>();
  const scheduledCountByHomeVisitPurchase = new Map<string, number>();
  for (const a of homeVisitAppointments) {
    const purchaseId = visitDetailById.get(a.id)?.home_visit_purchase_id;
    if (!purchaseId) continue;
    if (a.status === "completed") {
      completedCountByHomeVisitPurchase.set(
        purchaseId,
        (completedCountByHomeVisitPurchase.get(purchaseId) ?? 0) + 1
      );
    } else if (
      (a.status === "requested" || a.status === "confirmed") &&
      a.slot_time &&
      new Date(a.slot_time).getTime() > nowMsForPackages
    ) {
      scheduledCountByHomeVisitPurchase.set(
        purchaseId,
        (scheduledCountByHomeVisitPurchase.get(purchaseId) ?? 0) + 1
      );
    }
  }

  // Visits bought on their own: cancelling one in time refunds it, so the
  // card and its Cancel dialog say so (homeVisitRefund.ts).
  const refundableVisitPurchaseIds = new Set(
    ownedHomeVisitPackagesForDisplay
      .filter((p) => visitRefundsOnCancel(p, completedCountByHomeVisitPurchase.get(p.id) ?? 0))
      .map((p) => p.id)
  );

  // Each programme's ID with its progress (PED_PKG001-2/6): the reference
  // the patient quotes to the clinic, the same one the admin searches. Its
  // own read; without the column the old SP/HS code stands in.
  const programmeCodes = await readProgrammeCodes(admin, {
    packages: ownedPackagesForDisplay.map((p) => p.id),
    homeVisits: ownedHomeVisitPackagesForDisplay.map((p) => p.id),
  });
  const programmeTagByPurchase = tagsForPurchases(programmeCodes, [
    ...ownedPackagesForDisplay.map((p) => ({
      id: p.id,
      legacyCode: p.purchase_code ?? null,
      done: completedCountByPurchase.get(p.id) ?? 0,
      total: p.session_count,
    })),
    // A single home visit is a consultation, not a programme, and has no ID.
    ...ownedHomeVisitPackagesForDisplay
      .filter((p) => (p.visit_count ?? 0) >= 2 || programmeCodes.has(p.id))
      .map((p) => ({
        id: p.id,
        legacyCode: p.purchase_code ?? null,
        done: completedCountByHomeVisitPurchase.get(p.id) ?? 0,
        total: p.visit_count,
      })),
  ]);

  const hasOwnedHomeVisitPackages =
    ownedHomeVisitPackagesForDisplay.length > 0;

  // The reminder banner counts what's actually filled in -- an
  // autosaved draft included -- rather than only saying "not done":
  // "3 of 7 answered" is what makes someone who abandoned the pop-up
  // half-way come back and finish it, and the code defaults are used here
  // on purpose (the banner is a nudge, not the form, so it doesn't need
  // the admin's per-question wording overrides).
  //
  // `specialty` is a new column, so it is read on its own and merged in:
  // the conditionProfile select above feeds both the reminder banner and
  // the overview cell, and an unknown-column error there would blank both.
  const { data: conditionSpecialtyRow } = await conditionSpecialtyEarly;
  const intakeSpecialty = parseConditionSpecialty(conditionSpecialtyRow?.specialty);
  const intakeQuestions = questionsForSpecialty(intakeSpecialty);
  const intakeAnswers = (conditionProfile?.draft_data ?? conditionProfile?.data ?? {}) as Record<
    string,
    string
  >;
  const intakeAnswered = countAnswered(intakeQuestions, intakeAnswers);
  // Over the questions these answers ask, the same rule as the answered
  // count beside it: the raw key count included the paediatric caregiver
  // pair and (since neurological v2) the Parkinson's follow-ups, so a
  // complete record could never read 100%.
  const intakeTotal = countedQuestions(intakeQuestions, intakeAnswers).length;
  // The patient no longer opens their own record -- a therapist fills it
  // in at the first session. Until then there is nothing here for them to
  // do, and every nudge on this dashboard has to know that or it becomes a
  // to-do marker for somebody else's job.
  const intakeGate = patientIntakeGate({
    data: (conditionProfile?.data ?? {}) as Record<string, string>,
    status: conditionProfile?.status ?? null,
  });

  // ---- Overview -----------------------------------------------------
  // Everything the shared DashboardOverview needs, derived here so the
  // component stays a pure display (same split as the Health Profile's
  // healthProfileSummary).
  const nowMs = nowMsForPackages;
  const upcoming = appointments
    .filter(
      (a) =>
        (a.status === "confirmed" || a.status === "requested") &&
        a.slot_time &&
        new Date(a.slot_time).getTime() > nowMs
    )
    .sort((a, b) => new Date(a.slot_time!).getTime() - new Date(b.slot_time!).getTime());
  const nextSession = upcoming[0] ?? null;
  // The session the Home headline puts its big Join button on: the soonest
  // online one that has not closed yet - which, unlike `nextSession`, still
  // counts once it has started (src/lib/joinHeadline.ts).
  const joinSession = pickJoinSession(onlineAppointments, nowMs, adminSettings.joinWindowAfterMinutes);
  // Whether "nothing booked" would be true, or a returning patient's
  // history being talked over -- see patientOverviewCopy.ts.
  const bookingHistory = hasBookingHistory(appointments);
  // Covers merged onto the hub's rows here rather than in the component, so
  // the booking screen and the public pages read a photograph the same way.
  const hubCategoryImageById = new Map(
    (hubCategoryImages ?? []).map((r) => [r.id, r.image_url as string | null])
  );
  const hubCategoryFocalById = new Map(
    (hubCategoryFocals ?? []).map((r) => [
      r.id,
      { image_focal_x: r.image_focal_x, image_focal_y: r.image_focal_y },
    ])
  );
  const hubCategorySlugById = new Map(
    (hubCategorySlugs ?? []).map((r) => [r.id, r.slug as string | null])
  );
  const hubCategoriesWithCovers = (bookableCategories ?? []).map((c) => ({
    ...c,
    slug: hubCategorySlugById.get(c.id) ?? null,
    duration_minutes: c.duration_minutes ?? 60,
    points: Array.isArray(c.points) ? (c.points as string[]) : [],
    image_url: hubCategoryImageById.get(c.id) ?? null,
    ...(hubCategoryFocalById.get(c.id) ?? {}),
  }));

  // Everything paid for and not yet in the diary (feed items and the
  // Overview headline both read it).
  const unscheduled = ownedPackagesForDisplay.flatMap((p) => {
      if (p.status !== "active") return [];
      const counts = computePackageCounts({
        sessionCount: p.session_count,
        sessionsUsed: p.sessions_used,
        completedCount: completedCountByPurchase.get(p.id) ?? 0,
        scheduledCount: scheduledCountByPurchase.get(p.id) ?? 0,
      });
      if (counts.pending <= 0) return [];
      return [
        {
          purchaseId: p.id,
          title:
            programmeDisplayByPurchase.get(p.id)?.title ??
            activeCategoryMap.get(p.category_id) ??
            "Your programme",
          pending: counts.pending,
          since: p.paid_at ?? p.created_at ?? new Date(nowMs).toISOString(),
        },
      ];
    });

  // The same count, home-visit programmes included, for every screen that
  // offers a booking: it goes to the programme before a page that charges.
  const leftToBook =
    unscheduled.reduce((sum, u) => sum + u.pending, 0) +
    ownedHomeVisitPackagesForDisplay.reduce(
      (sum, p) => sum + (p.status === "active" ? Math.max(p.visit_count - p.visits_used, 0) : 0),
      0
    );

  // Home exercises for the Overview row: the patient's OWN client, so RLS is
  // the gate; its own call, and anything but a readable plan shows nothing.
  let homeExercises: HomeExercisesFeedInput | null = null;
  if (needFeed) {
    const read = await (exercisePlanEarly as NonNullable<typeof exercisePlanEarly>);
    if (read.status === "ok" && read.plan) {
      const parent = intakeSpecialty === "pediatrics";
      const view = exercisePlanView(read.plan, read.teaching, { parent });
      const practised = view.items.flatMap((i) => (i.practised ? [i.practised.at] : [])).sort();
      homeExercises = { planId: view.planId, count: view.items.length, publishedAt: view.publishedAt, lastPracticedAt: practised.at(-1) ?? null, parent };
    }
  }

  // The recap after a session (P6): the newest shared summary, for a week.
  let recap: Recap | null = null;
  if (needFeed) {
    const { data: latest, error: latestError } = await (latestSummaryEarly as NonNullable<typeof latestSummaryEarly>);
    if (!latestError && latest) {
      const row = latest as SessionSummaryRow;
      let writtenBy = therapistMap.get(row.therapist_id);
      if (!writtenBy) {
        const { data: t } = await admin.from("profiles").select("full_name").eq("id", row.therapist_id).maybeSingle();
        writtenBy = (t?.full_name as string | undefined) ?? "your physiotherapist";
      }
      recap = sessionRecap({
        summary: { appointmentId: row.appointment_id, whatWeDid: row.what_we_did, beforeNextTime: row.before_next_time, createdAt: row.created_at, updatedAt: row.updated_at },
        writtenBy,
        exercises: homeExercises ? { count: homeExercises.count, parent: homeExercises.parent } : null,
        next: nextSession?.slot_time ? { slotTime: nextSession.slot_time } : null,
        nowMs,
      });
    }
  }

  // Started early above; awaited here so the feed can tell a delivered
  // pay-later session that is owed from one settled or written off.
  const payLaterForFeed = needFeed && payLaterEarly ? await payLaterEarly : null;
  const patientFeed = buildPatientFeed({
    owedPayLaterIds: payLaterForFeed ? new Set(payLaterForFeed.sessions.map((s) => s.id)) : null,
    appointments: appointments.map((a) => ({
      id: a.id,
      slot_time: a.slot_time,
      status: a.status,
      visit_mode: visitDetailById.get(a.id)?.visit_mode ?? null,
      payment_status: a.payment_status,
      // Without this the feed cannot tell an abandoned checkout from a
      // patient honouring the arrangement the clinic offered them, and it
      // says the wrong one of those to the patients it trusts most.
      payment_terms: a.payment_terms,
      // When it was booked -- not when it is for. The slot time of an
      // upcoming session is in the future, and the feed read every booking
      // as "just now" until the session had happened.
      created_at: (a as { created_at?: string | null }).created_at ?? a.slot_time,
      therapist_name: a.therapist_id ? therapistMap.get(a.therapist_id) ?? null : null,
      awaiting_programme_therapist: isBookedAwaitingTherapist({
        status: a.status,
        no_show: a.no_show,
        therapist_id: a.therapist_id,
        package_purchase_id: a.package_purchase_id,
        home_visit_purchase_id: visitDetailById.get(a.id)?.home_visit_purchase_id ?? null,
      }),
      from_programme: !!(a.package_purchase_id ?? visitDetailById.get(a.id)?.home_visit_purchase_id),
      pay_later_approval: a.pay_later_approval,
      refund_status: a.refund_status,
      ...refundDetailById.get(a.id),
    })),
    conditionRequests: (conditionRequests ?? []).map((r) => ({
      id: r.id,
      status: r.status,
      created_at: r.created_at,
      admin_notes: r.admin_notes,
      submitted_by_role: r.submitted_by_role,
    })),
    carePlan:
      activeCarePlan?.version
        ? {
            id: activeCarePlan.id,
            // When the patient could first see it, not when the therapist
            // typed it. A plan that spent two days in the clinic's queue
            // would otherwise arrive on their dashboard dated two days ago,
            // reading as something they had been ignoring.
            authoredAt: activeCarePlan.reviewedAt ?? activeCarePlan.version.authoredAt,
            title: summariseVersion({
              offer_snapshot: activeCarePlan.version.offerSnapshot,
              frequency_per_week: activeCarePlan.version.frequencyPerWeek,
            }),
          }
        : null,
    // Everything paid for and not yet in the diary. Computed from rows this
    // loader already has -- no extra query, and the same counter every
    // other surface reads, so the feed cannot claim a balance the Packages
    // screen disagrees with.
    unscheduled,
    homeExercises,
  });

  // How they are doing, for the line on Home that opens My progress: sessions
  // they have had (a no-show is not one) and their pain then and now, from
  // the same series and rule as My progress, only once it has come down.
  const sessionsDone = appointments.filter((a) => a.status === "completed" && !a.no_show).length;
  let homePain: { from: number; to: number } | null = null;
  if (needFeed && intakeSpecialty === "ortho") {
    const { data: exams, error: examsError } = await (painExamsEarly as NonNullable<typeof painExamsEarly>);
    if (!examsError) {
      const values = painTrendSeries((exams ?? []) as PainAssessmentRow[]).map((p) => Math.round(p.percent) / 10);
      if (trendSentence(values, "down")?.verdict === "better") homePain = { from: values[0], to: values[values.length - 1] };
    }
  }

 const navItems = buildPatientNavItems({
    hasOwnedPackages,
    hasOnlineSessions: onlineAppointments.length > 0,
    hasHomeVisits: homeVisitAppointments.length > 0,
    hasOwnedHomeVisitPackages,
    hasSuggestions: !!activeCarePlan || pendingSuggestions.length > 0,
    suggestionsWaiting: (activeCarePlan ? 1 : 0) + pendingSuggestions.length,
  });

  // What the Book a Session hub offers. Both master switches are honoured
  // here rather than inside the hub, so that component stays a pure
  // display of whatever it is handed.
  // Nothing multi-session is offered here any more. A course of treatment
  // comes from a therapist's recommendation after a session they ran, so
  // the booking hub offers what a patient can decide for themselves: one
  // online consultation, or one visit at home.
  //
  // The home visit is one visit of a condition, at that condition's
  // home-visit price (its own price, else the clinic-wide one) -- the same
  // rule /home-visit and both checkouts use. /api/appointments/create books
  // online only, so this is the one way in for a patient who needs to be
  // seen at home. A failed price read shows no home visits rather than a
  // guessed figure.
  const hubHomeVisitConditions = adminSettings.homeVisitEnabled
    ? homeVisitRatesFor(hubCategoriesWithCovers, homeVisitPriceRows ?? []).map(
        ({ category, rate }) => ({
          id: category.id,
          slug: category.slug,
          title: category.title,
          description: category.description,
          points: category.points,
          image_url: category.image_url,
          image_focal_x: (category as { image_focal_x?: number | null }).image_focal_x ?? null,
          image_focal_y: (category as { image_focal_y?: number | null }).image_focal_y ?? null,
          price_paise: rate.pricePaise,
          visit_duration_minutes: rate.durationMinutes,
          travel_fee_included: rate.travelFeeIncluded,
        })
      )
    : [];

  // ---- Invites ------------------------------------------------------
  // Overview only. The code is minted lazily here rather than at signup --
  // there is no worker in this deployment to mint them in advance, and a
  // patient who never opens their dashboard never needs one.
  //
  // Everything below fails to null, which drops the card. An invite is the
  // least important thing on this screen and must never be the reason it
  // does not render.
  let invite: {
    code: string;
    settings: InviteSettings;
    invited: number;
    qualified: number;
    rewardWaitingPaise: number;
    claimedSomeoneElses: boolean;
  } | null = null;
  if (needFeed) {
    const inviteSettings = await (inviteSettingsEarly as NonNullable<typeof inviteSettingsEarly>);
    if (inviteSettings.enabled) {
      const code = await ensureInviteCode(admin, user.id);
      if (code) {
        const [summary, claimed] = await Promise.all([
          readInviteSummary(admin, user.id),
          admin
            .from("patient_invites")
            .select("id", { count: "exact", head: true })
            .eq("invitee_id", user.id),
        ]);
        invite = {
          code,
          settings: inviteSettings,
          invited: summary.invited,
          qualified: summary.qualified,
          rewardWaitingPaise: summary.rewardWaitingPaise,
          // Unreadable counts as claimed, which hides the "enter a code"
          // field. Offering it to somebody who has already used one costs
          // them a refusal they cannot act on.
          claimedSomeoneElses: claimed.error ? true : (claimed.count ?? 0) > 0,
        };
      }
    }
  }

  // ---- What they owe, for patients who pay after their treatment --------
  //
  // Its own isolated pair of reads, merged here rather than folded into the
  // shared appointment select: `payment_terms`, `amount_due_paise` and
  // `pay_later_outcome` are recent columns and `pay_later_payments` newer
  // still, so on a database missing any of them this costs the widget and
  // nothing else on the screen. Absent, nothing is owed -- which is exactly
  // right, since a database with no such column has no such debt.
  //
  // Overview and the Payments screen only. Every other screen would pay two
  // round trips to render nothing.
  let payLater: {
    owedPaise: number;
    owedCount: number;
    unallocatedPaise: number;
    sessions: { id: string; concern: string | null; slot_time: string | null; timezone: string | null; amount_due_paise: number | null }[];
    pendingDeclaration: { id: string; amount_paise: number; method: string; declared_at: string | null } | null;
    lastRejection: { amount_paise: number; rejection_reason: string | null; confirmed_at: string | null } | null;
    settlements: ReceiptSettlement[];
    settledBy: Record<string, string>;
    upcoming: UpcomingPayLaterSession[];
  } | null = null;
  if (needFeed || needReceipts) {
    payLater = await (payLaterEarly as NonNullable<typeof payLaterEarly>);
  }

  const liveRead = await liveReadEarly;
  // The live check banner (liveCheckBanner.ts): only while a check is live,
  // and only until the booked session's end time plus the clinic's minutes.
  // The run's session is read only when there is a live check to place.
  const liveNowMs = nowTimestamp();
  const liveView = liveRead.status === "ok" && companionMoment(liveRead.display, liveNowMs).kind === "live" ? liveRead.display : null;
  const liveSession = liveView ? await loadLiveCheckSession(admin, liveView.runId, user.id) : null;
  const liveCheck = liveCheckBanner(
    liveView,
    liveNowMs,
    liveSession?.status === "ok" ? liveSession.session : null,
    adminSettings.liveCheckBannerAfterMinutes
  );

  // Home's two shortcut cards (patientHomeCards.ts). Overview only: no other
  // screen draws them, so no other screen pays for them.
  const homeSameAgain = needFeed || screen === "chat"
    ? pickSameAgain(appointments ?? [], activeCategoryMap, therapistMap as Map<string, string>, nowMs)
    : null;
  const homeSeenBefore = hasBeenSeen(appointments ?? []);
  const homeProgramme = needFeed
    ? pickHomeProgramme(
        ownedPackagesForDisplay,
        completedCountByPurchase,
        scheduledCountByPurchase,
        (p) =>
          programmeDisplayByPurchase.get(p.id)?.title ??
          (p.category_id ? activeCategoryMap.get(p.category_id) : undefined) ??
          "Your programme",
        therapistMap as Map<string, string>
      )
    : null;

  return {
    // The one read every screen here is built from. A failure renders the
    // load banner rather than "no sessions yet" -- see AdminDataLoadBanner.
    loadIssues: { missing: appointmentsError ? ["your sessions"] : [], truncated: [] as string[] },
    user,
    profile,
    patientCodeRow,
    adminSettings,
    invite,
    payLater,
    appointments,
    onlineAppointments,
    homeVisitAppointments,
    visitDetailById,
    refundableVisitPurchaseIds,
    allPackagePurchases,
    paymentFailures,
    // The substituted rows, not the raw ones -- the Packages screen and the
    // widgets read these directly, and handing them the counter here would
    // undo the flip for exactly the two screens a patient looks at.
    activeCarePlan,
    // Whether this screen read them at all: a screen that did not must not
    // render "no summary" for want of asking.
    summariesRead: needSummaries,
    summaryByAppointmentId,
    summariesLoadFailed,
    planSourceRows,
    carePlanHistory,
    // The one-line nudge every screen but Suggested Sessions carries.
    suggestedTeaser:
      screen === "suggested"
        ? null
        : buildSuggestedTeaser(activeCarePlan, pendingSuggestions.length, nowTimestamp(), await suggestedCover),
    // The physiotherapist has a guided check open for this patient right
    // now: every screen carries the live check banner. A read that could not
    // be run offers nothing (the companion screen itself is the check).
    liveCheck,
    liveCheckServerNow: new Date(liveNowMs).toISOString(),
    leftToBook,
    // What the Book screens say before they charge for another.
    paidSessions: countPaidSessions(ownedPackagesForDisplay, ownedHomeVisitPackagesForDisplay, nowMs),
    ownedPackages: ownedPackagesForDisplay,
    ownedHomeVisitPackages: ownedHomeVisitPackagesForDisplay,
    bookableCategories: hubCategoriesWithCovers,
    conditionProfile,
    categoryPriceMap,
    categoryTitleMap,
    therapistMap,
    activeCategoryMap,
    ownedPackageInfoMap,
    frequencyByPurchase,
    ownedHomeVisitPackageInfoMap,
    programmeDisplayByPurchase,
    purchaseCodeById,
    programmeTagByPurchase,
    pendingSuggestions,
    unbookedSessionCount: unscheduled.reduce((n, u) => n + u.pending, 0),
    completedCountByPurchase,
    scheduledCountByPurchase,
    completedCountByHomeVisitPurchase,
    scheduledCountByHomeVisitPurchase,
    hubHomeVisitConditions,
    hasOwnedPackages,
    hasOwnedHomeVisitPackages,
    navItems,
    intakeAnswered,
    intakeTotal,
    intakeGate,
    intakeSpecialty,
    nextSession,
    joinSession,
    homeSameAgain,
    homeSeenBefore,
    homeProgramme,
    bookingHistory,
    patientFeed,
    sessionsDone,
    homePain,
    sessionPrep: sessionPrepEarly ? await sessionPrepEarly : ({ status: "none" } as const),
    recap,
    nowMs: nowMsForPackages,
    unassignedRescueHours: await unassignedRescueHoursRead,
  };
}

export type PatientDashboardData = Awaited<ReturnType<typeof loadPatientDashboard>>;
