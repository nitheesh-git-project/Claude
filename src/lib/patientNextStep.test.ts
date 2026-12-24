import { describe, expect, it } from "vitest";
import { joinWindowIsOpen, patientHomeBlocks, pickHomeSession, type HomeBlocksInput } from "./patientNextStep";

const idle: HomeBlocksInput = {
  session: null,
  awaitingPayment: 0,
  payLater: null,
  getReady: null,
  profileQuestionsLeft: null,
};
const kinds = (input: HomeBlocksInput) => patientHomeBlocks(input).map((b) => b.kind);
const nextStep = (input: HomeBlocksInput) => patientHomeBlocks(input).find((b) => b.isNextStep)?.kind ?? null;

describe("the patient's Home, most urgent first", () => {
  it("is empty when nothing waits on them", () => {
    expect(patientHomeBlocks(idle)).toEqual([]);
  });

  it("puts a call that can be joined first, then paying, then the rest", () => {
    const busy: HomeBlocksInput = {
      session: { joinOpen: true },
      awaitingPayment: 2,
      payLater: { asks: true },
      getReady: { asks: true },
      profileQuestionsLeft: 4,
    };
    expect(kinds(busy)).toEqual(["join", "pay", "pay_later", "get_ready", "finish_profile"]);
    expect(nextStep(busy)).toBe("join");
    // Days ahead, the same session does not outrank a payment, and is not a step.
    const ahead = { ...busy, session: { joinOpen: false } };
    expect(kinds(ahead)).toEqual(["pay", "session", "pay_later", "get_ready", "finish_profile"]);
    expect(nextStep(ahead)).toBe("pay");
  });

  it("names exactly one next step, and none when nothing asks for anything", () => {
    const input: HomeBlocksInput = {
      ...idle,
      session: { joinOpen: false },
      payLater: { asks: false },
      getReady: { asks: true },
      profileQuestionsLeft: 1,
    };
    expect(patientHomeBlocks(input).filter((b) => b.isNextStep)).toHaveLength(1);
    expect(nextStep(input)).toBe("get_ready");
    expect(nextStep({ ...input, getReady: { asks: false }, profileQuestionsLeft: 0 })).toBeNull();
  });
});

describe("the join window", () => {
  const start = Date.parse("2026-12-28T12:30:00Z");
  it("opens the set number of minutes before the start and stays open", () => {
    const slot = new Date(start).toISOString();
    expect(joinWindowIsOpen(slot, start - 16 * 60_000, 15)).toBe(false);
    expect(joinWindowIsOpen(slot, start - 15 * 60_000, 15)).toBe(true);
    expect(joinWindowIsOpen(slot, start + 60_000, 15)).toBe(true);
    expect(joinWindowIsOpen(null, start, 15)).toBe(false);
  });
});

describe("the session Home features", () => {
  const now = Date.parse("2026-12-28T12:00:00Z");
  const row = (id: string, hours: number, status = "confirmed") => ({
    id,
    status,
    slot_time: new Date(now + hours * 3_600_000).toISOString(),
  });
  it("is the call under way, even though it is no longer ahead", () => {
    const live = row("live", -0.1);
    expect(pickHomeSession([row("later", 5), live], live, new Set(), now)?.id).toBe("live");
  });
  it("is otherwise the soonest one ahead, past and cancelled ones aside", () => {
    const rows = [row("later", 50), row("soon", 5), row("gone", -5), row("off", 1, "cancelled")];
    expect(pickHomeSession(rows, null, new Set(), now)?.id).toBe("soon");
  });
  it("skips one waiting for payment, which has its own block", () => {
    const unpaid = row("unpaid", 2);
    expect(pickHomeSession([unpaid, row("paid", 30)], unpaid, new Set(["unpaid"]), now)?.id).toBe("paid");
    expect(pickHomeSession([unpaid], unpaid, new Set(["unpaid"]), now)).toBeNull();
  });
});
