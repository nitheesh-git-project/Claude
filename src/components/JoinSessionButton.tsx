"use client";

import { useEffect, useState } from "react";
import { debugNow } from "@/lib/debugNow";
import { useJoinWindow } from "@/lib/joinWindowContext";
import { BASE_DURATION_MINUTES } from "@/lib/pricing";
import { formatClinicDate, formatClinicDateShort, formatClinicTime } from "@/lib/formatDateTime";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/lib/toast";

/**
 * The signed-in person's name, as this app has it. Google Meet gives no
 * supported way to pre-fill a guest's name from a link -- somebody not
 * signed in to Google always meets Meet's own "What's your name?" box -- so
 * Join copies this to the clipboard and says so, and the box is one paste.
 */
function useJoinName(): string | null {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const supabase = createClient();
    void (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.user || !active) return;
      const { data } = await supabase.from("profiles").select("full_name").eq("id", session.user.id).maybeSingle();
      const full = typeof data?.full_name === "string" ? data.full_name.trim() : "";
      if (active && full) setName(full);
    })();
    return () => {
      active = false;
    };
  }, []);
  return name;
}

export default function JoinSessionButton({
  meetLink,
  slotTime,
  status,
  durationMinutes,
  alwaysActive = false,
  size = "default",
  heroDetail,
  paymentHold = false,
  quiet = false,
}: {
  /** The therapist's cards: a button only while it can be pressed. Before the
   *  window it is one line saying when it opens, and once the session is
   *  finished or cancelled nothing, since the card's status says so.
   *  "near" leaves the line out too until the session is within half a day:
   *  on a list, "opens at 1:45 am" under a session next week says nothing. */
  quiet?: boolean | "near";
  /** Unpaid, paid up front: the link stays shut until it is paid
   *  (joinHeldForPayment, sessionPatientActions.ts). The page also leaves
   *  the link out of what it sends, so this is the words, not the lock. */
  paymentHold?: boolean;
  /** `large`: the patient's session card - a 48px button with 16px text.
   *  `hero`: the patient Home headline - one full-width 56px teal "Join your
   *  video call" while the window is open, and before it "Your join button
   *  appears here at 5:45 pm". The rule for when the link becomes available
   *  is the server's and is not changed by either. */
  size?: "default" | "large" | "hero";
  /** Hero only: the line under the button, for example "with Dr Rao -
   *  6:00 pm". Built by the caller from the session, in the clinic's zone. */
  heroDetail?: string;
  meetLink: string | null | undefined;
  slotTime: string | null | undefined;
  status: string;
  durationMinutes?: number | null;
  // Set only on admin's own render sites (All Sessions, the Calendar tab,
  // SessionDetailDrawer, ProfileSessionList -- every one of these is
  // exclusively an admin-context component) -- an admin should always be
  // able to check/join a session's Meet call, so their button ignores the
  // Feature Control join-window entirely (both the before-slot and
  // after-slot boundaries). Patient/therapist/hospital call sites leave this
  // at its default false.
  //
  // It does *not* exempt them from the completed cutoff below: a session an
  // hour past its start reads the same way on every screen it appears on,
  // admin's included.
  alwaysActive?: boolean;
}) {
  const { beforeMinutes, afterMinutes, completedAfterMinutes } = useJoinWindow();
  const joinName = useJoinName();
  const { show } = useToast();

  // Opened first and synchronously, so no pop-up blocker sees it as
  // unprompted; the copy follows.
  function openMeet(link: string) {
    window.open(link, "_blank", "noopener,noreferrer");
    if (!joinName || !navigator.clipboard?.writeText) return;
    navigator.clipboard.writeText(joinName).then(
      () => show(`"${joinName}" is copied. If Google Meet asks your name, paste it.`),
      () => {}
    );
  }
  const nameLine = joinName
    ? `If Google Meet asks your name, paste it - we copy "${joinName}" when you join.`
    : "Sign in to Google if asked.";
  const beforeMs = beforeMinutes * 60 * 1000;
  const afterMs = afterMinutes * 60 * 1000;
  const completedAfterMs = completedAfterMinutes * 60 * 1000;
  const durationMs = (durationMinutes ?? BASE_DURATION_MINUTES) * 60 * 1000;
  const slotTimeMs = slotTime ? new Date(slotTime).getTime() : null;

  function computeJoinable(ms: number | null) {
    if (alwaysActive || ms === null) return true;
    const now = debugNow();
    return now >= ms - beforeMs && now <= ms + durationMs + afterMs;
  }

  // Measured from slot_time rather than from the end of the duration:
  // "an hour after the appointment" is how this is set and read, and a
  // duration that varies per package shouldn't quietly move the line.
  function computeCompleted(ms: number | null) {
    if (ms === null) return false;
    return debugNow() >= ms + completedAfterMs;
  }

  // Lazy initializer -- read once on mount rather than on every render
  // (satisfies the "no impure calls during render" rule), mirroring the
  // one-time Date.now() read already used in ProfileSessionList.
  // Whether the join window has opened at all -- unlike isJoinable, it does
  // not flip back when the window closes. Only the no-link line reads it:
  // "you can join from 5:45 PM" is wrong the moment 5:45 has passed.
  function computeOpened(ms: number | null) {
    return ms !== null && debugNow() >= ms - beforeMs;
  }

  // The clinic-zone date as of mount, so the hero can say "on 28 Oct" when the
  // button opens on another day than today (read once, not during render).
  const [todayLabel] = useState(() => formatClinicDate(debugNow()));
  const [isNear] = useState(() => slotTimeMs !== null && slotTimeMs - debugNow() < 12 * 3_600_000);
  const [isJoinable, setIsJoinable] = useState(() => computeJoinable(slotTimeMs));
  const [isPastCutoff, setIsPastCutoff] = useState(() => computeCompleted(slotTimeMs));
  const [hasOpened, setHasOpened] = useState(() => computeOpened(slotTimeMs));

  // Re-derive immediately (during render, not in an effect) if this same
  // mounted instance receives a new slotTime -- e.g. an admin reschedule
  // followed by router.refresh() re-renders the same row (same key={a.id})
  // with fresh props rather than remounting. Without this, a button already
  // active would wrongly stay active/inactive after being rescheduled, and a
  // session moved to a new time would keep reading as completed.
  const [trackedSlotTimeMs, setTrackedSlotTimeMs] = useState(slotTimeMs);
  if (slotTimeMs !== trackedSlotTimeMs) {
    setTrackedSlotTimeMs(slotTimeMs);
    setIsJoinable(computeJoinable(slotTimeMs));
    setIsPastCutoff(computeCompleted(slotTimeMs));
    setHasOpened(computeOpened(slotTimeMs));
  }

  useEffect(() => {
    if (alwaysActive || slotTimeMs === null) return;
    const openMs = slotTimeMs - beforeMs;
    const closeMs = slotTimeMs + durationMs + afterMs;
    const now = debugNow();
    // One-time timer, not a recurring interval -- this codebase has no
    // existing setInterval usage. isJoinable only ever has one upcoming
    // transition: currently-joinable can only flip to not-joinable at
    // closeMs, and currently-not-joinable can only flip to joinable at
    // openMs -- but only if openMs is still ahead of us. A session already
    // past closeMs is not-joinable with no boundary left to wait for; if
    // this scheduled a timer off openMs (in the past) like the closeMs case
    // does, Math.max(0, ...) would clamp it to 0 and immediately flip the
    // button back on right after it correctly rendered disabled.
    if (isJoinable) {
      const timer = setTimeout(() => setIsJoinable(false), Math.max(0, closeMs - now));
      return () => clearTimeout(timer);
    }
    if (now < openMs) {
      const timer = setTimeout(() => setIsJoinable(true), openMs - now);
      return () => clearTimeout(timer);
    }
  }, [isJoinable, slotTimeMs, beforeMs, durationMs, afterMs, alwaysActive]);

  // Its own timer, and its own effect, because this boundary is crossed on
  // every surface (alwaysActive included) and only ever in one direction:
  // once past, there is nothing left to wait for. A dashboard left open
  // across the cutoff relabels itself rather than offering a call to a
  // session that is over.
  useEffect(() => {
    if (isPastCutoff || slotTimeMs === null) return;
    const completedAtMs = slotTimeMs + completedAfterMs;
    const timer = setTimeout(
      () => setIsPastCutoff(true),
      Math.max(0, completedAtMs - debugNow())
    );
    return () => clearTimeout(timer);
  }, [isPastCutoff, slotTimeMs, completedAfterMs]);

  // The no-link line's one transition: from "you can join from 5:45 PM" to
  // "the link isn't ready yet" at 5:45. Its own timer because isJoinable's
  // is skipped on admin surfaces, and this one only ever fires once.
  useEffect(() => {
    if (hasOpened || slotTimeMs === null) return;
    const timer = setTimeout(
      () => setHasOpened(true),
      Math.max(0, slotTimeMs - beforeMs - debugNow())
    );
    return () => clearTimeout(timer);
  }, [hasOpened, slotTimeMs, beforeMs]);

  // When the Join button opens, as a clock time in the clinic's zone -- "at
  // 5:45 PM" answers "when do I get my link?" without arithmetic.
  const opensAt =
    slotTimeMs === null ? null : formatClinicTime(new Date(slotTimeMs - beforeMs));

  if (paymentHold && (status === "requested" || status === "confirmed") && !isPastCutoff) {
    return (
      <span
        role="status"
        data-testid="join-held-for-payment"
        className={`inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 font-semibold text-amber-900 ${
          size === "hero" ? "w-full justify-center rounded-xl px-4 py-3 text-base" : size === "large" ? "text-sm" : "text-[13px]"
        }`}
      >
        <i className="fa-solid fa-lock text-[13px]" aria-hidden="true" />
        Pay for this session to unlock the video link.
      </span>
    );
  }

  if (size === "hero") {
    const upcomingSession = (status === "requested" || status === "confirmed") && !isPastCutoff;
    if (!upcomingSession || !opensAt) return null;
    if (!meetLink && hasOpened) {
      // The window is open and there is no link: something to act on, said
      // in the same big type as the button it stands in for.
      return (
        <span
          role="status"
          className="block rounded-xl bg-amber-50 px-4 py-3 text-base font-semibold text-amber-900"
        >
          {status === "requested"
            ? "No physiotherapist is confirmed for this session yet - please contact the clinic."
            : "Your video link isn't ready yet - it will appear here. If it doesn't in a few minutes, contact the clinic."}
        </span>
      );
    }
    if (!meetLink || !isJoinable) {
      return (
        <span
          data-testid="join-hero-waiting"
          className="block rounded-xl bg-slate-50 px-4 py-3 text-base font-semibold text-slate-700"
        >
          <i className="fa-solid fa-video mr-2 text-teal-700" aria-hidden="true" />
          {`Your join button appears here ${
            slotTimeMs !== null && formatClinicDate(slotTimeMs - beforeMs) !== todayLabel
              ? `on ${formatClinicDateShort(slotTimeMs - beforeMs)} at`
              : "at"
          } ${opensAt}`}
        </span>
      );
    }
    return (
      <span className="block">
        <button
          type="button"
          data-testid="join-hero"
          onClick={() => openMeet(meetLink)}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 text-lg font-bold text-white transition hover:bg-teal-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2"
        >
          <i className="fa-solid fa-video" aria-hidden="true" />
          Join your video call
        </button>
        {heroDetail && (
          <span className="mt-2 block text-center text-base font-semibold text-slate-700">{heroDetail}</span>
        )}
        <span className="mt-1 block text-center text-sm text-slate-600" data-testid="join-name-hint">
          Opens straight into the call. {nameLine}
        </span>
      </span>
    );
  }

  const large = size === "large";

  if (!meetLink) {
    // No link yet: say where it will appear and when, instead of an empty
    // space where people expect one. The link is created once a therapist is
    // confirmed; the button opens at the join window either way.
    //
    // Once the join time has come, "you can join from 5:45 PM" is a promise
    // already broken, and it used to stay up all the way to the completed
    // cutoff. From then on the line says the link is late and who can help,
    // in amber, because now it is something to act on.
    const upcoming = (status === "requested" || status === "confirmed") && !isPastCutoff;
    if (alwaysActive || !upcoming || !opensAt) return null;
    if (hasOpened) {
      return (
        <span
          role="status"
          className={`inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-amber-900 ${large ? "text-sm" : "text-[13px]"}`}
        >
          <i className="fa-solid fa-video-slash text-[13px]" aria-hidden="true" />
          {status === "requested"
            ? "No physiotherapist is confirmed for this session yet - please contact the clinic."
            : "The Meet link isn't ready yet - it will appear here. If it doesn't in a few minutes, contact the clinic."}
        </span>
      );
    }
    return (
      <span className={`inline-flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-slate-700 ${large ? "text-sm" : "text-[13px]"}`}>
        <i className="fa-solid fa-video text-[13px] text-teal-700" aria-hidden="true" />
        {status === "requested"
          ? `The Meet link will show here once a physiotherapist is confirmed - you can join from ${opensAt}.`
          : `The Meet link will show here - you can join from ${opensAt}.`}
      </span>
    );
  }

  // A cancelled session is not a completed one, and saying so would be a
  // plain lie on a row an admin is trying to read.
  const cancelled = status === "cancelled";
  const completed = !cancelled && (status === "completed" || isPastCutoff);
  const label = cancelled ? "Session Cancelled" : completed ? "Session Completed" : "Tap to Join";
  const disabled = cancelled || completed || !isJoinable;

  if (quiet && disabled) {
    if (cancelled || status === "completed" || (quiet === "near" && !isNear)) return null;
    return (
      <p data-testid="join-wait" className="flex items-center gap-2 text-sm text-slate-600">
        <i aria-hidden className="fa-solid fa-video text-[13px] text-teal-700" />
        {hasOpened ? "This video call has ended." : isNear ? `Join opens at ${opensAt}.` : `Join opens ${beforeMinutes} minutes before the start.`}
      </p>
    );
  }

  // The one line under the button, and the only place either of these two
  // things is ever said. Both answer a question the button was leaving
  // unanswered and that people were asking a human instead:
  //
  //   - greyed out, with no reason given, reads as broken rather than as
  //     early. Saying when it opens turns "is my session cancelled?" into a
  //     glance at the clock.
  //   - live, it says the call opens straight away. Sessions used to sit in
  //     Meet's waiting room until an admin admitted both parties, so people
  //     learned to expect a wait; the meeting is opened at creation now (see
  //     src/lib/googleMeetSpace.ts) and the caption is what tells them the
  //     rule changed. The sign-in half is not decoration: a meeting
  //     organized by a personal Google account still requires a signed-in
  //     Google account to join, which is the one hurdle left and the one
  //     people hit without knowing what it wants from them.
  //
  // Admin surfaces (alwaysActive) get neither: the window doesn't apply to
  // them, so "opens N minutes before" would be false on their own screen.
  const caption = alwaysActive || cancelled || completed
    ? null
    : isJoinable
      ? `Opens straight into the call. ${nameLine}`
      : hasOpened
        ? "This video call has ended."
      : beforeMinutes > 0
        ? `Opens at ${opensAt} - ${beforeMinutes} minutes before the session.`
        : `Opens at ${opensAt}, the session time.`;

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={disabled}
        onClick={() => openMeet(meetLink)}
        className={
          large
            ? "min-h-12 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-base font-semibold px-5 py-2.5 rounded-lg transition"
            : "bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-[13px] font-semibold px-3 py-1.5 rounded-lg transition"
        }
      >
        {label}
      </button>
      {caption && <span className={`text-slate-600 ${large ? "text-sm" : "text-[13px]"}`}>{caption}</span>}
    </span>
  );
}
