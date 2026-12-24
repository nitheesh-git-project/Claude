import Link from "next/link";
import { readForgivenPaise } from "@/lib/payLaterForgivenServer";
import { readSessionDiscounts } from "@/lib/sessionDiscountsServer";
import { CONDITION_SPECIALTIES } from "@/lib/conditionSpecialty";
import AdminTypeChanger from "@/components/admin/AdminTypeChanger";
import { loadConditionProfileCore, readEnabledSpecialties } from "@/lib/conditionProfileServer";
import DeletedUserTag from "@/components/admin/DeletedUserTag";
import { readAccountDeletions } from "@/lib/accountDeletionsServer";
import CopyText from "@/components/system/CopyText";
import ActivityTimeline from "@/components/admin/ActivityTimeline";
import {
  formatClinicDate,
  formatClinicDateTime,
  formatClinicDateTimeWithZone,
} from "@/lib/formatDateTime";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAdminContext } from "@/lib/supabase/requireAdmin";
import { scopeCanManage, scopeCanOpen } from "@/lib/adminScope";
import AvatarThumbnail from "@/components/profile/AvatarThumbnail";
import ApproveAccountButton from "@/components/admin/ApproveAccountButton";
import PatientActiveToggle from "@/components/admin/PatientActiveToggle";
import ViewAsUserButton from "@/components/admin/ViewAsUserButton";
import PatientContactEditForm from "@/components/admin/PatientContactEditForm";
import PatientNotesForm from "@/components/admin/PatientNotesForm";
import ReadOnlyDeskNote from "@/components/admin/ReadOnlyDeskNote";
import ResetPatientPasswordButton from "@/components/admin/ResetPatientPasswordButton";
import DeleteAccountButton from "@/components/admin/DeleteAccountButton";
import PolicyAcceptancesCard from "@/components/admin/PolicyAcceptancesCard";
import PatientProfitChart from "@/components/admin/PatientProfitChart";
import RatingManager from "@/components/admin/RatingManager";
import { adminScreenHref } from "@/lib/adminNav";
import ProgrammeIdChip from "@/components/dashboard/ProgrammeIdChip";
import { loadPatientProgrammes } from "@/lib/programmeTagsServer";
import ProfileSessionList from "@/components/admin/ProfileSessionList";
import ClinicalAccessPanel from "@/components/admin/ClinicalAccessPanel";
import {
  appointmentGrantsClinicalAccess,
  clinicalAccessHolders,
  programmeLockGrantsClinicalAccess,
} from "@/lib/clinicalAccess";
import PayLaterGrantCard from "@/components/admin/PayLaterGrantCard";
import { PROFILE_FIELD_LABELS, profileChangeValueText } from "@/lib/profileFieldLabels";
import { CONDITION_STATUS_LABEL, effectiveIntakeStatus, type ConditionProfileStatus } from "@/lib/conditionIntake";
import { SESSION_FEE_PAISE } from "@/lib/pricing";
import { computeRatingAggregate } from "@/lib/ratingAggregate";
import { computeNoShowRate, computeCancellationRate, type MetricsAppointment } from "@/lib/adminMetrics";
import { patientProfit } from "@/lib/patientProfit";
import { refundedPaiseOf } from "@/lib/refundState";
import RefundChip from "@/components/admin/RefundChip";
import { mergeSessionCodes } from "@/lib/sessionCode";
import { mergeMeetLinks } from "@/lib/meetLink";
import { parseAdminSettings, SITE_SETTINGS_SELECT } from "@/lib/adminSettings";
import { JoinWindowProvider } from "@/lib/joinWindowContext";
import { CancellationWindowProvider } from "@/lib/cancellationWindowContext";
import { formatRupees } from "@/lib/formatMoney";
import { RECEIVED_SETTLEMENT_OR, SETTLEMENT_METHOD_LABELS, type SettlementMethod } from "@/lib/payLaterSettlement";
import { frozenShareFacts, readFrozenTherapistRates } from "@/lib/frozenTherapistRatesServer";

// A module-level helper rather than an inline `Date.now()` in the component
// body: `react-hooks/purity` refuses a clock read during render, and the rule
// is right -- a render must not depend on when it happened. Same shape as the
// admin dashboard's own nowTimestamp().
function nowTimestamp() {
  return Date.now();
}


// Shared body for both the standalone /admin/dashboard/patients/[id] page
// (hard navigation, shareable link) and the @modal intercepted route that
// overlays it on top of the dashboard for in-portal soft navigation -- see
// Bug 10. All the data-fetching and layout lives here so neither caller
// duplicates it; the two callers differ only in their outer chrome (a
// "Back to Dashboard" link vs. a close button on the overlay).
export default async function PatientDetailContent({ id }: { id: string }) {
  // A person's page carries money -- what they paid, what we made on them,
  // what we owe them. The Money *section* is hidden from scopes that
  // shouldn't see it, but this page is reachable from People, which every
  // scope can open, so hiding the section alone would leave the numbers one
  // click away. Decided here, next to the data, rather than trusted from a
  // prop.
  // Refuse before any service-role read. This component is also rendered by
  // the @modal intercepted route, which has no page-level guard of its own,
  // and the proxy's role check can come from a cached cookie or an OTP
  // session that getAdminContext refuses. A null viewer is "not allowed",
  // never "hide the controls".
  const viewer = await getAdminContext();
  if (!viewer) notFound();
  const canSeeMoney = viewer !== null && scopeCanOpen(viewer.scope, "money");
  // Same rule for the session controls in the list below: Reassign,
  // Cancel, Reopen and the rating actions all call routes guarded by
  // requireAdminScope("sessions"), which a finance admin does not have
  // even though they can open this page.
  // Manage, not open: Finance opens Sessions at `view` and the routes behind
  // Reassign / Cancel / Reopen ask for manage, so `scopeCanOpen` here offered a
  // finance desk four buttons that answered 403.
  const canManageSessions = viewer !== null && scopeCanManage(viewer.scope, "sessions");
  // People is the same story: every control that changes THIS person (approve,
  // suspend, contact details, password link, admin notes) is
  // requireAdminScope("people"), and Finance reads People at `view`. A control
  // the server would refuse is not rendered; the page says why instead.
  const canManagePeople = viewer !== null && scopeCanManage(viewer.scope, "people");
  // And the stricter test for the one control on this page that CHANGES
  // money rather than showing it. `canSeeMoney` above is scopeCanOpen, which
  // Operations fails and Finance passes -- right for hiding figures, wrong
  // for a button: /api/admin/set-patient-pay-later guards with
  // requireAdminScope("money"), which asks for manage. A control an admin's
  // scope cannot call must not render.
  const canManageMoney = viewer !== null && scopeCanManage(viewer.scope, "money");

  const admin = createAdminClient();
  // Deleted with their records kept? Started now, read beside the header.
  const deletionRead = readAccountDeletions(admin, [id]);

  // Independent of each other -- run in parallel instead of one at a time.
  // See admin/dashboard/page.tsx's identical Promise.all for the reasoning.
  const [{ data: settingsRow }, { data: patient }, { data: patientCodeRow }, { data: conditionProfile }] =
    await Promise.all([
      // Isolated query, same migration-dependent convention as everything
      // else on this page -- feeds the Join button's window and the cancel
      // dialog's refund windows, never blocks the rest of the detail page if
      // the columns aren't migrated yet.
      admin.from("site_settings").select(SITE_SETTINGS_SELECT).maybeSingle(),

      admin
        .from("profiles")
        .select(
          "id, full_name, email, phone, avatar_url, active, approved, created_at, referred_by_hospital_id, emergency_contact_name, emergency_contact_phone, date_of_birth, gender, preferred_language"
        )
        .eq("id", id)
        .eq("role", "patient")
        .single(),

      // patient_code is new/migration-dependent -- kept isolated (see
      // sessionCode.ts's comment) so an unknown-column error here only
      // degrades this one badge, not the whole page.
      admin.from("profiles").select("patient_code").eq("id", id).maybeSingle(),

      // New/migration-dependent table, same isolation reasoning -- only
      // feeds the "Health Profile" status badge below, so it degrades to
      // "not started" rather than breaking this page if it's not migrated.
      admin.from("patient_condition_profiles").select("status, data").eq("patient_id", id).maybeSingle(),
    ]);
  const adminSettings = parseAdminSettings(settingsRow);

  // The condition type, for a Master Admin to change (set-patient-condition-
  // type refuses anyone else, so nobody else gets the read or the control).
  const conditionType =
    viewer?.scope === "full"
      ? await Promise.all([loadConditionProfileCore(admin, id), readEnabledSpecialties(admin)])
          .then(([core, enabled]) => ({ core, enabled }))
          .catch(() => null)
      : null;

  if (!patient) {
    notFound();
  }
  const deletion = (await deletionRead).get(id) ?? null;

  const [
    { data: rawAppointments },
    { data: note },
    { data: changeRequests },
    { data: hospital },
    { data: sessionCodeLinks },
    { data: meetLinkRows },
    { data: payLaterRows },
    { data: payLaterProfile },
    { data: payLaterSettingRow },
  ] = await Promise.all([
    admin
      .from("appointments")
      .select(
        "id, slot_time, timezone, concern, status, payment_status, amount_paid_paise, duration_minutes, category_id, notes, created_at, patient_id, therapist_id, razorpay_payment_id, paid_at, patient_rating, patient_feedback, patient_rating_excluded, therapist_rating, therapist_feedback, therapist_rating_excluded, cancellation_reason, refund_status, refund_amount_paise, package_purchase_id, no_show, therapist_payout_paid_at, therapist_payout_amount_paise, visit_mode, travel_fee_paise"
      )
      .eq("patient_id", id)
      // Not what decides the list's order any more -- ProfileSessionList
      // orders by the session's own slot_time (src/lib/sessionOrdering.ts).
      // This is the deterministic input that comparator's created_at
      // tie-break reads, and it keeps the money lists below, which sort
      // themselves by paid_at, falling back to a settled order.
      .order("created_at", { ascending: false }),
    admin
      .from("patient_admin_notes")
      .select("note")
      .eq("patient_id", id)
      .maybeSingle(),
    admin
      .from("profile_change_requests")
      .select("id, status, admin_notes, changes, created_at")
      .eq("user_id", id)
      .order("created_at", { ascending: false }),
    patient.referred_by_hospital_id
      ? admin
          .from("profiles")
          .select("organization_name, revenue_share_percent, active")
          .eq("id", patient.referred_by_hospital_id)
          .single()
      : Promise.resolve({ data: null }),
    // session_code is also new/migration-dependent -- same isolation
    // reasoning as patientCodeRow above.
    admin.from("appointments").select("id, session_code").eq("patient_id", id),
    // meet_link is also new/migration-dependent -- same isolation reasoning
    // as sessionCodeLinks above.
    admin.from("appointments").select("id, meet_link").eq("patient_id", id),
    // The pay-later columns, same isolation reasoning again -- they are the
    // newest on that table, and this select feeds the whole session list.
    admin
      .from("appointments")
      .select("id, payment_terms, pay_later_outcome, amount_due_paise")
      .eq("patient_id", id),
    // The grant itself, and the clinic-wide switch. Both in their own reads
    // for the same reason: newest columns, and a card that cannot say which
    // state it is in must not take the page down with it.
    admin
      .from("profiles")
      .select("pay_later_enabled, pay_later_reason, pay_later_granted_at")
      .eq("id", id)
      .maybeSingle(),
    admin.from("site_settings").select("pay_later_enabled").maybeSingle(),
  ]);

  const payLaterFeatureEnabled = payLaterSettingRow?.pay_later_enabled === true;
  const payLaterById = new Map((payLaterRows ?? []).map((r) => [r.id, r]));
  // The discount a session was quoted (goodwill, the first-session offer),
  // so its price here is what the patient sees, not the service's full one.
  const discountsById = await readSessionDiscounts(admin, { column: "patient_id", id });
  // Paise forgiven where a pay-later session closed under a rupee short.
  const forgivenById = await readForgivenPaise(admin, { column: "patient_id", id });
  const appointments = mergeMeetLinks(
    mergeSessionCodes(rawAppointments ?? [], sessionCodeLinks),
    meetLinkRows
  ).map((a) => {
    const terms = payLaterById.get(a.id);
    // One shape whether or not the pay-later columns came back (absent reads
    // as an ordinary prepaid session, as it did before the columns).
    return {
      ...a,
      ...(discountsById.get(a.id) ?? {}),
      pay_later_forgiven_paise: forgivenById.get(a.id) ?? 0,
      payment_terms: (terms?.payment_terms ?? null) as string | null,
      pay_later_outcome: (terms?.pay_later_outcome ?? null) as string | null,
      amount_due_paise: (terms?.amount_due_paise ?? null) as number | null,
    };
  });

  // Confirmed pay-later payments, in their own read (newest table). A
  // payment that does not yet cover a whole session closes no session, so
  // the history below -- built from paid sessions -- showed nothing at all
  // for money the clinic had confirmed receiving.
  const { data: payLaterPaymentRows } = await admin
    .from("pay_later_payments")
    .select("id, amount_paise, method, unallocated_paise, confirmed_at, declared_at")
    .eq("patient_id", id)
    .eq("status", "confirmed")
    // An online row abandoned at the Razorpay sheet is `confirmed` with no
    // money behind it (isReceivedSettlement).
    .or(RECEIVED_SETTLEMENT_OR)
    .order("confirmed_at", { ascending: false });
  const payLaterPayments = (payLaterPaymentRows ?? []) as {
    id: string;
    amount_paise: number;
    method: string;
    unallocated_paise: number | null;
    confirmed_at: string | null;
    declared_at: string | null;
  }[];

  const categoryIds = [
    ...new Set((appointments ?? []).map((a) => a.category_id).filter(Boolean)),
  ];
  const { data: categories } =
    categoryIds.length > 0
      ? await admin
          .from("treatment_categories")
          .select("id, title, price_paise, duration_minutes")
          .in("id", categoryIds as string[])
      : { data: [] as { id: string; title: string; price_paise: number; duration_minutes: number }[] };
  const categoryMap = new Map((categories ?? []).map((c) => [c.id, c]));

  const therapistIds = [
    ...new Set((appointments ?? []).map((a) => a.therapist_id).filter(Boolean)),
  ];
  const [{ data: sessionTherapists }, { data: approvedTherapists }, { data: lockedPurchases }] =
    await Promise.all([
    therapistIds.length > 0
      ? admin
          .from("profiles")
          .select(
            "id, full_name, revenue_share_percent, home_visit_revenue_share_percent, approved, active"
          )
          .in("id", therapistIds as string[])
      : Promise.resolve({
          data: [] as {
            id: string;
            full_name: string;
            revenue_share_percent: number | null;
            home_visit_revenue_share_percent: number | null;
            approved: boolean | null;
            active: boolean | null;
          }[],
        }),
    admin
      .from("profiles")
      .select("id, full_name, active")
      .eq("role", "therapist")
      .eq("approved", true)
      .order("full_name"),
    // A programme locked to a therapist grants clinical access on its own,
    // with no session behind it -- so "who can see this record" cannot be
    // answered from the appointments alone.
    admin
      .from("patient_package_purchases")
      .select("locked_therapist_id, payment_status, status, expires_at")
      .eq("patient_id", id)
      .not("locked_therapist_id", "is", null),
  ]);
  const therapistMap = new Map((sessionTherapists ?? []).map((t) => [t.id, t]));

  // Who can read this patient's clinical record, and why. The rule lives in
  // four RLS policies and one helper and was stated on no screen at all --
  // see src/lib/clinicalAccess.ts for the decision it makes explicit.
  const accessHolders = clinicalAccessHolders(
    [
      // The same rule the RLS policies apply: a cancelled session and a
      // paid-off, lapsed or refunded programme grant nothing.
      ...(appointments ?? [])
        .filter((a) => a.therapist_id && appointmentGrantsClinicalAccess(a.status))
        .map((a) => ({ therapistId: a.therapist_id as string, slotTime: a.slot_time })),
      ...(lockedPurchases ?? [])
        .filter((p) => programmeLockGrantsClinicalAccess(p, nowTimestamp()))
        .map((p) => ({
          therapistId: p.locked_therapist_id as string,
          viaProgrammeLock: true,
        })),
    ],
    new Map(
      (sessionTherapists ?? []).map((t) => [
        t.id,
        { approved: t.approved ?? null, active: t.active ?? null },
      ])
    )
  );
  // SessionDetailDrawer looks up both patient_id and therapist_id names
  // from one map -- this patient's own row plus every therapist on their
  // appointments covers every id ProfileSessionList/SessionDetailDrawer
  // will ever need to resolve on this page.
  // This patient's programmes, by ID with progress (PED_PKG001-2/6), and
  // which of their sessions came from which -- for the Programmes card and
  // the Booking History rows. Only for a desk that can open Programmes, so
  // the card's link always lands somewhere it can read.
  const canOpenProgrammes = viewer !== null && scopeCanOpen(viewer.scope, "programmes");
  const patientProgrammes = canOpenProgrammes
    ? await loadPatientProgrammes(admin, id)
    : { programmes: [], tagByAppointment: {} };

  const peopleMap = new Map<string, string>([
    [patient.id, patient.full_name ?? "Unknown"],
    ...(sessionTherapists ?? []).map((t) => [t.id, t.full_name ?? "Unknown"] as [string, string]),
  ]);


  // Patient ratings (how therapists rated THIS patient) are admin-only by
  // design -- see RatingManager below, no onToggleVisible prop -- so this
  // aggregate only ever needs to answer "what does admin see", never a
  // public-visibility question the way the therapist page's does.
  const ratingAggregate = computeRatingAggregate(
    (appointments ?? []).map((a) => ({
      rating: a.therapist_rating,
      excluded: a.therapist_rating_excluded,
    }))
  );

  // The therapist rate frozen onto each delivered session (best-effort: a
  // failed read falls back to the live rate per row).
  const [frozenRates, { data: partnerRows }] = await Promise.all([
    readFrozenTherapistRates(admin, id, "patient_id"),
    // The partner commission frozen at completion. Newest columns, so its own
    // read: unreadable, the live partnership applies.
    admin
      .from("appointments")
      .select("id, hospital_share_percent_at_completion, hospital_id_at_completion")
      .eq("patient_id", id)
      .eq("status", "completed"),
  ]);
  const partnerFacts = new Map(
    (partnerRows ?? []).map((r) => [
      r.id as string,
      {
        hospital_share_percent_at_completion: r.hospital_share_percent_at_completion as number | null,
        hospital_id_at_completion: r.hospital_id_at_completion as string | null,
      },
    ])
  );

  // Sorted by when payment actually cleared, not booking-creation order -
  // a patient can book well before (or after) they pay, so the two orders
  // can diverge; a "payment history" should read newest-payment-first.
  const paidAppointments = (appointments ?? [])
    .filter((a) => a.payment_status === "paid")
    .sort((a, b) => {
      const at = a.paid_at ? new Date(a.paid_at).getTime() : new Date(a.created_at).getTime();
      const bt = b.paid_at ? new Date(b.paid_at).getTime() : new Date(b.created_at).getTime();
      return bt - at;
    });
  // Money the clinic has confirmed receiving from this patient that has not
  // yet closed a session (pay-later payments are applied to whole sessions).
  // It is paid, so it counts: "Total Paid" read Rs 0 beside a confirmed
  // Rs 1,059 because only sessions marked paid were summed.
  const receivedNotAppliedPaise = payLaterPayments.reduce((sum, p) => sum + Math.max(0, p.unallocated_paise ?? 0), 0);
  const totalPaidPaise =
    paidAppointments.reduce((sum, a) => sum + (a.amount_paid_paise ?? SESSION_FEE_PAISE), 0) + receivedNotAppliedPaise;
  // What has gone back to them since, so "paid" is never read as "kept".
  const totalRefundedPaise = paidAppointments.reduce((sum, a) => sum + refundedPaiseOf(a), 0);
  // The delivered pay-later session this money is waiting to cover, oldest
  // first (what allocate_pay_later_payment closes next).
  const nextOpenPayLater = (appointments ?? [])
    .filter(
      (a) =>
        a.payment_terms === "pay_later" &&
        a.status === "completed" &&
        a.payment_status !== "paid" &&
        a.pay_later_outcome !== "written_off" &&
        (a.amount_due_paise ?? 0) > 0
    )
    .sort((x, y) => Date.parse(x.slot_time ?? "") - Date.parse(y.slot_time ?? ""))[0];
  const forgivenSessions = (appointments ?? []).filter((a) => (a.pay_later_forgiven_paise ?? 0) > 0);
  const stillNeededPaise = nextOpenPayLater ? (nextOpenPayLater.amount_due_paise ?? 0) - receivedNotAppliedPaise : 0;

  // Through the one module that owns the split (adminMetrics.ts), refunds,
  // cancellations and a partner's commission included -- see patientProfit.ts.
  const partnerShare =
    hospital && (hospital as { active?: boolean | null }).active !== false
      ? ((hospital as { revenue_share_percent?: number | null }).revenue_share_percent ?? undefined)
      : hospital
        ? 0
        : undefined;
  const shares = (sessionTherapists ?? []).filter((t) => t.revenue_share_percent !== null);
  const profit = patientProfit(
    (appointments ?? []).map((a) => {
      const partner = partnerFacts.get(a.id);
      return {
        ...(a as unknown as MetricsAppointment),
        ...frozenShareFacts(frozenRates, a.id),
        // Merged only where the session was delivered, so a session with no
        // completion snapshot still reads the live partnership.
        ...(partner ?? {}),
      };
    }),
    {
      therapistSharePercent: Object.fromEntries(shares.map((t) => [t.id, t.revenue_share_percent as number])),
      therapistHomeVisitSharePercent: Object.fromEntries(
        shares
          .filter((t) => t.home_visit_revenue_share_percent !== null)
          .map((t) => [t.id, t.home_visit_revenue_share_percent as number])
      ),
      patientHospitalSharePercent: partnerShare === undefined ? {} : { [patient.id]: partnerShare },
      hospitalReferredPatientIds: patient.referred_by_hospital_id ? { [patient.id]: true } : {},
    }
  );

  // Surfaced in the suspend confirmation so an admin isn't suspending
  // blind -- see PatientActiveToggle.
  const upcomingSessionCount = (appointments ?? []).filter(
    (a) => a.status === "requested" || a.status === "confirmed"
  ).length;

  // All-time, this patient only -- same math as the fleet-wide Metrics tab
  // stat (computeNoShowRate/computeCancellationRate), just scoped to this
  // one person's own appointments instead of a date-ranged fleet set.
  const noShowStats = computeNoShowRate(
    (appointments ?? []).filter((a) => a.status === "completed")
  );
  const cancellationStats = computeCancellationRate(appointments ?? []);

  const conditionStatus = effectiveIntakeStatus(conditionProfile);
  const CONDITION_BADGE_STYLE: Record<ConditionProfileStatus, string> = {
    not_started: "text-slate-600 bg-slate-100",
    draft: "text-slate-600 bg-slate-100",
    pending_review: "text-amber-700 bg-amber-100",
    active: "text-emerald-700 bg-emerald-100",
  };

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
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 mb-6">
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div className="flex min-w-0 items-center gap-4">
            <AvatarThumbnail url={patient.avatar_url} name={patient.full_name ?? "P"} size={64} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold text-slate-900">{patient.full_name}</h1>
                {deletion && <DeletedUserTag info={deletion} />}
                {patientCodeRow?.patient_code && (
                  <span className="text-[10px] font-mono font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-full">
                    {patientCodeRow.patient_code}
                  </span>
                )}
                {!patient.active && (
                  <span className="text-[10px] font-bold uppercase text-red-700 bg-red-100 px-2 py-0.5 rounded-full">
                    Suspended
                  </span>
                )}
                {!patient.approved && (
                  <span className="text-[10px] font-bold uppercase text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full">
                    Pending Approval
                  </span>
                )}
                <Link
                  href={`/admin/dashboard/conditions/${patient.id}`}
                  className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full transition hover:opacity-80 ${CONDITION_BADGE_STYLE[conditionStatus]}`}
                >
                  Health Profile: {CONDITION_STATUS_LABEL[conditionStatus]}
                </Link>
              </div>
              {conditionType?.core.specialtyChosen && (
                <p className="mt-1 text-xs text-slate-600" data-testid="patient-condition-type">
                  Condition type:{" "}
                  <span className="font-semibold">
                    {CONDITION_SPECIALTIES.find((c) => c.key === conditionType.core.specialty)?.label ??
                      conditionType.core.specialty}
                  </span>
                  <AdminTypeChanger
                    endpoint="/api/admin/set-patient-condition-type"
                    idField="patientId"
                    id={patient.id}
                    current={conditionType.core.specialty ?? null}
                    options={CONDITION_SPECIALTIES.filter(
                      (c) => conditionType.enabled.includes(c.key) || c.key === conditionType.core.specialty
                    ).map((c) => ({ value: c.key, label: c.label }))}
                    noun="condition type"
                    confirmLine="Their Health Profile switches to that type's sections. Every answer on file is kept, and their therapist answers the new type's questions at the next session."
                  />
                </p>
              )}
              <p className="text-xs text-slate-500 mt-1">
                {/* The date alone answered "roughly when" and not "which of
                    the two accounts this person made on Tuesday" -- which is
                    the question an admin on the phone is actually holding,
                    and the reason the People directory has always carried
                    the time. */}
                Joined {formatClinicDateTimeWithZone(patient.created_at)}
                {hospital?.organization_name && (
                  <> • Referred by {hospital.organization_name}</>
                )}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {/* Master Admin only, and the route checks that again -- a
                session cookie can call it directly, so the button's absence
                is presentation rather than the rule. */}
            {viewer?.scope === "full" && (
              <ViewAsUserButton
                userId={patient.id}
                userName={patient.full_name ?? "this patient"}
              />
            )}
            {canManagePeople ? (
              <>
                {!patient.approved && <ApproveAccountButton userId={patient.id} />}
                <PatientActiveToggle
                  patientId={patient.id}
                  active={patient.active}
                  upcomingSessionCount={upcomingSessionCount}
                />
              </>
            ) : (
              // Status as text, so a read-only desk still learns whether the
              // account works -- it just cannot change it.
              <p className="text-xs font-semibold text-slate-600" data-testid="patient-status-text">
                {patient.active ? "Account active" : "Account suspended"}
                {!patient.approved ? " - waiting for approval" : ""}
              </p>
            )}
          </div>
        </div>
        {!canManagePeople && <ReadOnlyDeskNote className="mt-4" />}
      </div>

      {/* The Health Profile is a fact about this patient, so it belongs on
          this page rather than on a screen of its own -- it keeps its own
          route (/admin/dashboard/conditions/[id]) because the record is long
          enough to deserve the whole width. */}
      <Link
        href={`/admin/dashboard/conditions/${id}`}
        className="mb-6 flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-teal-300"
      >
        <span>
          <span className="block text-sm font-bold text-slate-800">Health Profile</span>
          <span className="block text-xs text-slate-500">
            The patient&apos;s answers, who can see the profile, session notes and the Pain Map history.
          </span>
        </span>
        <i className="fa-solid fa-chevron-right text-xs text-slate-300"></i>
      </Link>

      <div className="grid md:grid-cols-2 gap-6 mb-6">
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
          <h2 className="font-bold text-sm text-slate-800 mb-3">Personal Details</h2>
          <div className="text-xs space-y-1 mb-4 pb-4 border-b border-slate-100">
            <p className="text-slate-600">
              <span className="font-semibold text-slate-500">Date of Birth: </span>
              {patient.date_of_birth
                ? formatClinicDate(patient.date_of_birth)
                : "Not set"}
            </p>
            <p className="text-slate-600">
              <span className="font-semibold text-slate-500">Gender: </span>
              {patient.gender || "Not set"}
            </p>
            <p className="text-slate-600">
              <span className="font-semibold text-slate-500">Preferred Language: </span>
              {patient.preferred_language || "Not set"}
            </p>
          </div>
          <h2 className="font-bold text-sm text-slate-800 mb-3">Contact Info</h2>
          {canManagePeople ? (
            <PatientContactEditForm
              patientId={patient.id}
              currentPhone={patient.phone}
              currentEmail={patient.email}
            />
          ) : (
            <div className="text-xs space-y-1">
              <p>
                <span className="text-slate-500">Email:</span>{" "}
                <span className="font-semibold text-slate-800">{patient.email}</span>
              </p>
              <p>
                <span className="text-slate-500">Phone:</span>{" "}
                <span className="font-semibold text-slate-800">{patient.phone || "Not set"}</span>
              </p>
            </div>
          )}
          <div className="mt-4 pt-4 border-t border-slate-100 text-xs space-y-1">
            <p className="font-semibold text-slate-700">Emergency Contact</p>
            {patient.emergency_contact_name || patient.emergency_contact_phone ? (
              <>
                <p className="text-slate-600">{patient.emergency_contact_name || "Name not set"}</p>
                <p className="text-slate-600">
                  {patient.emergency_contact_phone || "Phone not set"}
                </p>
              </>
            ) : (
              <p className="text-slate-500">Not provided by the patient.</p>
            )}
          </div>
          <div className="mt-4 pt-4 border-t border-slate-100 space-y-3">
            {/*
              No password is shown or stored: the button issues a one-time
              link for them to set their own -- see src/lib/accessLink.ts.
            */}
            {canManagePeople && <ResetPatientPasswordButton patientId={patient.id} />}
            {/* Master Admin only, and the route checks it again -- deleting
                an account is irreversible, where every desk that manages
                People can already suspend. */}
            {viewer?.scope === "full" && (
              <DeleteAccountButton
                userId={patient.id}
                name={patient.full_name ?? patient.email ?? "this patient"}
                afterDeleteHref="/admin/dashboard?section=people&tab=patients"
              />
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
          <h2 className="font-bold text-sm text-slate-800 mb-1">Admin Notes</h2>
          <p className="text-[11px] text-slate-500 mb-3">Private - never shown to the patient.</p>
          {canManagePeople ? (
            <PatientNotesForm patientId={patient.id} currentNote={note?.note ?? ""} />
          ) : (
            <p className="whitespace-pre-line text-xs text-slate-700">
              {note?.note?.trim() ? note.note : "No notes yet."}
            </p>
          )}
        </div>

        <PolicyAcceptancesCard userId={patient.id} />
      </div>

      <RatingManager
        title="Therapist Ratings of This Patient"
        average={ratingAggregate.average}
        count={ratingAggregate.count}
        excludedCount={ratingAggregate.excludedCount}
        distribution={ratingAggregate.distribution}
      />
      <p className="text-[11px] text-slate-500 -mt-4 mb-6">
        Admin-only - never shown to the patient or any therapist.
      </p>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 mb-6">
        <h2 className="font-bold text-sm text-slate-800 mb-3">Session Performance</h2>
        <p className="text-[11px] text-slate-500 -mt-2 mb-3">
          All-time, this patient only. Worked out the same way as Sessions → How it&apos;s going.
        </p>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <p className="text-slate-500">No-Show Rate</p>
            <p className="font-bold text-slate-900 text-lg">
              {noShowStats.rate === null ? "-" : `${noShowStats.rate.toFixed(1)}%`}
            </p>
            <p className="text-slate-500">
              {noShowStats.noShowCount} of {noShowStats.completedCount} completed sessions
            </p>
          </div>
          <div>
            <p className="text-slate-500">Cancellation Rate</p>
            <p className="font-bold text-slate-900 text-lg">
              {cancellationStats.rate === null ? "-" : `${cancellationStats.rate.toFixed(1)}%`}
            </p>
            <p className="text-slate-500">
              {cancellationStats.cancelledCount} cancelled ({cancellationStats.refundedCount} refunded,{" "}
              {cancellationStats.forfeitedCount} forfeited)
            </p>
          </div>
        </div>
      </div>

      {/* Above the history rather than below it: the history says what
          happened, and this says who can still read it -- which is the
          question somebody arrives with when a patient asks, or when an
          admin is deciding whether an account should keep its access. */}
      <div className="mb-6">
        <ClinicalAccessPanel
          holders={accessHolders}
          nameFor={(tid) => therapistMap.get(tid)?.full_name ?? "Unknown therapist"}
        />
      </div>

      {patientProgrammes.programmes.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 mb-6">
          <h2 className="font-bold text-sm text-slate-800 mb-1">Programmes</h2>
          <p className="text-[11px] text-slate-500 mb-3">
            Each ID reads done/bought - PED_PKG001-2/6 is 2 of 6 sessions done. Open one for its full story.
          </p>
          <ul className="space-y-2 text-xs">
            {patientProgrammes.programmes.map((p) => (
              <li key={p.purchaseId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2">
                <span className="flex flex-wrap items-center gap-2">
                  <ProgrammeIdChip tag={p.tag} />
                  <span className="text-slate-600">{p.kind === "home_visit" ? "Home visits" : "Video sessions"}</span>
                  <span className="capitalize font-semibold text-slate-500">{p.status}</span>
                </span>
                <a
                  href={adminScreenHref("programmes", "all", `code:${p.tag.code}`)}
                  className="font-semibold text-teal-700 hover:underline"
                >
                  Open in Programmes
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 mb-6">
        <h2 className="font-bold text-sm text-slate-800 mb-3">Booking History</h2>
        <p className="text-[11px] text-slate-500 -mt-2 mb-3">
          Click a session to see its full detail, including rating &amp; feedback.
        </p>
        <ProfileSessionList
          canSeeMoney={canSeeMoney}
          canManageSessions={canManageSessions}
          variant="patient"
          appointments={appointments ?? []}
          peopleMap={peopleMap}
          categoryMap={categoryMap}
          therapists={approvedTherapists ?? []}
          categories={categories ?? []}
          emptyMessage="No bookings yet."
          programmeTags={patientProgrammes.tagByAppointment}
        />
      </div>

      {/* Whether this patient may be treated first and settle afterwards.
          Above the money blocks rather than inside them: it is a decision
          about the person, and the figures below are its consequence.
          Gated on canManageMoney -- the stricter test -- since it changes
          money rather than showing it. */}
      {canManageMoney && (
        <div className="mb-6">
          <PayLaterGrantCard
            patientId={id}
            patientName={patient.full_name ?? null}
            enabled={payLaterProfile?.pay_later_enabled === true}
            reason={payLaterProfile?.pay_later_reason ?? null}
            grantedAt={payLaterProfile?.pay_later_granted_at ?? null}
            featureEnabled={payLaterFeatureEnabled}
            referredByHospital={!!patient.referred_by_hospital_id}
          />
        </div>
      )}

      {/* Money on a person's page follows the same rule as the Money
          section itself -- see canSeeMoney above. */}
      {canSeeMoney && (
      <>
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 mb-6">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-bold text-sm text-slate-800">Payment History</h2>
          <p className="text-xs text-slate-500">
            Paid: <strong className="text-teal-700">₹{formatRupees(totalPaidPaise)}</strong>
            {totalRefundedPaise > 0 && (
              <span className="text-slate-500">{`, ₹${formatRupees(totalRefundedPaise)} given back`}</span>
            )}
            {receivedNotAppliedPaise > 0 && (
              <span className="text-slate-500">{` (includes ₹${formatRupees(receivedNotAppliedPaise)} received, not yet applied)`}</span>
            )}
          </p>
        </div>
        {payLaterPayments.length > 0 && (
          <div className="mb-3 rounded-xl bg-slate-50 p-3" data-testid="patient-pay-later-payments">
            <p className="text-xs font-semibold text-slate-700">Pay-later payments received</p>
            <ul className="mt-1.5 space-y-1 text-xs text-slate-600">
              {payLaterPayments.map((p) => (
                <li key={p.id}>
                  <strong className="text-slate-800">₹{formatRupees(p.amount_paise)}</strong>
                  {` by ${SETTLEMENT_METHOD_LABELS[p.method as SettlementMethod] ?? p.method}`}
                  {p.confirmed_at ?? p.declared_at ? `, confirmed ${formatClinicDate((p.confirmed_at ?? p.declared_at) as string)}` : ""}
                  {(p.unallocated_paise ?? 0) > 0
                    ? ` - ₹${formatRupees(p.unallocated_paise ?? 0)} not yet covering a whole session`
                    : ""}
                </li>
              ))}
            </ul>
            {receivedNotAppliedPaise > 0 && nextOpenPayLater && stillNeededPaise > 0 && (
              <p className="mt-1.5 text-[11px] font-semibold text-amber-800" data-testid="patient-pay-later-shortfall">
                {`₹${formatRupees(receivedNotAppliedPaise)} is received but not applied: ${nextOpenPayLater.session_code ?? "the next delivered session"} costs ₹${formatRupees(nextOpenPayLater.amount_due_paise ?? 0)}, so ₹${formatRupees(stillNeededPaise)} more is needed before it closes. A payment closes a whole session; less than ₹1 short is forgiven.`}
              </p>
            )}
            {forgivenSessions.length > 0 && (
              <p className="mt-1.5 text-[11px] text-slate-600" data-testid="patient-pay-later-forgiven">
                {`Forgiven: ${forgivenSessions
                  .map((a) => `₹${formatRupees(a.pay_later_forgiven_paise)} on ${a.session_code ?? "a session"}`)
                  .join(", ")} - a payment under ₹1 short still closes a delivered pay-later session.`}
              </p>
            )}
            <p className="mt-1.5 text-[11px] text-slate-500">
              Sessions these paid for are listed below as Paid; money not yet covering a whole session waits for the next one.
            </p>
          </div>
        )}
        {paidAppointments.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            {payLaterPayments.length > 0 ? "No session fully paid yet." : "No payments recorded yet."}
          </p>
        ) : (
          <ul className="space-y-3 text-xs">
            {paidAppointments.map((a) => {
              const therapist = a.therapist_id ? therapistMap.get(a.therapist_id) : null;
              return (
                <li key={a.id} className="p-4 rounded-xl border border-slate-200 space-y-1">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <strong className="text-slate-900">
                      {a.concern ?? "General Consultation"}
                      {a.session_code && (
                        <span className="ml-2 font-mono font-normal text-[11px] text-slate-500">
                          {a.session_code}
                        </span>
                      )}
                    </strong>
                    <span className="inline-flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-teal-700 bg-teal-50 px-2.5 py-1 rounded-full">
                        ₹{formatRupees((a.amount_paid_paise ?? SESSION_FEE_PAISE))}
                      </span>
                      <RefundChip row={a} />
                    </span>
                  </div>
                  <p className="text-slate-500">
                    {a.paid_at
                      ? `Paid ${formatClinicDateTime(a.paid_at)}`
                      : a.package_purchase_id
                        ? "Paid with the programme"
                        : "Paid"}
                    {therapist && a.therapist_id && (
                      <>
                        {" "}
                        • Therapist:{" "}
                        <Link
                          href={`/admin/dashboard/therapists/${a.therapist_id}`}
                          className="font-semibold text-slate-700 hover:text-teal-700 hover:underline transition"
                        >
                          {therapist.full_name}
                        </Link>
                      </>
                    )}
                  </p>
                  {a.razorpay_payment_id && (
                    <p className="text-slate-500">
                      <CopyText value={a.razorpay_payment_id} label="Copy payment ID" />
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 mb-6">
        <h2 className="font-bold text-sm text-slate-800 mb-3">What you kept</h2>
        <PatientProfitChart profit={profit} />
      </div>
      </>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <h2 className="font-bold text-sm text-slate-800 mb-3">Profile Change Request History</h2>
        {!changeRequests || changeRequests.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">No requests submitted.</p>
        ) : (
          <ul className="space-y-3 text-xs">
            {changeRequests.map((r) => {
              const changes = (r.changes ?? {}) as Record<string, unknown>;
              return (
                <li key={r.id} className="p-4 rounded-xl border border-slate-200 space-y-1">
                  <div className="flex items-center justify-between">
                    <span
                      className={`capitalize font-semibold px-2.5 py-1 rounded-full ${
                        r.status === "pending"
                          ? "text-amber-700 bg-amber-50"
                          : r.status === "approved"
                          ? "text-green-700 bg-green-50"
                          : "text-red-700 bg-red-50"
                      }`}
                    >
                      {r.status}
                    </span>
                    <span className="text-slate-500">
                      {formatClinicDate(r.created_at)}
                    </span>
                  </div>
                  <ul className="text-slate-600 space-y-0.5">
                    {Object.entries(changes).map(([field, value]) => (
                      <li key={field}>
                        <span className="text-slate-500">
                          {PROFILE_FIELD_LABELS[field] ?? field}:
                        </span>{" "}
                        <strong>{value === null ? "(cleared)" : profileChangeValueText(field, value)}</strong>
                      </li>
                    ))}
                  </ul>
                  {r.status === "declined" && r.admin_notes && (
                    <p className="text-red-600">Reason: {r.admin_notes}</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Everything done by or to this person, with filters -- see
          src/lib/activityTimeline.ts. */}
      <div className="mt-6">
        <ActivityTimeline personId={id} title="Activity log" />
      </div>
      </CancellationWindowProvider>
    </JoinWindowProvider>
  );
}
