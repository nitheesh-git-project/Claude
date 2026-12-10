import { describe, expect, it } from "vitest";
import type { StatsAppointment } from "@/lib/statsOverview";
import {
  buildStatsLive,
  buildStatsPeople,
  buildStatsSessions,
  liveFeedText,
  sessionState,
  startsIn,
  timelineLanes,
  timeAgo,
  type StatsPeopleInputs,
} from "@/lib/statsPeopleSessions";

// Wednesday 10 Dec 2026, noon IST.
const NOW = new Date("2026-12-10T12:00:00+05:30").getTime();

let n = 0;
function appt(over: Partial<StatsAppointment>): StatsAppointment {
  n += 1;
  return {
    id: `a${n}`,
    status: "completed",
    payment_status: "paid",
    amount_paid_paise: 100_000,
    category_id: "c1",
    therapist_id: "t1",
    patient_id: "p1",
    created_at: "2026-11-01T00:00:00Z",
    paid_at: null,
    slot_time: "2026-12-01T10:00:00+05:30",
    no_show: false,
    refund_status: null,
    refund_amount_paise: null,
    concern: null,
    razorpay_payment_id: null,
    therapist_payout_paid_at: null,
    therapist_payout_amount_paise: null,
    therapist_payout_method: null,
    therapist_payout_note: null,
    patient_rating: null,
    patient_feedback: null,
    therapist_rating: null,
    therapist_feedback: null,
    ...over,
  };
}

function inputs(over: Partial<StatsPeopleInputs> = {}): StatsPeopleInputs {
  return { appointments: [], patients: [], profiles: [], categories: [], activity: [], ...over };
}

describe("buildStatsPeople", () => {
  it("counts people, approvals, new patients and where they came from", () => {
    const people = buildStatsPeople(
      inputs({
        patients: [
          { id: "p1", created_at: "2026-12-01T05:00:00Z", referred: true },
          { id: "p2", created_at: "2026-12-02T05:00:00Z" },
          { id: "p3", created_at: "2026-01-02T05:00:00Z" },
        ],
        profiles: [
          { role: "therapist", approved: true, active: true },
          { role: "therapist", approved: true, active: false },
          { role: "therapist", approved: false, active: true },
          { role: "patient", approved: false, active: true },
          { role: "hospital", approved: true, active: true },
          { role: "hospital", approved: true, active: false },
        ],
      }),
      "30d",
      NOW
    );
    expect(people).toMatchObject({
      patients: 3,
      therapists: 1,
      hospitals: 1,
      waitingApproval: 2,
      newPatients: 2,
      newFromHospitals: 1,
    });
  });

  it("puts stars in their row, leaves out excluded ratings, and counts therapists, not names", () => {
    const people = buildStatsPeople(
      inputs({
        appointments: [
          appt({ patient_rating: 5, patient_id: "p1", therapist_id: "t1" }),
          appt({ patient_rating: 5, patient_id: "p1", therapist_id: "t2" }),
          appt({ patient_rating: 2, patient_id: "p2" }),
          appt({ patient_rating: 1, patient_rating_excluded: true, patient_id: "p3" }),
          // Outside the range: no star.
          appt({ patient_rating: 4, slot_time: "2026-06-01T10:00:00+05:30" }),
        ],
      }),
      "30d",
      NOW
    );
    expect(people.stars).toEqual([0, 1, 0, 0, 2]);
    expect(people.therapistsWhoSawPatients).toBe(2);
    // p1 had three sessions in all, p2 and p3 one each.
    expect(people.returningPercent).toBeCloseTo(100 / 3);
  });
});

describe("buildStatsSessions", () => {
  it("sorts every booking by what became of it", () => {
    expect(sessionState(appt({}))).toBe("done");
    expect(sessionState(appt({ status: "confirmed" }))).toBe("booked");
    expect(sessionState(appt({ status: "confirmed", payment_status: "pending", payment_terms: "pay_later" }))).toBe("booked");
    expect(sessionState(appt({ status: "requested", payment_status: "pending" }))).toBe("unpaid");
    expect(sessionState(appt({ status: "cancelled" }))).toBe("cancelled");
  });

  it("splits done sessions by mode, weekday, part of day and treatment", () => {
    const sessions = buildStatsSessions(
      {
        categories: [
          { id: "c1", title: "Back pain" },
          { id: "c2", title: "Knee" },
          { id: "c3", title: "Stroke" },
        ],
        appointments: [
          // Mon 7 Dec, 9:30 IST, online, Back pain.
          appt({ slot_time: "2026-12-07T09:30:00+05:30" }),
          // Mon 7 Dec, 14:00 IST, home, Knee.
          appt({ slot_time: "2026-12-07T14:00:00+05:30", visit_mode: "home_visit", category_id: "c2" }),
          // Sun 6 Dec, 18:30 IST, online, Back pain.
          appt({ slot_time: "2026-12-06T18:30:00+05:30" }),
          // 23:30 IST on Tue 8 Dec is still Tuesday evening, though it is Tuesday 18:00 UTC.
          appt({ slot_time: "2026-12-08T23:30:00+05:30", category_id: "c3" }),
          appt({ status: "cancelled", slot_time: "2026-12-07T10:00:00+05:30" }),
          appt({ status: "requested", payment_status: "pending", slot_time: "2026-12-12T10:00:00+05:30" }),
          appt({ status: "confirmed", slot_time: "2026-12-10T17:00:00+05:30" }),
        ],
      },
      "30d",
      NOW,
      2
    );
    expect(sessions.states).toEqual({ done: 4, booked: 1, unpaid: 0, cancelled: 1 });
    // The pending request is dated after today, so outside the range.
    expect(sessions.total).toBe(6);
    expect(sessions.online).toBe(3);
    expect(sessions.homeVisit).toBe(1);
    expect(sessions.byWeekday).toEqual([2, 1, 0, 0, 0, 0, 1]);
    expect(sessions.byTimeOfDay).toEqual([1, 1, 2]);
    expect(sessions.topTreatments).toEqual([
      { title: "Back pain", count: 2 },
      { title: "Knee", count: 1 },
      { title: "Other", count: 1 },
    ]);
  });
});

describe("buildStatsLive", () => {
  it("knows what is on now, what is next, and how today stands", () => {
    const live = buildStatsLive(
      {
        appointments: [
          appt({ slot_time: "2026-12-10T09:00:00+05:30" }),
          // Started 11:30, an hour long: on now.
          appt({ status: "confirmed", slot_time: "2026-12-10T11:30:00+05:30", duration_minutes: 60, visit_mode: "home_visit" }),
          // Started 10:00 for 45 min, not marked done: late.
          appt({ status: "confirmed", slot_time: "2026-12-10T10:00:00+05:30", duration_minutes: 45 }),
          appt({ status: "confirmed", slot_time: "2026-12-10T16:00:00+05:30" }),
          appt({ status: "confirmed", slot_time: "2026-12-11T09:00:00+05:30" }),
          appt({ status: "cancelled", slot_time: "2026-12-10T15:00:00+05:30" }),
          // Unpaid request: not on the day's list.
          appt({ status: "requested", payment_status: "pending", slot_time: "2026-12-10T13:00:00+05:30" }),
        ],
        activity: [],
      },
      NOW
    );
    expect(live.inProgress).toEqual({ online: 0, homeVisit: 1 });
    expect(live.today.map((s) => s.state)).toEqual(["done", "late", "now", "later"]);
    expect(live.todayCancelled).toBe(1);
    expect(live.next).toEqual({ startMs: new Date("2026-12-10T16:00:00+05:30").getTime(), homeVisit: false });
  });

  it("tells the feed without names, newest first, and drops what it cannot say", () => {
    const live = buildStatsLive(
      {
        appointments: [],
        activity: [
          { actor_role: "patient", action: "appointment.requested", created_at: "2026-12-10T06:20:00Z" },
          { actor_role: "therapist", action: "not.a.real.action", created_at: "2026-12-10T06:25:00Z" },
          { actor_role: "patient", action: "appointment.booked_free", created_at: "2026-12-10T06:28:00Z" },
        ],
      },
      NOW
    );
    expect(live.feed.map((f) => f.text)).toEqual(["A patient confirmed a free session", "A patient started booking a session"]);
    expect(liveFeedText({ actor_role: "admin", action: "appointment.requested", created_at: "" })).toBeNull();
  });

  it("says times plainly", () => {
    expect(timeAgo(NOW - 20_000, NOW)).toBe("just now");
    expect(timeAgo(NOW - 4 * 60_000, NOW)).toBe("4 min ago");
    expect(timeAgo(NOW - 3 * 3_600_000, NOW)).toBe("3 hr ago");
    expect(timeAgo(NOW - 26 * 3_600_000, NOW)).toBe("1 day ago");
    expect(startsIn(NOW + 25 * 60_000, NOW)).toBe("in 25 min");
    expect(startsIn(NOW + 190 * 60_000, NOW)).toBe("in 3 hr 10 min");
    expect(startsIn(NOW + 120 * 60_000, NOW)).toBe("in 2 hr");
    expect(startsIn(NOW + 30 * 3_600_000, NOW)).toBe("in 1 day");
  });
});

describe("timelineLanes", () => {
  it("puts overlapping sessions on separate rows and reuses a free row", () => {
    const h = 3_600_000;
    const out = timelineLanes([
      { startMs: 9 * h, endMs: 10 * h },
      { startMs: 9.5 * h, endMs: 10.5 * h },
      { startMs: 10 * h, endMs: 11 * h },
      { startMs: 12 * h, endMs: 13 * h },
    ]);
    expect(out.lanes).toEqual([0, 1, 0, 0]);
    expect(out.count).toBe(2);
    expect(timelineLanes([]).count).toBe(1);
  });
});
