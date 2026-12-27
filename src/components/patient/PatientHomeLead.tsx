import type { CSSProperties } from "react";
import ProgressLink from "@/components/system/ProgressLink";
import { BOOKING_FROM_DASHBOARD } from "@/components/BookingBackToSessions";
import { PROGRAMME_BOOKING_HREF } from "@/lib/emptyTabAction";
import { formatSlotTime } from "@/lib/formatSlotTime";
import type { HomeProgramme, SameAgain } from "@/lib/patientHomeCards";

export const CHAT_TO_BOOK_HREF = "/patient/dashboard/chat";

const QUIET_LINK =
  "inline-flex min-h-11 items-center rounded font-semibold text-teal-800 underline underline-offset-2 hover:text-teal-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600";

const RING_R = 38;
const RING_LEN = 2 * Math.PI * RING_R;

/**
 * The top of a patient's Home, under the next-session headline: the shortest
 * way to the thing most patients come here to do -- book their next session.
 *
 *  - **My programme**: progress and how many paid sessions are left to book,
 *    one tap to My programme where those are scheduled.
 *  - **Same again?**: the care they last had, with the physiotherapist they
 *    had it with, one tap into the booking wizard with both filled in.
 *
 * One main button at a time. Paid sessions waiting to be booked come before
 * "Same again?", which is then left out; the phone's Book tab and the
 * sidebar are the way to anything else, so Home no longer carries tiles for
 * it. **Chat to book** stays as one quiet link under the card.
 *
 * A patient with neither sees one large booking card: "Book your first
 * session" for someone never seen, "Book your next session" for someone who
 * has been (their past service may simply no longer be offered). With a
 * session already ahead there is no card, only the quiet line.
 */
export default function PatientHomeLead({
  programme,
  sameAgain,
  seenBefore = false,
  hasUpcoming = false,
  visitsLeft = 0,
  planWaiting = false,
}: {
  programme: HomeProgramme | null;
  sameAgain: SameAgain | null;
  /** They have had at least one session: never "your first". */
  seenBefore?: boolean;
  /** A session is booked, or waiting for payment, and shown above: booking
   *  another is a quiet link, never "Book your first session". */
  hasUpcoming?: boolean;
  /** Home visits left to book in a programme they already own. Like paid
   *  sessions, these come before anything that would charge for another. */
  visitsLeft?: number;
  /** Their physiotherapist's plan is waiting for an answer, in its own card
   *  at the top: booking a single session is then the quiet choice. */
  planWaiting?: boolean;
}) {
  const quiet = hasUpcoming || planWaiting;
  const visitsWaiting = visitsLeft > 0 && !(programme && programme.toBook > 0);
  const showSameAgain = !!sameAgain && !visitsWaiting && !(programme && programme.toBook > 0);
  const both = !!programme && showSameAgain;
  const showVisits = visitsWaiting && !hasUpcoming;
  const card = !(visitsWaiting && hasUpcoming) && (!!programme || showSameAgain || showVisits || !quiet);
  const visitsText = `${visitsLeft} home ${visitsLeft === 1 ? "visit" : "visits"} left to book`;
  return (
    <div className="grid gap-x-4 gap-y-2 lg:grid-cols-2" data-testid="home-booking">
      {programme && <ProgrammeCard programme={programme} wide={!both} quiet={quiet} />}
      {showSameAgain && sameAgain && <SameAgainCard sameAgain={sameAgain} wide={!both} delay={both ? 80 : 0} quiet={quiet || sameAgain.upcoming} />}
      {showVisits && (
        <BookingCard
          eyebrow="My programme"
          title={visitsText}
          body="Pick the days that suit you."
          label="Book your next visit"
          href={PROGRAMME_BOOKING_HREF}
        />
      )}
      {!programme && !showSameAgain && !quiet && !showVisits && (
        <BookingCard
          eyebrow={seenBefore ? "When you're ready" : "Start here"}
          title={seenBefore ? "Book your next session" : "Book your first session"}
          body={
            seenBefore
              ? "Pick what you need now and a time. Your Health Profile comes with you."
              : "Pick a time. Your physiotherapist takes it from there."
          }
          label="Book a session"
          href={BOOKING_FROM_DASHBOARD}
        />
      )}
      <p className="flex flex-wrap items-center gap-x-1.5 px-1 text-[15px] text-slate-700 lg:col-span-2">
        {card ? "Rather tap a few answers?" : visitsWaiting ? `${visitsText}.` : "Need another session?"}
        {!card && (
          <>
            <ProgressLink href={visitsWaiting ? PROGRAMME_BOOKING_HREF : BOOKING_FROM_DASHBOARD} className={QUIET_LINK}>
              {visitsWaiting ? "Pick a time" : "Book another"}
            </ProgressLink>
            or
          </>
        )}
        <ProgressLink href={CHAT_TO_BOOK_HREF} className={QUIET_LINK}>
          Chat to book
        </ProgressLink>
      </p>
    </div>
  );
}

/** `quiet` once a session is booked: that one is the main thing on Home, and
 *  two solid teal cards would be two first things. */
function ProgrammeCard({ programme, wide, quiet }: { programme: HomeProgramme; wide: boolean; quiet: boolean }) {
  const done = programme.total > 0 ? programme.completed / programme.total : 0;
  const ringStyle = { "--ring-len": `${RING_LEN}` } as CSSProperties;
  return (
    <section
      aria-labelledby="home-programme-title"
      className={`mr-rise flex flex-col gap-4 rounded-2xl p-5 sm:p-6 ${quiet ? "border border-slate-200 bg-white text-slate-900" : "bg-teal-700 text-white shadow-sm"} ${wide ? "sm:flex-row sm:items-center lg:col-span-2" : ""}`}
    >
      {/* Ring and words stay side by side at every width; only the button
          moves -- beside them on a full-width card, under them on a half. */}
      <div className="flex min-w-0 flex-1 flex-col gap-3 min-[400px]:flex-row min-[400px]:items-center min-[400px]:gap-4">
      <svg width="88" height="88" viewBox="0 0 88 88" aria-hidden="true" className="h-[72px] w-[72px] shrink-0 min-[400px]:h-[88px] min-[400px]:w-[88px]">
        <circle cx="44" cy="44" r={RING_R} fill="none" stroke={quiet ? "var(--chart-grid)" : "rgba(255,255,255,0.18)"} strokeWidth="9" />
        <circle
          className="mr-ring-fill"
          style={ringStyle}
          cx="44"
          cy="44"
          r={RING_R}
          fill="none"
          stroke={quiet ? "var(--chart-brand)" : "#99f6e4"}
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={RING_LEN}
          strokeDashoffset={RING_LEN * (1 - done)}
          transform="rotate(-90 44 44)"
        />
        <text x="44" y="50" textAnchor="middle" fill={quiet ? "var(--chart-ink)" : "#fff"} fontSize="19" fontWeight="800" className="font-display">
          {programme.completed}/{programme.total}
        </text>
      </svg>
      <div className="min-w-0 flex-1">
        <p className={`text-[13px] font-semibold uppercase tracking-wide ${quiet ? "text-teal-700" : "text-teal-100"}`}>My programme</p>
        <h2 id="home-programme-title" className="mt-1 text-xl font-bold leading-snug">
          {programme.title}
        </h2>
        <p className={`mt-1 text-sm ${quiet ? "text-slate-700" : "text-teal-50"}`}>
          {programme.completed} of {programme.total} done
          {programme.therapistName ? ` · with ${programme.therapistName}` : ""}
        </p>
        <p className="mt-1 text-base font-semibold">
          {programme.toBook > 0
            ? `${programme.toBook} paid ${programme.toBook === 1 ? "session" : "sessions"} left to book`
            : programme.scheduled > 0
              ? "Every session is booked"
              : "All sessions used"}
        </p>
      </div>
      </div>
      <ProgressLink
        href="/patient/dashboard/packages"
        className={`inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-white px-5 text-base font-bold text-teal-800 transition hover:bg-teal-50 ${quiet ? "border border-teal-700" : programme.toBook > 0 ? "mr-breathe" : ""}`}
      >
        {programme.toBook > 0 ? "Book your next session" : "See my programme"}
        <i aria-hidden className="fa-solid fa-arrow-right text-sm" />
      </ProgressLink>
    </section>
  );
}

/** `quiet` as for the programme card: with a session already booked, the one
 *  above is the main card and this one only offers another. */
function SameAgainCard({ sameAgain, wide, delay, quiet }: { sameAgain: SameAgain; wide: boolean; delay: number; quiet: boolean }) {
  const first = sameAgain.therapistName?.replace(/^Dr\.?\s+/i, "").split(" ")[0] ?? null;
  return (
    <section
      aria-labelledby="home-same-again-title"
      style={{ "--d": `${delay}ms` } as CSSProperties}
      className={`mr-rise flex flex-col gap-4 rounded-2xl bg-white p-5 sm:p-6 ${quiet ? "border border-slate-200" : "border-2 border-teal-600 shadow-sm"} ${wide ? "lg:col-span-2" : ""}`}
    >
      <div>
        <p className="text-[13px] font-semibold uppercase tracking-wide text-teal-700">{quiet ? "Need another session?" : "Same again?"}</p>
        <h2 id="home-same-again-title" className="mt-1 text-xl font-bold leading-snug text-slate-900">
          {sameAgain.title}
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          {sameAgain.therapistName ? `With ${sameAgain.therapistName} · ` : ""}
          {sameAgain.upcoming ? "You have one on" : "Last time"} {formatSlotTime(sameAgain.lastSlotTime, sameAgain.lastTimezone)}
        </p>
      </div>
      <div className="flex flex-wrap gap-2.5">
        {/* The same weekday and hour, already filled in: Continue, then pay.
            The wizard checks the roster and clears an hour nobody can take. */}
        <ProgressLink
          href={sameAgain.sameTimeHref}
          className={`inline-flex min-h-12 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-5 text-base font-bold transition sm:flex-none ${
            quiet ? "border border-teal-700 bg-white text-teal-800 hover:bg-teal-50" : "mr-breathe bg-teal-700 text-white hover:bg-teal-800"
          }`}
        >
          Same day and time
          <i aria-hidden className="fa-solid fa-arrow-right text-sm" />
        </ProgressLink>
        <ProgressLink
          href={sameAgain.href}
          className="inline-flex min-h-12 flex-1 items-center justify-center whitespace-nowrap rounded-xl border border-slate-300 bg-white px-5 text-base font-semibold text-slate-800 transition hover:border-teal-500 sm:flex-none"
        >
          Another time
        </ProgressLink>
      </div>
      {first && (
        <p className="text-[13px] text-slate-500">
          We ask for {first} again. The clinic confirms who is free at the time you pick.
        </p>
      )}
    </section>
  );
}

function BookingCard({ eyebrow, title, body, label, href }: { eyebrow: string; title: string; body: string; label: string; href: string }) {
  return (
    <section
      aria-labelledby="home-first-booking-title"
      className="mr-rise flex flex-col gap-4 rounded-2xl bg-teal-700 p-5 text-white shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6 lg:col-span-2"
    >
      <div>
        <p className="text-[13px] font-semibold uppercase tracking-wide text-teal-100">
          {eyebrow}
        </p>
        <h2 id="home-first-booking-title" className="mt-1 text-xl font-bold leading-snug">
          {title}
        </h2>
        <p className="mt-1 text-base text-teal-50">
          {body}
        </p>
      </div>
      <ProgressLink
        href={href}
        className="mr-breathe inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-white px-5 text-base font-bold text-teal-800 transition hover:bg-teal-50"
      >
        <i aria-hidden className="fa-solid fa-plus text-sm" />
        {label}
      </ProgressLink>
    </section>
  );
}
