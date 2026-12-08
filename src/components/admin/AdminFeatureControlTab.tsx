"use client";

import { LIVE_CHECK_BANNER_AFTER_MAX, LIVE_CHECK_BANNER_AFTER_MIN } from "@/lib/liveCheckBanner";
import CheckoutAccessSection, { NumberSetting } from "@/components/admin/CheckoutAccessSection";
import { DEFAULT_UNASSIGNED_RESCUE_HOURS } from "@/lib/sessionPatientActions";
import { useOptimistic, useState, useTransition } from "react";
import { useSaveSetting } from "@/lib/useSaveSetting";
import { useRouter } from "@/lib/useRouter";
import type { AdminSettings } from "@/lib/adminSettings";
import AccountSecuritySection from "@/components/profile/AccountSecuritySection";
import BookingLanguagesSection from "@/components/admin/BookingLanguagesSection";
import BookingHindiToggle from "@/components/admin/BookingHindiToggle";

export default function AdminFeatureControlTab({
  settings,
  adminEmail,
  view,
  unassignedRescueHours = DEFAULT_UNASSIGNED_RESCUE_HOURS,
  bookingHindiEnabled = null,
}: {
  settings: AdminSettings;
  /** `unassigned_rescue_hours`, read on its own by the page (rescueHoursServer). */
  unassignedRescueHours?: number;
  /** `booking_hindi_enabled`, read on its own by the page (bookingHindiServer);
   *  null when it could not be read. */
  bookingHindiEnabled?: boolean | null;
  adminEmail: string;
  // Which slice of this component to render. It used to be one "Feature
  // Control" tab holding three unrelated jobs at once: the rules that govern
  // booking, the health of the Calendar sync, and the admin's own password.
  // Splitting the render (rather than the file) keeps the save handlers and
  // their optimistic/error state in one place. The health slice has since
  // moved out altogether -- it reports rather than sets, shares none of this
  // state, and reads as its own screen (AdminSystemHealthTab).
  view: "booking" | "security";
}) {
  const saveSetting = useSaveSetting();
  const router = useRouter();

  const [timeoutInput, setTimeoutInput] = useState(String(settings.sessionTimeoutMinutes));
  const [isTimeoutPending, startTimeoutTransition] = useTransition();
  const [timeoutError, setTimeoutError] = useState<string | null>(null);
  const [timeoutSaved, setTimeoutSaved] = useState(false);

  const [optimisticMeetEnabled, setOptimisticMeetEnabled] = useOptimistic(
    settings.googleMeetEnabled
  );
  const [isMeetEnabledPending, startMeetEnabledTransition] = useTransition();
  const [meetEnabledError, setMeetEnabledError] = useState<string | null>(null);

  const [joinWindowInput, setJoinWindowInput] = useState(String(settings.joinWindowMinutes));
  const [isJoinWindowPending, startJoinWindowTransition] = useTransition();
  const [joinWindowError, setJoinWindowError] = useState<string | null>(null);
  const [joinWindowSaved, setJoinWindowSaved] = useState(false);

  const [joinWindowAfterInput, setJoinWindowAfterInput] = useState(
    String(settings.joinWindowAfterMinutes)
  );
  const [isJoinWindowAfterPending, startJoinWindowAfterTransition] = useTransition();
  const [joinWindowAfterError, setJoinWindowAfterError] = useState<string | null>(null);
  const [joinWindowAfterSaved, setJoinWindowAfterSaved] = useState(false);

  // The online twins of the two home-visit rules that were already settings.
  // Both used to be constants in bookingSlots.ts / pricing.ts, so changing
  // the online refund window needed a deploy while the home-visit one was a
  // text box.
  const [leadTimeInput, setLeadTimeInput] = useState(
    String(settings.onlineBookingLeadTimeHours)
  );
  const [isLeadTimePending, startLeadTimeTransition] = useTransition();
  const [leadTimeError, setLeadTimeError] = useState<string | null>(null);
  const [leadTimeSaved, setLeadTimeSaved] = useState(false);

  const [refundHoursInput, setRefundHoursInput] = useState(
    String(settings.onlineCancellationRefundHours)
  );
  const [isRefundHoursPending, startRefundHoursTransition] = useTransition();
  const [refundHoursError, setRefundHoursError] = useState<string | null>(null);
  const [refundHoursSaved, setRefundHoursSaved] = useState(false);

  const [farewellInput, setFarewellInput] = useState(String(settings.farewellBannerSeconds));
  const [isFarewellPending, startFarewellTransition] = useTransition();
  const [farewellError, setFarewellError] = useState<string | null>(null);
  const [farewellSaved, setFarewellSaved] = useState(false);
  const [liveBannerInput, setLiveBannerInput] = useState(String(settings.liveCheckBannerAfterMinutes));
  const [isLiveBannerPending, startLiveBannerTransition] = useTransition();
  const [liveBannerError, setLiveBannerError] = useState<string | null>(null);
  const [liveBannerSaved, setLiveBannerSaved] = useState(false);
  const [completedAfterInput, setCompletedAfterInput] = useState(
    String(settings.sessionCompletedAfterMinutes)
  );
  const [isCompletedAfterPending, startCompletedAfterTransition] = useTransition();
  const [completedAfterError, setCompletedAfterError] = useState<string | null>(null);
  const [completedAfterSaved, setCompletedAfterSaved] = useState(false);

  const [optimisticOpenAccess, setOptimisticOpenAccess] = useOptimistic(
    settings.meetOpenAccessEnabled
  );
  const [isOpenAccessPending, startOpenAccessTransition] = useTransition();
  const [openAccessError, setOpenAccessError] = useState<string | null>(null);

  function handleToggleOpenAccess() {
    const next = !optimisticOpenAccess;
    setOpenAccessError(null);
    startOpenAccessTransition(async () => {
      setOptimisticOpenAccess(next);
      try {
        await saveSetting("meet_open_access_enabled", next);
        router.refresh();
      } catch (e) {
        setOpenAccessError(e instanceof Error ? e.message : "Could not save. Please try again.");
      }
    });
  }

  function handleSaveTimeout() {
    const minutes = Math.max(0, Math.floor(Number(timeoutInput) || 0));
    setTimeoutError(null);
    setTimeoutSaved(false);
    startTimeoutTransition(async () => {
      try {
        await saveSetting("session_timeout_minutes", minutes);
        setTimeoutInput(String(minutes));
        setTimeoutSaved(true);
        router.refresh();
      } catch (e) {
        setTimeoutError(e instanceof Error ? e.message : "Could not save. Please try again.");
      }
    });
  }

  function handleSaveFarewell() {
    const seconds = Math.max(0, Math.min(300, Math.floor(Number(farewellInput) || 0)));
    setFarewellError(null);
    setFarewellSaved(false);
    startFarewellTransition(async () => {
      try {
        await saveSetting("farewell_banner_seconds", seconds);
        setFarewellInput(String(seconds));
        setFarewellSaved(true);
        router.refresh();
      } catch (e) {
        setFarewellError(e instanceof Error ? e.message : "Could not save. Please try again.");
      }
    });
  }

  function handleSaveLeadTime() {
    const hours = Math.max(0, Math.floor(Number(leadTimeInput) || 0));
    setLeadTimeError(null);
    setLeadTimeSaved(false);
    startLeadTimeTransition(async () => {
      try {
        await saveSetting("online_booking_lead_time_hours", hours);
        setLeadTimeInput(String(hours));
        setLeadTimeSaved(true);
        router.refresh();
      } catch (e) {
        setLeadTimeError(e instanceof Error ? e.message : "Could not save. Please try again.");
      }
    });
  }

  function handleSaveRefundHours() {
    const hours = Math.max(0, Math.floor(Number(refundHoursInput) || 0));
    setRefundHoursError(null);
    setRefundHoursSaved(false);
    startRefundHoursTransition(async () => {
      try {
        await saveSetting("online_cancellation_refund_hours", hours);
        setRefundHoursInput(String(hours));
        setRefundHoursSaved(true);
        router.refresh();
      } catch (e) {
        setRefundHoursError(e instanceof Error ? e.message : "Could not save. Please try again.");
      }
    });
  }

  function handleToggleMeetEnabled() {
    const next = !optimisticMeetEnabled;
    setMeetEnabledError(null);
    startMeetEnabledTransition(async () => {
      setOptimisticMeetEnabled(next);
      try {
        await saveSetting("google_meet_enabled", next);
        router.refresh();
      } catch (e) {
        setMeetEnabledError(e instanceof Error ? e.message : "Could not save. Please try again.");
      }
    });
  }

  function handleSaveJoinWindow() {
    const minutes = Math.max(0, Math.floor(Number(joinWindowInput) || 0));
    setJoinWindowError(null);
    setJoinWindowSaved(false);
    startJoinWindowTransition(async () => {
      try {
        await saveSetting("join_window_minutes", minutes);
        setJoinWindowInput(String(minutes));
        setJoinWindowSaved(true);
        router.refresh();
      } catch (e) {
        setJoinWindowError(e instanceof Error ? e.message : "Could not save. Please try again.");
      }
    });
  }

  function handleSaveJoinWindowAfter() {
    const minutes = Math.max(0, Math.floor(Number(joinWindowAfterInput) || 0));
    setJoinWindowAfterError(null);
    setJoinWindowAfterSaved(false);
    startJoinWindowAfterTransition(async () => {
      try {
        await saveSetting("join_window_after_minutes", minutes);
        setJoinWindowAfterInput(String(minutes));
        setJoinWindowAfterSaved(true);
        router.refresh();
      } catch (e) {
        setJoinWindowAfterError(
          e instanceof Error ? e.message : "Could not save. Please try again."
        );
      }
    });
  }

  function handleSaveLiveBanner() {
    // 0-60 whole minutes; the route enforces the same bounds.
    const minutes = Math.max(
      LIVE_CHECK_BANNER_AFTER_MIN,
      Math.min(LIVE_CHECK_BANNER_AFTER_MAX, Math.floor(Number(liveBannerInput) || 0))
    );
    setLiveBannerError(null);
    setLiveBannerSaved(false);
    startLiveBannerTransition(async () => {
      try {
        await saveSetting("live_check_banner_after_minutes", minutes);
        setLiveBannerInput(String(minutes));
        setLiveBannerSaved(true);
        router.refresh();
      } catch (e) {
        setLiveBannerError(e instanceof Error ? e.message : "Could not save. Please try again.");
      }
    });
  }

  function handleSaveCompletedAfter() {
    // Floored at 1, not 0: zero would mark a session finished the moment it
    // was due to start. The route enforces the same bound.
    const minutes = Math.max(1, Math.floor(Number(completedAfterInput) || 0));
    setCompletedAfterError(null);
    setCompletedAfterSaved(false);
    startCompletedAfterTransition(async () => {
      try {
        await saveSetting("session_completed_after_minutes", minutes);
        setCompletedAfterInput(String(minutes));
        setCompletedAfterSaved(true);
        router.refresh();
      } catch (e) {
        setCompletedAfterError(
          e instanceof Error ? e.message : "Could not save. Please try again."
        );
      }
    });
  }

  if (view === "security") {
    // Two things, and they are the same thing seen from either side of the
    // desk: how you get into this dashboard, and how everybody else stops
    // being in theirs. The two sign-out settings below used to sit on Booking
    // Rules, under a heading promising "when a patient may book, cancel, and
    // join a video session" -- an idle timeout is not a booking rule, and an
    // owner looking for it had no reason to open that screen.
    return (
      <div className="space-y-6">
        <div>
          <h2 className="font-bold text-lg text-slate-900">Your own sign-in</h2>
          <p className="text-xs text-slate-500 mt-1">
            Only your admin account. Nothing here affects patients or the website.
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
          <AccountSecuritySection email={adminEmail} />
        </div>

        <div>
          <h2 className="font-bold text-lg text-slate-900">Everybody else&apos;s sign-in</h2>
          <p className="text-xs text-slate-500 mt-1">
            How long a patient, therapist or partner stays signed in, and what they are
            told once they are not.
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
          <h3 className="font-bold text-sm text-slate-800">Sign out after inactivity</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-md">
            Automatically sign out any patient, therapist or hospital after this many minutes
            of no activity (mouse, keyboard, or touch). They&apos;re shown a notice explaining
            what happened, with a link back to their own login page. Set to 0 to disable.
          </p>
          <p className="text-xs text-slate-500 mt-1 max-w-md">
            Admin sessions are exempt - this dashboard stays open however long you leave it.
          </p>
          <div className="flex items-center gap-2 mt-3">
            <input
              type="number"
              min={0}
              step={1}
              aria-label="Session timeout of inactivity, in minutes"
              value={timeoutInput}
              onChange={(e) => {
                setTimeoutInput(e.target.value);
                setTimeoutSaved(false);
              }}
              className="w-24 text-xs px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <span className="text-xs text-slate-500">minutes</span>
            <button
              onClick={handleSaveTimeout}
              disabled={isTimeoutPending}
              className="bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold px-4 py-2 rounded-lg transition"
            >
              {isTimeoutPending ? "Saving..." : "Save"}
            </button>
            {timeoutSaved && <span className="text-[11px] text-teal-700 font-semibold">Saved.</span>}
          </div>
          {timeoutError && <p className="text-[11px] text-red-600 mt-2">{timeoutError}</p>}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
          <h3 className="font-bold text-sm text-slate-800">Sign-out message</h3>
          <p className="text-xs text-slate-500 mt-1 max-w-md">
            After someone signs out, a banner across the top of the public site tells them the
            sign-out worked. This is how long it stays before clearing itself. Set to 0 to leave
            it up until they close it - on a shared machine that means the next person reads the
            last person&apos;s goodbye.
          </p>
          <div className="flex items-center gap-2 mt-3">
            <input
              type="number"
              min={0}
              max={300}
              step={1}
              aria-label="Sign-out message duration, in seconds"
              value={farewellInput}
              onChange={(e) => {
                setFarewellInput(e.target.value);
                setFarewellSaved(false);
              }}
              className="w-24 text-xs px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <span className="text-xs text-slate-500">seconds</span>
            <button
              onClick={handleSaveFarewell}
              disabled={isFarewellPending}
              className="bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold px-4 py-2 rounded-lg transition"
            >
              {isFarewellPending ? "Saving..." : "Save"}
            </button>
            {farewellSaved && <span className="text-[11px] text-teal-700 font-semibold">Saved.</span>}
          </div>
          {farewellError && <p className="text-[11px] text-red-600 mt-2">{farewellError}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {view === "booking" && (
      <>
      <div>
        <h2 className="font-bold text-lg text-slate-900">One video session</h2>
        <p className="text-xs text-slate-500 mt-1">
          When it may be booked, what a cancellation is worth, and which languages a
          patient may ask for. Saved changes apply to every new booking at once.
        </p>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <h3 className="font-bold text-sm text-slate-800">How far ahead a session must be booked</h3>
        <p className="text-xs text-slate-500 mt-1 max-w-md">
          How far ahead an online session must be booked. The booking picker and the
          server-side check both read this one value, so they can&apos;t disagree. Home visits
          have their own, longer lead time, set under{" "}
          <span className="font-semibold text-slate-600">Programmes &amp; Home Visits</span> - a
          therapist has to physically travel.
        </p>
        <div className="flex items-center gap-2 mt-3">
          <input
            type="number"
            min={0}
            step={1}
            aria-label="Online booking lead time, in hours"
            value={leadTimeInput}
            onChange={(e) => {
              setLeadTimeInput(e.target.value);
              setLeadTimeSaved(false);
            }}
            className="w-24 text-xs px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
          <span className="text-xs text-slate-500">hours</span>
          <button
            onClick={handleSaveLeadTime}
            disabled={isLeadTimePending}
            className="bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold px-4 py-2 rounded-lg transition"
          >
            {isLeadTimePending ? "Saving..." : "Save"}
          </button>
          {leadTimeSaved && <span className="text-[11px] text-teal-700 font-semibold">Saved.</span>}
        </div>
        {leadTimeError && <p className="text-[11px] text-red-600 mt-2">{leadTimeError}</p>}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <h3 className="font-bold text-sm text-slate-800">Free cancellation window</h3>
        <p className="text-xs text-slate-500 mt-1 max-w-md">
          Cancel an online session more than this many hours before it starts and the patient is
          refunded in full; inside the window, nothing is refunded. Set to 0 to refund nothing
          ever. An admin can still return any amount case by case from a session&apos;s own
          record.
        </p>
        <div className="flex items-center gap-2 mt-3">
          <input
            type="number"
            min={0}
            step={1}
            aria-label="Online cancellation refund window, in hours"
            value={refundHoursInput}
            onChange={(e) => {
              setRefundHoursInput(e.target.value);
              setRefundHoursSaved(false);
            }}
            className="w-24 text-xs px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
          <span className="text-xs text-slate-500">hours</span>
          <button
            onClick={handleSaveRefundHours}
            disabled={isRefundHoursPending}
            className="bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold px-4 py-2 rounded-lg transition"
          >
            {isRefundHoursPending ? "Saving..." : "Save"}
          </button>
          {refundHoursSaved && (
            <span className="text-[11px] text-teal-700 font-semibold">Saved.</span>
          )}
        </div>
        {refundHoursError && <p className="text-[11px] text-red-600 mt-2">{refundHoursError}</p>}
      </div>

      <NumberSetting
        settingKey="patient_cancel_cutoff_minutes"
        title="Online cancel cut-off"
        help="Inside this many minutes before an online session starts, the patient's Cancel button disappears and a cancel is refused - the therapist is already getting ready to join. For example, 15 means a 6:00 PM session can be cancelled until 5:45 PM. 0 allows cancelling right up to the start. Home visits are not affected."
        unit="minutes"
        label="Minutes before an online session when patients can no longer cancel"
        min={0}
        max={1440}
        initial={settings.patientCancelCutoffMinutes}
      />

      <NumberSetting
        settingKey="patient_reschedule_cutoff_hours"
        title="Patient reschedule cut-off"
        help="A patient may move an online session themselves once, up to this many hours before it starts, to any hour a therapist is free. The session then goes back to Requested and appears under Sessions with no therapist for you to confirm again. Inside the cut-off they message the clinic. Home visits are always moved by the clinic."
        unit="hours"
        label="Hours before an online session when patients can no longer move it"
        min={1}
        max={168}
        initial={settings.patientRescheduleCutoffHours}
      />

      <NumberSetting
        settingKey="booking_horizon_days"
        title="Booking window"
        help="How far ahead a patient can book a session, move one, or ask for a new home-visit time. For example, 15 means a patient booking today can choose any open hour up to 15 days from today; later days are greyed out and the server refuses them. Your own bookings from the admin dashboard, and sessions booked against a programme, are not limited by this."
        unit="days"
        label="Days ahead a patient can book or move a session"
        min={1}
        max={365}
        initial={settings.bookingHorizonDays}
      />

      <NumberSetting
        settingKey="unassigned_rescue_hours"
        title="No physiotherapist yet: refund or new time"
        help="When a booked session still has no physiotherapist with less than this many hours to go, the patient is offered a full refund or a new time on their session card. Neither counts against them: the refund window and the one-move limit do not apply, because the clinic missed its side. Both choices email the patient and the clinic. Once the time passes with nobody assigned, the session moves out of Sessions with no therapist into Missed: no therapist was assigned."
        unit="hours"
        label="Hours before a session when an unassigned booking offers a refund or a new time"
        min={1}
        max={48}
        initial={unassignedRescueHours}
      />

      <BookingLanguagesSection
        languages={settings.bookingLanguages}
        onSave={(languages) => saveSetting("booking_languages", languages)}
      />

      <BookingHindiToggle
        enabled={bookingHindiEnabled}
        onSave={(value) => saveSetting("booking_hindi_enabled", value)}
      />

      <CheckoutAccessSection
        paymentTriesBeforeAccess={settings.paymentTriesBeforeAccess}
        abandonedBookingAccountDays={settings.abandonedBookingAccountDays}
      />

      <div>
        <h2 className="font-bold text-lg text-slate-900">Google Meet / Calendar</h2>
        <p className="text-xs text-slate-500 mt-1">
          OAuth credentials and the target calendar are configured in server environment
          variables, not here - these are the operational controls only.
        </p>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h3 className="font-bold text-sm text-slate-800">Auto-Create Meet Links</h3>
            <p className="text-xs text-slate-500 mt-1 max-w-md">
              When off, newly confirmed sessions won&apos;t get a Calendar event or Meet link.
              Existing links, reassignments/reschedules of already-confirmed sessions, and
              cancellations are unaffected - this only stops <em>new</em> events going forward.
            </p>
          </div>
          <button
            onClick={handleToggleMeetEnabled}
            disabled={isMeetEnabledPending}
            className={`text-xs font-semibold px-4 py-2 rounded-lg transition disabled:opacity-60 ${
              optimisticMeetEnabled
                ? "bg-teal-700 hover:bg-teal-800 text-white"
                : "bg-slate-200 hover:bg-slate-300 text-slate-800"
            }`}
          >
            {optimisticMeetEnabled ? "Enabled" : "Disabled"}
          </button>
        </div>
        {meetEnabledError && <p className="text-[11px] text-red-600 mt-2">{meetEnabledError}</p>}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h3 className="font-bold text-sm text-slate-800">Join Without Approval</h3>
            <p className="text-xs text-slate-500 mt-1 max-w-md">
              Meet holds anyone it doesn&apos;t recognise in a waiting room until the meeting&apos;s
              owner admits them - and patients sign in with whatever Google account they have,
              so that is nearly everyone. On, each new session&apos;s meeting is opened so the
              patient and the therapist walk straight in.{" "}
              <span className="font-semibold">Only turn this off</span>{" "}
              if the Google account behind the calendar can&apos;t grant Meet permission; the sessions it couldn&apos;t
              open are listed under System Health.
            </p>
          </div>
          <button
            onClick={handleToggleOpenAccess}
            disabled={isOpenAccessPending}
            className={`text-xs font-semibold px-4 py-2 rounded-lg transition disabled:opacity-60 ${
              optimisticOpenAccess
                ? "bg-teal-700 hover:bg-teal-800 text-white"
                : "bg-slate-200 hover:bg-slate-300 text-slate-800"
            }`}
          >
            {optimisticOpenAccess ? "Enabled" : "Disabled"}
          </button>
        </div>
        {openAccessError && <p className="text-[11px] text-red-600 mt-2">{openAccessError}</p>}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <h3 className="font-bold text-sm text-slate-800">Join Button Window</h3>
        <p className="text-xs text-slate-500 mt-1 max-w-md">
          Controls when the &quot;Tap to Join&quot; button is active for patients and
          therapists - admin&apos;s own button always stays active regardless of these
          settings, up to the completed cutoff below, which applies everywhere.
        </p>
        <div className="flex items-center gap-2 mt-3">
          <input
            type="number"
            min={0}
            step={1}
            aria-label="Join button opens this many minutes before slot time"
            value={joinWindowInput}
            onChange={(e) => {
              setJoinWindowInput(e.target.value);
              setJoinWindowSaved(false);
            }}
            className="w-24 text-xs px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
          <span className="text-xs text-slate-500">minutes before slot time</span>
          <button
            onClick={handleSaveJoinWindow}
            disabled={isJoinWindowPending}
            className="bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold px-4 py-2 rounded-lg transition"
          >
            {isJoinWindowPending ? "Saving..." : "Save"}
          </button>
          {joinWindowSaved && <span className="text-[11px] text-teal-700 font-semibold">Saved.</span>}
        </div>
        {joinWindowError && <p className="text-[11px] text-red-600 mt-2">{joinWindowError}</p>}

        <div className="flex items-center gap-2 mt-3">
          <input
            type="number"
            min={0}
            step={1}
            aria-label="Join button stays active this many minutes after slot time ends"
            value={joinWindowAfterInput}
            onChange={(e) => {
              setJoinWindowAfterInput(e.target.value);
              setJoinWindowAfterSaved(false);
            }}
            className="w-24 text-xs px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
          <span className="text-xs text-slate-500">minutes after slot time ends</span>
          <button
            onClick={handleSaveJoinWindowAfter}
            disabled={isJoinWindowAfterPending}
            className="bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold px-4 py-2 rounded-lg transition"
          >
            {isJoinWindowAfterPending ? "Saving..." : "Save"}
          </button>
          {joinWindowAfterSaved && (
            <span className="text-[11px] text-teal-700 font-semibold">Saved.</span>
          )}
        </div>
        {joinWindowAfterError && (
          <p className="text-[11px] text-red-600 mt-2">{joinWindowAfterError}</p>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6" data-testid="live-check-banner-setting">
        <h3 className="font-bold text-sm text-slate-800">Live Check Banner</h3>
        <p className="text-xs text-slate-500 mt-1 max-w-md">
          While a therapist has a guided check open, the patient sees a banner at the top of
          every page. It goes the moment the check ends, or this long after the session&apos;s
          end time - whichever comes first. 0 hides it at the end time.
        </p>
        <div className="flex flex-wrap items-center gap-2 mt-3">
          <input
            type="number"
            min={LIVE_CHECK_BANNER_AFTER_MIN}
            max={LIVE_CHECK_BANNER_AFTER_MAX}
            step={1}
            aria-label="Minutes after the session ends that the live check banner goes"
            value={liveBannerInput}
            onChange={(e) => {
              setLiveBannerInput(e.target.value);
              setLiveBannerSaved(false);
            }}
            className="w-24 text-xs px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
          <span className="text-xs text-slate-500">minutes after the session ends</span>
          <button
            onClick={handleSaveLiveBanner}
            disabled={isLiveBannerPending}
            className="bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold px-4 py-2 rounded-lg transition"
          >
            {isLiveBannerPending ? "Saving..." : "Save"}
          </button>
          {liveBannerSaved && <span className="text-[11px] text-teal-700 font-semibold">Saved.</span>}
        </div>
        {liveBannerError && <p className="text-[11px] text-red-600 mt-2">{liveBannerError}</p>}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6">
        <h3 className="font-bold text-sm text-slate-800">Session Completed Cutoff</h3>
        <p className="text-xs text-slate-500 mt-1 max-w-md">
          How long after a session&apos;s scheduled start the &quot;Tap to Join&quot; button
          reads <span className="font-semibold">Session Completed</span> instead, on every
          screen a session appears on - patients, therapists, hospitals and this dashboard
          alike. Separate from the window above: that one decides how late someone may still
          join, this one decides when the session stops being offered at all.
        </p>
        <div className="flex items-center gap-2 mt-3">
          <input
            type="number"
            min={1}
            step={1}
            aria-label="Session Completed cutoff, in minutes after slot time"
            value={completedAfterInput}
            onChange={(e) => {
              setCompletedAfterInput(e.target.value);
              setCompletedAfterSaved(false);
            }}
            className="w-24 text-xs px-3 py-2 rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
          <span className="text-xs text-slate-500">minutes after slot time</span>
          <button
            onClick={handleSaveCompletedAfter}
            disabled={isCompletedAfterPending}
            className="bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-semibold px-4 py-2 rounded-lg transition"
          >
            {isCompletedAfterPending ? "Saving..." : "Save"}
          </button>
          {completedAfterSaved && (
            <span className="text-[11px] text-teal-700 font-semibold">Saved.</span>
          )}
        </div>
        {completedAfterError && (
          <p className="text-[11px] text-red-600 mt-2">{completedAfterError}</p>
        )}
        {/* The two numbers can be set into a combination where one of them
            silently does nothing, and nothing said so. The join control
            reads the cutoff first (JoinSessionButton: `completed` wins over
            `isJoinable`), so a cutoff at or below the grace period means the
            late minutes past it can never be used -- a setting an owner
            changed and watched have no effect. Stated rather than refused:
            both values are legitimate on their own, and which one they meant
            to move is theirs to decide. Computed off the typed values, not
            the saved ones, so it appears while they are still deciding. */}
        {Number(completedAfterInput) > 0 &&
          Number(completedAfterInput) <= Number(joinWindowAfterInput) && (
            <p className="mt-2 max-w-md rounded-lg bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
              This cutoff is not longer than the {joinWindowAfterInput}-minute grace
              period above, so a session reads{" "}
              <span className="font-semibold">Session Completed</span> before that
              grace period runs out and none of it can be used. Set this higher than
              the grace period, or shorten the grace period.
            </p>
          )}
      </div>

      </>
      )}

    </div>
  );
}
