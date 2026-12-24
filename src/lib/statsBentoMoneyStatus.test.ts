import { describe, expect, it } from "vitest";
import { parseBentoFilters } from "./statsBento";
import { BENTO_UNREADABLE, type BentoBlock } from "./statsBentoBlocks";
import type { BentoCtx } from "./statsBentoCommon";
import type { BentoInputs } from "./statsBentoInputs";
import { moneyStatus } from "./statsBentoMoney";

const NOW = Date.parse("2026-12-10T09:16:00Z");
const at = new Date(NOW - 3_600_000).toISOString();

const payment = (status: string, paise: number, refunded = 0) => ({
  purpose: "consultation", status, amount_paise: paise, captured_amount_paise: paise, refunded_paise: refunded, target_appointment_id: null,
  target_package_purchase_id: null, target_home_visit_purchase_id: null, patient_id: "p1", created_at: at, captured_at: at,
});

function widget(more: Record<string, unknown>) {
  const inputs = new Proxy(more, { get: (t, k: string) => (k in t ? t[k] : []) }) as unknown as BentoInputs;
  return moneyStatus({ inputs, f: parseBentoFilters(() => undefined, NOW), nowMs: NOW } as BentoCtx);
}

describe("every money status", () => {
  it("shows money sent back as refunded, and keeps what a part refund left", () => {
    const [donut, note] = widget({
      payments: [payment("captured", 100_000), payment("refunded", 165_000, 165_000), payment("partially_refunded", 200_000, 30_000)],
    }).panes[0].blocks as [Extract<BentoBlock, { k: "donut" }>, Extract<BentoBlock, { k: "note" }>];
    const value = (label: string) => donut.items.find((i) => i.label === label)?.value;
    expect(value("Captured")).toBe(270_000);
    expect(value("Refunded")).toBe(165_000);
    expect(value("Part refunded")).toBe(30_000);
    // Every rupee once, and each payment counted once.
    expect(donut.items.reduce((s, i) => s + i.value, 0)).toBe(465_000);
    expect(note.text).toMatch(/^3 payments/);
  });

  it("says it could not be read when the refunds were not, never that nothing was refunded", () => {
    expect(JSON.stringify(widget({ payments: [payment("captured", 100_000)], razorpayRefunds: null }))).toContain(BENTO_UNREADABLE);
  });
});
