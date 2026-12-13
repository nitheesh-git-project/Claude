import { describe, expect, it } from "vitest";
import { weeklyFigures, weeklySummaryDue, weeklySummaryEmail, weekToSummarise } from "./statsWeekly";
import type { BentoInputs } from "./statsBentoInputs";

// Monday 14 December 2026, 9 AM IST.
const MONDAY_9 = Date.parse("2026-12-14T03:30:00Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe("weekToSummarise and weeklySummaryDue: when the summary goes", () => {
  it("summarises the last whole Monday-to-Sunday week, in IST", () => {
    expect(weekToSummarise(MONDAY_9)).toMatchObject({ key: "2026-12-07", label: "7 Dec – 13 Dec" });
    // Sunday 11:30 PM IST still belongs to the week before that.
    expect(weekToSummarise(Date.parse("2026-12-13T18:00:00Z")).key).toBe("2026-11-30");
  });

  it("is due from 8 AM IST on Monday until Tuesday ends, once per week", () => {
    expect(weeklySummaryDue(MONDAY_9 - HOUR - 1, null)).toBe(false);
    expect(weeklySummaryDue(MONDAY_9 - HOUR, null)).toBe(true);
    expect(weeklySummaryDue(MONDAY_9, "2026-11-30")).toBe(true);
    expect(weeklySummaryDue(MONDAY_9, "2026-12-07")).toBe(false);
    expect(weeklySummaryDue(MONDAY_9 + DAY, null)).toBe(true);
    // Switched on on a Wednesday: waits for next Monday rather than send a stale week.
    expect(weeklySummaryDue(MONDAY_9 + 2 * DAY, null)).toBe(false);
  });
});

function pay(paise: number, at: string) {
  return { purpose: "appointment", status: "captured", amount_paise: paise, captured_amount_paise: paise, refunded_paise: 0, target_appointment_id: null, target_package_purchase_id: null, target_home_visit_purchase_id: null, patient_id: null, created_at: at, captured_at: at };
}

const INPUTS = {
  payments: [pay(12_000_00, "2026-12-08T06:00:00Z"), pay(10_000_00, "2026-12-02T06:00:00Z"), pay(5_00, "2026-12-14T02:00:00Z")],
  appointments: [
    { id: "1", status: "completed", no_show: false, completed_at: "2026-12-09T06:00:00Z", slot_time: "2026-12-09T05:00:00Z", payment_status: "paid", payment_terms: null, cash_collected_amount_paise: null, cash_collected_at: null },
    { id: "2", status: "completed", no_show: false, completed_at: "2026-12-10T06:00:00Z", slot_time: "2026-12-10T05:00:00Z", payment_status: "paid", payment_terms: null, cash_collected_amount_paise: 3_000_00, cash_collected_at: "2026-12-10T06:00:00Z" },
    { id: "3", status: "confirmed", no_show: false, completed_at: null, slot_time: "2026-12-15T05:00:00Z", payment_status: "paid", payment_terms: null, cash_collected_amount_paise: null, cash_collected_at: null },
    { id: "4", status: "cancelled", no_show: false, completed_at: null, slot_time: "2026-12-16T05:00:00Z", payment_status: "paid", payment_terms: null, cash_collected_amount_paise: null, cash_collected_at: null },
  ],
  profiles: [
    { id: "p1", role: "patient", full_name: "Asha Rao", created_at: "2026-12-08T06:00:00Z" },
    { id: "p2", role: "therapist", full_name: "Kiran Shah", created_at: "2026-12-08T06:00:00Z" },
  ],
} as unknown as Pick<BentoInputs, "payments" | "appointments" | "profiles">;

describe("weeklyFigures: last week against the week before", () => {
  it("counts money in (cash at the door too), completed sessions, new patients and the week ahead", () => {
    const f = weeklyFigures(INPUTS, null, MONDAY_9)!;
    expect(f.moneyPaise).toBe(15_000_00);
    expect(f.sessions).toBe(2);
    expect(f.lines).toEqual([
      { label: "Money in", value: "₹15,000", change: "Up 50% vs the week before" },
      { label: "Completed sessions", value: "2", change: "New: none in the week before" },
      { label: "New patients", value: "1", change: "New: none in the week before" },
      { label: "Booked for this week", value: "1", change: null },
    ]);
    expect(f.goals).toBeNull();
  });

  it("adds the goals as the week ended, in the month it ended in", () => {
    const f = weeklyFigures(INPUTS, { moneyPaise: 31_000_00, sessions: null }, MONDAY_9)!;
    expect(f.goals?.label).toBe("December goals, as the week ended (day 13 of 31)");
    expect(f.goals?.lines[0]).toMatch(/^Money in: ₹25,000 of ₹31,000 \(81%\)\. /);
  });

  it("is null when a source could not be read, so nothing half-true is sent", () => {
    expect(weeklyFigures({ ...INPUTS, payments: null }, null, MONDAY_9)).toBeNull();
  });
});

describe("weeklySummaryEmail", () => {
  it("names no one, links to the stats page and escapes the clinic's name", () => {
    const e = weeklySummaryEmail({ siteName: "Move & Restore", siteUrl: "https://example.test/" }, weeklyFigures(INPUTS, null, MONDAY_9)!);
    expect(e.subject).toBe("Week of 7 Dec – 13 Dec: ₹15,000 in, 2 sessions");
    expect(e.text).toContain("https://example.test/stats");
    expect(e.html).toContain("Move &amp; Restore");
    for (const body of [e.text, e.html]) {
      expect(body).not.toContain("Asha");
      expect(body).not.toContain("Kiran");
    }
  });
});
