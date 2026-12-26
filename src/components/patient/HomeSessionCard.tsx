import Link from "next/link";
import JoinSessionButton from "@/components/JoinSessionButton";
import { formatSlotTime } from "@/lib/formatSlotTime";
import { formatSessionWhen } from "@/lib/sessionWhenLabel";

/**
 * The patient's next session, said once, at the top of Home: when, with whom,
 * what for, and the one control it needs. While the call can be joined that is
 * a full-width Join button; before then it is the line saying when the button
 * appears. When the link becomes available is the server's rule and is not
 * decided here.
 */
export default function HomeSessionCard({
  session,
  started,
  joinOpen,
  homeVisit,
  therapistName,
  paymentHold,
}: {
  session: {
    id: string;
    slot_time: string;
    timezone: string | null;
    status: string;
    concern: string | null;
    duration_minutes: number | null;
    therapist_id: string | null;
    meet_link: string | null;
  };
  started: boolean;
  joinOpen: boolean;
  homeVisit: boolean;
  /** Null when nobody is assigned yet. */
  therapistName: string | null;
  /** Unpaid and paid up front: the link stays shut until it is paid. */
  paymentHold: boolean;
}) {
  const eyebrow = started
    ? homeVisit
      ? "Your visit is under way"
      : "Your session has started"
    : joinOpen && !homeVisit
      ? "It's time to join"
      : homeVisit
        ? "Your next home visit"
        : "Your next session";
  const who = session.therapist_id ? `with ${therapistName ?? "your physiotherapist"}` : null;
  return (
    <section
      id="home-join"
      aria-labelledby="home-session-title"
      data-testid="home-session"
      className="scroll-mt-24 rounded-2xl border-2 border-teal-600 bg-gradient-to-br from-teal-50/80 via-white to-white p-5 shadow-sm sm:p-6"
    >
      <p className="text-[13px] font-semibold uppercase tracking-wide text-teal-700">{eyebrow}</p>
      <h2 id="home-session-title" className="mt-1 font-display text-2xl font-bold leading-snug text-slate-900 sm:text-3xl">
        {formatSlotTime(session.slot_time, session.timezone)}
      </h2>
      <p className="mt-1 text-base text-slate-700">
        {[session.concern, who].filter(Boolean).join(" · ") || "Physiotherapy session"}
      </p>
      {session.status === "requested" && !started && (
        <p className="mt-2 flex items-start gap-2 text-sm text-slate-700">
          <i aria-hidden="true" className="fa-solid fa-hourglass-half mt-1 text-[13px] text-amber-600" />
          The clinic is confirming your {session.therapist_id ? "time" : "physiotherapist"}. You&apos;ll see it here - there is nothing to do.
        </p>
      )}
      {!homeVisit && (
        <div className="mt-4" data-testid="home-join-slot">
          <JoinSessionButton
            size="hero"
            meetLink={paymentHold ? null : session.meet_link}
            paymentHold={paymentHold}
            slotTime={session.slot_time}
            status={session.status}
            durationMinutes={session.duration_minutes}
            heroDetail={formatSessionWhen(
              session.slot_time,
              session.duration_minutes ?? 60,
              who ?? "with a physiotherapist"
            )}
          />
        </div>
      )}
      <Link
        href="/patient/dashboard/sessions"
        className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-teal-800 underline-offset-2 hover:underline"
      >
        {started ? "See your sessions" : "Change or cancel"}
        <i aria-hidden="true" className="fa-solid fa-arrow-right text-[11px]" />
      </Link>
    </section>
  );
}
