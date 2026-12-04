import { leadTimeMsFromHours } from "@/lib/bookingSlots";
import { DEFAULT_ADMIN_SETTINGS } from "@/lib/adminSettings";

// The home-visit lead time, judged on the server.
//
// `site_settings.home_visit_lead_time_hours` was read by the pickers, the
// patient's "Ask for a new time" and Reschedule -- and by no purchase route.
// `home-visit/book-cash` and `home-visit/book-visits` checked only "in the
// future", so a forced call booked a visit for the next hour and ambushed a
// therapist who needs the time to travel (QA Booking D2). The picker hides
// those hours; this is the copy that binds. One module so the routes and the
// pickers cannot drift into two answers to "how soon can a visit be booked".

/** The configured hours, or the default when the setting could not be read. */
export function homeVisitLeadTimeHoursOrDefault(hours: number | null | undefined): number {
  return typeof hours === "number" && Number.isFinite(hours) && hours >= 0
    ? hours
    : DEFAULT_ADMIN_SETTINGS.homeVisitLeadTimeHours;
}

/** Whether a visit starting at `slotMs` is closer than the lead time allows. */
export function insideHomeVisitLeadTime(slotMs: number, nowMs: number, hours: number): boolean {
  return slotMs < nowMs + leadTimeMsFromHours(hours);
}

/** The sentence the patient is told. Whole hours, as the pickers print them. */
export function homeVisitLeadTimeError(hours: number): string {
  return `Please pick a time at least ${hours} hour${hours === 1 ? "" : "s"} from now.`;
}
