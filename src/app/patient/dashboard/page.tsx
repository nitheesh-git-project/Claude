import type { ReactNode } from "react";
import type { Metadata } from "next";
import { paymentCheckWorkingDays } from "@/lib/clinicPromises";
import Link from "next/link";
import PatientDashboardShell from "@/components/patient/PatientDashboardShell";
import DashboardOverview from "@/components/dashboard/DashboardOverview";
import InviteCard from "@/components/patient/InviteCard";
import PayLaterWidget from "@/components/patient/PayLaterWidget";
import GetReadyCard from "@/components/patient/GetReadyCard";
import SessionRecapCard from "@/components/patient/SessionRecapCard";
import { loadPatientDashboard } from "@/lib/patientDashboardData";
import { formatSlotTime } from "@/lib/formatSlotTime";
import PatientHomeLead from "@/components/patient/PatientHomeLead";
import HomeProgressCard from "@/components/patient/HomeProgressCard";
import HomeSessionCard from "@/components/patient/HomeSessionCard";
import { patientGreeting } from "@/lib/patientGreeting";
import { joinWindowIsOpen, patientHomeBlocks, pickHomeSession, type HomeBlockKind } from "@/lib/patientNextStep";
import { noNextSessionHeadline } from "@/lib/patientOverviewCopy";
import { formatSessionWhen } from "@/lib/sessionWhenLabel";
import RateSessionReminder from "@/components/dashboard/RateSessionReminder";
import { sessionToRate } from "@/lib/rateReminder";
import CancelSessionButton from "@/components/CancelSessionButton";
import { sessionActionRowOf } from "@/components/patient/PatientSessionCard";
import { joinHeldForPayment, needsPaymentOnHome } from "@/lib/sessionPatientActions";
import { resumeCheckoutHref } from "@/lib/resumeCheckout";

export const metadata: Metadata = {
  title: "Patient Dashboard",
};

// The dashboard's landing screen. Everything else -- booking, sessions,
// home visits, the calendar, packages, receipts -- is its own route under
// /patient/dashboard/, so the sidebar navigates rather than scroll-spying
// its way down one very long page.
export default async function PatientDashboardPage() {
  const d = await loadPatientDashboard();
  const intakeAnswered = d.intakeAnswered;
  const conditionProfile = d.conditionProfile;
  // Sessions still waiting for the patient to pay, by the same rule as the
  // session card's Pay button (sessionPatientActions.ts): live, ahead, and
  // one the clinic can still run. Each stays on Home until it is paid or
  // cancelled; cancelled, it leaves here and shows as Cancelled in Past.
  const awaitingPayment = d.appointments
    .filter((a) => needsPaymentOnHome(sessionActionRowOf(d, a), d.nowMs, d.unassignedRescueHours))
    .sort((x, y) => Date.parse(x.slot_time ?? "") - Date.parse(y.slot_time ?? ""));
  const awaitingIds = new Set(awaitingPayment.map((a) => a.id));

  // The one session Home shows (patientNextStep.ts). One waiting for payment
  // is left to the payment block, which already says when it is.
  const session = pickHomeSession(d.appointments, d.joinSession, awaitingIds, d.nowMs);
  const sessionIsHomeVisit = !!session && d.visitDetailById.get(session.id)?.visit_mode === "home_visit";
  const sessionStarted = !!session?.slot_time && Date.parse(session.slot_time) <= d.nowMs;
  const joinHeld = session ? joinHeldForPayment(sessionActionRowOf(d, session)) : false;
  const joinOpen =
    !!session &&
    !sessionIsHomeVisit &&
    !joinHeld &&
    joinWindowIsOpen(session.slot_time, d.nowMs, d.adminSettings.joinWindowMinutes);

  const profileOpen =
    d.intakeGate.canEdit &&
    (!conditionProfile || conditionProfile.status === "not_started" || conditionProfile.status === "draft");
  const profileQuestionsLeft = Math.max(0, d.intakeTotal - intakeAnswered);

  // Everything Home asks for, most urgent first; the first one that asks
  // carries "Your next step". Each block appears once.
  const blocks = patientHomeBlocks({
    session: session ? { joinOpen } : null,
    awaitingPayment: awaitingPayment.length,
    payLater: d.payLater ? { asks: !!d.payLater.lastRejection && !d.payLater.pendingDeclaration } : null,
    getReady: d.sessionPrep.status === "ok" ? { asks: !d.sessionPrep.readyAt } : null,
    profileQuestionsLeft: profileOpen ? profileQuestionsLeft : null,
  });

  // The feed is for what the blocks above do not already say.
  const shownAbove = new Set([
    ...(session ? [`appt-${session.id}`] : []),
    ...awaitingPayment.flatMap((a) => [`appt-${a.id}`, `pay-${a.id}`]),
  ]);
  const feed = d.patientFeed.filter((item) => !shownAbove.has(item.id));

  // A completed session not yet rated keeps a card here until it is
  // (rateReminder.ts) -- the most recent first, one at a time.
  const toRate = sessionToRate(d.appointments.map((a) => ({ ...a, rating: a.patient_rating })));
  const rateReminder = toRate
    ? {
        appointmentId: toRate.session.id,
        when: formatSessionWhen(
          toRate.session.slot_time!,
          toRate.session.duration_minutes ?? 60,
          toRate.session.therapist_id
            ? `with ${d.therapistMap.get(toRate.session.therapist_id) ?? "your physiotherapist"}`
            : "with your physiotherapist"
        ),
        counterpartName: toRate.session.therapist_id ? d.therapistMap.get(toRate.session.therapist_id) ?? null : null,
        more: toRate.more,
      }
    : null;

  function renderBlock(kind: HomeBlockKind): ReactNode {
    switch (kind) {
      case "join":
      case "session":
        return (
          <HomeSessionCard
            session={{ ...session!, slot_time: session!.slot_time! }}
            started={sessionStarted}
            joinOpen={joinOpen}
            homeVisit={sessionIsHomeVisit}
            therapistName={session!.therapist_id ? d.therapistMap.get(session!.therapist_id) ?? null : null}
            paymentHold={joinHeld}
          />
        );
      case "pay":
        return (
          <section
            data-testid="home-awaiting-payment"
            aria-labelledby="home-awaiting-payment-title"
            className="rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:p-5"
          >
            <h2 id="home-awaiting-payment-title" className="text-base font-bold text-amber-900">
              {awaitingPayment.length === 1 ? "A session is waiting for payment" : `${awaitingPayment.length} sessions are waiting for payment`}
            </h2>
            <p className="mt-1 text-sm text-amber-900">
              Pay to keep your time. The video link opens once it&apos;s paid. Not going ahead? Cancel it and nothing is charged.
            </p>
            <ul className="mt-3 space-y-2">
              {awaitingPayment.map((a) => (
                <li
                  key={a.id}
                  data-testid="home-awaiting-payment-row"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-3"
                >
                  <span className="min-w-0">
                    <span className="block font-semibold text-slate-900">{a.concern ?? "General Consultation"}</span>
                    <span className="block text-sm text-slate-700">
                      {formatSlotTime(a.slot_time, a.timezone)}
                      {a.therapist_id ? ` · ${d.therapistMap.get(a.therapist_id) ?? "your physiotherapist"}` : ""}
                    </span>
                  </span>
                  <span className="flex flex-wrap items-center gap-2">
                    <Link
                      href={resumeCheckoutHref(a.id)}
                      data-testid="home-pay-now"
                      className="inline-flex min-h-11 items-center rounded-lg bg-teal-700 px-4 text-sm font-semibold text-white transition hover:bg-teal-800"
                    >
                      Pay now
                    </Link>
                    <CancelSessionButton
                      appointmentId={a.id}
                      paid={false}
                      slotTime={a.slot_time}
                      refundWindowHours={d.adminSettings.onlineCancellationRefundHours}
                      cutoffMinutes={d.adminSettings.patientCancelCutoffMinutes}
                      serverNowMs={d.nowMs}
                    />
                  </span>
                </li>
              ))}
            </ul>
          </section>
        );
      case "pay_later":
        return (
          <PayLaterWidget
            owedPaise={d.payLater!.owedPaise}
            sessions={d.payLater!.sessions}
            unallocatedPaise={d.payLater!.unallocatedPaise}
            pendingDeclaration={d.payLater!.pendingDeclaration}
            lastRejection={d.payLater!.lastRejection}
            upcoming={d.payLater!.upcoming}
            razorpayKeyId={process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ?? null}
            // No settings column yet: the default promise (clinicPromises.ts).
            paymentCheckDays={paymentCheckWorkingDays()}
          />
        );
      case "get_ready":
        // From two days before a video session: the few things to have to
        // hand, and "I'm ready" (guided check, phase 2).
        return d.sessionPrep.status === "ok" ? (
          <GetReadyCard
            appointmentId={d.sessionPrep.appointmentId}
            slotTime={d.sessionPrep.slotTime}
            items={d.sessionPrep.list.items}
            readyAt={d.sessionPrep.readyAt}
            questions={d.sessionPrep.questions}
          />
        ) : null;
      case "finish_profile":
        // Only once the record is theirs to write: before the first session
        // the physiotherapist fills it in, and an ask with nothing to do
        // behind it is worse than no ask.
        return (
          <Link
            href="/patient/dashboard/health-profile#your-answers"
            className="flex items-center justify-between gap-4 rounded-2xl border border-teal-200 bg-white p-4 shadow-sm transition hover:border-teal-400 sm:p-5"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-base font-bold text-slate-900">
                {intakeAnswered > 0 ? "Finish your health profile" : "Fill in your health profile"}
              </span>
              <span className="mt-0.5 block text-sm text-slate-700">
                {profileQuestionsLeft} {intakeAnswered > 0 ? "" : "short "}question{profileQuestionsLeft === 1 ? "" : "s"}
                {intakeAnswered > 0 ? " left. Your answers so far are saved." : ", about two minutes. It gives your physiotherapist the full picture."}
              </span>
              {intakeAnswered > 0 && (
                <span aria-hidden="true" className="mt-2.5 block h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-slate-200">
                  <span
                    className="block h-full rounded-full bg-teal-600"
                    style={{ width: `${d.intakeTotal === 0 ? 0 : (intakeAnswered / d.intakeTotal) * 100}%` }}
                  />
                </span>
              )}
            </span>
            <i aria-hidden="true" className="fa-solid fa-arrow-right shrink-0 text-sm text-teal-700" />
          </Link>
        );
    }
  }

  const hasUpcoming = !!session || awaitingPayment.length > 0;
  const booking = (
    <PatientHomeLead programme={d.homeProgramme} sameAgain={d.homeSameAgain} seenBefore={d.homeSeenBefore} hasUpcoming={hasUpcoming} visitsLeft={d.leftToBook - d.unbookedSessionCount} planWaiting={d.suggestedTeaser?.kind === "plan"} />
  );
  const progress = d.sessionsDone > 0 ? <HomeProgressCard sessionsDone={d.sessionsDone} pain={d.homePain} /> : null;

  return (
    <PatientDashboardShell
      data={d}
      leadSuggestion
      title={patientGreeting(d.profile?.full_name, d.appointments.length > 0)}
      // With nothing coming up, the first line says so; with a session, the
      // card under it is the answer.
      subtitle={blocks.some((b) => b.kind === "session" || b.kind === "join" || b.kind === "pay") ? undefined : noNextSessionHeadline(d.bookingHistory)}
    >
      {blocks.length > 0 && (
        <div className="mb-6 space-y-4 [&_#pay-later]:mb-0">
          {blocks.map((block) => (
            <div
              key={block.kind}
              {...(block.isNextStep ? { "data-testid": "patient-next-step", "data-step": block.kind } : {})}
            >
              {/* The session card already opens with "It's time to join". */}
              {block.isNextStep && block.kind !== "join" && (
                <p className="mb-1.5 text-[13px] font-semibold uppercase tracking-wide text-teal-800">Your next step</p>
              )}
              {renderBlock(block.kind)}
            </div>
          ))}
        </div>
      )}

      <RateSessionReminder
        role="patient"
        reminder={rateReminder}
        viewerName={d.profile?.full_name ?? null}
        sessionsHref="/patient/dashboard/sessions"
      />

      {/* The week after a session: what was done and what comes next (P6). */}
      {d.recap && <SessionRecapCard recap={d.recap} />}

      {/* Something waiting on the patient's answer is named by the shell's
          card at the top (SuggestedTeaserBar), and by a line on every other
          screen -- this page used to carry a second, plainer copy. */}

      <DashboardOverview
        // With a session ahead, booking another is the less likely reason to be
        // here, so how they are doing comes first.
        lead={hasUpcoming ? progress ?? booking : booking}
        // No figures: every one of them (paid sessions left, how much of the
        // Health Profile is filled in) is said by the card that acts on it.
        cells={[]}
        brief={hasUpcoming ? (progress ? booking : undefined) : progress ?? undefined}
        feedSubtitle="Newest first."
        feed={feed}
        hideEmptyFeed
        // No Quick actions: sessions, payments and My progress are one tap away
        // in the phone bar or the sidebar, and Home said all three twice.
      />

      {/* Below the overview, deliberately. Somebody's next session and what
          is waiting on them come first; telling a friend is the last thing
          on this screen, not a banner over the top of it. */}
      {d.invite && (
        <div className="mt-8">
          <InviteCard
            code={d.invite.code}
            settings={d.invite.settings}
            invited={d.invite.invited}
            qualified={d.invite.qualified}
            rewardWaitingPaise={d.invite.rewardWaitingPaise}
            claimedSomeoneElses={d.invite.claimedSomeoneElses}
            // You are new exactly once, so the entry field is gone the
            // moment a session has been paid for -- the same test the
            // server applies, said on screen rather than only refused.
            canClaim={!d.appointments.some((a) => a.payment_status === "paid")}
          />
        </div>
      )}
    </PatientDashboardShell>
  );
}
