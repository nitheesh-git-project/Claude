// "Settings in use" on the stats page: the clinic's own values its figures
// are worked out with, each beside the figures it changes. Read only: every
// one of them is changed in the admin.
//
// A value is what parseAdminSettings() answered, so a setting nobody has
// touched shows the value it really runs on. No key, address or contact
// detail belongs here.

import type { AdminSettings } from "./adminSettings";
import { formatInr } from "./formatMoney";
import { countText, plural } from "./statsBentoBlocks";
import type { BentoInputs } from "./statsBentoInputs";
import { visitRecordStart } from "./statsVisits";
import { formatClinicDateTime } from "./formatDateTime";
import { VISIT_KEPT_DAYS } from "./visitRecord";

export type SettingRow = { name: string; value: string; changes: string; tone?: "good" | "wait" };
export type SettingGroup = { title: string; rows: SettingRow[] };

const hours = (n: number, tail: string) => `${plural(n, "hour")} ${tail}`;
const minutes = (n: number, tail: string) => `${plural(n, "minute")} ${tail}`;
const onOff = (v: boolean) => (v ? "On" : "Off");

function source(state: "ok" | "not-set-up" | "unreadable" | undefined): Pick<SettingRow, "value" | "tone"> {
  if (state === "ok") return { value: "Connected", tone: "good" };
  return state === "unreadable" ? { value: "Not answering just now", tone: "wait" } : { value: "Not connected", tone: "wait" };
}

/** Null when the settings could not be read: the screen says so rather than show the shipped defaults as the clinic's. */
export function buildSettingsInUse(i: Pick<BentoInputs, "settings" | "goals" | "ga" | "gsc" | "visits">): SettingGroup[] | null {
  const s: AdminSettings | null | undefined = i.settings;
  if (!s) return null;
  const began = i.visits ? visitRecordStart(i.visits) : null;
  return [
    {
      title: "Booking",
      rows: [
        { name: "Earliest an online session can be booked", value: hours(s.onlineBookingLeadTimeHours, "ahead"), changes: "Times shown to patients" },
        { name: "How far ahead patients can book", value: plural(s.bookingHorizonDays, "day"), changes: "Times shown to patients" },
        { name: "Home visits", value: onOff(s.homeVisitEnabled), changes: "Home-visit sessions and sales" },
        { name: "Earliest a home visit can be booked", value: hours(s.homeVisitLeadTimeHours, "ahead"), changes: "Times shown to patients" },
        { name: "Gap between two home visits", value: plural(s.homeVisitTravelBufferMinutes, "minute"), changes: "Therapists' availability" },
        { name: "Tries to pay before the account opens", value: plural(s.paymentTriesBeforeAccess, "try", "tries"), changes: "Started, didn't pay" },
      ],
    },
    {
      title: "Cancelling and refunds",
      rows: [
        { name: "Full refund if an online session is cancelled", value: hours(s.onlineCancellationRefundHours, "or more before"), changes: "Refunds, Total sales" },
        { name: "Full refund if a home visit is cancelled", value: hours(s.homeVisitCancellationRefundHours, "or more before"), changes: "Refunds, Total sales" },
        { name: "Last moment a patient can cancel", value: minutes(s.patientCancelCutoffMinutes, "before"), changes: "Sessions" },
        { name: "Last moment a patient can move a session", value: hours(s.patientRescheduleCutoffHours, "before"), changes: "Sessions" },
      ],
    },
    {
      title: "Money",
      rows: [
        { name: "Payment company's fee", value: `${s.paymentGatewayFeePercent}%`, changes: "Reaching your bank, Profit & loss" },
        { name: "Cash at home visits", value: s.homeVisitCashEnabled ? "Accepted" : "Not accepted", changes: "Money in, Payments" },
        { name: "Monthly goal, money", value: i.goals?.moneyPaise ? formatInr(i.goals.moneyPaise) : "Not set", changes: "This month's goals", ...(i.goals?.moneyPaise ? {} : { tone: "wait" as const }) },
        { name: "Monthly goal, sessions", value: i.goals?.sessions ? plural(i.goals.sessions, "session") : "Not set", changes: "This month's goals", ...(i.goals?.sessions ? {} : { tone: "wait" as const }) },
      ],
    },
    {
      title: "Sessions",
      rows: [
        { name: "Video link opens", value: minutes(s.joinWindowMinutes, "before"), changes: "Sessions today" },
        { name: "A session can be marked completed", value: minutes(s.sessionCompletedAfterMinutes, "after it starts"), changes: "Sessions completed" },
        { name: "A programme stays valid for", value: plural(s.packageDefaultValidityDays, "day"), changes: "Programmes & visit packs" },
        { name: "Therapist given automatically", value: onOff(s.autoAssignTherapistEnabled), changes: "No therapist yet" },
      ],
    },
    {
      title: "How visits are counted",
      rows: [
        { name: "The site's own visit record", value: !i.visits ? "We couldn't read this just now" : began ? `Since ${formatClinicDateTime(began)} IST` : "No visit counted yet", changes: "Visits, Visitors, Visits that paid", ...(began ? { tone: "good" as const } : { tone: "wait" as const }) },
        { name: "Visits are kept for", value: `${countText(VISIT_KEPT_DAYS)} days`, changes: "How far back Visitors goes" },
        { name: "Google Analytics", ...source(i.ga?.state), changes: "Visits before the site's own record began" },
        { name: "Google Search Console", ...source(i.gsc?.state), changes: "Google search figures" },
      ],
    },
  ];
}
