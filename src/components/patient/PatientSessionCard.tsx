import RescheduleSessionButton from "@/components/patient/RescheduleSessionButton";
import { patientRescheduleBlock } from "@/lib/patientReschedule";
import type { ReactNode } from "react";
import Link from "next/link";
import PayNowButton from "@/components/PayNowButton";
import { canResumeInWizard, resumeCheckoutHref } from "@/lib/resumeCheckout";
import CancelSessionButton from "@/components/CancelSessionButton";
import PatientMoveOrCancel from "@/components/patient/PatientMoveOrCancel";
import RequestDifferentTherapistButton from "@/components/patient/RequestDifferentTherapistButton";
import HomeVisitTimeRequestPanel from "@/components/patient/HomeVisitTimeRequestPanel";
import { homeVisitTimeRequestBlock } from "@/lib/homeVisitTimeRequest";
import SessionFeedbackForm from "@/components/SessionFeedbackForm";
import ProgrammeIdChip from "@/components/dashboard/ProgrammeIdChip";
import PackageChip from "@/components/packages/PackageChip";
import JoinSessionButton from "@/components/JoinSessionButton";
import { formatSlotTime } from "@/lib/formatSlotTime";
import { formatClinicDate } from "@/lib/formatDateTime";
import { patientSessionStatus } from "@/lib/sessionRowStatus";
import {
  joinHeldForPayment,
  patientPaymentView,
  unassignedRescueState,
  type SessionActionRow,
} from "@/lib/sessionPatientActions";
import { describeRefundForPatient } from "@/lib/refundState";
import { describeSessionPaymentForPatient } from "@/lib/sessionPaymentState";
import { SESSION_FEE_PAISE, CANCELLATION_FULL_REFUND_HOURS } from "@/lib/pricing";
import { visitAddressFromAppointment, formatAddressBlock, mapsSearchUrl } from "@/lib/formatAddress";
import type { PatientDashboardData } from "@/lib/patientDashboardData";
import { formatRupees } from "@/lib/formatMoney";
import PatientSessionSummary from "@/components/patient/PatientSessionSummary";
import { patientSummaryState, summaryPlanHref } from "@/lib/sessionSummary";

const STATUS_STYLES: Record<string, string> = {
  requested: "text-amber-700 bg-amber-50",
  confirmed: "text-teal-700 bg-teal-50",
  completed: "text-slate-600 bg-slate-100",
  cancelled: "text-red-700 bg-red-50",
};

const NO_SHOW_STYLE = "text-orange-700 bg-orange-50";

/** The columns sessionPatientActions.ts reads, from the dashboard's row. */
export function sessionActionRowOf(
  data: PatientDashboardData,
  a: PatientDashboardData["appointments"][number]
): SessionActionRow {
  const visit = data.visitDetailById.get(a.id);
  return {
    status: a.status,
    no_show: a.no_show,
    therapist_id: a.therapist_id,
    slot_time: a.slot_time,
    payment_status: a.payment_status,
    payment_terms: a.payment_terms ?? null,
    package_purchase_id: a.package_purchase_id ?? null,
    home_visit_purchase_id: visit?.home_visit_purchase_id ?? null,
    visit_mode: visit?.visit_mode ?? "online",
  };
}

// One session card, shared by Your Sessions, Your Home Visits and the
// Calendar's day panel. It was a closure inside the old single-page
// dashboard; now that each of those is its own route it has to be a real
// component, or the three would drift into three subtly different cards.
export function renderPatientSessionCard(
  data: PatientDashboardData,
  a: PatientDashboardData["appointments"][number],
  visit: ReturnType<PatientDashboardData["visitDetailById"]["get"]> | null = null
): ReactNode {
  const { profile, therapistMap, categoryPriceMap, purchaseCodeById, programmeTagByPurchase, adminSettings } = data;
    // The programme this session was drawn from, by its ID and progress
    // (PED_PKG001-2/6): online sessions carry the purchase on the row, home
    // visits on the visit detail.
    const visitPurchaseId = visit?.home_visit_purchase_id ?? null;
    const visitProgramme = visitPurchaseId ? programmeTagByPurchase.get(visitPurchaseId) ?? null : null;
    const patientRefund = describeRefundForPatient(a);
    // One reading of these columns, shared with the admin chip and the
    // therapist's card, so the three cannot describe one session three ways.
    // The patient's own reading, not the admin chip: "Written off" is the
    // clinic's accounting word for having given up on them.
    const payment = describeSessionPaymentForPatient(a);
    const visitAddress = visit ? visitAddressFromAppointment(visit) : null;
    const addressLines = visitAddress ? formatAddressBlock(visitAddress) : [];
    const mapsUrl = visitAddress ? mapsSearchUrl(visitAddress) : null;
    // What there is to do about money, time and the link -- one rule for
    // this card, Home and the routes behind them (sessionPatientActions.ts).
    const actionRow = sessionActionRowOf(data, a);
    const rescue = unassignedRescueState(actionRow, data.nowMs, data.unassignedRescueHours);
    const paymentView = patientPaymentView(actionRow, data.nowMs, data.unassignedRescueHours);
    const joinHeld = joinHeldForPayment(actionRow);
    const isHomeVisit = visit?.visit_mode === "home_visit";
    // Whether the patient may move this session themselves
    // (patientReschedule.ts), judged on the page's request clock; the route
    // re-checks on the debug-aware one. Null means movable.
    const moveBlock = patientRescheduleBlock({
      status: a.status,
      visitMode: visit?.visit_mode ?? null,
      slotTime: a.slot_time,
      nowMs: data.nowMs,
      cutoffHours: adminSettings.patientRescheduleCutoffHours,
      rescheduleCount: a.patient_reschedule_count ?? 0,
      noShow: a.no_show,
    });
    // The clinic asked this patient to pick a new time because the
    // physiotherapist on it can no longer take it (affectedSessions.ts): the
    // cut-off, the one-move limit and the home-visit rule do not apply, and a
    // cancellation is refunded in full -- the same stance as "nobody was
    // confirmed in time", and the same two choices.
    const clinicAsked =
      rescue === "none" &&
      !!a.new_time_requested_at &&
      !!a.therapist_id &&
      (a.status === "requested" || a.status === "confirmed") &&
      !!a.slot_time &&
      Date.parse(a.slot_time) > data.nowMs;
    const cancelProps = {
      appointmentId: a.id,
      paid: a.payment_status === "paid",
      slotTime: a.slot_time,
      refundWindowHours: isHomeVisit
        ? adminSettings.homeVisitCancellationRefundHours
        : adminSettings.onlineCancellationRefundHours,
      payLater: a.payment_terms === "pay_later",
      viaProgramme: Boolean(a.package_purchase_id || visit?.home_visit_purchase_id),
      refundablePaise:
        a.payment_status === "paid"
          ? Math.max(0, (a.amount_paid_paise ?? 0) - (a.refund_amount_paise ?? 0))
          : 0,
      cutoffMinutes: isHomeVisit ? null : adminSettings.patientCancelCutoffMinutes,
      serverNowMs: data.nowMs,
    };
    return (
      <div className="p-4 rounded-xl border border-slate-200 text-sm space-y-3">
        {visit?.visit_mode === "home_visit" && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-2.5 py-1 text-[13px] font-bold uppercase tracking-wide text-teal-700">
            <i className="fa-solid fa-house-medical" /> Home visit
          </span>
        )}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <p className="font-bold text-base text-slate-900">
              {a.concern ?? "General Consultation"}
              {/* Labelled, not a bare code: an unexplained string next to
                  the concern reads as a glitch. Patients are asked for this
                  when they contact the clinic, so it has to be recognisable
                  as something to quote. */}
              {a.session_code && (
                <span
                  className="ml-2 font-normal text-[13px] text-slate-600"
                  title="Quote this reference if you contact the clinic about this session."
                >
                  Ref <span className="font-mono">{a.session_code}</span>
                </span>
              )}
            </p>
            <p className="text-base font-semibold text-slate-800 mt-1">
              {formatSlotTime(a.slot_time, a.timezone)}
              {a.duration_minutes && ` • ${a.duration_minutes} min`}
            </p>
            <p className="text-sm text-slate-600 mt-1">
              Physiotherapist:{" "}
              <span className="text-slate-700">
                {a.therapist_id
                  ? therapistMap.get(a.therapist_id) ?? "Unknown"
                  : "Not yet assigned"}
              </span>
            </p>
            {a.package_purchase_id && (
              <PackageChip
                purchaseId={a.package_purchase_id}
                label={programmeTagByPurchase.get(a.package_purchase_id)?.display ?? purchaseCodeById.get(a.package_purchase_id)}
              />
            )}
            {visitProgramme && (
              <p className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-slate-600">
                Part of <ProgrammeIdChip tag={visitProgramme} size="xs" />
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            {/* A programme session waiting on the clinic's assign says
                "Booked - confirming your physiotherapist" rather than "requested":
                it is paid for and booked, and what is outstanding is the
                clinic's (patientSessionStatus). */}
            <span
              className={`font-semibold px-3 py-1 rounded-full ${
                a.no_show ? NO_SHOW_STYLE : STATUS_STYLES[a.status] ?? "text-slate-600 bg-slate-100"
              }`}
            >
              {patientSessionStatus({
                status: a.status,
                no_show: a.no_show,
                therapist_id: a.therapist_id,
                package_purchase_id: a.package_purchase_id,
                pay_later_approval: a.pay_later_approval,
                payment_status: a.payment_status,
                payment_terms: a.payment_terms,
                home_visit_purchase_id: visit?.home_visit_purchase_id ?? null,
              }).label}
            </span>
            {/* "No refund" is a decision, and it only means anything on a
                cancelled session -- so it stays here, with the window it
                came from on hover. Every other refund state is a fact about
                money and is shown below, whatever the session's status: a
                partial refund on a *completed* session used to appear
                nowhere on this card at all. */}
            {a.status === "cancelled" ? (
              a.refund_status === "not_eligible" && (
                <span
                  className="font-semibold text-slate-600 bg-slate-100 px-3 py-1 rounded-full"
                  title={
                    a.therapist_payout_paid_at
                      ? "No refund - this session's payout was already settled (cancelled as an admin correction, not a late cancellation)"
                      : // The recorded reason names the window that actually
                        // applied: a home visit has its own, and the constant
                        // below is the online one, so this used to quote the
                        // wrong number of hours on every cancelled visit.
                        a.refund_reason?.trim() ||
                        `No refund - cancelled within ${CANCELLATION_FULL_REFUND_HOURS} hours of the slot`
                  }
                >
                  No Refund
                </span>
              )
            ) : payment?.onTerms ? (
              // A session this patient settles afterwards is never a Pay Now
              // button. Two reasons, and the second is the hard one: nothing
              // is owed until it has been delivered, so asking up front is
              // wrong -- and once it IS confirmed on terms, `create-order`
              // refuses it outright, because paying there would mark it paid
              // outside the settlement path and skip the allocation that
              // decides which delivered sessions the money covers. So the
              // button did not merely read wrong, it led nowhere.
              //
              // What it says instead comes from the one module every other
              // surface reads, so this card cannot describe the arrangement
              // in a fourth way. Settling happens from the widget on their
              // Overview, against everything owed at once, not per session.
              <span
                className={`font-semibold px-3 py-1 rounded-full ${
                  payment.tone === "warn"
                    ? "text-amber-700 bg-amber-50"
                    : payment.tone === "good"
                      ? "text-green-700 bg-green-50"
                      : "text-slate-600 bg-slate-100"
                }`}
                title={
                  payment.owed
                    ? "Added to what you owe. Settle it from your dashboard whenever suits you."
                    : "Nothing to pay for this one yet - it is added to what you owe once it has happened."
                }
              >
                {payment.label}
              </span>
            ) : paymentView.kind === "no_action" ? (
              // Unpaid, and nothing to press: the time has passed, the
              // session was completed or cancelled, it is paid at the
              // door, or nobody can be confirmed in time. A Pay button on
              // any of these took money for a session that cannot happen
              // (or already has) -- and create-order now refuses them.
              <span
                data-testid="session-payment-note"
                className={`font-semibold px-3 py-1 rounded-full ${
                  paymentView.tone === "warn" ? "text-amber-800 bg-amber-50" : "text-slate-600 bg-slate-100"
                }`}
              >
                {paymentView.label}
              </span>
            ) : a.payment_status === "unpaid" && a.status === "completed" ? (
              // Delivered and unpaid: the booking wizard's Step 3 is for a
              // session still to come (a time to hold, a lead time), so a
              // completed one pays straight through the gateway sheet.
              <PayNowButton
                appointmentId={a.id}
                name={profile?.full_name ?? ""}
                email={profile?.email ?? ""}
                description={a.concern ?? "Physiotherapy session"}
                amountPaise={
                  a.amount_paid_paise ??
                  (a.category_id ? categoryPriceMap.get(a.category_id) : undefined) ??
                  SESSION_FEE_PAISE
                }
              />
            ) : a.payment_status === "unpaid" &&
              canResumeInWizard({
                visit_mode: data.visitDetailById.get(a.id)?.visit_mode ?? null,
                payment_terms: a.payment_terms ?? null,
                package_purchase_id: a.package_purchase_id ?? null,
                home_visit_purchase_id: data.visitDetailById.get(a.id)?.home_visit_purchase_id ?? null,
              }) ? (
              // An online session finishes in the booking wizard's own Step 3
              // (src/lib/resumeCheckout.ts): the code field, the breakdown and
              // the same Pay button as the first attempt. Paying from this card
              // had no code field, so a patient whose first try failed after
              // applying a code was asked for the full price. No amount on the
              // label: it can change once a code is applied there.
              <Link
                href={resumeCheckoutHref(a.id)}
                data-testid="resume-checkout"
                className="inline-flex min-h-11 items-center bg-teal-700 hover:bg-teal-800 text-white text-base font-semibold px-4 py-2 rounded-lg transition"
              >
                Pay now
              </Link>
            ) : a.payment_status === "unpaid" ? (
              <PayNowButton
                appointmentId={a.id}
                name={profile?.full_name ?? ""}
                email={profile?.email ?? ""}
                description={a.concern ?? "Virtual Physical Therapy Session"}
                amountPaise={
                  a.amount_paid_paise ??
                  (a.category_id ? categoryPriceMap.get(a.category_id) : undefined) ??
                  SESSION_FEE_PAISE
                }
              />
            ) : (
              <span className="font-semibold text-green-700 bg-green-50 px-3 py-1 rounded-full">
                Paid
              </span>
            )}
            {patientRefund.state !== "none" && (
              <span
                className={`font-semibold px-3 py-1 rounded-full ${
                  patientRefund.tone === "bad"
                    ? "text-red-700 bg-red-50"
                    : patientRefund.tone === "warn"
                      ? "text-amber-800 bg-amber-50"
                      : "text-slate-600 bg-slate-100"
                }`}
              >
                {patientRefund.label}
              </span>
            )}
          </div>
        </div>

        {/* The detail behind the pill. "Refunded" with no date is the answer
            that generates the follow-up question -- a patient checking this
            screen is asking when the money went back and why, and has no
            other way to find out. The reason is the clinic's own words from
            the refund, so it is shown as given rather than paraphrased. */}
        {patientRefund.state !== "none" && (patientRefund.at || patientRefund.reason) && (
          <div className="rounded-lg bg-slate-50 p-3 space-y-1">
            {patientRefund.at && (
              <p className="text-slate-600">
                {patientRefund.state === "processed"
                  ? `Refunded on ${formatClinicDate(patientRefund.at)}.`
                  : `Recorded on ${formatClinicDate(patientRefund.at)}.`}
                {patientRefund.state === "processed" &&
                  " It can take a few working days to reach your account."}
              </p>
            )}
            {patientRefund.reason && (
              <p className="text-slate-600">
                <span className="font-semibold text-slate-600">Why:</span> {patientRefund.reason}
              </p>
            )}
          </div>
        )}

        {paymentView.kind === "no_action" && paymentView.note && rescue === "none" && (
          <p className="rounded-lg bg-slate-50 p-3 text-slate-600">{paymentView.note}</p>
        )}

        {/* Nobody confirmed close to its start, or its time has come with
            nobody on it (owner's rule): the clinic missed its side, so the
            patient chooses -- a full refund, or a new time that does not
            count as their one move. Both tell the patient, the clinic, and
            whoever was on it. */}
        {rescue !== "none" && (
          <div
            data-testid="no-therapist-rescue"
            className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2"
          >
            <p className="font-semibold text-amber-900">
              {rescue === "lapsed"
                ? "We couldn't confirm a physiotherapist for this session, so it didn't go ahead."
                : "We haven't been able to confirm a physiotherapist for this session yet."}
            </p>
            <p className="text-amber-900">
              We&apos;re sorry. {a.payment_status === "paid"
                ? a.package_purchase_id || visit?.home_visit_purchase_id
                  ? "You can cancel it and have the session back on your programme, or pick a new time."
                  : "You can cancel it for a full refund, or pick a new time."
                : "You can cancel it - nothing has been charged - or pick a new time."}{" "}
              {rescue === "at_risk" && "If a physiotherapist is confirmed before then, we'll let you know straight away."}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <RescheduleSessionButton
                appointmentId={a.id}
                categoryId={a.category_id}
                leadTimeHours={
                  isHomeVisit ? adminSettings.homeVisitLeadTimeHours : adminSettings.onlineBookingLeadTimeHours
                }
                visitMode={isHomeVisit ? "home_visit" : "online"}
                horizonDays={adminSettings.bookingHorizonDays}
                rescue
              />
              <CancelSessionButton
                appointmentId={a.id}
                paid={a.payment_status === "paid"}
                slotTime={a.slot_time}
                noTherapistInTime
                payLater={a.payment_terms === "pay_later"}
                viaProgramme={Boolean(a.package_purchase_id || visit?.home_visit_purchase_id)}
                refundablePaise={
                  a.payment_status === "paid"
                    ? Math.max(0, (a.amount_paid_paise ?? 0) - (a.refund_amount_paise ?? 0))
                    : 0
                }
                cutoffMinutes={null}
                serverNowMs={data.nowMs}
                label={a.payment_status === "paid" && !a.package_purchase_id && !visit?.home_visit_purchase_id ? "Cancel and refund" : "Cancel session"}
              />
            </div>
          </div>
        )}

        {clinicAsked && (
          <div
            data-testid="clinic-asked-new-time"
            className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2"
          >
            <p className="font-semibold text-amber-900">
              The clinic needs you to pick a new time for this session.
            </p>
            <p className="text-amber-900">
              We&apos;re sorry: the physiotherapist booked for it can no longer take it.{" "}
              {a.payment_status === "paid"
                ? a.package_purchase_id || visit?.home_visit_purchase_id
                  ? "You can pick a new time, or cancel it and have the session back on your programme."
                  : "You can pick a new time, or cancel it for a full refund."
                : "You can pick a new time, or cancel it - nothing has been charged."}{" "}
              Changing the time here does not use up your one free change.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <RescheduleSessionButton
                appointmentId={a.id}
                categoryId={a.category_id}
                leadTimeHours={
                  isHomeVisit ? adminSettings.homeVisitLeadTimeHours : adminSettings.onlineBookingLeadTimeHours
                }
                visitMode={isHomeVisit ? "home_visit" : "online"}
                horizonDays={adminSettings.bookingHorizonDays}
                rescue
              />
              <CancelSessionButton
                appointmentId={a.id}
                paid={a.payment_status === "paid"}
                slotTime={a.slot_time}
                noTherapistInTime
                payLater={a.payment_terms === "pay_later"}
                viaProgramme={Boolean(a.package_purchase_id || visit?.home_visit_purchase_id)}
                refundablePaise={
                  a.payment_status === "paid"
                    ? Math.max(0, (a.amount_paid_paise ?? 0) - (a.refund_amount_paise ?? 0))
                    : 0
                }
                cutoffMinutes={null}
                serverNowMs={data.nowMs}
                label={a.payment_status === "paid" && !a.package_purchase_id && !visit?.home_visit_purchase_id ? "Cancel and refund" : "Cancel session"}
              />
            </div>
          </div>
        )}

        {addressLines.length > 0 && (
          <div className="rounded-lg bg-slate-50 p-3 space-y-1">
            <p className="text-[13px] font-semibold uppercase tracking-wide text-slate-600">
              Your physiotherapist is coming to
            </p>
            {addressLines.map((line: string) => (
              <p key={line} className="text-slate-700">
                {line}
              </p>
            ))}
            {visit?.visit_access_notes && (
              <p className="pt-1 text-slate-600">
                <span className="font-semibold text-slate-600">Getting in:</span>{" "}
                {visit.visit_access_notes}
              </p>
            )}
            {mapsUrl && (
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 pt-1 text-[13px] font-semibold text-teal-700 hover:text-teal-800"
              >
                <i className="fa-solid fa-location-dot" /> View on map
              </a>
            )}
            {visit?.travel_fee_paise !== null && (visit?.travel_fee_paise ?? 0) > 0 && (
              <p className="pt-1 text-[13px] text-slate-600">
                Includes ₹{formatRupees((visit?.travel_fee_paise ?? 0))} travel
              </p>
            )}
          </div>
        )}

        <div className="flex items-center gap-2 flex-wrap">
          {/* A home visit has no Meet link to join -- the therapist is
              travelling to the address above. */}
          {visit?.visit_mode !== "home_visit" && (
            <JoinSessionButton
              size="large"
              // Left out of what is sent while it is held, so the link is
              // never in the page until the session is paid for.
              meetLink={joinHeld ? null : a.meet_link}
              paymentHold={joinHeld}
              slotTime={a.slot_time}
              status={a.status}
              durationMinutes={a.duration_minutes}
            />
          )}
          {/* Moving it themselves: once, up to the clinic's cut-off, video
              sessions only (patientReschedule.ts). Judged on the page's
              request clock; the route re-checks on the debug-aware one. */}
          {rescue === "none" && !clinicAsked && (() => {
            const block = moveBlock;
            if (!block) {
              // Movable: Reschedule and Cancel together, so Cancel can offer
              // "Move it instead" first (PatientMoveOrCancel).
              return (
                <PatientMoveOrCancel
                  reschedule={{
                    appointmentId: a.id,
                    categoryId: a.category_id,
                    leadTimeHours: adminSettings.onlineBookingLeadTimeHours,
                    horizonDays: adminSettings.bookingHorizonDays,
                  }}
                  cancel={cancelProps}
                  cutoffHours={adminSettings.patientRescheduleCutoffHours}
                />
              );
            }
            // A home visit is moved by the clinic, so the patient asks for a
            // new time instead (homeVisitTimeRequest.ts) -- never a bare
            // "message us".
            if (isHomeVisit) {
              return (
                <HomeVisitTimeRequestPanel
                  appointmentId={a.id}
                  categoryId={a.category_id}
                  leadTimeHours={adminSettings.homeVisitLeadTimeHours}
                  horizonDays={adminSettings.bookingHorizonDays}
                  request={a.home_visit_time_request ?? null}
                  canAsk={
                    homeVisitTimeRequestBlock({
                      status: a.status,
                      visitMode: visit?.visit_mode ?? null,
                      slotTime: a.slot_time,
                      nowMs: data.nowMs,
                      noShow: a.no_show,
                    }) === null
                  }
                />
              );
            }
            // No button is not an answer. A live session ahead says why it
            // cannot be moved here (the cut-off, once only, a home visit), so
            // nobody hunts for a Reschedule that is not there.
            const ahead = (a.status === "requested" || a.status === "confirmed") && !!a.slot_time && Date.parse(a.slot_time) > data.nowMs;
            return ahead ? (
              <p data-testid="reschedule-unavailable" className="basis-full text-xs text-slate-600">
                Reschedule isn&apos;t available: {block}
              </p>
            ) : null;
          })()}
          {rescue === "none" && !clinicAsked && moveBlock !== null && (a.status === "requested" || a.status === "confirmed") && (
            <CancelSessionButton {...cancelProps} />
          )}
          {/* Asking for someone else (QA Therapist Assign L7): only tells the
              clinic; who takes the session stays the clinic's decision. */}
          {rescue === "none" &&
            !clinicAsked &&
            !!a.therapist_id &&
            (a.status === "requested" || a.status === "confirmed") &&
            !!a.slot_time &&
            Date.parse(a.slot_time) > data.nowMs && (
              <RequestDifferentTherapistButton
                appointmentId={a.id}
                alreadyRequested={!!a.therapist_change_requested_at}
              />
            )}
        </div>
        {/* What the therapist told them about this session -- never the
            clinician's own note, which this card has no way to read. */}
        {data.summariesRead && (
        <PatientSessionSummary
          state={patientSummaryState({
            session: a,
            viewerId: data.user.id,
            summary: data.summaryByAppointmentId.get(a.id),
            loadFailed: data.summariesLoadFailed,
            therapistName: (() => {
              const authorId = data.summaryByAppointmentId.get(a.id)?.therapist_id ?? a.therapist_id;
              return authorId ? therapistMap.get(authorId) ?? null : null;
            })(),
            planHref: summaryPlanHref(a.id, data.planSourceRows),
          })}
        />
        )}
        {a.status === "completed" && !a.no_show && (
          <SessionFeedbackForm
            appointmentId={a.id}
            role="patient"
            existingRating={a.patient_rating}
            existingFeedback={a.patient_feedback}
            counterpartName={a.therapist_id ? therapistMap.get(a.therapist_id) ?? null : null}
            viewerName={profile?.full_name ?? null}
          />
        )}
      </div>
    );
  }
