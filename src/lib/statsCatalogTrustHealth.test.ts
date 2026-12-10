import { describe, expect, it } from "vitest";
import type { StatsAppointment } from "@/lib/statsOverview";
import {
  buildStatsCatalog,
  buildStatsHealth,
  buildStatsTrust,
  median,
  sinceText,
  topRows,
  type StatsHealthInputs,
  type StatsTrustInputs,
} from "@/lib/statsCatalogTrustHealth";

// Wednesday 10 Dec 2026, noon IST. "30d" runs from 10 Nov IST midnight.
const NOW = new Date("2026-12-10T12:00:00+05:30").getTime();
const HOUR = 3_600_000;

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

describe("topRows", () => {
  it("sorts biggest first and folds the tail into Other", () => {
    const rows = topRows(new Map([["a", 1], ["b", 5], ["c", 3], ["d", 2], ["e", 0]]), 2);
    expect(rows).toEqual([
      { label: "b", value: 5 },
      { label: "c", value: 3 },
      { label: "Other", value: 3 },
    ]);
    // One row past the cut is shown as itself, not as "Other".
    expect(topRows(new Map([["a", 2], ["b", 1]]), 1)).toHaveLength(2);
  });
});

describe("buildStatsCatalog", () => {
  it("counts the catalogue, home visits by area, the waitlist and promo use", () => {
    const catalog = buildStatsCatalog(
      {
        appointments: [
          appt({ category_id: "c1" }),
          appt({ category_id: "c2", visit_mode: "home_visit", visit_area_id: "ar1" }),
          appt({ category_id: "c2", visit_mode: "home_visit", visit_area_id: "ar1" }),
          appt({ category_id: "c2", visit_mode: "home_visit", visit_area_id: null }),
          // Cancelled and out-of-range bookings count for nothing.
          appt({ category_id: "c3", status: "cancelled" }),
          appt({ category_id: "c4", slot_time: "2026-01-01T10:00:00+05:30" }),
          appt({ discount_source: "promo_code", promo_code_id: "pr1", discount_paise: 20_000 }),
          appt({ discount_source: "promo_code", promo_code_id: "gone", discount_paise: 5_000 }),
          appt({ discount_source: "first_session", discount_paise: 50_000 }),
        ],
        categories: [
          { id: "c1", title: "Back pain", active: true },
          { id: "c2", title: "Stroke", active: true },
          { id: "c3", title: "Knee", active: true },
          { id: "c4", title: "Neck", active: true },
          { id: "c5", title: "Old", active: false },
        ],
        areas: [
          { id: "ar1", area_name: "Indiranagar", city: "Bengaluru", active: true },
          { id: "ar2", area_name: "Koramangala", city: "bengaluru ", active: true },
          { id: "ar3", area_name: "Closed", city: "Mysuru", active: false },
        ],
        countries: [
          { country_code: "US", enabled: true },
          { country_code: "GB", enabled: false },
        ],
        promos: [
          { id: "pr1", code: "WELCOME", active: true, starts_at: null, ends_at: null },
          { id: "pr2", code: "LATER", active: true, starts_at: "2027-01-01T00:00:00Z", ends_at: null },
          { id: "pr3", code: "OFF", active: false, starts_at: null, ends_at: null },
        ],
        waitlist: [
          { status: "new", created_at: "2026-12-05T00:00:00Z" },
          { status: "served", created_at: "2026-12-05T00:00:00Z" },
          { status: "new", created_at: "2025-12-05T00:00:00Z" },
        ],
      },
      "30d",
      NOW
    );
    expect(catalog.conditionsOnOffer).toBe(4);
    expect(catalog.conditionsBooked).toBe(2);
    expect(catalog.areasActive).toBe(2);
    expect(catalog.citiesActive).toBe(1);
    expect(catalog.otherCountries).toBe(1);
    expect(catalog.promosRunning).toBe(1);
    expect(catalog.homeVisitsDone).toBe(3);
    expect(catalog.homeVisitsByArea).toEqual([
      { label: "Indiranagar", value: 2 },
      { label: "Area not set", value: 1 },
    ]);
    expect(catalog.waitlist).toEqual({ new: 1, contacted: 0, served: 1, declined: 0 });
    expect(catalog.waitlistWaitingNow).toBe(2);
    expect(catalog.promo.uses).toBe(2);
    expect(catalog.promo.discountPaise).toBe(25_000);
    expect(catalog.promo.byCode.map((r) => r.label).sort()).toEqual(["Code since removed", "WELCOME"]);
  });
});

function trustInputs(over: Partial<StatsTrustInputs> = {}): StatsTrustInputs {
  return {
    risks: [],
    grievances: [],
    dataRequests: [],
    deletions: [],
    trustedCodes: [],
    cookieConsents: [],
    whatsappConsents: [],
    ...over,
  };
}

describe("buildStatsTrust", () => {
  it("counts open flags, complaints, requests, deletions and consents without who", () => {
    const trust = buildStatsTrust(
      trustInputs({
        risks: [
          { severity: "high", status: "open", detected_at: "2026-12-01T00:00:00Z" },
          { severity: "low", status: "reviewing", detected_at: "2025-01-01T00:00:00Z" },
          { severity: "medium", status: "dismissed", detected_at: "2026-12-02T00:00:00Z" },
        ],
        grievances: [
          { category: "payment", status: "resolved", created_at: "2026-12-01T00:00:00Z", resolved_at: "2026-12-03T00:00:00Z" },
          { category: "payment", status: "resolved", created_at: "2026-12-01T00:00:00Z", resolved_at: "2026-12-05T00:00:00Z" },
          { category: "service", status: "new", created_at: "2026-12-08T00:00:00Z", resolved_at: null },
          { category: "other", status: "acknowledged", created_at: "2025-12-08T00:00:00Z", resolved_at: null },
        ],
        dataRequests: [
          { kind: "deletion", status: "open", created_at: "2026-12-01T00:00:00Z", resolved_at: null },
          { kind: "export", status: "in_progress", created_at: "2025-12-01T00:00:00Z", resolved_at: null },
          { kind: "export", status: "completed", created_at: "2026-12-01T00:00:00Z", resolved_at: "2026-12-02T00:00:00Z" },
        ],
        deletions: [
          { reason: "user_request", deleted_at: "2026-12-01T00:00:00Z" },
          { reason: "test_account", deleted_at: "2026-12-01T00:00:00Z" },
          { reason: "user_request", deleted_at: "2025-12-01T00:00:00Z" },
        ],
        trustedCodes: [{ status: "active" }, { status: "redeemed" }, { status: "redeemed" }],
        cookieConsents: [
          { action: "accept_all", created_at: "2026-12-01T00:00:00Z" },
          { action: "reject_all", created_at: "2026-12-01T00:00:00Z" },
          { action: "save", created_at: "2025-12-01T00:00:00Z" },
        ],
        whatsappConsents: [
          { patient_id: "p1", choice: "granted", created_at: "2026-11-01T00:00:00Z" },
          { patient_id: "p1", choice: "withdrawn", created_at: "2026-12-01T00:00:00Z" },
          { patient_id: "p2", choice: "granted", created_at: "2026-12-01T00:00:00Z" },
        ],
      }),
      "30d",
      NOW
    );
    expect(trust.risksOpen).toEqual({ high: 1, medium: 0, low: 1 });
    expect(trust.risksRaised).toBe(2);
    expect(trust.risksClosed).toBe(1);
    expect(trust.grievances).toEqual({ new: 1, acknowledged: 0, resolved: 2 });
    expect(trust.grievancesOpenNow).toBe(2);
    expect(trust.grievanceMedianDays).toBe(3);
    expect(trust.grievancesByCategory[0]).toEqual({ label: "A payment", value: 2 });
    expect(trust.requestsOpen).toEqual({ deletion: 1, export: 1 });
    expect(trust.requestsCompleted).toBe(1);
    expect(trust.deletions).toBe(2);
    expect(trust.trustedCodes).toEqual({ active: 1, redeemed: 2, revoked: 0 });
    expect(trust.cookies).toEqual({ acceptAll: 1, chose: 0, rejectAll: 1, dismissed: 0 });
    expect(trust.whatsapp).toEqual({ optedIn: 1, optedOut: 1 });
    // Nothing that identifies a person comes out.
    expect(JSON.stringify(trust)).not.toContain("p1");
  });

  it("has no median when nothing was resolved", () => {
    expect(median([])).toBeNull();
    expect(median([1, 5, 2])).toBe(2);
  });
});

function healthInputs(over: Partial<StatsHealthInputs> = {}): StatsHealthInputs {
  return {
    appointments: [],
    emails: [],
    whatsapp: [],
    paymentTries: [],
    paymentFailures: 0,
    checkoutSpeed: { samples: 20, p50Ms: 1200, p90Ms: 2500, stageP50Ms: { signup: null, create: null, order: null } },
    sweep: { finished_at: new Date(NOW - 3 * HOUR).toISOString(), complete: true },
    ...over,
  };
}

const status = (h: ReturnType<typeof buildStatsHealth>, id: string) => h.checks.find((c) => c.id === id)?.status;

describe("buildStatsHealth", () => {
  it("is all good on a quiet, healthy day", () => {
    const h = buildStatsHealth(healthInputs(), "last 30 days", NOW);
    expect(h.good).toBe(h.checks.length);
    expect(h.checks.find((c) => c.id === "scan")?.headline).toBe("Last ran 3 hr ago and checked everything");
    expect(h.checks.find((c) => c.id === "speed")?.headline).toBe("9 in 10 payment screens opened within 2.5\u00a0s");
  });

  it("flags failed messages, our checkout errors and slow or unknown speed", () => {
    const h = buildStatsHealth(
      healthInputs({
        emails: [{ status: "sent" }, { status: "sent" }, { status: "failed" }, { status: "skipped" }],
        whatsapp: [{ status: "failed" }, { status: "failed" }, { status: "sent" }],
        paymentTries: [{ outcome: "server_error" }, { outcome: "dismissed" }, { outcome: "failed" }],
        paymentFailures: 4,
        checkoutSpeed: { samples: 20, p50Ms: 4000, p90Ms: 9000, stageP50Ms: { signup: null, create: null, order: null } },
        sweep: { finished_at: new Date(NOW - 50 * HOUR).toISOString(), complete: false },
      }),
      "last 30 days",
      NOW
    );
    expect(status(h, "messages")).toBe("look");
    expect(h.emails).toEqual({ sent: 2, skipped: 1, failed: 1 });
    expect(status(h, "whatsapp")).toBe("broken");
    expect(status(h, "payments")).toBe("look");
    expect(h.payments).toEqual({ bankDeclined: 4, closedByPatient: 1, ourError: 1 });
    expect(status(h, "speed")).toBe("look");
    expect(status(h, "scan")).toBe("look");
    expect(h.checks.find((c) => c.id === "scan")?.headline).toBe("Last ran 2 days ago but skipped some checks");

    const heldBack = buildStatsHealth(healthInputs({ emails: [{ status: "skipped" }, { status: "skipped" }] }), "last 30 days", NOW);
    expect(heldBack.checks.find((c) => c.id === "messages")?.headline).toBe("None sent: 2 held back on purpose");
    expect(status(heldBack, "messages")).toBe("good");

    const unknown = buildStatsHealth(healthInputs({ checkoutSpeed: null, sweep: null }), "last 30 days", NOW);
    expect(status(unknown, "speed")).toBe("unknown");
    expect(status(unknown, "scan")).toBe("unknown");
    const few = buildStatsHealth(
      healthInputs({ checkoutSpeed: { samples: 3, p50Ms: 1, p90Ms: 1, stageP50Ms: { signup: null, create: null, order: null } } }),
      "last 30 days",
      NOW
    );
    expect(status(few, "speed")).toBe("unknown");
  });

  it("finds upcoming video sessions without a link, sooner being worse", () => {
    const upcoming = (hours: number, link: boolean, over: Partial<StatsAppointment> = {}) =>
      appt({
        status: "confirmed",
        payment_status: "paid",
        slot_time: new Date(NOW + hours * HOUR).toISOString(),
        has_meet_link: link,
        ...over,
      });
    const later = buildStatsHealth(
      healthInputs({ appointments: [upcoming(48, false), upcoming(5, true), upcoming(5, false, { visit_mode: "home_visit" })] }),
      "last 30 days",
      NOW
    );
    expect(later.video).toEqual({ upcoming: 2, ready: 1, missing: 1, missingSoon: 0 });
    expect(status(later, "video")).toBe("look");
    const one = buildStatsHealth(healthInputs({ appointments: [upcoming(30, true)] }), "last 30 days", NOW);
    expect(one.checks.find((c) => c.id === "video")?.headline).toBe("The one upcoming session has its link");
    const soon = buildStatsHealth(healthInputs({ appointments: [upcoming(5, false)] }), "last 30 days", NOW);
    expect(status(soon, "video")).toBe("broken");
    expect(soon.checks.find((c) => c.id === "video")?.headline).toBe("1 session in the next 24 hours has no link yet");
  });
});

describe("sinceText", () => {
  it("says roughly how long ago", () => {
    expect(sinceText(NOW - 30_000, NOW)).toBe("just now");
    expect(sinceText(NOW - 5 * 60_000, NOW)).toBe("5 min ago");
    expect(sinceText(NOW - 26 * HOUR, NOW)).toBe("1 day ago");
  });
});
