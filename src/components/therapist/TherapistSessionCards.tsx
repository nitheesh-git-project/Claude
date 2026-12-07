import Link from "next/link";
import FinishSessionButton from "@/components/therapist/FinishSessionButton";
import MarkNoShowButton from "@/components/MarkNoShowButton";
import SessionFeedbackForm from "@/components/SessionFeedbackForm";
import SessionNoteButton from "@/components/therapist/SessionNoteButton";
import JoinSessionButton from "@/components/JoinSessionButton";
import { joinHeldForPayment } from "@/lib/sessionPatientActions";
import CollectCashButton from "@/components/CollectCashButton";
import PackageChip from "@/components/packages/PackageChip";
import ProgrammeIdChip from "@/components/dashboard/ProgrammeIdChip";
import { formatSlotTime } from "@/lib/formatSlotTime";
import { formatAddressBlock, mapsSearchUrl, visitAddressFromAppointment } from "@/lib/formatAddress";
import { isNoteEditable, noteEditHoursLeft } from "@/lib/sessionNotes";
import { carryForwardFrom, previousNoteFor } from "@/lib/noteCarryForward";
import { summaryForDialog } from "@/lib/sessionSummary";
import type { TherapistDashboardData } from "@/lib/therapistDashboardData";
import RevealContactButton from "@/components/therapist/RevealContactButton";
import { maskPhone } from "@/lib/contactMasking";
import { formatRupees } from "@/lib/formatMoney";
import OnboardingGuideButton from "@/components/therapist/OnboardingGuideButton";
import StartGuidedAssessmentLink from "@/components/therapist/StartGuidedAssessmentLink";
import { formatClinicDateTime } from "@/lib/formatDateTime";
import { pickNextUp } from "@/lib/therapistNextUp";

// "Onboarding needed" on the card of a patient nobody has onboarded yet --
// the card is what a therapist has open when the first session starts, and
// that is when onboarding happens. Not on a cancelled card: that session is
// not where it will be done.
function OnboardingStrip({
  d,
  a,
}: {
  d: TherapistDashboardData;
  a: TherapistDashboardData["appointments"][number];
}) {
  if (a.status === "cancelled" || !d.onboardingNeededIds.has(a.patient_id)) return null;
  const first = (d.patientMap.get(a.patient_id)?.full_name ?? "This patient").split(" ")[0];
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2">
      <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-700">
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 font-bold text-amber-800">
          <i className="fa-solid fa-clipboard-question text-[9px]" aria-hidden="true" />
          Onboarding needed
        </span>
        {first}&apos;s Health Profile is locked until you fill it - do it with them in this session.
      </p>
      <div className="mt-1.5 flex flex-wrap items-center gap-3">
        <Link
          href={`/therapist/dashboard/health-profile/${a.patient_id}?start=onboarding`}
          className="rounded-lg bg-teal-700 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-teal-800"
        >
          Fill onboarding in this session
        </Link>
        <OnboardingGuideButton />
      </div>
    </div>
  );
}

const STATUS_BADGE_STYLES: Record<string, string> = {
  requested: "text-amber-700 bg-amber-50",
  confirmed: "text-purple-700 bg-purple-50",
  completed: "text-teal-700 bg-teal-50",
  cancelled: "text-red-700 bg-red-50",
};

// A completed session with no_show=true is otherwise visually identical to
// one that actually happened, so it gets its own badge colour.
const NO_SHOW_STYLE = "text-orange-700 bg-orange-50";

// What the Done button needs to open the finishing note -- the same note
// props the card's note button gets, shared by both card kinds.
function finishProps(d: TherapistDashboardData, a: TherapistDashboardData["appointments"][number]) {
  const note = d.noteByAppointmentId.get(a.id) ?? null;
  return {
    appointmentId: a.id,
    slotTime: a.slot_time,
    patientName: d.patientMap.get(a.patient_id)?.full_name ?? "Patient",
    sessionLabel: formatSlotTime(a.slot_time, a.timezone),
    note,
    editable: !note || isNoteEditable(note, d.nowMs),
    hoursLeft: note ? noteEditHoursLeft(note, d.nowMs) : null,
    patientId: a.patient_id,
    recommendable: d.recommendableRates,
    recommendationCategoryId: a.category_id ?? null,
    recommendationNeedsApproval: d.carePlanRequiresApproval,
    recommendationAwaitingClinic: d.patientsAwaitingClinic.has(a.patient_id),
    summary: summaryForDialog(d.summaryByAppointmentId.get(a.id), d.summariesLoadFailed, d.nowMs),
    homeExercisePrefill: d.homeExercisePrefillByPatientId.get(a.patient_id) ?? null,
    carryForward: note ? null : carryForwardFrom(previousNoteFor(d.sessionNotes, a.patient_id, a.id)),
    serverNowMs: d.nowMs,
  };
}

/**
 * The Overview's "Next up" (B9): the session in progress (until half an hour
 * after its end, time for the note) or else the next one, as a card with
 * what can be done with it now - Join and Start guided check decide in
 * the browser on the debug clock and render only inside the join window,
 * Done only for a confirmed session that has started, the chart always. The
 * time is the clinic's (formatDateTime), never the runtime's.
 */
export function renderTherapistNextUp(d: TherapistDashboardData) {
  const pick = pickNextUp(d.appointments, d.nowMs);
  if (!pick) return null;
  const a = pick.appointment;
  const name = d.patientMap.get(a.patient_id)?.full_name ?? "A patient";
  const isHomeVisit = a.visit?.visit_mode === "home_visit";
  const started = !!a.slot_time && Date.parse(a.slot_time) <= d.nowMs;
  return (
    <div data-testid="next-up" className="space-y-3 font-sans text-base font-normal">
      <div>
        <p className="text-[13px] font-semibold uppercase tracking-wide text-teal-700">{pick.phase === "now" ? "Now" : "Next up"}</p>
        <p className="font-display text-lg font-bold leading-snug text-slate-900 sm:text-xl">
          {name} · {formatClinicDateTime(a.slot_time)}
        </p>
        <p className="text-sm text-slate-700">
          {[a.concern, isHomeVisit ? "Home visit" : "Video", a.status === "requested" ? "Waiting for the clinic to confirm" : null].filter(Boolean).join(" · ")}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!isHomeVisit && (
          <JoinSessionButton meetLink={a.meet_link} slotTime={a.slot_time} status={a.status} durationMinutes={a.duration_minutes} />
        )}
        {!isHomeVisit && (
          <StartGuidedAssessmentLink patientId={a.patient_id} appointmentId={a.id} slotTime={a.slot_time} status={a.status} noShow={!!a.no_show} />
        )}
        {a.status === "confirmed" && started && <FinishSessionButton {...finishProps(d, a)} />}
        {/* First session with a patient nobody has onboarded: the way in is
            the onboarding itself, done with them now, not a profile that
            says it is locked. */}
        {d.onboardingNeededIds.has(a.patient_id) && a.status !== "cancelled" ? (
          <Link
            href={`/therapist/dashboard/health-profile/${a.patient_id}?start=onboarding`}
            data-testid="next-up-onboarding"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 text-sm font-semibold text-amber-900 hover:border-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
          >
            <i aria-hidden className="fa-solid fa-clipboard-question text-xs" />
            Fill onboarding now
          </Link>
        ) : (
          <Link
            href={`/therapist/dashboard/health-profile/${a.patient_id}`}
            className="inline-flex min-h-[44px] items-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-slate-900 hover:border-teal-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
          >
            Health Profile
          </Link>
        )}
      </div>
    </div>
  );
}

// The two session cards a therapist sees -- a video consultation and a
// home visit. They were closures inside the old single-page dashboard;
// now that Assigned Sessions, Home Visits and the Calendar are separate
// routes they have to be real components, or the three would drift.
export function renderTherapistSessionCard(
  d: TherapistDashboardData,
  a: TherapistDashboardData["appointments"][number]
) {
  const {
    patientMap,
    noteByAppointmentId,
    nowMs: nowMsForOverview,
    recommendableRates,
    patientsAwaitingClinic,
    carePlanRequiresApproval,
  } = d;
    const patient = patientMap.get(a.patient_id);
    return (
      <div className="p-4 rounded-xl border border-slate-200 text-xs space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <p className="font-bold text-slate-900">
              {patient?.full_name ?? "Unknown patient"}
            </p>
            <p className="text-slate-500">
              {patient?.phoneMasked && patient.phone ? (
                <RevealContactButton appointmentId={a.id} masked={patient.phone} />
              ) : (
                patient?.phone || "No contact on file"
              )}
            </p>
            {a.patient_id && (
              <Link
                href={`/therapist/dashboard/health-profile/${a.patient_id}`}
                className="inline-block mt-1 text-[11px] font-semibold text-teal-700 hover:text-teal-800"
              >
                View Health Profile →
              </Link>
            )}
          </div>
          <span
            className={`capitalize font-semibold px-3 py-1 rounded-full ${
              a.no_show ? NO_SHOW_STYLE : STATUS_BADGE_STYLES[a.status] ?? "text-slate-600 bg-slate-100"
            }`}
          >
            {a.no_show ? "No-Show" : a.status}
          </span>
        </div>
        <p className="font-bold text-sm text-slate-900">
          {a.concern ?? "General Consultation"}
          {a.session_code && (
            <span className="ml-2 font-mono font-normal text-[11px] text-slate-500">
              {a.session_code}
            </span>
          )}
        </p>
        <p className="text-sm text-slate-500">
          {formatSlotTime(a.slot_time, a.timezone)}
          {a.duration_minutes && ` • ${a.duration_minutes} min`}
        </p>
        {a.notes && (
          <p className="text-slate-500">
            <span className="font-semibold text-slate-500">Notes:</span> {a.notes}
          </p>
        )}
        {a.package_purchase_id && (
          <PackageChip
            purchaseId={a.package_purchase_id}
            label={d.programmeTagByAppointment.get(a.id)?.display ?? null}
          />
        )}
        <OnboardingStrip d={d} a={a} />
        {/* The patient's link stays shut until they pay (joinHeldForPayment);
            saying so here saves the therapist waiting in an empty call. */}
        {(a.status === "requested" || a.status === "confirmed") &&
          joinHeldForPayment({
            status: a.status,
            therapist_id: d.user?.id ?? "self",
            slot_time: a.slot_time,
            payment_status: a.payment_status,
            payment_terms: a.payment_terms ?? null,
            package_purchase_id: a.package_purchase_id ?? null,
            home_visit_purchase_id: a.visit?.home_visit_purchase_id ?? null,
            visit_mode: a.visit?.visit_mode ?? "online",
          }) && (
            <p data-testid="therapist-patient-unpaid" className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">
              Not paid yet. The patient&apos;s video link opens once they pay; the clinic follows up if they don&apos;t.
            </p>
          )}
        <div className="flex items-center gap-2 flex-wrap">
          <JoinSessionButton
            meetLink={a.meet_link}
            slotTime={a.slot_time}
            status={a.status}
            durationMinutes={a.duration_minutes}
          />
          {/* The guided check: the cockpit for this session, from
              the moment the join window opens. The route behind it makes the
              same started-session check, so this only decides whether the
              door is shown. */}
          <StartGuidedAssessmentLink
            patientId={a.patient_id}
            appointmentId={a.id}
            slotTime={a.slot_time}
            status={a.status}
            noShow={!!a.no_show}
          />
          {/* Done opens the note (with the Pain Map); saving it is what
              finishes the session, so a confirmed card has no separate
              note button. */}
          {/* No Show rides beside Done in one unbreakable pair: the Join
              button's label changes with the time left to the slot, and a
              long one pushed No Show under Done (FS-002). Done's "not yet"
              note still takes a row of its own in this flex, under them. */}
          {a.status === "confirmed" && (
            <FinishSessionButton
              {...finishProps(d, a)}
              beside={<MarkNoShowButton appointmentId={a.id} slotTime={a.slot_time} />}
            />
          )}
          {/* The note lives on the card, not behind the patient's chart:
              the moment a therapist can write an accurate note is the
              moment they finish and are still looking at the session. */}
          {!a.no_show && a.status === "completed" && (
              <SessionNoteButton
                appointmentId={a.id}
                patientName={patient?.full_name ?? "Patient"}
                sessionLabel={formatSlotTime(a.slot_time, a.timezone)}
                note={noteByAppointmentId.get(a.id) ?? null}
                editable={
                  !noteByAppointmentId.has(a.id) ||
                  isNoteEditable(noteByAppointmentId.get(a.id)!, nowMsForOverview)
                }
                hoursLeft={
                  noteByAppointmentId.has(a.id)
                    ? noteEditHoursLeft(noteByAppointmentId.get(a.id)!, nowMsForOverview)
                    : null
                }
                patientId={a.patient_id}
                sessionCompleted={a.status === "completed"}
                // Every condition the clinic prices, starting on this
                // session's own.
                recommendable={recommendableRates}
                recommendationCategoryId={a.category_id ?? null}
                recommendationNeedsApproval={carePlanRequiresApproval}
                recommendationAwaitingClinic={patientsAwaitingClinic.has(a.patient_id)}
                homeExercisePrefill={d.homeExercisePrefillByPatientId.get(a.patient_id) ?? null}
                carryForward={
                  noteByAppointmentId.has(a.id) ? null : carryForwardFrom(previousNoteFor(d.sessionNotes, a.patient_id, a.id))
                }
                summary={summaryForDialog(
                  d.summaryByAppointmentId.get(a.id),
                  d.summariesLoadFailed,
                  nowMsForOverview
                )}
              />
            )}
        </div>
        {a.status === "completed" && !a.no_show && (
          <SessionFeedbackForm
            appointmentId={a.id}
            role="therapist"
            existingRating={a.therapist_rating}
            existingFeedback={a.therapist_feedback}
            counterpartName={patient?.full_name ?? null}
            viewerName={d.profile?.full_name ?? null}
          />
        )}
      </div>
    );
  }

  // The home-visit twin of renderAppointmentCard. A separate function
  // rather than branches inside that one: almost every line differs (an
  // address block and a map link instead of a Join button, a cash badge,
  // no Meet link at all), and interleaving the two would make both harder
  // to read than having them side by side.
export function renderTherapistHomeVisitCard(
  d: TherapistDashboardData,
  a: TherapistDashboardData["appointments"][number]
) {
  const {
    patientMap,
    homeVisitPerVisitFeeByPurchaseId,
  } = d;
    const patient = patientMap.get(a.patient_id);
    const visit = a.visit;
    const visitAddress = visit ? visitAddressFromAppointment(visit) : null;
    const addressLines = visitAddress ? formatAddressBlock(visitAddress) : [];
    const mapsUrl = visitAddress ? mapsSearchUrl(visitAddress) : null;
    // The number to ring at the door, which may deliberately differ from
    // the account holder's -- an elderly patient's booking is often made
    // by a relative.
    // patient.phone arrives already masked from the loader, so only the
    // door number -- which is snapshotted in plaintext on the appointment --
    // gets masked here. Masking an already-masked string would leave three
    // dots and no tail.
    const callNumber = visit?.visit_contact_phone
      ? patient?.phoneMasked
        ? maskPhone(visit.visit_contact_phone).masked
        : visit.visit_contact_phone
      : patient?.phone || null;
    // An unpaid home visit is a cash-at-the-door booking by definition:
    // the prepaid path marks the appointment paid at creation, so anything
    // still unpaid here is money the therapist collects on arrival.
    // ...unless the patient is one the clinic has agreed to be paid
    // afterwards, where unpaid is the arrangement working rather than money
    // to collect. Chasing a trusted patient at the door for a bill that is
    // the clinic's to settle is exactly what the platform's own
    // communication rules exist to prevent -- and on a video session there
    // is no door.
    const onTerms = a.payment_terms === "pay_later";
    const cashDue = a.payment_status !== "paid" && !visit?.cash_collected_at && !onTerms;

    return (
      <div className="p-4 rounded-xl border border-slate-200 text-xs space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <p className="font-bold text-slate-900">{patient?.full_name ?? "Unknown patient"}</p>
            {/* The door number is masked like any other, and revealed the
                same way -- but its window is the whole day of the visit
                rather than a join window, since ringing from the gate is
                normal practice and does not happen fifteen minutes
                either side of a slot. */}
            {callNumber ? (
              patient?.phoneMasked ? (
                <RevealContactButton appointmentId={a.id} masked={callNumber} />
              ) : (
                <a href={`tel:${callNumber}`} className="text-teal-700 font-semibold hover:underline">
                  {callNumber}
                </a>
              )
            ) : (
              <p className="text-slate-500">No contact on file</p>
            )}
            {a.patient_id && (
              <Link
                href={`/therapist/dashboard/health-profile/${a.patient_id}`}
                className="inline-block mt-1 text-[11px] font-semibold text-teal-700 hover:text-teal-800"
              >
                View Health Profile →
              </Link>
            )}
          </div>
          <span
            className={`capitalize font-semibold px-3 py-1 rounded-full ${
              a.no_show ? NO_SHOW_STYLE : STATUS_BADGE_STYLES[a.status] ?? "text-slate-600 bg-slate-100"
            }`}
          >
            {a.no_show ? "No-Show" : a.status}
          </span>
        </div>

        <p className="font-bold text-sm text-slate-900">
          {a.concern ?? "Home Physiotherapy Visit"}
          {a.session_code && (
            <span className="ml-2 font-mono font-normal text-[11px] text-slate-500">
              {a.session_code}
            </span>
          )}
        </p>
        {d.programmeTagByAppointment.get(a.id) && (
          <p className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
            Part of <ProgrammeIdChip tag={d.programmeTagByAppointment.get(a.id)!} size="xs" />
          </p>
        )}
        <p className="text-sm text-slate-500">
          {formatSlotTime(a.slot_time, a.timezone)}
          {a.duration_minutes && ` • ${a.duration_minutes} min`}
        </p>

        {addressLines.length > 0 && (
          <div className="rounded-lg bg-slate-50 p-3 space-y-1">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Address
            </p>
            {addressLines.map((line) => (
              <p key={line} className="text-slate-700">
                {line}
              </p>
            ))}
            {visit?.visit_access_notes && (
              <p className="text-slate-600 pt-1">
                <span className="font-semibold text-slate-500">Getting in:</span>{" "}
                {visit.visit_access_notes}
              </p>
            )}
            {mapsUrl && (
              <a
                href={mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 pt-1 text-[11px] font-semibold text-teal-700 hover:text-teal-800"
              >
                <i className="fa-solid fa-location-dot" /> Open in Maps
              </a>
            )}
          </div>
        )}

        {a.notes && (
          <p className="text-slate-500">
            <span className="font-semibold text-slate-500">Notes:</span> {a.notes}
          </p>
        )}

        {cashDue && (
          <div className="rounded-lg bg-amber-50 px-3 py-2">
            <p className="mb-2 font-semibold text-amber-800">
              <i className="fa-solid fa-indian-rupee-sign mr-1.5" />
              Collect payment at the door
            </p>
            <CollectCashButton
              appointmentId={a.id}
              amountPaise={
                (visit?.home_visit_purchase_id
                  ? homeVisitPerVisitFeeByPurchaseId.get(visit.home_visit_purchase_id) ?? 0
                  : 0) + Math.max(0, visit?.travel_fee_paise ?? 0)
              }
            />
          </div>
        )}
        {visit?.cash_collected_at && (
          <p className="text-teal-700 font-semibold">
            <i className="fa-solid fa-circle-check mr-1.5" />
            Cash collected
            {visit.cash_collected_amount_paise
              ? ` - ₹${formatRupees(visit.cash_collected_amount_paise)}`
              : ""}
          </p>
        )}

        <OnboardingStrip d={d} a={a} />

        {/* No JoinSessionButton: there is nothing to join, the therapist is
            travelling to the address above. */}
        {a.status === "confirmed" && (
          <div className="flex items-center gap-2 flex-wrap">
            <FinishSessionButton
              {...finishProps(d, a)}
              beside={<MarkNoShowButton appointmentId={a.id} slotTime={a.slot_time} />}
            />
          </div>
        )}

        {a.status === "completed" && !a.no_show && (
          <SessionFeedbackForm
            appointmentId={a.id}
            role="therapist"
            existingRating={a.therapist_rating}
            existingFeedback={a.therapist_feedback}
            counterpartName={patient?.full_name ?? null}
            viewerName={d.profile?.full_name ?? null}
          />
        )}
      </div>
    );
  }

  // Same computation as the root layout's own showDebugNav -- duplicated
  // here (rather than threaded through props from a layout) because this
  // page hides the shared Navbar entirely and needs the same dev-only-bar
  // offset for its own fixed sidebar. See DashboardShell's offsetTop prop.
