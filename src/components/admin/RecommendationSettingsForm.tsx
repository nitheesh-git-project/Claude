"use client";

import type { AdminSettings } from "@/lib/adminSettings";
import Fold from "@/components/admin/Fold";
import SettingRows, { SettingSwitch } from "@/components/admin/SettingRows";

/**
 * Settings -> Programmes & home visits: what happens to a course of sessions
 * a therapist recommends.
 */
export default function RecommendationSettingsForm({
  settings,
  requiresApproval,
  fastTrackEnabled,
}: {
  settings: AdminSettings;
  /** Read by the page in its own query: a database without the column keeps
   *  approval on rather than losing this form. */
  requiresApproval: boolean;
  /** Null when it could not be read: nothing is fast-tracked then. */
  fastTrackEnabled: boolean | null;
}) {
  return (
    <Fold
      id="prog-recommendations"
      icon="fa-clipboard-check"
      title="When a therapist recommends a course"
      now={requiresApproval ? (fastTrackEnabled ? "You approve the ones that need a decision" : "You approve each one first") : "It goes straight to the patient"}
    >
      <div className="divide-y divide-slate-100">
        <SettingSwitch
          settingKey="care_plan_requires_approval"
          title="I approve it before the patient sees it"
          help="It waits under Sessions → Programmes until you decide. Off, the patient gets it as soon as the therapist saves."
          value={requiresApproval}
        />
        {/* Only means something while approval is on. */}
        {requiresApproval && (
          <SettingSwitch
            settingKey="care_plan_fast_track_enabled"
            title="Send the simple ones without me"
            help="Only when the programme has not changed since it was written and the patient has no sessions left unused. The rest still wait for you."
            value={fastTrackEnabled}
            testId="care-plan-fast-track-toggle"
          />
        )}
      </div>
      <div className="mt-5 border-t border-slate-100 pt-5">
        <SettingRows
          rows={[
            {
              settingKey: "care_plan_default_expiry_days",
              title: "The patient has this long to answer",
              label: "How long a recommendation holds, in days",
              help: "Counted from the day it reaches them.",
              value: settings.carePlanDefaultExpiryDays,
              unit: "days",
              min: 1,
            },
            {
              settingKey: "care_plan_max_frequency_per_week",
              title: "Most sessions a week a therapist can recommend",
              label: "Most sessions a week a clinician may ask for",
              help: "A programme with a lower limit of its own keeps it.",
              value: settings.carePlanMaxFrequencyPerWeek,
              unit: "a week",
              min: 1,
              max: 7,
            },
          ]}
        />
      </div>
    </Fold>
  );
}
