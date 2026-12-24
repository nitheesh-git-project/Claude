"use client";

import { LIVE_CHECK_BANNER_AFTER_MAX, LIVE_CHECK_BANNER_AFTER_MIN } from "@/lib/liveCheckBanner";
import { DEFAULT_UNASSIGNED_RESCUE_HOURS } from "@/lib/sessionPatientActions";
import { useSaveSetting } from "@/lib/useSaveSetting";
import type { AdminSettings } from "@/lib/adminSettings";
import AccountSecuritySection from "@/components/profile/AccountSecuritySection";
import BookingLanguagesSection from "@/components/admin/BookingLanguagesSection";
import Fold from "@/components/admin/Fold";
import SettingRows, { SettingSwitch } from "@/components/admin/SettingRows";

const hours = (n: number) => `${n} hour${n === 1 ? "" : "s"}`;
const minutes = (n: number) => `${n} minute${n === 1 ? "" : "s"}`;
const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

/**
 * Settings -> How the clinic runs -> Booking rules, and the sign-in half of
 * Who gets in. One closed row per question an owner has ("When can they
 * book?"), saying today's answer; the boxes are inside, with one Save.
 */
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
  /** "booking" is when a patient may book, cancel and join; "security" is how
   *  you get in and how everybody else stops being in. */
  view: "booking" | "security";
}) {
  const saveSetting = useSaveSetting();

  if (view === "security") {
    return (
      <>
        <Fold id="access-password" icon="fa-key" title="Your password" now={adminEmail}>
          <AccountSecuritySection email={adminEmail} emailNote="Your developer can change this address." />
        </Fold>
        <Fold
          id="access-sign-out"
          icon="fa-right-from-bracket"
          title="Signing people out"
          now={settings.sessionTimeoutMinutes > 0 ? `After ${minutes(settings.sessionTimeoutMinutes)} of doing nothing` : "Only when they sign out themselves"}
        >
          <SettingRows
            rows={[
              {
                settingKey: "session_timeout_minutes",
                title: "Sign out after doing nothing for",
                label: "Session timeout of inactivity, in minutes",
                help: "Patients, therapists and hospitals. 0 never signs them out. You stay signed in here either way.",
                value: settings.sessionTimeoutMinutes,
                unit: "minutes",
              },
              {
                settingKey: "farewell_banner_seconds",
                title: "Show “You are signed out” for",
                label: "Sign-out message duration, in seconds",
                help: "A line at the top of the website. 0 keeps it until they close it.",
                value: settings.farewellBannerSeconds,
                unit: "seconds",
                max: 300,
              },
            ]}
          />
        </Fold>
      </>
    );
  }

  return (
    <div className="space-y-3">
      <Fold
        id="booking-when"
        icon="fa-calendar-plus"
        title="When a patient can book"
        now={`From ${hours(settings.onlineBookingLeadTimeHours)} to ${days(settings.bookingHorizonDays)} ahead`}
      >
        <SettingRows
          rows={[
            {
              settingKey: "online_booking_lead_time_hours",
              title: "Earliest: book at least",
              label: "Online booking lead time, in hours",
              help: "For a video session. Home visits have their own, under Programmes & home visits.",
              value: settings.onlineBookingLeadTimeHours,
              unit: "hours ahead",
            },
            {
              settingKey: "booking_horizon_days",
              title: "Latest: book up to",
              label: "Days ahead a patient can book or move a session",
              help: "Later days are greyed out. Sessions you book yourself, and programme sessions, are not limited.",
              value: settings.bookingHorizonDays,
              unit: "days ahead",
              min: 1,
              max: 365,
            },
          ]}
        />
      </Fold>

      <Fold
        id="booking-cancel"
        icon="fa-calendar-xmark"
        title="Cancelling and moving a video session"
        now={settings.onlineCancellationRefundHours > 0 ? `Full refund up to ${hours(settings.onlineCancellationRefundHours)} before` : "No refund when a patient cancels"}
      >
        <SettingRows
          rows={[
            {
              settingKey: "online_cancellation_refund_hours",
              title: "Full refund if cancelled at least",
              label: "Online cancellation refund window, in hours",
              help: "Later than this, nothing goes back. You can still refund anybody from their session. 0 means never.",
              value: settings.onlineCancellationRefundHours,
              unit: "hours before",
            },
            {
              settingKey: "patient_cancel_cutoff_minutes",
              title: "Cancelling closes",
              label: "Minutes before an online session when patients can no longer cancel",
              help: "With 15, a 6:00 PM session can be cancelled until 5:45 PM.",
              value: settings.patientCancelCutoffMinutes,
              unit: "minutes before",
              max: 1440,
            },
            {
              settingKey: "patient_reschedule_cutoff_hours",
              title: "Moving closes",
              label: "Hours before an online session when patients can no longer move it",
              help: "A patient can move a session once, and you confirm the new time. Home visits are always moved by you.",
              value: settings.patientRescheduleCutoffHours,
              unit: "hours before",
              min: 1,
              max: 168,
            },
            {
              settingKey: "unassigned_rescue_hours",
              title: "No physiotherapist yet: offer a refund or a new time from",
              label: "Hours before a session when an unassigned booking offers a refund or a new time",
              help: "The patient gets both choices on their session, whatever the rules above say, because the delay is ours.",
              value: unassignedRescueHours,
              unit: "hours before",
              min: 1,
              max: 48,
            },
          ]}
        />
      </Fold>

      <Fold
        id="booking-languages"
        icon="fa-language"
        title="Languages"
        now={`${settings.bookingLanguages.join(", ")}${bookingHindiEnabled ? ". Booking steps also in Hindi" : ""}`}
      >
        <div className="divide-y divide-slate-100">
          <div className="pb-5">
            <BookingLanguagesSection languages={settings.bookingLanguages} onSave={(languages) => saveSetting("booking_languages", languages)} />
          </div>
          <div className="pt-5" data-testid="booking-hindi-setting">
            <SettingSwitch
              settingKey="booking_hindi_enabled"
              title="Hindi in the booking steps"
              help="A visitor in India can read the steps, and the guided check, in Hindi. The Terms stay in English."
              value={bookingHindiEnabled}
              testId="booking-hindi-toggle"
            />
          </div>
        </div>
      </Fold>

      <Fold
        id="booking-unpaid"
        icon="fa-user-clock"
        title="New patients who have not paid"
        now={`Account opens after ${settings.paymentTriesBeforeAccess} tries, removed after ${days(settings.abandonedBookingAccountDays)}`}
      >
        <SettingRows
          rows={[
            {
              settingKey: "payment_tries_before_access",
              title: "Open their account after",
              label: "Payment tries before the dashboard opens",
              help: "Somebody who signs up while booking is let in once they pay, or after this many failed tries, to pay there.",
              value: settings.paymentTriesBeforeAccess,
              unit: "failed tries",
              min: 1,
              max: 10,
            },
            {
              settingKey: "abandoned_booking_account_days",
              title: "Remove an account that never paid after",
              label: "Days before an unpaid booking account is deleted",
              help: "Until then it is listed under People → Requests. Somebody who registered first is never removed.",
              value: settings.abandonedBookingAccountDays,
              unit: "days",
              min: 1,
              max: 90,
            },
          ]}
        />
      </Fold>

      <Fold
        id="booking-joining"
        icon="fa-video"
        title="Joining the video call"
        now={`Join opens ${minutes(settings.joinWindowMinutes)} before, closes ${minutes(settings.sessionCompletedAfterMinutes)} after the start`}
      >
        <SettingRows
          testId="join-window-settings"
          rows={[
            {
              settingKey: "join_window_minutes",
              title: "Join opens",
              label: "Join button opens this many minutes before slot time",
              help: "For the patient and the therapist. Yours is always open.",
              value: settings.joinWindowMinutes,
              unit: "minutes before",
            },
            {
              settingKey: "join_window_after_minutes",
              title: "They can still join for",
              label: "Join button stays active this many minutes after slot time ends",
              help: "When a session runs over.",
              value: settings.joinWindowAfterMinutes,
              unit: "minutes after the end",
            },
            {
              settingKey: "session_completed_after_minutes",
              title: "The session reads “Session Completed”",
              label: "Session Completed cutoff, in minutes after slot time",
              help: "From then nobody can join, on any screen.",
              value: settings.sessionCompletedAfterMinutes,
              unit: "minutes after the start",
              min: 1,
            },
            {
              settingKey: "live_check_banner_after_minutes",
              title: "The patient's “guided check is open” line goes",
              label: "Minutes after the session ends that the live check banner goes",
              help: "It goes sooner if the therapist ends the check. 0 hides it when the session ends.",
              value: settings.liveCheckBannerAfterMinutes,
              unit: "minutes after the end",
              min: LIVE_CHECK_BANNER_AFTER_MIN,
              max: LIVE_CHECK_BANNER_AFTER_MAX,
            },
          ]}
          // Two boxes can be set so one silently does nothing: Join reads
          // "Session Completed" first. Said from what is typed, so it shows
          // while somebody is still deciding.
          warn={(typed) => {
            const cutoff = Number(typed.session_completed_after_minutes);
            const grace = Number(typed.join_window_after_minutes);
            return cutoff > 0 && cutoff <= grace
              ? `The session reads “Session Completed” before the ${grace}-minute grace period runs out, so none of it can be used. Make the third box bigger than the second.`
              : null;
          }}
        />
        <div className="mt-5 divide-y divide-slate-100 border-t border-slate-100 pt-5">
          <SettingSwitch
            settingKey="google_meet_enabled"
            title="Make the video link automatically"
            help="A confirmed session gets a Google Meet link and a calendar entry. Off affects new sessions only."
            value={settings.googleMeetEnabled}
          />
          <SettingSwitch
            settingKey="meet_open_access_enabled"
            title="Let them walk straight into the call"
            help="Off, Google keeps patients in a waiting room until somebody lets them in. Leave this on unless your developer says otherwise."
            value={settings.meetOpenAccessEnabled}
          />
        </div>
      </Fold>
    </div>
  );
}
