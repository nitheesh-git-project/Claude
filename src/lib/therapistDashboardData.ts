import { sameClinicDay, todaysSessions } from "@/lib/therapistToday";
import { payoutNoticeIsFresh } from "@/lib/payoutNotice";
import { startEarly } from "@/lib/startEarly";
import "server-only";
import { formatClinicDateTime, formatClinicTime } from "@/lib/formatDateTime";
import { loadProgrammeTags } from "@/lib/programmeTagsServer";
import type { ProgrammeTag } from "@/lib/programmeId";
import { readAllRowsAsData, readAllRowsByIds } from "@/lib/supabase/readAllRows";
import { frozenShareFacts, readFrozenTherapistRates } from "@/lib/frozenTherapistRatesServer";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadHomeExerciseNotePrefills } from "@/lib/exercisePlanServer";
import { parseAdminSettings, SITE_SETTINGS_SELECT } from "@/lib/adminSettings";
import { mergeSessionCodes } from "@/lib/sessionCode";
import { mergeMeetLinks } from "@/lib/meetLink";
import { buildTherapistNavItems } from "@/lib/dashboardNavItems";
import { buildTherapistFeed } from "@/lib/dashboardFeed";
import { describePayout, computeTherapistEarningRows, computeTherapistPendingOwed } from "@/lib/therapistEarnings";
import { buildTherapistPayoutReceipts } from "@/lib/receipts";
import { computeRatingAggregate } from "@/lib/ratingAggregate";
import { computePerVisitFeePaise } from "@/lib/homeVisitPricing";
import { sessionsAwaitingNote, type SessionNoteRow } from "@/lib/sessionNotes";
import { SESSION_SUMMARY_SELECT, type SessionSummaryRow } from "@/lib/sessionSummary";
import type { StatCell } from "@/components/dashboard/StatStrip";
import { loadCarePlanReviews, loadRecommendableRates } from "@/lib/carePlanServer";
import { readCarePlanRequiresApproval } from "@/lib/carePlanAuthoring";
import { maskPhone } from "@/lib/contactMasking";
import { parseOfferSnapshot } from "@/lib/carePlans";
import { formatRupees } from "@/lib/formatMoney";

// Everything the therapist dashboard's screens read, loaded once per
// request -- the same split as the patient's loader, and for the same
// reason: each section is now its own route rather than an anchor on one
// long scroll, and seven routes must not grow seven copies of these
// queries.
//
// Server-only: it holds admin-client reads (patient names, package info).

function nowTimestamp() {
  return Date.now();
}

/** Stands in for a query this screen doesn't need -- see the patient
 *  loader's copy for why the destructuring stays positional. */
function emptyRows<T>(): Promise<{ data: T[]; error: null }> {
  return Promise.resolve({ data: [] as T[], error: null });
}

/** Which screen is asking -- see PatientScreen for the reasoning. */
export type TherapistScreen =
  | "overview"
  | "availability"
  | "sessions"
  | "home-visits"
  | "earnings"
  | "receipts";

export async function loadTherapistDashboard(screen: TherapistScreen = "overview") {
  const needAvailability = screen === "availability";
  // Earnings maths also backs the Overview's "owed to you" figure.
  const needEarnings = screen === "earnings" || screen === "receipts" || screen === "overview";
  const needNotes =
    screen === "overview" || screen === "sessions" || screen === "home-visits";
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    // Same posture as the patient loader: every caller sits behind the
    // dashboard proxy, so this only fires if a session evaporates
    // mid-request. Throwing keeps the return type non-nullable.
    throw new Error("No signed-in therapist");
  }

  // Reads that need nothing but who is signed in, started now and awaited
  // where the code below uses them -- see startEarly.ts. Each keeps its own
  // error handling at its await.
  const admin = createAdminClient();
  const summariesEarly = needNotes
    ? startEarly(
      readAllRowsAsData(() =>
          supabase
            .from("session_summaries")
            .select(SESSION_SUMMARY_SELECT)
            .eq("therapist_id", user.id)
            .order("created_at", { ascending: false })
            .order("id", { ascending: true })
        ))
    : null;
  const maskContactsEarly = startEarly(readContactMaskingEnabled(admin));
  const frozenRatesEarly = startEarly(readFrozenTherapistRates(supabase, user.id));
  const answeredPlansEarly =
    screen === "overview"
      ? startEarly(
          admin
            .from("care_plans")
            .select("id, patient_id, status, accepted_at, declined_at, current_version_id")
            .eq("therapist_id", user.id)
            .in("status", ["accepted", "declined"])
            .order("updated_at", { ascending: false })
            .limit(10)
        )
      : null;
  const openPlanRowsEarly = startEarly(admin.from("care_plans").select("patient_id, status").eq("therapist_id", user.id));
  const carePlanRequiresApprovalEarly = startEarly(readCarePlanRequiresApproval(admin));
  const decidedPlansEarly =
    screen === "overview"
      ? startEarly(
          admin
            .from("care_plans")
            .select("id, patient_id, status, reviewed_at, current_version_id")
            .eq("therapist_id", user.id)
            .not("reviewed_at", "is", null)
            .order("reviewed_at", { ascending: false })
            .limit(10)
        )
      : null;
  const recommendableRatesEarly = startEarly(loadRecommendableRates(admin));

  // All of these are independent of each other -- run in parallel instead
  // of one at a time, since router.refresh() re-runs this whole page on
  // every button click (Complete Session, Mark No-Show, availability edits,
  // payout requests). See admin/dashboard/page.tsx's identical Promise.all
  // for the reasoning. upcomingOverrides and patients further below stay
  // sequential -- they genuinely need profile.timezone and appointments'
  // patient_id list to resolve first.
  const [
    { data: profile },
    { data: settingsRow },
    { data: therapistCodeRow },
    { data: homeVisitShareRow, error: homeVisitShareError },
    { data: onLeaveProfile },
    { data: leaveDetailRow },
    { data: scheduleStateRow, error: scheduleStateError },
    { data: availabilitySlots, error: availabilitySlotsError },
    { data: rawAppointments, error: appointmentsError },
    { data: visitDetailRows, error: visitDetailError },
    { data: sessionCodeLinks },
    { data: meetLinkRows },
    { data: paymentTermsRows },
    { data: payoutBatches, error: payoutBatchesError },
    { data: treatmentCategories },
    { data: payoutRequests, error: payoutRequestsError },
    { data: sessionNoteRows },
  ] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name, credentials, avatar_url, revenue_share_percent, rating_visible, timezone")
      .eq("id", user.id)
      .single(),

    // These site_settings columns are new/migration-dependent -- isolated
    // so a missing migration only disables Feature Control's effects, not
    // the whole page.
    supabase
      .from("site_settings")
      .select(SITE_SETTINGS_SELECT)
      .maybeSingle(),

    // therapist_code is new/migration-dependent -- kept isolated for the
    // same reason as onLeaveProfile below (see its own comment).
    supabase.from("profiles").select("therapist_code").eq("id", user.id).maybeSingle(),

    // home_visit_revenue_share_percent is new/migration-dependent -- kept
    // isolated for the same reason as therapistCodeRow above. Feeds the
    // Earnings tab's home-visit-aware payout math; a missing migration just
    // means home visits fall back to the regular revenue_share_percent.
    supabase
      .from("profiles")
      .select("home_visit_revenue_share_percent")
      .eq("id", user.id)
      .maybeSingle(),

    // Kept as its own query rather than folded into the profile select
    // above -- on_leave is new and migration-dependent, and that select
    // feeds the whole page header (name, credentials, rating). An unknown-
    // column error there would blank the entire dashboard; isolated, only
    // the On Leave toggle degrades (defaults to "available") until the
    // migration runs.
    supabase.from("profiles").select("on_leave").eq("id", user.id).single(),

    // Leave dates and reason, and the schedule's version -- all three are
    // newer than the columns beside them, so they get their own calls for
    // the same reason on_leave does. A database missing them costs the
    // dates on the leave card and the concurrency check on Save, not the
    // page.
    supabase
      .from("profiles")
      .select("on_leave_from, on_leave_to, on_leave_reason")
      .eq("id", user.id)
      .maybeSingle(),

    supabase
      .from("therapist_schedule_state")
      .select("version")
      .eq("therapist_id", user.id)
      .maybeSingle(),

    needAvailability
      ? supabase.from("therapist_availability_template").select("day_of_week, hour").eq("therapist_id", user.id)
      : emptyRows<{ day_of_week: number; hour: number }>(),

    // Every appointment read is paged (readAllRowsAsData), and the lists
    // keyed off them below are chunked by id. PostgREST stops a plain select
    // at 1,000 rows, so a busy therapist's history -- and the earnings and
    // payout totals summed over it -- silently stopped at the first page.
    readAllRowsAsData(() =>
      supabase
        .from("appointments")
        .select(
          "id, slot_time, timezone, concern, status, duration_minutes, notes, patient_id, therapist_rating, therapist_feedback, no_show, patient_rating, patient_rating_excluded, therapist_payout_batch_id, therapist_payout_amount_paise, payment_status, amount_paid_paise, therapist_payout_paid_at, category_id, package_purchase_id, created_at"
        )
        .eq("therapist_id", user.id)
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
    ),

    // The home-visit columns, kept as their own query rather than added to
    // the select above: they are new and migration-dependent, and that
    // select feeds every session list, the calendar and the earnings math.
    // An unknown-column error there would blank the whole dashboard;
    // isolated, a missing migration only means no Home Visits section.
    readAllRowsAsData(() =>
      supabase
        .from("appointments")
        .select(
          "id, visit_mode, visit_label, visit_address_line1, visit_address_line2, visit_landmark, visit_city, visit_state, visit_pincode, visit_latitude, visit_longitude, visit_contact_phone, visit_access_notes, travel_fee_paise, home_visit_purchase_id, cash_collected_at, cash_collected_amount_paise"
        )
        .eq("therapist_id", user.id)
        .order("id")
    ),

    // session_code is also new/migration-dependent -- same isolation
    // reasoning as therapistCodeRow above.
    readAllRowsAsData(() =>
      supabase.from("appointments").select("id, session_code").eq("therapist_id", user.id).order("id")
    ),

    // meet_link is also new/migration-dependent -- same isolation reasoning
    // as sessionCodeLinks above.
    readAllRowsAsData(() =>
      supabase.from("appointments").select("id, meet_link").eq("therapist_id", user.id).order("id")
    ),

    // payment_terms, same isolation reasoning again. It decides only whether
    // a session card tells this therapist to collect cash -- and a patient on
    // terms is the clinic's to settle with, never theirs to chase. Absent, it
    // reads as `prepaid`, which is what every session was before the column.
    // amount_due_paise rides with it (same migration block): it is a
    // delivered pay-later session's frozen price, and without it the
    // earnings below priced that session at nothing the payout maths knows.
    readAllRowsAsData(() =>
      supabase
        .from("appointments")
        .select("id, payment_terms, amount_due_paise")
        .eq("therapist_id", user.id)
        .order("id")
    ),

    // Kept as its own query rather than folded into the profile select for
    // the same reason as onLeaveProfile -- therapist_payout_batches is new
    // and migration-dependent, and an unknown-table error here should only
    // degrade the Payout Receipts section (empty until the migration runs),
    // not blank the whole dashboard.
    needEarnings
      ? readAllRowsAsData(() =>
          supabase
            .from("therapist_payout_batches")
            .select("id, therapist_id, amount_paise, method, note, created_at")
            .eq("therapist_id", user.id)
            .order("created_at", { ascending: false })
            .order("id", { ascending: true })
        )
      : emptyRows<{
          id: string;
          therapist_id: string;
          amount_paise: number;
          method: string | null;
          note: string | null;
          created_at: string;
        }>(),

    supabase.from("treatment_categories").select("id, title"),

    // therapist_payout_requests is new/migration-dependent -- kept isolated
    // (it's its own brand-new table, so this is inherently its own query
    // already) so an unknown-table error here only empties the Earnings
    // tab's pending-request state, not the whole dashboard.
    needEarnings
      ? supabase
          .from("therapist_payout_requests")
          .select("id, requested_amount_paise, status, requested_at, completed_at, acknowledged_at")
          .eq("therapist_id", user.id)
          .order("requested_at", { ascending: false })
      : emptyRows<{
          id: string;
          requested_amount_paise: number;
          status: string;
          requested_at: string;
          completed_at: string | null;
          acknowledged_at: string | null;
        }>(),

    // This therapist's own session notes. Its own query (rather than a
    // join on appointments) because session_notes is a brand-new table:
    // an unknown-table error before the migration runs should only empty
    // the note buttons, not blank the dashboard. RLS scopes it to notes
    // this clinician may read -- see session_notes_select_clinician.
    needNotes
      ? readAllRowsAsData(() =>
          supabase
            .from("session_notes")
            .select("id, appointment_id, patient_id, therapist_id, data, free_text, created_at, updated_at")
            .order("created_at", { ascending: false })
            .order("id", { ascending: true })
        )
      : emptyRows<SessionNoteRow>(),
  ]);

  const adminSettings = parseAdminSettings(settingsRow);
  const categoryTitleById = new Map((treatmentCategories ?? []).map((c) => [c.id, c.title]));

  const visitDetailById = new Map((visitDetailRows ?? []).map((r) => [r.id, r]));
  const paymentTermsById = new Map(
    (paymentTermsRows ?? []).map((r) => [r.id, r.payment_terms as string | null])
  );
  const amountDueById = new Map(
    (paymentTermsRows ?? []).map((r) => [r.id, (r.amount_due_paise as number | null) ?? null])
  );

  const sessionNotes = (sessionNoteRows ?? []) as SessionNoteRow[];
  const noteByAppointmentId = new Map(sessionNotes.map((n) => [n.appointment_id, n]));

  // The patient's summaries this therapist wrote, for the note dialog's
  // "Shared with the patient" half. Its own tolerant read: a database
  // without the table loses the summary field, never the dashboard. A
  // failure is remembered rather than read as "none written", because the
  // dialog would otherwise offer a blank box over a summary that exists.
  const summaryByAppointmentId = new Map<string, SessionSummaryRow>();
  let summariesLoadFailed = false;
  if (needNotes) {
    try {
      const { data: summaryRows, error: summaryError } = await (summariesEarly as NonNullable<typeof summariesEarly>);
      if (summaryError) throw summaryError;
      for (const r of (summaryRows ?? []) as SessionSummaryRow[]) summaryByAppointmentId.set(r.appointment_id, r);
    } catch (error) {
      console.error("Therapist dashboard: could not read session summaries", error);
      summariesLoadFailed = true;
    }
  }

  const appointments = mergeMeetLinks(
    mergeSessionCodes(rawAppointments ?? [], sessionCodeLinks),
    meetLinkRows
  ).map((a) => ({
    ...a,
    visit: visitDetailById.get(a.id) ?? null,
    payment_terms: paymentTermsById.get(a.id) ?? null,
    amount_due_paise: amountDueById.get(a.id) ?? null,
  }));

  // One query, split in memory -- a therapist's list is small, and a second
  // round trip to the same table filtered the other way would cost more
  // than the filter does.
  const onlineAppointments = appointments.filter((a) => a.visit?.visit_mode !== "home_visit");
  const homeVisits = appointments.filter((a) => a.visit?.visit_mode === "home_visit");
  const sessionCodeByAppointmentId = Object.fromEntries(
    appointments.map((a) => [a.id, a.session_code])
  );

  // What patients rated THIS therapist -- the therapist's own standing,
  // shown to them regardless of whether it's currently visible to the
  // public (rating_visible/site_settings only gate the public /team page
  // and homepage, not what a therapist can see about themselves).
  const ownRating = computeRatingAggregate(
    (appointments ?? []).map((a) => ({
      rating: a.patient_rating,
      excluded: a.patient_rating_excluded,
    }))
  );

  // Computed in the therapist's OWN timezone, not the server's UTC clock --
  // override dates are plain calendar dates meant to match the therapist's
  // own local "today" (see schema.sql's comment on this table). A UTC-based
  // cutoff would show a just-past override as "upcoming" for hours after
  // local midnight in timezones ahead of UTC, or hide a genuinely-still-
  // upcoming one in timezones behind UTC.
  const todayKey = new Date().toLocaleDateString("en-CA", {
    timeZone: profile?.timezone || "UTC",
  });

  // A therapist can read their own appointment rows via RLS, but not the
  // linked patients' profiles (that policy only allows a user to read
  // their own row) - so their patients' names/contact info have to be
  // looked up here via the admin client, scoped to just the columns
  // needed to actually run the session.
  const patientIds = [
    ...new Set((appointments ?? []).map((a) => a.patient_id).filter(Boolean)),
  ];
  // Which home-visit purchases this therapist's own visits reference --
  // needed only to compute the exact "Collect ₹X" figure on a cash-on-visit
  // card (per-visit fee derived from the purchase's total, same math
  // bookHomeVisitSession used when the visit was created).
  const homeVisitPurchaseIds = [
    ...new Set(
      (visitDetailRows ?? [])
        .map((v) => v.home_visit_purchase_id)
        .filter((id): id is string => !!id)
    ),
  ];
  // The patient's active Home exercises as a line for a NEW session note's
  // free-text field (the dialog prefills only an empty field).
  // Everything that needs the patient list, started together.
  const homeExercisePrefillEarly = needNotes ? startEarly(loadHomeExerciseNotePrefills(admin, patientIds)) : null;
  const programmeTagsEarly = startEarly(
    loadProgrammeTags(admin, {
      packages: (appointments ?? []).map((a) => a.package_purchase_id).filter((id): id is string => !!id),
      homeVisits: homeVisitPurchaseIds,
    })
  );
  const needOnboarding = screen === "overview" || screen === "sessions";
  const conditionProfilesEarly =
    needOnboarding && patientIds.length > 0
      ? startEarly(
          readAllRowsByIds(patientIds, (chunk) =>
            supabase
              .from("patient_condition_profiles")
              .select("patient_id, data")
              .in("patient_id", chunk)
              .order("patient_id")
          ).then((r) => ({ data: r.error ? null : r.rows }))
        )
      : null;
  const homeExercisePrefillByPatientId = homeExercisePrefillEarly ? await homeExercisePrefillEarly : new Map<string, string>();
  const [
    { data: upcomingOverrides, error: upcomingOverridesError },
    { data: patients },
    { data: homeVisitPurchasesForFees, error: homeVisitFeesError },
  ] = await Promise.all([
    needAvailability
      ? supabase
          .from("therapist_availability_override")
          .select("date, hour, available, note")
          .eq("therapist_id", user.id)
          .gte("date", todayKey)
      : emptyRows<{ date: string; hour: number; available: boolean; note: string | null }>(),
    // Deliberately no `email`, and the phone is masked before it leaves
    // this function (see below). A therapist's dashboard used to hand over
    // every one of their patients' full contact details on every render --
    // a caseload copyable in an afternoon, with nothing anywhere recording
    // that it had been. The real number now comes one session at a time
    // through /api/therapist/reveal-contact, which logs the ask.
    patientIds.length > 0
      ? readAllRowsByIds(patientIds, (chunk) =>
          admin.from("profiles").select("id, full_name, phone, patient_code").in("id", chunk).order("id")
        ).then((r) => ({ data: r.error ? null : r.rows }))
      : Promise.resolve({
          data: [] as { id: string; full_name: string; phone: string | null; patient_code: string | null }[],
        }),
    homeVisitPurchaseIds.length > 0
      ? readAllRowsByIds(homeVisitPurchaseIds, (chunk) =>
          admin
            .from("home_visit_package_purchases")
            .select("id, amount_paid_paise, visit_count")
            .in("id", chunk)
            .order("id")
        ).then((r) => ({ data: r.error ? null : r.rows, error: r.error ?? null }))
      : Promise.resolve({
          data: [] as { id: string; amount_paid_paise: number | null; visit_count: number }[],
          error: null,
        }),
  ]);
  // Masking is applied here, at the one place the rows are loaded, rather
  // than in each card -- the same reasoning ledgerBalances.ts documents for
  // substituting a balance. A surface that renders `phone` gets the masked
  // string whether or not its author remembered the rule, and the plaintext
  // number is never in the page at all, so "masked" is not something a
  // reader can defeat with dev tools.
  // Which programme each session was drawn from, as its ID with progress
  // (PED_PKG001-2/6) -- the reference the clinic and the patient both use.
  // Tolerant: a failure costs the chip, never the card.
  const programmeTagByPurchase = await programmeTagsEarly;
  const programmeTagByAppointment = new Map<string, ProgrammeTag>();
  for (const a of appointments ?? []) {
    const tag = a.package_purchase_id ? programmeTagByPurchase.get(a.package_purchase_id) : undefined;
    if (tag) programmeTagByAppointment.set(a.id, tag);
  }
  for (const v of visitDetailRows ?? []) {
    const tag = v.home_visit_purchase_id ? programmeTagByPurchase.get(v.home_visit_purchase_id) : undefined;
    if (tag) programmeTagByAppointment.set(v.id, tag);
  }

  // Sessions booked for someone other than the account holder (QA-Session-
  // Scenarios M7): the card says who the patient actually is. Its own read,
  // like the other newer columns above, so a database without them costs the
  // banner and not the dashboard -- the booking's notes line still names them.
  const recipientByAppointmentId = new Map<
    string,
    { name: string; relationship: string; age: number | null; someoneWithThem: boolean | null }
  >();
  try {
    const recipientAppts = await readAllRowsAsData(() =>
      supabase
        .from("appointments")
        .select("id, care_recipient_id, someone_with_recipient")
        .eq("therapist_id", user.id)
        .not("care_recipient_id", "is", null)
        .order("id")
    );
    const recipientIds = [...new Set((recipientAppts.data ?? []).map((r) => r.care_recipient_id as string))];
    if (recipientIds.length > 0) {
      const { data: recipientRows } = await supabase
        .from("care_recipients")
        .select("id, full_name, relationship, age_years")
        .in("id", recipientIds);
      const byId = new Map((recipientRows ?? []).map((r) => [r.id as string, r]));
      for (const row of recipientAppts.data ?? []) {
        const r = byId.get(row.care_recipient_id as string);
        if (!r) continue;
        recipientByAppointmentId.set(row.id as string, {
          name: r.full_name as string,
          relationship: r.relationship as string,
          age: (r.age_years as number | null) ?? null,
          someoneWithThem: (row.someone_with_recipient as boolean | null) ?? null,
        });
      }
    }
  } catch {
    // Leave the map empty; see above.
  }

  const maskContacts = await maskContactsEarly;
  const patientMap = new Map(
    (patients ?? []).map((p) => [
      p.id,
      {
        ...p,
        phone: maskContacts ? maskPhone(p.phone).masked : p.phone,
        phoneMasked: maskContacts && maskPhone(p.phone).present,
      },
    ])
  );
  const patientNameById = new Map(
    (patients ?? []).map((p) => [p.id, p.full_name ?? "Unknown patient"])
  );
  // Which of this therapist's patients nobody has onboarded yet. Overview
  // only -- it feeds one feed item, and every other screen would pay for
  // a query it never renders.
  //
  // Its own call, and keyed off whether there is a record on file rather
  // than off the specialty column: `specialty` defaults to ortho, and an
  // autosaved draft creates the row before anyone has decided anything.
  // Isolated for the usual migration-tolerance reason.
  const { data: conditionProfileRows } = conditionProfilesEarly
    ? await conditionProfilesEarly
    : { data: [] as { patient_id: string; data: Record<string, string> | null }[] };
  // Who still needs onboarding, for the Home banner, the feed item and the
  // session card's flag. Empty when the read failed: "we couldn't check" is
  // not "every patient needs onboarding", which is what an empty
  // onboarded-set would otherwise have said. A patient whose only sessions
  // with this therapist were cancelled is not waiting on them.
  const onboardingReadOk = conditionProfileRows !== null;
  const onboardedPatientIds = new Set(
    (conditionProfileRows ?? [])
      .filter((r) =>
        Object.values((r.data ?? {}) as Record<string, string>).some(
          (v) => typeof v === "string" && v.trim()
        )
      )
      .map((r) => r.patient_id)
  );
  const onboardingNeededIds = new Set(
    needOnboarding && onboardingReadOk
      ? patientIds.filter(
          (id) =>
            !onboardedPatientIds.has(id) &&
            (appointments ?? []).some((a) => a.patient_id === id && a.status !== "cancelled")
        )
      : []
  );

  const homeVisitPerVisitFeeByPurchaseId = new Map(
    (homeVisitPurchasesForFees ?? []).map((p) => [
      p.id,
      computePerVisitFeePaise(p.amount_paid_paise, p.visit_count),
    ])
  );

  const payoutReceipts = buildTherapistPayoutReceipts(
    payoutBatches ?? [],
    appointments ?? [],
    patientNameById
  );

  // Both figures through therapistPayouts.ts, with the same inputs Money ->
  // Payouts and the therapist's admin profile hand it -- see
  // therapistEarnings.ts for the disagreement this closed (QA F-21).
  // The rate each delivered session was frozen at -- what it pays, on this
  // screen exactly as on the Pay button. Best-effort here: a failed read
  // falls back to the live rate per row rather than blanking the dashboard.
  const frozenRates = await frozenRatesEarly;
  const earningInputs = (appointments ?? []).map((a) => ({
    ...a,
    ...frozenShareFacts(frozenRates, a.id),
    visit_mode: a.visit?.visit_mode ?? null,
    travel_fee_paise: a.visit?.travel_fee_paise ?? null,
  }));
  const homeVisitSharePercent = homeVisitShareRow?.home_visit_revenue_share_percent ?? null;
  // Each paid session says how it was paid, from the payout that settled it.
  const payoutById = new Map((payoutBatches ?? []).map((b) => [b.id, b]));
  const earningRows = computeTherapistEarningRows(
    earningInputs,
    profile?.revenue_share_percent ?? null,
    categoryTitleById,
    patientNameById,
    homeVisitSharePercent
  ).map((row) => {
    const batch = row.payoutBatchId ? payoutById.get(row.payoutBatchId) : undefined;
    return batch ? { ...row, paidVia: describePayout(batch.method, batch.note) } : row;
  });
  const pendingOwedPaise = computeTherapistPendingOwed(
    user.id,
    profile?.revenue_share_percent ?? null,
    earningInputs,
    nowTimestamp(),
    homeVisitSharePercent
  );
  // A request only means something while there is something to pay. With
  // nothing owed (the sessions were settled another way, or an earlier
  // request already covered them) an open row is history, and showing it left
  // "Request pending" / "under review" up on an Earnings page whose balance
  // read zero.
  const openRequest =
    pendingOwedPaise > 0
      ? (payoutRequests ?? []).find((r) => r.status === "pending" || r.status === "reviewing")
      : undefined;
  const requestStatus: "none" | "pending" | "reviewing" =
    openRequest?.status === "reviewing" ? "reviewing" : openRequest ? "pending" : "none";
  // The most recent request whose completion the therapist hasn't seen yet
  // -- acknowledging it (see NotificationBanner) clears it so it doesn't
  // show forever.
  // Not after PAYOUT_NOTICE_DAYS either: a "you've been paid" note from
  // weeks ago is not news, it is clutter the therapist has to dismiss.
  const latestCompletedRequest = (payoutRequests ?? []).find(
    (r) => r.status === "completed" && !r.acknowledged_at && payoutNoticeIsFresh(r.completed_at, nowTimestamp())
  );

  // ---- Overview -----------------------------------------------------
  // The same three questions the other dashboards answer, in therapist
  // terms: how is my week, what needs me, what do I do next.
  const nowMsForOverview = nowTimestamp();
  const upcomingSessions = (appointments ?? [])
    .filter(
      (a) =>
        (a.status === "confirmed" || a.status === "requested") &&
        a.slot_time &&
        new Date(a.slot_time).getTime() > nowMsForOverview
    )
    .sort((a, b) => new Date(a.slot_time!).getTime() - new Date(b.slot_time!).getTime());
  const nextSession = upcomingSessions[0] ?? null;
  // The clinic's today, not the server's: compared through the clinic-zone
  // formatter, so on a UTC host a 9 AM IST session is not "yesterday" until
  // 5:30 AM (it used to be, and the count disagreed with the Today list).
  const todayRows = todaysSessions(appointments ?? [], nowMsForOverview);
  const todayCount = todayRows.length;
  // A session whose slot has passed but which nobody has marked complete
  // is the therapist's own to-do -- the payout can't count it until then.
  const awaitingCompletion = (appointments ?? []).filter(
    (a) => a.status === "confirmed" && a.slot_time && new Date(a.slot_time).getTime() < nowMsForOverview
  ).length;
  // Delivered sessions with nothing written about them yet. Nudge, never
  // block: completion stays a one-tap action, and this is what keeps the
  // note from being forgotten instead.
  const notesOwed = sessionsAwaitingNote(
    (appointments ?? []).map((a) => ({
      id: a.id,
      slot_time: a.slot_time,
      status: a.no_show ? "cancelled" : a.status,
      patient_id: a.patient_id,
    })),
    noteByAppointmentId,
    nowMsForOverview
  );

  // Recommendations this therapist wrote that the patient has now answered.
  // Overview only, and in its own call: it is one feed item, and every
  // other screen would pay for a query it never renders.
  const { data: answeredPlans } = answeredPlansEarly
    ? await answeredPlansEarly
    : {
          data: [] as {
            id: string;
            patient_id: string;
            status: string;
            accepted_at: string | null;
            declined_at: string | null;
            current_version_id: string | null;
          }[],
        };

  // Patients this therapist has seen and not yet recommended anything to.
  // Every programme a patient can buy comes from a recommendation written
  // after a completed session, so this one step is the whole distance
  // between a delivered consultation and a course of treatment -- and it
  // was carried only by an aggregate figure, which reads as a score rather
  // than as a list of people waiting to hear. One item per patient, most
  // recently seen first, capped like the note nudge beside it.
  const { data: openPlanRows } = await openPlanRowsEarly;

  // A patient with a live, queued or already-purchased recommendation is not
  // waiting to hear; a declined, withdrawn or rejected one means the thread
  // is open again, which is exactly when a fresh recommendation is wanted.
  //
  // `pending_review` belongs on the first list, not the second: the
  // therapist has already written one and it is the clinic that owes an
  // answer. Nudging them to write another would be asking for the 409 the
  // one-open-plan index exists to produce.
  const patientsWithLivePlan = new Set(
    (openPlanRows ?? [])
      .filter(
        (p) =>
          p.status === "active" ||
          p.status === "accepted" ||
          p.status === "pending_review"
      )
      .map((p) => p.patient_id)
  );

  // Patients whose recommendation is sitting in the clinic's queue.
  //
  // Loaded on every screen, not just Overview, because it is what stops the
  // session note dialog offering "Add a recommendation" to a therapist who
  // has already written one. Submitting again is not refused -- it lands as
  // a new version on the same thread, which is legitimate when they have
  // genuinely changed their mind -- but doing it without being told is how
  // a clinician ends up submitting the same plan twice and wondering which
  // one the clinic saw.
  // Its own call, for the reason above: the copy in the recommendation panel
  // has to match what actually happens on submit, and a database missing the
  // column must lose neither.
  const carePlanRequiresApproval = await carePlanRequiresApprovalEarly;

  const patientsAwaitingClinic = new Set(
    (openPlanRows ?? [])
      .filter((p) => p.status === "pending_review")
      .map((p) => p.patient_id)
  );

  const awaitingRecommendation =
    screen === "overview"
      ? Array.from(
          new Map(
            (appointments ?? [])
              .filter(
                (a) =>
                  a.status === "completed" &&
                  !a.no_show &&
                  !patientsWithLivePlan.has(a.patient_id)
              )
              .sort((a, b) => (b.slot_time ?? "").localeCompare(a.slot_time ?? ""))
              .map((a) => [
                a.patient_id,
                {
                  appointmentId: a.id,
                  patientId: a.patient_id,
                  patientName: patientNameById.get(a.patient_id) ?? "A patient",
                  completedAt: a.slot_time ?? new Date(nowMsForOverview).toISOString(),
                },
              ])
          ).values()
        ).slice(0, 4)
      : [];

  // What the clinic decided about this therapist's own submissions. Its own
  // call, Overview only, and failure-tolerant: the review tables are new, so
  // a database one apply behind must lose the notice rather than the
  // dashboard it appears on.
  const { data: decidedPlans } = decidedPlansEarly
    ? await decidedPlansEarly
    : {
          data: [] as {
            id: string;
            patient_id: string;
            status: string;
            reviewed_at: string | null;
            current_version_id: string | null;
          }[],
        };

  const decidedPlanIds = (decidedPlans ?? []).map((p) => p.id);
  // The reviews and the plans' versions need only the two lists above, so
  // they are read together.
  const reviewsByPlanEarly = startEarly(loadCarePlanReviews(admin, decidedPlanIds));

  const answeredVersionIds = (answeredPlans ?? [])
    .map((p) => p.current_version_id)
    .filter((id): id is string => !!id);
  const decidedVersionIds = (decidedPlans ?? [])
    .map((p) => p.current_version_id)
    .filter((id): id is string => !!id);
  const planVersionIds = [...new Set([...answeredVersionIds, ...decidedVersionIds])];
  const { data: answeredVersions } = planVersionIds.length
    ? await admin
        .from("care_plan_versions")
        .select("id, offer_snapshot")
        .in("id", planVersionIds)
    : { data: [] as { id: string; offer_snapshot: unknown }[] };
  const reviewsByPlan = await reviewsByPlanEarly;
  const answeredTitleByVersion = new Map(
    (answeredVersions ?? []).map((v) => [
      v.id,
      parseOfferSnapshot(v.offer_snapshot)?.title ?? "Treatment programme",
    ])
  );

  const therapistFeed = buildTherapistFeed({
    awaitingRecommendation,
    carePlanDecisions: (decidedPlans ?? []).flatMap((p) => {
      const latest = reviewsByPlan.get(p.id)?.[0];
      if (!latest || !p.reviewed_at) return [];
      return [
        {
          id: p.id,
          patientId: p.patient_id,
          patientName: patientNameById.get(p.patient_id) ?? "A patient",
          title: p.current_version_id
            ? answeredTitleByVersion.get(p.current_version_id) ?? "Treatment programme"
            : "Treatment programme",
          decision: latest.decision,
          reason: latest.reason,
          decidedAt: p.reviewed_at,
        },
      ];
    }),
    carePlanAnswers: (answeredPlans ?? [])
      .filter((p) => p.accepted_at || p.declined_at)
      .map((p) => ({
        id: p.id,
        patientId: p.patient_id,
        patientName: patientNameById.get(p.patient_id) ?? "A patient",
        title: p.current_version_id
          ? answeredTitleByVersion.get(p.current_version_id) ?? "Treatment programme"
          : "Treatment programme",
        status: p.status === "accepted" ? ("accepted" as const) : ("declined" as const),
        answeredAt: (p.accepted_at ?? p.declined_at) as string,
      })),
    appointments: (appointments ?? []).map((a) => ({
      id: a.id,
      slot_time: a.slot_time,
      status: a.status,
      visit_mode: a.visit?.visit_mode ?? null,
      // When it was booked, not when it is for (see the patient feed).
      created_at: (a as { created_at?: string | null }).created_at ?? a.slot_time,
      patient_name: patientNameById.get(a.patient_id) ?? null,
    })),
    payouts: (payoutBatches ?? []).map((b) => ({
      id: b.id,
      status: "paid",
      amount_paise: b.amount_paise ?? 0,
      created_at: b.created_at,
      paid_at: b.created_at,
    })),
    accessGrants: [],
    onboardingPatients:
      screen === "overview"
        ? [...onboardingNeededIds]
            .map((id) => ({
              id,
              name: patientNameById.get(id) ?? "a patient",
              // Their earliest appointment with this therapist is when
              // the task began, so it sorts alongside everything else in
              // the feed rather than always pinning to now.
              assignedAt:
                (appointments ?? [])
                  .filter((a) => a.patient_id === id && a.slot_time)
                  .map((a) => a.slot_time as string)
                  .sort()[0] ?? new Date(nowMsForOverview).toISOString(),
            }))
        : [],
  }).concat(
    // One line for several notes rather than one per session -- on a phone
    // a stack of "Session note needed" rows was a long scroll of the same
    // sentence. A single note keeps its own line with the patient's name.
    notesOwed.length > 1
      ? [
          {
            id: "notes-owed",
            at:
              notesOwed
                .map((s) => s.slot_time ?? "")
                .sort()
                .at(-1) || new Date(nowMsForOverview).toISOString(),
            icon: "fa-file-pen",
            tone: "warn" as const,
            title: `${notesOwed.length} session notes to write`,
            detail: `${[...new Set(notesOwed.map((s) => patientNameById.get(s.patient_id) ?? "a patient"))].join(", ")} - write them while they're fresh.`,
            href: "/therapist/dashboard/sessions",
            needsYou: true,
          },
        ]
      : notesOwed.map((s) => ({
      id: `note-${s.id}`,
      at: s.slot_time ?? new Date(nowMsForOverview).toISOString(),
      icon: "fa-file-pen",
      tone: "warn" as const,
      title: `Session note needed - ${patientNameById.get(s.patient_id) ?? "a patient"}`,
      detail: "Write it while it's fresh; it's what you'll read before their next session.",
      href: "/therapist/dashboard/sessions",
      needsYou: true,
    }))
  );

  const overviewCells: StatCell[] = [
    {
      label: "Today",
      value: String(todayCount),
      unit: todayCount === 1 ? "session" : "sessions",
      // "Next at 12:30 pm" over a session that is tomorrow read as a time
      // today. The time alone only when it is today; otherwise the day too.
      note: nextSession?.slot_time
        ? sameClinicDay(nextSession.slot_time, nowMsForOverview)
          ? `Next at ${formatClinicTime(nextSession.slot_time)}`
          : `Nothing more today - next ${formatClinicDateTime(nextSession.slot_time)}`
        : "Nothing scheduled today",
      accent: "bg-teal-500",
      href: "/therapist/dashboard/sessions",
    },
    {
      label: "Upcoming",
      value: String(upcomingSessions.length),
      unit: upcomingSessions.length === 1 ? "session" : "sessions",
      note: "Confirmed and awaiting-assignment work",
      accent: "bg-blue-500",
      href: "/therapist/dashboard/sessions",
    },
    {
      label: "Notes to write",
      value: String(notesOwed.length),
      note:
        notesOwed.length === 0
          ? awaitingCompletion > 0
            ? `${awaitingCompletion} still to mark complete`
            : "Every delivered session is written up"
          : "Delivered sessions with nothing recorded yet",
      accent: notesOwed.length > 0 ? "bg-amber-500" : "bg-emerald-500",
      href: "/therapist/dashboard/sessions",
    },
    {
      label: "Owed to you",
      value: `₹${formatRupees(pendingOwedPaise)}`,
      note:
        requestStatus === "none"
          ? "Not yet requested"
          : requestStatus === "reviewing"
            ? "Payout request under review"
            : "Payout request sent",
      accent: "bg-emerald-500",
      href: "/therapist/dashboard/earnings",
    },
  ];

  const navItems = buildTherapistNavItems();

  // Shared between "Assigned Patient Sessions" and the Calendar tab's
  // tap-a-date detail list -- one true card style for a session, not two
  // copies that can drift apart.
  // Programmes a therapist may recommend, resolved once for the whole
  // dashboard rather than per session card. Its own call and failure
  // tolerant: `recommendable` is a new column, and losing it must cost the
  // recommend control rather than the dashboard.
  const recommendableRates = await recommendableRatesEarly;

  const availabilityLoadFailed =
    needAvailability && (!!scheduleStateError || !!availabilitySlotsError || !!upcomingOverridesError);

  return {
    programmeTagByAppointment,
    // Patients nobody has onboarded yet (see onboardingNeededIds above):
    // the session card's flag, and the Home banner with each one's next
    // session so the therapist can see which first session it belongs in.
    onboardingNeededIds,
    onboardingBanner:
      screen === "overview"
        ? [...onboardingNeededIds]
            .map((id) => ({
              id,
              name: patientNameById.get(id) ?? "A patient",
              nextSlot:
                (appointments ?? [])
                  .filter(
                    (a) =>
                      a.patient_id === id &&
                      a.slot_time &&
                      (a.status === "requested" || a.status === "confirmed") &&
                      new Date(a.slot_time).getTime() >= nowMsForOverview - 60 * 60_000
                  )
                  .map((a) => a.slot_time as string)
                  .sort()[0] ?? null,
              // A session that already took place: "no session booked yet" was
              // said of a patient whose completed session sat in the list.
              // Taken place: delivered, or its time has passed. A session still
              // ahead is "the first session" the banner is about.
              hadSession: (appointments ?? []).some(
                (a) =>
                  a.patient_id === id &&
                  a.status !== "cancelled" &&
                  (a.status === "completed" ||
                    (!!a.slot_time && new Date(a.slot_time).getTime() < nowMsForOverview))
              ),
            }))
            // Soonest first session at the top; nothing booked goes last.
            .sort((a, b) => (a.nextSlot ?? "~").localeCompare(b.nextSlot ?? "~"))
        : [],
    // The read every earnings figure and session list here is built from.
    // A failure shows the load banner rather than "₹0" and an empty list.
    //
    // Every other read a money figure or the roster editor depends on is
    // named here too. They used to be discarded: a failed home-visit read
    // priced home visits at the online rate, a failed payout-batch read
    // showed no payout history, a failed payout-request read said "Not yet
    // requested" -- each a plausible screen built from a read that never
    // happened. A read that failed is said, never shown as a figure.
    loadIssues: {
      missing: [
        ...(appointmentsError ? ["your sessions"] : []),
        ...(visitDetailError || homeVisitFeesError ? ["your home visits"] : []),
        ...(homeVisitShareError ? ["your home-visit revenue share"] : []),
        ...(payoutBatchesError ? ["your payout history"] : []),
        ...(payoutRequestsError ? ["your payout requests"] : []),
        ...(availabilityLoadFailed ? ["your schedule"] : []),
      ],
      truncated: [] as string[],
    },
    // Whether the money on this screen can be trusted. The Earnings screen
    // shows its figures only when this is true; see earnings/page.tsx.
    earningsLoadFailed:
      !!appointmentsError ||
      !!visitDetailError ||
      !!homeVisitFeesError ||
      !!homeVisitShareError ||
      !!payoutBatchesError ||
      !!payoutRequestsError,
    // The roster editor's three reads. If any failed, the availability
    // screen shows an error instead of an editor: an empty schedule drawn
    // from a failed read, saved, would replace the real one.
    availabilityLoadFailed,
    user,
    sessionCodeByAppointmentId,
    profile,
    therapistCodeRow,
    adminSettings,
    appointments,
    onlineAppointments,
    homeVisits,
    patientMap,
    recipientByAppointmentId,
    patientNameById,
    categoryTitleById,
    visitDetailById,
    availabilitySlots,
    upcomingOverrides,
    onLeaveProfile,
    // **null**, not 0, when the therapist has no schedule-state row yet.
    // `lock_therapist_schedule_state` creates that row at version 1, so
    // defaulting a missing row to 0 made the compare-and-swap see 0 <> 1 and
    // refuse the very first save as "changed by someone else" -- every
    // therapist, every time. Null is what the database already reads as "no
    // version to compare against".
    scheduleVersion:
      typeof scheduleStateRow?.version === "number" ? scheduleStateRow.version : null,
    leaveDates: {
      from: (leaveDetailRow?.on_leave_from as string | null) ?? null,
      to: (leaveDetailRow?.on_leave_to as string | null) ?? null,
      reason: (leaveDetailRow?.on_leave_reason as string | null) ?? null,
    },
    // The therapist's own local "today", already computed above for the
    // exceptions cutoff -- the availability screen needs the same one, and
    // deriving a second from a different clock is how the two would come to
    // disagree about which exceptions are upcoming.
    therapistTodayKey: todayKey,
    // Only what the schedule editor needs to warn that hours are being
    // removed from under a booked session. Derived from the appointments
    // this loader already has; it never writes to them.
    rosterAppointments: (appointments ?? []).map((a) => ({
      id: a.id as string,
      slotTime: (a.slot_time as string | null) ?? null,
      status: (a.status as string | null) ?? null,
      label: patientNameById.get(a.patient_id as string) ?? "A patient",
    })),
    earningRows,
    pendingOwedPaise,
    requestStatus,
    latestCompletedRequest,
    payoutReceipts,
    ownRating,
    navItems,
    sessionNotes,
    noteByAppointmentId,
    summaryByAppointmentId,
    summariesLoadFailed,
    homeExercisePrefillByPatientId,
    recommendableRates,
    patientsAwaitingClinic,
    carePlanRequiresApproval,
    notesOwed,
    therapistFeed,
    overviewCells,
    todayRows,
    // The Sessions tab's summary reads the same count Home's figure shows.
    notesOwedCount: notesOwed.length,
    nextSession,
    homeVisitPerVisitFeeByPurchaseId,
    nowMs: nowMsForOverview,
  };
}

export type TherapistDashboardData = Awaited<ReturnType<typeof loadTherapistDashboard>>;

/**
 * Whether contact masking is on, read on its own.
 *
 * Isolated from SITE_SETTINGS_SELECT for the migration-dependent-column
 * reason, and failing *closed* -- a database without the column masks. This
 * is the opposite direction to the scanner's mode, deliberately: an
 * unscanned day costs a record nobody reads, whereas an unmasked dashboard
 * hands out every patient's number, and the safe answer to "I do not know"
 * is different in each case.
 */
async function readContactMaskingEnabled(
  admin: ReturnType<typeof createAdminClient>
): Promise<boolean> {
  try {
    const { data } = await admin
      .from("site_settings")
      .select("contact_masking_enabled")
      .maybeSingle();
    return data?.contact_masking_enabled !== false;
  } catch {
    return true;
  }
}
