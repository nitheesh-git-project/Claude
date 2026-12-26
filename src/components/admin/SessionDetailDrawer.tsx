"use client";

import { sessionStatusStyle } from "@/lib/sessionStatusStyle";
import ActivityTimeline from "@/components/admin/ActivityTimeline";
import CopyText from "@/components/system/CopyText";
import AdminSessionSummary from "@/components/admin/AdminSessionSummary";
import { useEffect, useId, useOptimistic, useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import RefundChip from "@/components/admin/RefundChip";
import { describeCancellationRefund, describeRefundPosition, hasRefund } from "@/lib/refundState";
import OverlayPortal from "@/components/system/OverlayPortal";
import { FeedbackBody, StarRow } from "@/components/feedback/RatingDisplay";
import { useDialogChrome } from "@/lib/useDialogChrome";
import { clinicDayParts, formatClinicDate, formatClinicDateTime } from "@/lib/formatDateTime";
import { useRouter } from "@/lib/useRouter";
import Link from "next/link";
import EditBookingForm from "@/components/admin/EditBookingForm";
import AssignTherapistForm from "@/components/admin/AssignTherapistForm";
import ConfirmAssignedSessionButton from "@/components/admin/ConfirmAssignedSessionButton";
import PayLaterApprovalControls from "@/components/admin/PayLaterApprovalControls";
import ProgrammeTherapistAssign from "@/components/admin/ProgrammeTherapistAssign";
import { awaitsPayLaterApproval, confirmsOnAssign, needsConfirming, slotHasPassed, programmePickWarning, type ProgrammePick } from "@/lib/sessionAssignQueue";
import CompleteSessionButton from "@/components/CompleteSessionButton";
import MarkNoShowButton from "@/components/MarkNoShowButton";
import type { ProgrammeTag } from "@/lib/programmeId";
import ProgrammeIdChip from "@/components/dashboard/ProgrammeIdChip";
import { adminScreenHref, adminScreenKey } from "@/lib/adminNav";
import JoinSessionButton from "@/components/JoinSessionButton";
import { formatSlotRange } from "@/lib/formatSlotRange";
import { BASE_DURATION_MINUTES } from "@/lib/pricing";
import { useCancellationWindows } from "@/lib/cancellationWindowContext";
import { cancelDialogMessage, describeCancelOutcome } from "@/lib/cancelOutcome";
import { sessionListPricePaise } from "@/lib/sessionListPrice";
import { usePendingWork } from "@/lib/pendingWork";
import PartialRefundForm from "@/components/admin/PartialRefundForm";
import GoodwillDiscountForm from "@/components/admin/GoodwillDiscountForm";
import { useConfirm } from "@/lib/useConfirm";
import { usePrompt } from "@/lib/usePrompt";
import {
  HomeVisitAddressEditor,
  HomeVisitTimeRequestCard,
  HomeVisitAssignForm,
  type HomeVisitRow,
} from "@/components/admin/HomeVisitVisitActions";
import {
  formatAddressBlock,
  mapsSearchUrl,
  visitAddressFromAppointment,
} from "@/lib/formatAddress";
import { describeSessionPayment } from "@/lib/sessionPaymentState";
import { formatRupees } from "@/lib/formatMoney";
import { describePriceBreakdown } from "@/lib/sessionPriceBreakdown";

const PAYMENT_CHIP_TONE: Record<string, string> = {
  good: "text-green-700 bg-green-50",
  warn: "text-amber-700 bg-amber-50",
  bad: "text-red-700 bg-red-50",
  neutral: "text-slate-600 bg-slate-100",
};

export type SessionDetailAppointment = {
  id: string;
  slot_time: string | null;
  timezone: string | null;
  concern: string | null;
  status: string;
  payment_status: string;
  payment_terms?: string | null;
  /** Razorpay's id for this session's own payment, when the row carries it. */
  razorpay_payment_id?: string | null;
  /** 'cash' when it was paid by hand (migration-dependent). */
  payment_method?: string | null;
  pay_later_outcome?: string | null;
  amount_paid_paise: number | null;
  /** A pay-later booking's frozen price. Migration-dependent and optional;
   *  absent, the price reads exactly as it did. */
  amount_due_paise?: number | null;
  /** pending / approved / declined on a pay-later booking (migration-dependent). */
  pay_later_approval?: string | null;
  /** Paise forgiven when it was settled under a rupee short (migration-dependent). */
  pay_later_forgiven_paise?: number | null;
  /** What the session lists at, and anything an admin already took off it.
   *  Migration-dependent, so a database without the columns hands through
   *  undefined and the control simply does not render. */
  list_price_paise?: number | null;
  discount_paise?: number | null;
  discount_source?: string | null;
  discount_reason?: string | null;
  duration_minutes: number | null;
  category_id: string | null;
  patient_id: string;
  therapist_id: string | null;
  notes: string | null;
  paid_at: string | null;
  patient_rating: number | null;
  patient_feedback: string | null;
  patient_rating_excluded: boolean;
  therapist_rating: number | null;
  therapist_feedback: string | null;
  therapist_rating_excluded: boolean;
  cancellation_reason: string | null;
  refund_status: string | null;
  refund_amount_paise: number | null;
  // Migration-dependent, like every newer column on this table -- the
  // screens that load it merge it in separately, so an older deployment
  // renders the chip without the detail rather than failing the query.
  refund_reason?: string | null;
  refund_id?: string | null;
  refunded_at?: string | null;
  package_purchase_id: string | null;
  // Who the patient asked for at booking (/team's "book this therapist", or
  // the wizard's "same therapist again"). Only a request -- the admin is the
  // one who can see whether they are free -- but the assign control leads
  // with it rather than making the admin remember it. Optional for the same
  // reason session_code is: every existing caller of this shared type keeps
  // compiling.
  preferred_therapist_id?: string | null;
  therapist_payout_paid_at: string | null;
  no_show: boolean;
  // New/migration-dependent (see supabase/schema.sql's "Unique display IDs"
  // section) -- optional so every existing caller of this shared type keeps
  // compiling even before it starts fetching the column.
  session_code?: string | null;
  // New/migration-dependent (see supabase/schema.sql's Google Calendar
  // section) -- same optional-field convention as session_code above.
  meet_link?: string | null;
  // When the booking row was written. Not rendered anywhere -- it is the
  // tie-break `compareSessionsNewestFirst` reads when two sessions share an
  // hour. Optional so every existing caller of this shared type keeps
  // compiling; the two admin profile queries both select it.
  created_at?: string | null;
};

export type ReassignmentLogEntry = {
  id: string;
  appointment_id: string;
  changed_at: string;
  changed_by: string | null;
  old_therapist_id: string | null;
  new_therapist_id: string | null;
  old_slot_time: string | null;
  new_slot_time: string | null;
  old_category_id: string | null;
  new_category_id: string | null;
};

type CategoryInfo = {
  id: string;
  title: string;
  price_paise: number;
  duration_minutes: number;
  active?: boolean;
};

export default function SessionDetailDrawer({
  appointment: a,
  peopleMap,
  categoryMap,
  therapists,
  categories,
  homeVisit,
  canSeeMoney = true,
  canManageSessions = true,
  programmePick = null,
  freeTherapistIds = null,
  programmeTag = null,
  onClose,
}: {
  appointment: SessionDetailAppointment;
  peopleMap: Map<string, string>;
  categoryMap: Map<string, CategoryInfo>;
  therapists: { id: string; full_name: string; active?: boolean; specialization?: string | null }[];
  categories: CategoryInfo[];
  // Present only when this session is a home visit. Everything a visit needs
  // that an online session doesn't -- the address it is delivered to, and
  // the cash that may have changed hands there -- rather than a second
  // drawer for the same entity. See the home-visit panel below.
  homeVisit?: HomeVisitRow | null;
  // What the viewing admin's scope actually lets them do. The routes behind
  // these controls guard with requireAdminScope, so rendering one to an
  // admin whose scope can't call it produces a 403 they have no way to
  // interpret. Default true because the drawer's own sections (Schedule,
  // All Sessions) are only reachable by a scope that can open them; the
  // person pages, which every scope can open, pass the real values.
  canSeeMoney?: boolean;
  canManageSessions?: boolean;
  // A programme session waiting in "Sessions with no therapist": the
  // programme's own therapist, pre-picked, and whether the roster says they
  // can still take this time. Leads the assign section as one primary
  // button (or the reason it can't), with the ordinary picker below for
  // someone else. Absent everywhere else, including the person pages.
  programmePick?: ProgrammePick | null;
  /** Who the roster says can take this session's time; null: not worked out. */
  freeTherapistIds?: string[] | null;
  // The programme this session was drawn from, when it was: "Part of
  // PED_PKG001-2/6", linking to that programme on Programmes.
  programmeTag?: ProgrammeTag | null;
  onClose: () => void;
}) {
  // True from the moment an action is sent until the page has been re-read.
  // The refresh takes several seconds on this screen, and the box used to sit
  // on the old state (still "waiting for approval") without saying so.
  const { pending: refreshing } = usePendingWork();
  const [reopening, setReopening] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [clearingRole, setClearingRole] = useState<"patient" | "therapist" | null>(null);
  const [isClearPending, startClearTransition] = useTransition();
  // Prop-derived base: flips the toggle instantly instead of waiting on the
  // fetch + router.refresh() round trip -- unlike Clear, which closes the
  // drawer outright because it's a bigger, rating-erasing action. Reverts to
  // the real prop on failure (no refresh happens); matches the new prop on
  // success once router.refresh() lands.
  const [optimisticExcluded, setOptimisticExcluded] = useOptimistic({
    patient: a.patient_rating_excluded,
    therapist: a.therapist_rating_excluded,
  });
  const [excludingRole, setExcludingRole] = useState<"patient" | "therapist" | null>(null);
  const [isExcludePending, startExcludeTransition] = useTransition();
  const [actionError, setActionError] = useState<string | null>(null);
  const [resendingRefund, setResendingRefund] = useState(false);
  const [editingAddress, setEditingAddress] = useState(false);
  const router = useRouter();
  const { confirm, dialog: confirmDialog } = useConfirm();
  const { prompt, dialog: promptDialog } = usePrompt();
  // The windows the clinic has actually set (Settings), for the cancel dialog.
  const cancellationWindows = useCancellationWindows();

  // The same price the row that opened this drawer printed -- see
  // sessionListPrice.ts. It used to skip the service's own price and fall
  // straight to the global session fee, so an unpaid ₹499 booking read
  // "₹1,999 (estimated)" here and ₹499 on the list beside it.
  const feePaise = sessionListPricePaise(
    a,
    a.category_id ? categoryMap.get(a.category_id)?.price_paise : undefined
  );
  const priceBreakdown = describePriceBreakdown(a);
  // Where this session's money stands, read once (refundState.ts) and used
  // by the cancellation line, the refund panel and the partial-refund form,
  // so the three cannot give three answers. The charge includes travel on a
  // home visit, as refund-session-partial's ceiling does.
  const paidInCash =
    a.payment_status === "paid" &&
    !a.razorpay_payment_id &&
    (homeVisit ? homeVisit.payment_method === "cash" : a.payment_method === "cash");
  const refundPosition = describeRefundPosition(
    a,
    // A visit bought on its own is refunded in full from its purchase, so
    // what went back is what was paid. Adding travel here would show a visit
    // whose price included it as part refunded.
    homeVisit?.home_visit_purchase_id && a.refund_status === "processed"
      ? a.refund_amount_paise
      : a.payment_status === "paid"
      ? (a.amount_paid_paise ?? 0) +
          (homeVisit ? Math.max(0, homeVisit.travel_fee_paise ?? 0) : 0)
      : 0
  );
  // A visit bought on its own whose automatic refund Razorpay refused. It is
  // on no Programmes list (that holds programmes and packs), so the job that
  // leads here has to be finishable here.
  const resendPurchaseId =
    canSeeMoney && refundPosition.failed && homeVisit?.refunds_on_cancel
      ? homeVisit.home_visit_purchase_id
      : null;
  const durationMinutes = a.duration_minutes ?? BASE_DURATION_MINUTES;
  const canReassign = a.status === "requested" || a.status === "confirmed";
  // Assigning and reassigning are different jobs with different words. A
  // session nobody has ever been assigned to needs one tap ("Assign &
  // Confirm", honouring the therapist the patient asked for); a session that
  // already has one needs the fuller reschedule form. Showing only the
  // latter is what left an unassigned session reading "Reschedule /
  // Reassign", a verb for something that never happened.
  const isUnassigned = !a.therapist_id;
  // The home-visit panel below carries its own assign control (a visit is a
  // delivery mode, not a parallel booking system -- but the one control
  // sits with the address and the cash it belongs beside), so the online
  // form is not repeated for a visit. The heading still reads "Assign"
  // whenever nobody is on the session, whichever control does the work.
  // Not once its time has passed: there is no session left to run then, so
  // the drawer offers moving it (below) or cancelling it, never "assign".
  const slotPassed = !!a.slot_time && Date.parse(a.slot_time) <= Date.now();
  const needsAssigning = canReassign && isUnassigned && !homeVisit && !slotPassed;
  const patientName = peopleMap.get(a.patient_id) ?? "Unknown";
  const therapistName = a.therapist_id ? peopleMap.get(a.therapist_id) ?? "Unknown" : null;
  const categoryTitle = a.category_id ? categoryMap.get(a.category_id)?.title ?? null : null;





  async function submitReopen(overridePayoutSettled: boolean) {
    setReopening(true);
    setActionError(null);
    const res = await fetch("/api/admin/reopen-session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appointmentId: a.id, overridePayoutSettled }),
    });
    const data = await res.json().catch(() => ({}));
    setReopening(false);
    if (!res.ok) {
      if (data.payoutSettled && !overridePayoutSettled) {
        // This session's cash payout to the therapist was already settled.
        // Reopening it won't be re-tracked for a future payout automatically,
        // so make the admin explicitly own that before letting them proceed.
        if (
          await confirm(
            "This session's payout has already been settled in cash to the therapist. Reopening it will NOT automatically flag it for a future payout - you'll need to track that manually if the session is redelivered. Reopen anyway?"
          )
        ) {
          await submitReopen(true);
        }
        return;
      }
      setActionError(data.error ?? "Could not reopen this session.");
      return;
    }
    router.refresh();
    onClose();
  }

  async function handleReopen() {
    if (
      !(await confirm(
        "Reopen this session? It goes back to Confirmed, reassignment unlocks again, and any ratings/feedback already submitted will be cleared."
      ))
    ) {
      return;
    }
    await submitReopen(false);
  }

  async function handleResendRefund(purchaseId: string) {
    if (
      !(await confirm(
        "Send this refund again? Everything the patient paid for this visit, travel included, goes back the way they paid.",
        { confirmLabel: "Send refund" }
      ))
    ) {
      return;
    }
    setResendingRefund(true);
    setActionError(null);
    try {
      const res = await fetch("/api/admin/refund-home-visit-package", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ purchaseId, reason: "Cancelled in time" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(data.error ?? "Could not send this refund.");
        return;
      }
      router.refresh();
    } catch {
      setActionError("Could not reach the server, so we don't know if the refund was sent. Refresh before trying again.");
    } finally {
      setResendingRefund(false);
    }
  }

  async function submitCancel(reason: string, overridePayoutSettled: boolean) {
    setCancelling(true);
    setActionError(null);
    const res = await fetch("/api/admin/cancel-appointment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ appointmentId: a.id, reason, overridePayoutSettled }),
    });
    const data = await res.json().catch(() => ({}));
    setCancelling(false);
    if (!res.ok) {
      if (data.payoutSettled && !overridePayoutSettled) {
        // This session's cash payout to the therapist was already settled.
        // Cancelling can't claw that back automatically, so make the admin
        // explicitly own that before letting them proceed.
        if (
          await confirm(
            "This session's payout has already been settled in cash to the therapist. Cancelling it now will NOT automatically reclaim that money - you'll need to recover it from the therapist directly if that's warranted. Cancel anyway?"
          )
        ) {
          await submitCancel(reason, true);
        }
        return;
      }
      setActionError(data.error ?? "Could not cancel this session.");
      if (res.status === 409) {
        // Someone else (the patient, or another admin) already cancelled
        // this session - refresh so the underlying list reflects that,
        // even though this open drawer still shows the stale snapshot.
        router.refresh();
      }
      return;
    }
    router.refresh();
    if (data.refundFailed) {
      // Stay open instead of the usual auto-close so this doesn't get
      // missed - the session is cancelled either way, but the refund needs
      // manual follow-up.
      setActionError(
        `Session cancelled, but the refund didn't go through. ${
          data.refundFailure ?? "Razorpay gave no reason - check the payment in Razorpay."
        } It's on Home under Refunds that need you.`
      );
      return;
    }
    onClose();
  }

  async function handleCancel() {
    // The outcome is worked out the way cancelAppointmentAndRefund works it
    // out -- the same window (home-visit or online), the same direct / programme
    // / cash branches -- so the dialog names what will happen to the money
    // instead of a fixed number of hours. The route stays the rule.
    const viaProgramme = !!a.package_purchase_id || !!homeVisit?.home_visit_purchase_id;
    const outcome = describeCancelOutcome({
      slotTime: a.slot_time,
      nowMs: Date.now(),
      windowHours: homeVisit ? cancellationWindows.homeVisitHours : cancellationWindows.onlineHours,
      paidDirect: a.payment_status === "paid" && !viaProgramme,
      paidInCash,
      viaProgramme,
      visitRefunds: !!homeVisit?.refunds_on_cancel,
      cashCollected: homeVisit
        ? !!homeVisit.cash_collected_at && homeVisit.payment_method === "cash"
        : paidInCash,
      cashCollectedPaise: homeVisit ? homeVisit.cash_collected_amount_paise ?? null : a.amount_paid_paise,
      refundablePaise: refundPosition.refundablePaise,
    });
    const reason = await prompt(cancelDialogMessage(outcome), "", undefined, {
      confirmLabel: "Cancel session",
      cancelLabel: "Keep it",
    });
    if (reason === null) return;
    await submitCancel(reason, false);
  }

  async function handleClearRating(role: "patient" | "therapist") {
    if (!(await confirm(`Clear the ${role}'s rating so they can submit it again?`))) return;
    setActionError(null);
    startClearTransition(async () => {
      setClearingRole(role);
      const res = await fetch("/api/admin/clear-session-rating", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appointmentId: a.id, role }),
      });
      const data = await res.json().catch(() => ({}));
      setClearingRole(null);
      if (!res.ok) {
        setActionError(data.error ?? "Could not clear this rating.");
        return;
      }
      router.refresh();
      onClose();
    });
  }

  function handleToggleExcluded(role: "patient" | "therapist", nextExcluded: boolean) {
    setActionError(null);
    startExcludeTransition(async () => {
      setExcludingRole(role);
      setOptimisticExcluded({ ...optimisticExcluded, [role]: nextExcluded });
      const res = await fetch("/api/admin/exclude-session-rating", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appointmentId: a.id, role, excluded: nextExcluded }),
      });
      const data = await res.json().catch(() => ({}));
      setExcludingRole(null);
      if (!res.ok) {
        setActionError(data.error ?? "Could not update this rating.");
        return;
      }
      // No onClose() needed here for the drawer itself, but the underlying
      // list (average shown elsewhere on the page) does need to pick up the
      // new excluded flag next time it's fetched.
      router.refresh();
    });
  }

  const titleId = useId();
  // The whole dialog contract -- Escape, the focus trap, focus back to
  // the row that opened this -- from the one hook every overlay shares.
  const { panelRef, dialogProps } = useDialogChrome({ onClose, labelledBy: titleId });

  // The drawer belongs to the screen it was opened on. Admin screens switch
  // in place (adminScreenNavigation), and this drawer is portalled above
  // all of them, so a link out of it -- "Open the roster" in the Unable to
  // assign dialog -- used to change the screen underneath while the drawer
  // stayed on top. Leaving the screen closes it.
  const searchParams = useSearchParams();
  const screenKey = adminScreenKey(searchParams);
  const [openedOn] = useState(screenKey);
  useEffect(() => {
    if (screenKey !== openedOn) onClose();
  }, [screenKey, openedOn, onClose]);


  // One side's rating: who gave it, the stars and the number, the picks and
  // the note (FeedbackBody splits them back out of the saved text), and the
  // two actions as real buttons. An excluded rating is drawn in amber so it
  // reads as set aside at a glance, not only from a small label.
  function renderRatingSide(role: "patient" | "therapist") {
    const rating = role === "patient" ? a.patient_rating : a.therapist_rating;
    const feedback = role === "patient" ? a.patient_feedback : a.therapist_feedback;
    const excluded = optimisticExcluded[role];
    const who = role === "patient" ? patientName : therapistName ?? "Not assigned";
    const label = role === "patient" ? "Patient's rating" : "Therapist's rating";
    const initials = who
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w[0])
      .slice(0, 2)
      .join("")
      .toUpperCase();
    if (rating === null) {
      return (
        <div className="flex items-center gap-3 rounded-xl border border-dashed border-slate-300 px-3.5 py-3">
          <StarRow rating={0} size={14} />
          <p className="text-slate-500">
            <span className="font-semibold text-slate-700">{label}:</span> not rated yet.
          </p>
        </div>
      );
    }
    return (
      <div
        className={`space-y-2.5 rounded-xl border p-3.5 ${
          excluded ? "border-amber-200 bg-amber-50" : "border-slate-200 bg-white"
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-100 text-[11px] font-bold text-teal-800">
              {initials || "?"}
            </span>
            <span className="min-w-0">
              <span className="block font-bold text-slate-800">{label}</span>
              <span className="block truncate text-[11px] text-slate-500">{who}</span>
            </span>
          </div>
          <span className="flex shrink-0 items-center gap-1.5">
            <StarRow rating={rating} size={15} />
            <span className="font-display text-sm font-bold text-slate-900">{rating.toFixed(1)}</span>
          </span>
        </div>
        {excluded && (
          <span className="inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
            Excluded from the average
          </span>
        )}
        <FeedbackBody feedback={feedback} tone={excluded ? "amber" : "teal"} />
        {canManageSessions && (
          <div className={`flex flex-wrap gap-2 border-t pt-2.5 ${excluded ? "border-amber-200" : "border-slate-100"}`}>
            <button
              type="button"
              onClick={() => handleToggleExcluded(role, !excluded)}
              disabled={isExcludePending && excludingRole === role}
              className={`min-h-9 pointer-coarse:min-h-11 rounded-lg border px-3 text-[11px] font-semibold transition disabled:opacity-60 ${
                excluded
                  ? "border-amber-300 bg-white text-amber-800 hover:bg-amber-100"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {excluded ? "Include in average" : "Exclude from average"}
            </button>
            <button
              type="button"
              onClick={() => handleClearRating(role)}
              disabled={isClearPending && clearingRole === role}
              className="min-h-9 pointer-coarse:min-h-11 rounded-lg px-3 text-[11px] font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-60"
            >
              {isClearPending && clearingRole === role ? "Clearing..." : "Clear so they can rate again"}
            </button>
          </div>
        )}
      </div>
    );
  }

  // The programme's own therapist can take it: one button does it, so the
  // ordinary picker folds under "Someone else" instead of offering a second
  // primary button for the same person.
  const programmePickReady = !!programmePick && programmePickWarning(programmePick) === null;
  const ordinaryPicker = (picker: React.ReactNode) =>
    programmePickReady ? (
      <details className="group">
        <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-sm font-semibold text-teal-800">
          Someone else
          <i aria-hidden="true" className="fa-solid fa-chevron-down text-[11px] transition group-open:rotate-180" />
        </summary>
        <div className="pb-2">{picker}</div>
      </details>
    ) : (
      picker
    );

  const homeVisitAssign = homeVisit ? (
    <div className="mb-2 space-y-2">
      {!homeVisit.therapist_id && programmePick && (
        <ProgrammeTherapistAssign
          appointmentId={a.id}
          pick={programmePick}
          confirms={homeVisit.payment_status === "paid"}
        />
      )}
      {ordinaryPicker(
        <HomeVisitAssignForm
          visit={homeVisit}
          therapists={therapists.filter((t) => t.active !== false)}
          programmeTherapistId={programmePick?.therapistId ?? null}
          programmeTherapistFree={!programmePick || programmePick.blocks.length === 0}
          freeTherapistIds={freeTherapistIds}
        />
      )}
    </div>
  ) : null;

  // Nobody on it yet: this is why the drawer was opened, so it comes first.
  // Otherwise it is a change to a settled session, and sits further down.
  const assignSection = canManageSessions && canReassign && (
              <div className={isUnassigned ? "rounded-xl border border-amber-200 bg-amber-50/50 p-3" : "pt-3 border-t border-slate-100"}>
                <p className="font-bold text-slate-800 mb-2">
                  {isUnassigned && slotPassed
                    ? "Missed: no therapist was assigned"
                    : isUnassigned
                      ? a.slot_time
                        ? `Assign a therapist for ${formatClinicDateTime(a.slot_time)}`
                        : "Assign a therapist"
                      : "Reassign Session"}
                </p>
                {isUnassigned && slotPassed && (
                  <p className="mb-2 rounded-lg bg-red-50 p-2 text-red-800" data-testid="drawer-missed-unassigned">
                    This session&apos;s time passed with nobody assigned, so it didn&apos;t take place. The patient
                    has been offered a full refund or a new time on their dashboard. Move it to a new time below, or
                    cancel it to refund them in full.
                  </p>
                )}
                {therapists.length === 0 ? (
                  <p className="text-slate-500">
                    No approved therapists available to {isUnassigned ? "assign" : "reassign to"}.
                  </p>
                ) : (
                  <>
                    {needsConfirming(a) && a.therapist_id && (
                      <ConfirmAssignedSessionButton
                        appointmentId={a.id}
                        therapistId={a.therapist_id}
                        therapistName={therapistName ?? "The therapist"}
                      />
                    )}
                    {needsAssigning && programmePick && (
                      <ProgrammeTherapistAssign
                        appointmentId={a.id}
                        pick={programmePick}
                        confirms={confirmsOnAssign(a)}
                      />
                    )}
                    {needsAssigning && (
                      <div className="mb-2">
                        {ordinaryPicker(
                          <AssignTherapistForm
                            appointmentId={a.id}
                            therapists={therapists.filter((t) => t.active !== false)}
                            preferredTherapistId={a.preferred_therapist_id ?? null}
                            programmeTherapistId={programmePick?.therapistId ?? null}
                            programmeTherapistFree={!programmePick || programmePick.blocks.length === 0}
                            freeTherapistIds={freeTherapistIds}
                          />
                        )}
                      </div>
                    )}
                    {isUnassigned && !slotPassed && homeVisit && homeVisitAssign}
                    <EditBookingForm
                      appointmentId={a.id}
                      currentTherapistId={a.therapist_id}
                      currentSlotTime={a.slot_time}
                      currentCategoryId={a.category_id}
                      timeZone={a.timezone}
                      therapists={therapists}
                      categories={categories}
                      onSaved={onClose}
                    />
                  </>
                )}
              </div>
            );

  return (
    <OverlayPortal>
      <div
        // backdrop-blur-sm matches the platform-wide pop-up convention (see
        // Modal.tsx) -- every full-page overlay blurs the page behind it, not
        // just dims it.
        className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4"
        onClick={onClose}
      >
        <div
          ref={panelRef}
          {...dialogProps}
          onClick={(e) => e.stopPropagation()}
          className="bg-white rounded-2xl shadow-xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 text-xs"
        >
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 id={titleId} className="font-bold text-lg text-slate-900">
                Session Details
              </h3>
              {a.session_code && (
                <p className="font-mono text-[11px] text-slate-500 mt-0.5">{a.session_code}</p>
              )}
              {programmeTag && (
                <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                  Part of <ProgrammeIdChip tag={programmeTag} size="xs" />
                  <a
                    href={adminScreenHref("programmes", "all", `code:${programmeTag.code}`)}
                    className="font-semibold text-teal-700 hover:underline"
                  >
                    Open programme
                  </a>
                </p>
              )}
            </div>
            <button
              onClick={onClose}
              aria-label="Close"
              className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-2xl leading-none text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
            >
              &times;
            </button>
          </div>

          <div className="space-y-3">
            {refreshing && (
              <div
                role="status"
                data-testid="session-drawer-updating"
                className="flex items-center gap-2 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 font-semibold text-teal-800"
              >
                <i aria-hidden className="fa-solid fa-rotate fa-spin text-[11px]" />
                Updating this session - what you see below may be a few seconds behind.
              </div>
            )}
            {actionError && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-red-700">
                {actionError}
              </div>
            )}

            <div className="flex items-center justify-between flex-wrap gap-2">
              <span
                className={`capitalize font-semibold px-2.5 py-1 rounded-full ${sessionStatusStyle(a.status)}`}
              >
                {a.status}
              </span>
              {a.status === "completed" && a.no_show && (
                <span className={`font-semibold px-2.5 py-1 rounded-full ${sessionStatusStyle(a.status, true)}`}>
                  No-show
                </span>
              )}
              {/* Same one reading as the row on a patient's profile, so the
                  two cannot describe one session differently. */}
              {(() => {
                const pay = describeSessionPayment(a);
                return (
                  <span
                    className={`font-semibold px-2.5 py-1 rounded-full ${PAYMENT_CHIP_TONE[pay.tone]}`}
                  >
                    {pay.label}
                  </span>
                );
              })()}
            </div>

            {isUnassigned && assignSection}

            {(a.pay_later_forgiven_paise ?? 0) > 0 && (
              <p
                className="rounded-lg bg-slate-50 p-2 text-slate-600"
                data-testid="drawer-forgiven-paise"
              >
                {`Settled at its full price. The patient was ₹${formatRupees(a.pay_later_forgiven_paise ?? 0)} short, which was forgiven: a payment under ₹1 short still closes a delivered pay-later session.`}
              </p>
            )}

            <div>
              <p className="text-slate-500">Patient</p>
              <Link
                href={`/admin/dashboard/patients/${a.patient_id}`}
                className="font-bold text-slate-900 hover:text-teal-700 hover:underline transition"
              >
                {patientName}
              </Link>
            </div>

            <div>
              <p className="text-slate-500">Therapist</p>
              {a.therapist_id ? (
                <Link
                  href={`/admin/dashboard/therapists/${a.therapist_id}`}
                  className="font-bold text-slate-900 hover:text-teal-700 hover:underline transition"
                >
                  {therapistName ?? "Unknown"}
                </Link>
              ) : (
                <strong className="text-slate-900">Not yet assigned</strong>
              )}
            </div>

            <div>
              <p className="text-slate-500">Concern / Category</p>
              <p className="font-semibold text-slate-800">
                {a.concern ?? "General Consultation"}
                {categoryTitle && <span className="text-slate-500"> - {categoryTitle}</span>}
              </p>
            </div>

            <div>
              <p className="text-slate-500">Date &amp; time</p>
              {/* The day first: a time on its own reads as today, and this
                  drawer is opened from lists that span months. */}
              {a.slot_time ? (
                <>
                  <p className="font-semibold text-slate-800">
                    {clinicDayParts(a.slot_time).weekday}, {formatClinicDate(a.slot_time)}
                  </p>
                  <p className="text-slate-600">{formatSlotRange(a.slot_time, durationMinutes)}</p>
                </>
              ) : (
                <p className="font-semibold text-slate-800">Time TBD</p>
              )}
            </div>

            {a.meet_link && (
              <div>
                <p className="text-slate-500">Session Meeting</p>
                <JoinSessionButton
                  meetLink={a.meet_link}
                  slotTime={a.slot_time}
                  status={a.status}
                  durationMinutes={durationMinutes}
                  alwaysActive
                />
              </div>
            )}

            <div>
              <p className="text-slate-500">Price</p>
              <p className="font-semibold text-slate-800">
                {priceBreakdown.free ? "Free" : `₹${formatRupees(feePaise)}`}
                {a.payment_status !== "paid" && (
                  <span className="text-slate-500 font-normal"> (estimated)</span>
                )}
                {a.package_purchase_id && (
                  <span className="text-teal-700 font-normal">
                    {" "}
                    • paid via package (no separate Razorpay payment for this session)
                  </span>
                )}
                {a.paid_at && (
                  <span className="text-slate-500 font-normal">
                    {" "}
                    • paid {formatClinicDateTime(a.paid_at)}
                  </span>
                )}
              </p>
              {/* What the figure is made of, so a discounted or free session
                  does not read as a wrong price (sessionPriceBreakdown.ts). */}
              {priceBreakdown.line && (
                <p className="text-slate-600" data-testid="drawer-price-breakdown">
                  {priceBreakdown.line}
                  {priceBreakdown.free ? " · nothing to pay" : ""}
                </p>
              )}
              {canSeeMoney && a.razorpay_payment_id && (
                <p className="mt-1 text-slate-600">
                  <CopyText value={a.razorpay_payment_id} label="Copy payment ID" />
                </p>
              )}
            </div>

            {a.notes && (
              <div>
                <p className="text-slate-500">Notes</p>
                <p className="text-slate-700">{a.notes}</p>
              </div>
            )}

            {a.status === "cancelled" && (
              <div>
                <p className="text-slate-500">Cancellation</p>
                <p className={refundPosition.failed ? "text-red-700" : "text-slate-700"}>
                  {/* The same position the payment chip, the refund panel
                      and the partial-refund form read -- this line used to
                      fall through to "No payment to refund" for every state
                      but processed and not_eligible, including a failed
                      refund on a paid session (QA F-22). */}
                  {describeCancellationRefund(refundPosition, {
                    noRefundDue: a.therapist_payout_paid_at
                      ? "No refund (this session's payout was already settled - cancelled as an admin correction, not a late cancellation)"
                      : a.refund_reason?.trim() || `No refund (cancelled within ${homeVisit ? cancellationWindows.homeVisitHours : cancellationWindows.onlineHours} hours of the slot)`,
                    viaProgramme: !!a.package_purchase_id || !!homeVisit?.home_visit_purchase_id,
                    refundFrom:
                      homeVisit?.home_visit_purchase_id && !homeVisit.refunds_on_cancel
                        ? "the visit's purchase, under Programmes"
                        : undefined,
                  })}
                </p>
                {a.cancellation_reason && (
                  <p className="text-slate-500 mt-0.5">Reason: {a.cancellation_reason}</p>
                )}
              </div>
            )}

            {/* What the patient was told about a delivered session. Clinical,
                so only for a desk that manages Sessions -- Finance reads
                this drawer to reconcile money and the route refuses it. */}
            {canManageSessions && a.status === "completed" && !a.no_show && (
              <div className="pt-3 border-t border-slate-100">
                <AdminSessionSummary appointmentId={a.id} />
              </div>
            )}

            <div className="pt-3 border-t border-slate-100 space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-bold text-slate-800">Ratings and feedback</p>
                <p className="text-[11px] text-slate-500">Neither side sees the other&apos;s</p>
              </div>
              {renderRatingSide("patient")}
              {renderRatingSide("therapist")}
            </div>

            {/* Everything done to this session, by anyone, with filters --
                replaces the reassignment-only history that sat here. See
                src/lib/activityTimeline.ts. The route takes sessions:manage. */}
            {canManageSessions && (
            <div className="pt-3 border-t border-slate-100">
              <ActivityTimeline
                sessionId={a.id}
                title="Session history"
                // Read again whenever the session itself changes underneath
                // it -- every admin action refreshes the row.
                refreshKey={[
                  a.status,
                  a.therapist_id,
                  a.slot_time,
                  a.payment_status,
                  a.no_show,
                  a.refund_status,
                  a.discount_paise,
                  a.pay_later_approval,
                  a.amount_due_paise,
                ].join("|")}
              />
            </div>
            )}

            {!isUnassigned && assignSection}

            {homeVisit && (
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <p className="font-bold text-slate-700">Home visit</p>
                {homeVisit.status !== "cancelled" && homeVisit.status !== "completed" && (
                  <HomeVisitTimeRequestCard visit={homeVisit} canManage={canManageSessions} />
                )}
                <div className="rounded-lg bg-slate-50 p-3 space-y-1">
                  {(() => {
                    const address = visitAddressFromAppointment(homeVisit);
                    const lines = formatAddressBlock(address);
                    const mapsUrl = mapsSearchUrl(address);
                    return (
                      <>
                        {lines.length > 0 ? (
                          lines.map((line) => (
                            <p key={line} className="text-slate-700">
                              {line}
                            </p>
                          ))
                        ) : (
                          <p className="text-red-600">No address on this visit.</p>
                        )}
                        {homeVisit.visit_contact_phone && (
                          <p className="text-slate-600">
                            Call on arrival: {homeVisit.visit_contact_phone}
                          </p>
                        )}
                        {homeVisit.visit_access_notes && (
                          <p className="text-slate-600">
                            <span className="font-semibold text-slate-500">Getting in:</span>{" "}
                            {homeVisit.visit_access_notes}
                          </p>
                        )}
                        <div className="flex items-center gap-3 pt-1">
                          {mapsUrl && (
                            <a
                              href={mapsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[11px] font-semibold text-teal-700 hover:underline"
                            >
                              Open in Maps
                            </a>
                          )}
                          {canManageSessions && (
                            <button
                              onClick={() => setEditingAddress((v) => !v)}
                              className="text-[11px] font-semibold text-slate-600 hover:underline"
                            >
                              {editingAddress ? "Close" : "Edit address"}
                            </button>
                          )}
                        </div>
                      </>
                    );
                  })()}
                </div>

                {editingAddress && (
                  <HomeVisitAddressEditor
                    visit={homeVisit}
                    onDone={() => setEditingAddress(false)}
                  />
                )}

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div>
                    <p className="text-slate-500">Travel fee</p>
                    <p className="font-semibold text-slate-700">
                      {homeVisit.travel_fee_paise
                        ? `₹${formatRupees(homeVisit.travel_fee_paise)}`
                        : "-"}
                    </p>
                    <p className="text-slate-500">Paid to the therapist in full.</p>
                  </div>
                  <div>
                    <p className="text-slate-500">Cash</p>
                    <p className="font-semibold text-slate-700">
                      {homeVisit.cash_collected_at
                        ? `Collected ₹${formatRupees((homeVisit.cash_collected_amount_paise ?? 0))}`
                        : homeVisit.payment_status === "paid"
                          ? "Prepaid"
                          : "Cash on visit, not yet collected"}
                    </p>
                    {homeVisit.cash_collected_at && (
                      <p className="text-slate-500">
                        {homeVisit.cash_remitted_at ? "Remitted" : "Not yet remitted"}
                      </p>
                    )}
                  </div>
                </div>

                {/* A visit still open enough to send someone to. Assignment
                    runs the same route as an online session -- the padding
                    for travel time is applied server-side, not here. */}
                {canManageSessions &&
                  homeVisit.status !== "cancelled" &&
                  homeVisit.status !== "completed" &&
                  (homeVisit.therapist_id || slotPassed) &&
                  homeVisitAssign}
              </div>
            )}

            {/* The same two answers a person's page offers. Every list of
                sessions "never marked done" opens this drawer, and it had
                nowhere to say so. Only once the session has started: the
                routes refuse it earlier. */}
            {canManageSessions && a.status === "confirmed" && !!a.slot_time && slotHasPassed(a, Date.now()) && (
              <div className="pt-3 border-t border-slate-100" data-testid="drawer-close-session">
                <p className="mb-2 font-bold text-slate-700">Did this session happen?</p>
                <div className="flex flex-wrap items-start gap-2">
                  <CompleteSessionButton appointmentId={a.id} slotTime={a.slot_time} />
                  <MarkNoShowButton appointmentId={a.id} slotTime={a.slot_time} />
                </div>
                <p className="mt-1.5 text-[11px] text-slate-500">
                  The therapist is paid for it only once it is marked done.
                </p>
              </div>
            )}

            {canManageSessions && a.status === "completed" && (
              <div className="pt-3 border-t border-slate-100">
                <button
                  onClick={handleReopen}
                  disabled={reopening}
                  className="text-red-600 font-semibold hover:underline disabled:opacity-60"
                >
                  {reopening ? "Reopening..." : "Reopen Session (undo Done)"}
                </button>
                <p className="text-[11px] text-slate-500 mt-1">
                  Reverts to Confirmed and clears any ratings/feedback already submitted.
                </p>
              </div>
            )}

            {/* Discretionary refunds are separate from cancelling on purpose:
                cancelling frees the slot and applies the automatic all-or-
                nothing rule, while this returns money on a session that may
                well still be going ahead. */}
            {/* What has already gone back, above the control that sends
                more. The form knows the figure -- it needs it to cap the
                next refund -- but only as an input; nothing here ever said
                plainly that this session had been refunded, when, or why. */}
            {canSeeMoney && hasRefund(a) && (
              <div className="pt-3 border-t border-slate-100">
                {/* "Refunded" over a "Refund failed" chip was the panel
                    contradicting itself. */}
                <p className="mb-1.5 font-bold text-slate-700">
                  {refundPosition.state === "processed" ? "Refunded" : "Refund"}
                </p>
                <RefundChip row={a} />
                <dl className="mt-2 space-y-1 text-[11px]">
                  {refundPosition.paidPaise > 0 && (
                    <div className="flex gap-2">
                      <dt className="shrink-0 text-slate-500">Refunded so far</dt>
                      <dd className="text-slate-800">
                        ₹{formatRupees(refundPosition.refundedPaise)} of ₹
                        {formatRupees(refundPosition.paidPaise)}
                        {refundPosition.owedBackPaise > 0 &&
                          ` (₹${formatRupees(refundPosition.owedBackPaise)} still to hand back)`}
                      </dd>
                    </div>
                  )}
                  {a.refunded_at && (
                    <div className="flex gap-2">
                      <dt className="text-slate-500">When</dt>
                      <dd className="text-slate-800">{formatClinicDateTime(a.refunded_at)}</dd>
                    </div>
                  )}
                  {a.refund_reason && (
                    <div className="flex gap-2">
                      <dt className="shrink-0 text-slate-500">Reason</dt>
                      <dd className="text-slate-800">{a.refund_reason}</dd>
                    </div>
                  )}
                  {a.refund_id && (
                    <div className="flex gap-2">
                      <dt className="shrink-0 text-slate-500">Razorpay ref</dt>
                      <dd className="font-mono text-slate-600">{a.refund_id}</dd>
                    </div>
                  )}
                </dl>
              </div>
            )}

            {canSeeMoney && a.payment_status === "paid" && (
              <div className="pt-3 border-t border-slate-100">
                <p className="font-bold text-slate-700 mb-1">Refund</p>
                {a.payment_terms !== "pay_later" && !paidInCash && !a.razorpay_payment_id ? (
                  // Paid from a programme: there is no payment on this session to
                  // reverse and the route refuses it. Cash is handed back by a
                  // person, and is recorded by the form below.
                  resendPurchaseId ? (
                    <button
                      type="button"
                      onClick={() => handleResendRefund(resendPurchaseId)}
                      disabled={resendingRefund}
                      className="min-h-11 rounded-lg bg-teal-700 px-4 py-2 text-xs font-bold text-white hover:bg-teal-800 disabled:opacity-60"
                    >
                      {resendingRefund ? "Sending..." : "Send the refund again"}
                    </button>
                  ) : (
                  <p className="text-[11px] text-slate-500" data-testid="refund-offline-note">
                    {homeVisit?.refunds_on_cancel
                      ? a.status === "cancelled"
                        ? "Cancelled too late for a refund. To give the money back anyway, refund the payment in Razorpay."
                        : "This visit was bought on its own: cancelling it in time refunds everything paid for it."
                      : a.refund_status === "processed"
                      ? "Refunded through Razorpay. Nothing is left to send."
                      : homeVisit?.home_visit_purchase_id && homeVisit.payment_method !== "cash"
                      ? "This visit was paid for with its home-visit purchase, so the money is refunded there: open the purchase under Programmes and choose Refund remaining."
                      : a.package_purchase_id
                      ? "This session was paid for with a programme, so the money is refunded there: open it under Programmes."
                      : "There is no payment on this session to refund."}
                  </p>
                  )
                ) : (
                <PartialRefundForm
                  appointmentId={a.id}
                  // From the same position as the cancellation line: what
                  // earlier refunds committed back comes off, a failed
                  // attempt does not.
                  paidPaise={refundPosition.paidPaise}
                  alreadyRefundedPaise={refundPosition.paidPaise - refundPosition.refundablePaise}
                  // A session a trusted patient settled carries no gateway
                  // payment of its own: the money arrived as one payment
                  // covering several sessions, and a pay-later booking never
                  // reaches create-order at all. So the terms are the whole
                  // test here, and the route re-derives it from the column
                  // this drawer does not load.
                  byHand={a.payment_terms === "pay_later" || paidInCash}
                />
                )}
              </div>
            )}

            {canSeeMoney && awaitsPayLaterApproval(a) && (
              <div className="pt-3 border-t border-slate-100">
                <PayLaterApprovalControls
                  appointmentId={a.id}
                  therapistId={a.therapist_id}
                  therapistName={therapistName}
                />
              </div>
            )}

            {/* The other side of the payment from the refund above. A session
                nobody has paid for yet cannot be refunded, and this is the
                lane for the cases that would otherwise be settled off the
                books entirely - a session cut short, a therapist who ran
                late, a patient in real hardship. */}
            {canSeeMoney && a.payment_status !== "paid" && a.status !== "cancelled" && (
              <div className="pt-3 border-t border-slate-100">
                <p className="font-bold text-slate-700 mb-1">Goodwill</p>
                <GoodwillDiscountForm
                  appointmentId={a.id}
                  listPricePaise={a.list_price_paise ?? feePaise}
                  existingDiscountPaise={
                    a.discount_source === "goodwill" ? a.discount_paise ?? 0 : 0
                  }
                  existingReason={a.discount_reason ?? null}
                />
              </div>
            )}

            {canManageSessions && canReassign && (
              <div className="pt-3 border-t border-slate-100">
                <button
                  onClick={handleCancel}
                  disabled={cancelling}
                  className="text-red-600 font-semibold hover:underline disabled:opacity-60"
                >
                  {cancelling ? "Cancelling..." : "Cancel Session"}
                </button>
                {a.payment_status === "paid" && (
                  <p className="text-[11px] text-slate-500 mt-1">
                    {a.razorpay_payment_id
                      ? "Refunds the amount paid via Razorpay as part of cancelling."
                      : homeVisit?.refunds_on_cancel
                        ? "Cancelled in time, refunds everything paid for this visit via Razorpay."
                        : homeVisit?.home_visit_purchase_id && homeVisit.payment_method !== "cash"
                          ? "Cancelled in time, the visit goes back on the patient's programme. No money moves."
                      : paidInCash
                        ? "Paid in cash. Cancelled in time, the money is listed under Money → Payments & refunds → Refunds for you to hand back."
                        : "Nothing is refunded automatically. To give money back, record it under Refund above."}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
        {confirmDialog}
        {promptDialog}
      </div>
    </OverlayPortal>
  );
}
