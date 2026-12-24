"use client";

import { describeHomeVisitCommitment } from "@/lib/homeVisitAreaCommitments";
import type { AdminSettings } from "@/lib/adminSettings";
import Fold from "@/components/admin/Fold";
import SettingRows, { SettingSwitch } from "@/components/admin/SettingRows";

/** Settings -> Programmes & home visits: the visit itself. A programme's rules
 *  for home visits sit beside the video ones in PackageSettingsForm. */
export default function HomeVisitSettingsForm({
  settings,
  areaCount,
  priceCount,
  commitment,
}: {
  settings: AdminSettings;
  areaCount: number;
  /** Home-visit prices set under Catalog -> Conditions -> Home visits (the
   *  clinic-wide one and any condition's own). */
  priceCount: number;
  /**
   * Paid visits still to deliver. `null` means the read failed and
   * `undefined` that this caller does not know -- both say so rather than
   * reading as nothing outstanding.
   */
  commitment?: { purchases: number; visits: number } | null;
}) {
  const notReady = areaCount === 0 || priceCount === 0;
  const owed = describeHomeVisitCommitment(commitment);

  return (
    <>
      <Fold
        id="prog-home-visits"
        icon="fa-house-medical"
        title="Home visits"
        now={settings.homeVisitEnabled ? (settings.homeVisitCashEnabled ? "On. Patients can also pay cash at the door" : "On. Paid online only") : "Off. Nobody can book one"}
      >
        {notReady && (
          <p className="mb-4 rounded-xl bg-amber-50 px-3.5 py-3 text-sm text-amber-900">
            {areaCount === 0 && priceCount === 0
              ? "There are no areas and no home-visit price yet, so nobody could book one."
              : areaCount === 0
                ? "There are no areas yet, so every booking would be turned away."
                : "There is no home-visit price yet. Set one under Prices & areas → Conditions & prices."}
          </p>
        )}
        <div className="divide-y divide-slate-100">
          <SettingSwitch
            settingKey="home_visit_enabled"
            title="Offer home visits"
            help="Off hides the Home Visit page and stops new bookings. Visits already booked stay."
            value={settings.homeVisitEnabled}
            note={settings.homeVisitEnabled ? owed.note : null}
            confirmOff={owed.confirm}
          />
          <SettingSwitch
            settingKey="home_visit_cash_enabled"
            title="Let patients pay cash at the door"
            help="The therapist keeps the cash until they hand it in. Money → Pay therapists counts it."
            value={settings.homeVisitCashEnabled}
          />
        </div>
        <div className="mt-5 border-t border-slate-100 pt-5">
          <SettingRows
            rows={[
              {
                settingKey: "home_visit_lead_time_hours",
                title: "Book at least",
                label: "How far ahead a home visit must be booked",
                help: "The therapist has to travel.",
                value: settings.homeVisitLeadTimeHours,
                unit: "hours ahead",
                min: 1,
              },
              {
                settingKey: "home_visit_travel_buffer_minutes",
                title: "Travel time kept free around a visit",
                label: "Travel buffer",
                help: "Before and after, so two visits across town are never back to back.",
                value: settings.homeVisitTravelBufferMinutes,
                unit: "minutes",
              },
              {
                settingKey: "home_visit_cancellation_refund_hours",
                title: "Full refund if cancelled at least",
                label: "Free cancellation window for a home visit",
                help: "Later than this, nothing goes back.",
                value: settings.homeVisitCancellationRefundHours,
                unit: "hours before",
              },
            ]}
          />
        </div>
      </Fold>

      <Fold id="prog-home-words" icon="fa-pen" title="Words on the Home Visit page" now={settings.homeVisitPageHeading || "The built-in words"}>
        <SettingRows
          rows={[
            {
              kind: "text",
              settingKey: "home_visit_page_heading",
              title: "Heading",
              help: "Leave it empty for the built-in one.",
              value: settings.homeVisitPageHeading,
              maxLength: 120,
            },
            {
              kind: "text",
              settingKey: "home_visit_page_subheading",
              title: "Line under it",
              value: settings.homeVisitPageSubheading,
              rows: 3,
              maxLength: 300,
            },
          ]}
        />
      </Fold>
    </>
  );
}
