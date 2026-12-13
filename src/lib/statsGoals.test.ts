import { describe, expect, it } from "vitest";
import { goalProgress, istMonth, parseStatsGoalsRow, parseStatsGoalsSettings, STATS_SUMMARY_MAX_RECIPIENTS } from "./statsGoals";
import { goals as goalsWidget } from "./statsBentoGoals";
import type { BentoInputs } from "./statsBentoInputs";
import type { BentoCtx } from "./statsBentoCommon";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
// Saturday 12 December 2026, 7:30 PM IST: day 12 of 31.
const NOW = Date.parse("2026-12-12T14:00:00Z");

describe("parseStatsGoalsSettings: the goals form, checked", () => {
  it("takes whole rupees (with Indian commas) and stores paise; empty or zero is no goal", () => {
    const r = parseStatsGoalsSettings({ goalMoneyRupees: "3,00,000", goalSessions: 120, summaryAdminIds: [A] });
    expect(r).toEqual({ ok: true, value: { moneyPaise: 30_000_000, sessions: 120, summaryAdminIds: [A] } });
    expect(parseStatsGoalsSettings({ goalMoneyRupees: "", goalSessions: 0, summaryAdminIds: [] })).toEqual({
      ok: true,
      value: { moneyPaise: null, sessions: null, summaryAdminIds: [] },
    });
  });

  it("refuses part rupees, negatives, huge numbers and odd recipients", () => {
    expect(parseStatsGoalsSettings({ goalMoneyRupees: 10.5 }).ok).toBe(false);
    expect(parseStatsGoalsSettings({ goalMoneyRupees: -1 }).ok).toBe(false);
    expect(parseStatsGoalsSettings({ goalMoneyRupees: 2_000_000_000 }).ok).toBe(false);
    expect(parseStatsGoalsSettings({ goalSessions: "lots" }).ok).toBe(false);
    expect(parseStatsGoalsSettings({ summaryAdminIds: ["not-an-id"] }).ok).toBe(false);
    expect(parseStatsGoalsSettings({ summaryAdminIds: "everyone" }).ok).toBe(false);
    const many = Array.from({ length: STATS_SUMMARY_MAX_RECIPIENTS + 1 }, (_, i) => `${String(i).padStart(8, "0")}-1111-4111-8111-111111111111`);
    expect(parseStatsGoalsSettings({ summaryAdminIds: many }).ok).toBe(false);
  });

  it("drops a repeated recipient and compares ids in lower case", () => {
    const r = parseStatsGoalsSettings({ summaryAdminIds: [A, A.toUpperCase(), B] });
    expect(r.ok && r.value.summaryAdminIds).toEqual([A, B]);
  });

  it("reads a stored row defensively", () => {
    expect(parseStatsGoalsRow({ goal_money_paise: 500, goal_sessions: null, weekly_summary_admin_ids: [A, "x"] })).toEqual({
      moneyPaise: 500,
      sessions: null,
      summaryAdminIds: [A],
    });
    expect(parseStatsGoalsRow(null)).toEqual({ moneyPaise: null, sessions: null, summaryAdminIds: [] });
  });
});

describe("istMonth and goalProgress: a month in the clinic's zone", () => {
  it("turns at midnight IST, not UTC", () => {
    // 31 Dec 8 PM UTC is 1 Jan 1:30 AM IST.
    expect(istMonth(Date.parse("2026-12-31T20:00:00Z"))).toMatchObject({ key: "2027-01", day: 1, days: 31, label: "January" });
    expect(istMonth(NOW)).toMatchObject({ key: "2026-12", day: 12, days: 31 });
  });

  it("says on pace when the month so far projects past the goal", () => {
    const p = goalProgress(120_000, 310_000, NOW);
    expect(p).toMatchObject({ pct: 39, expectedPct: 39, projected: 310_000, onPace: true, reached: false, daysLeft: 19, perDayNeeded: 9_500 });
  });

  it("says behind, and what each remaining day needs, when it does not", () => {
    const p = goalProgress(31_000, 310_000, NOW);
    expect(p.onPace).toBe(false);
    expect(p.perDayNeeded).toBe(Math.ceil(279_000 / 20));
  });

  it("calls a reached goal reached, over 100%", () => {
    expect(goalProgress(400, 300, NOW)).toMatchObject({ reached: true, onPace: true, pct: 133, perDayNeeded: 0 });
  });
});

function ctx(inputs: Partial<BentoInputs>): BentoCtx {
  return { inputs: { nowMs: NOW, ...inputs } as BentoInputs, f: { range: "today", mode: "all", country: "all" }, nowMs: NOW };
}

describe("This month's goals widget", () => {
  it("says it couldn't read the goals rather than show none", () => {
    expect(goalsWidget(ctx({ goals: null })).panes[0].blocks[0]).toMatchObject({ k: "empty", tone: "error" });
  });

  it("says no goals are set, without naming where they are set", () => {
    const block = goalsWidget(ctx({ goals: { moneyPaise: null, sessions: null } })).panes[0].blocks[0];
    expect(block).toEqual({ k: "empty", text: "No monthly goals are set yet.", tone: "off" });
  });

  it("shows each goal's progress, its pace line and the words for it", () => {
    const w = goalsWidget(
      ctx({
        goals: { moneyPaise: 310_000_00, sessions: 31 },
        payments: [
          { purpose: "appointment", status: "captured", amount_paise: 100_000_00, captured_amount_paise: 100_000_00, refunded_paise: 0, target_appointment_id: null, target_package_purchase_id: null, target_home_visit_purchase_id: null, patient_id: null, created_at: "2026-12-02T05:00:00Z", captured_at: "2026-12-02T05:00:00Z" },
          // Last month: not this month's.
          { purpose: "appointment", status: "captured", amount_paise: 999_00, captured_amount_paise: 999_00, refunded_paise: 0, target_appointment_id: null, target_package_purchase_id: null, target_home_visit_purchase_id: null, patient_id: null, created_at: "2026-11-30T17:00:00Z", captured_at: "2026-11-30T17:00:00Z" },
        ] as unknown as BentoInputs["payments"],
        appointments: [
          ...Array.from({ length: 12 }, (_, i) => ({ id: `a${i}`, status: "completed", no_show: false, completed_at: "2026-12-05T06:00:00Z", slot_time: "2026-12-05T05:00:00Z", cash_collected_amount_paise: i === 0 ? 20_000_00 : null, cash_collected_at: i === 0 ? "2026-12-05T06:00:00Z" : null })),
          { id: "ns", status: "completed", no_show: true, completed_at: "2026-12-05T06:00:00Z", slot_time: "2026-12-05T05:00:00Z", cash_collected_amount_paise: null, cash_collected_at: null },
        ] as unknown as BentoInputs["appointments"],
      })
    );
    expect(w.subtitle).toBe("December, day 12 of 31 · every mode");
    const [meters, rows] = w.panes[0].blocks;
    expect(meters).toMatchObject({ k: "meters", items: [{ label: "Money in", pct: 39, mark: 39, tone: "brand" }, { label: "Completed sessions", pct: 39 }] });
    expect(rows.k === "list" && rows.items.map((r) => r.chip?.text)).toEqual(["On pace", "On pace"]);
  });
});
