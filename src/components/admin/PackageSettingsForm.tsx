"use client";

import type { AdminSettings } from "@/lib/adminSettings";
import Fold from "@/components/admin/Fold";
import SettingRows, { SettingSwitch } from "@/components/admin/SettingRows";

/**
 * Settings -> Programmes & home visits: who gives a programme's sessions, and
 * how long a patient has to use them. Each rule is one value for video
 * sessions and one for home visits, side by side.
 */
export default function PackageSettingsForm({
  settings,
  therapistSuggestionsEnabled = false,
  autoAssignEnabled = false,
  autoAssignReadiness,
}: {
  settings: AdminSettings;
  // Read by the caller in its own query rather than through AdminSettings:
  // the column is newer than the rest, and a database without it should
  // leave the feature off rather than break this whole form.
  therapistSuggestionsEnabled?: boolean;
  autoAssignEnabled?: boolean;
  /** Where the roster stands for auto-assign (autoAssignReadiness.ts), or
   *  absent when the roster could not be read. */
  autoAssignReadiness?: { ready: boolean; message: string };
}) {
  return (
    <>
      <Fold
        id="prog-therapist"
        icon="fa-user-doctor"
        title="Choosing the therapist"
        now={autoAssignEnabled ? "Given to the only free therapist, otherwise you pick" : "You pick for every session"}
      >
        <div className="divide-y divide-slate-100">
          <SettingSwitch
            settingKey="package_therapist_lock_enabled"
            title="Keep one therapist for a whole programme"
            help="The first therapist you pick is suggested for every later session. You still confirm, and you are told if they are not free."
            value={settings.packageTherapistLockEnabled}
          />
          <SettingSwitch
            settingKey="auto_assign_therapist_enabled"
            title="Pick the therapist for me when only one is free"
            help="A paid session is given to them and confirmed at once. If two or more are free, or nobody is, it waits for you."
            value={autoAssignEnabled}
            note={autoAssignReadiness && <span className={autoAssignReadiness.ready ? "text-slate-600" : ""}>{autoAssignReadiness.message}</span>}
          />
          <SettingSwitch
            settingKey="therapist_suggestions_enabled"
            title="Let a therapist suggest the next session"
            help="On a programme that is theirs. Nothing is booked until the patient says yes."
            value={therapistSuggestionsEnabled}
          />
        </div>
      </Fold>

      <Fold
        id="prog-programmes"
        icon="fa-layer-group"
        title="Using up a programme"
        now={`${settings.packageDefaultValidityDays} days for video, ${settings.homeVisitDefaultValidityDays} for home visits`}
      >
        <SettingRows
          rows={[
            {
              settingKey: "package_default_validity_days",
              title: "Video sessions: use them within",
              label: "Default validity for video sessions, in days",
              help: "Unless the programme sets its own. Programmes already sold keep theirs.",
              value: settings.packageDefaultValidityDays,
              unit: "days",
              min: 1,
            },
            {
              settingKey: "home_visit_default_validity_days",
              title: "Home visits: use them within",
              label: "Default validity for home visits, in days",
              value: settings.homeVisitDefaultValidityDays,
              unit: "days",
              min: 1,
            },
            {
              settingKey: "package_expiry_reminder_days",
              title: "Remind the patient",
              label: "Expiry reminder lead time, in days",
              help: "It also shows as “Expiring soon” for you.",
              value: settings.packageExpiryReminderDays,
              unit: "days before",
            },
            {
              settingKey: "package_bulk_schedule_max",
              title: "Video sessions booked in one go",
              label: "Most video sessions a patient can schedule at once",
              value: settings.packageBulkScheduleMax,
              unit: "at most",
              min: 1,
            },
            {
              settingKey: "home_visit_bulk_schedule_max",
              title: "Home visits booked in one go",
              label: "Most home visits a patient can schedule at once",
              value: settings.homeVisitBulkScheduleMax,
              unit: "at most",
              min: 1,
            },
          ]}
        />
      </Fold>
    </>
  );
}
