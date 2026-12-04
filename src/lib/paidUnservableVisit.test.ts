import { describe, expect, it } from "vitest";
import {
  isPaidButUnservable,
  responseWindowOpen,
  unservableAgeBadge,
  unservableAgeMs,
  unservablePatientMessage,
  unservableQueueHint,
  unservableReasons,
  type ServiceContext,
  type UnservableVisitRow,
} from "./paidUnservableVisit";

const NOW = Date.parse("2026-12-04T10:00:00Z");
const ok: ServiceContext = { homeVisitsEnabled: true, area: "served", slotOpen: true };
const visit = (over: Partial<UnservableVisitRow> = {}): UnservableVisitRow => ({
  visit_mode: "home_visit",
  home_visit_purchase_id: "h1",
  status: "requested",
  therapist_id: null,
  payment_status: "paid",
  slot_time: "2026-12-10T10:00:00Z",
  paid_at: "2026-12-04T08:00:00Z",
  ...over,
});

describe("unservableReasons", () => {
  it("is empty for a paid visit the clinic can serve", () => {
    expect(unservableReasons(visit(), ok, NOW)).toEqual([]);
  });

  it("names each reason a paid, unassigned visit cannot go ahead", () => {
    expect(unservableReasons(visit(), { ...ok, homeVisitsEnabled: false }, NOW)).toEqual(["switch_off"]);
    expect(unservableReasons(visit(), { ...ok, area: "deactivated" }, NOW)).toEqual(["area_deactivated"]);
    expect(unservableReasons(visit(), { ...ok, area: "unknown" }, NOW)).toEqual(["area_unknown"]);
    expect(unservableReasons(visit(), { ...ok, slotOpen: false }, NOW)).toEqual(["slot_taken"]);
    expect(unservableReasons(visit({ slot_time: "2026-12-03T10:00:00Z" }), ok, NOW)).toEqual(["slot_passed"]);
  });

  it("lists several at once, and never both slot reasons", () => {
    expect(unservableReasons(visit(), { homeVisitsEnabled: false, area: "deactivated", slotOpen: false }, NOW)).toEqual([
      "switch_off",
      "area_deactivated",
      "slot_taken",
    ]);
    expect(unservableReasons(visit({ slot_time: "2026-12-03T10:00:00Z" }), { ...ok, slotOpen: false }, NOW)).toEqual(["slot_passed"]);
  });

  it("treats a check that could not be run as no reason at all", () => {
    expect(unservableReasons(visit(), { homeVisitsEnabled: null, area: null, slotOpen: null }, NOW)).toEqual([]);
  });

  it("is only for a paid home visit that nobody has taken on", () => {
    const bad: ServiceContext = { homeVisitsEnabled: false, area: "deactivated", slotOpen: false };
    expect(isPaidButUnservable(visit({ therapist_id: "t" }), bad, NOW)).toBe(false);
    expect(isPaidButUnservable(visit({ status: "confirmed" }), bad, NOW)).toBe(false);
    expect(isPaidButUnservable(visit({ status: "cancelled" }), bad, NOW)).toBe(false);
    expect(isPaidButUnservable(visit({ payment_status: "unpaid" }), bad, NOW)).toBe(false);
    expect(isPaidButUnservable(visit({ visit_mode: "online", home_visit_purchase_id: null }), bad, NOW)).toBe(false);
    expect(isPaidButUnservable(visit({ no_show: true }), bad, NOW)).toBe(false);
    expect(isPaidButUnservable(visit(), bad, NOW)).toBe(true);
  });
});

describe("age and badge", () => {
  it("counts from the payment, else the booking", () => {
    expect(unservableAgeMs({ paid_at: "2026-12-04T08:00:00Z" }, NOW)).toBe(2 * 3_600_000);
    expect(unservableAgeMs({ created_at: "2026-12-04T09:00:00Z" }, NOW)).toBe(3_600_000);
    expect(unservableAgeMs({}, NOW)).toBeNull();
    expect(unservableAgeMs({ paid_at: "2026-12-04T11:00:00Z" }, NOW)).toBe(0);
  });

  it("reads minutes, hours, then days, and warms as the window closes", () => {
    expect(unservableAgeBadge(35 * 60_000, 24)).toEqual({ label: "35m", tone: "info" });
    expect(unservableAgeBadge(13 * 3_600_000, 24)).toEqual({ label: "13h", tone: "warn" });
    expect(unservableAgeBadge(24 * 3_600_000, 24)).toEqual({ label: "24h", tone: "bad" });
    expect(unservableAgeBadge(3 * 86_400_000, 24)).toEqual({ label: "3d", tone: "bad" });
    expect(unservableAgeBadge(null, 24)).toBeNull();
  });

  it("writes the queue hint with the overdue count only when there is one", () => {
    expect(unservableQueueHint(0, 0, 24)).toBe("");
    expect(unservableQueueHint(2, 0, 24)).not.toMatch(/past/);
    expect(unservableQueueHint(2, 1, 24)).toMatch(/1 is past the 24-hour window/);
    expect(unservableQueueHint(3, 2, 24)).toMatch(/2 are past/);
  });
});

describe("what the patient is told", () => {
  it("offers a new time or a refund, states the window, and promises no change on its own", () => {
    const m = unservablePatientMessage(["slot_taken"], 24);
    expect(m.detail).toMatch(/Pick another time, or take a full refund/);
    expect(m.detail).toMatch(/within 24 hours/);
    expect(m.detail).toMatch(/Nothing changes until you do/);
    expect(unservablePatientMessage(["switch_off"], 1).detail).toMatch(/within 1 hour and/);
  });

  it("knows whether the window is still open", () => {
    expect(responseWindowOpen(null, NOW, 24)).toBe(true);
    expect(responseWindowOpen(NOW - 23 * 3_600_000, NOW, 24)).toBe(true);
    expect(responseWindowOpen(NOW - 24 * 3_600_000, NOW, 24)).toBe(false);
  });
});
