import { describe, expect, it } from "vitest";
import { patientNextStep, type NextStepInput } from "./patientNextStep";

const idle: NextStepInput = {
  joinSessionWhen: null,
  awaitingPayment: [],
  payLaterRejected: false,
  suggestion: null,
  getReadyWhen: null,
  profileQuestionsLeft: null,
  unbookedSessions: 0,
  nothingBooked: false,
};
const busy: NextStepInput = {
  joinSessionWhen: "today at 6:00 pm",
  awaitingPayment: [
    { label: "Back pain, 4 Dec", href: "/book?resume=a" },
    { label: "Back pain, 9 Dec", href: "/book?resume=b" },
  ],
  payLaterRejected: true,
  suggestion: { kind: "plan" },
  getReadyWhen: "tomorrow at 10:00 am",
  profileQuestionsLeft: 4,
  unbookedSessions: 3,
  nothingBooked: true,
};

describe("the patient's next step", () => {
  it("is nothing when nothing waits on them", () => {
    expect(patientNextStep(idle)).toBeNull();
  });

  it("picks by urgency, one at a time", () => {
    const order: string[] = [];
    let input = { ...busy };
    for (;;) {
      const step = patientNextStep(input);
      if (!step) break;
      order.push(step.kind);
      // No dead ends: every step has one button that goes somewhere.
      expect(step.href, step.kind).toMatch(/^(#|\/)/);
      expect(step.cta, step.kind).toBeTruthy();
      // Clear the step just taken and ask again.
      if (step.kind === "join") input = { ...input, joinSessionWhen: null };
      else if (step.kind === "pay") input = { ...input, awaitingPayment: [] };
      else if (step.kind === "payment_not_found") input = { ...input, payLaterRejected: false };
      else if (step.kind === "answer_suggestion") input = { ...input, suggestion: null };
      else if (step.kind === "get_ready") input = { ...input, getReadyWhen: null };
      else if (step.kind === "finish_profile") input = { ...input, profileQuestionsLeft: 0 };
      else if (step.kind === "book_programme") input = { ...input, unbookedSessions: 0 };
      else input = { ...input, nothingBooked: false };
    }
    expect(order).toEqual([
      "join",
      "pay",
      "payment_not_found",
      "answer_suggestion",
      "get_ready",
      "finish_profile",
      "book_programme",
      "book_first",
    ]);
  });

  it("pays for the earliest session and counts the rest", () => {
    const step = patientNextStep({ ...idle, awaitingPayment: busy.awaitingPayment });
    expect(step).toMatchObject({ kind: "pay", href: "/book?resume=a" });
    expect(step!.detail).toBe("Back pain, 4 Dec is waiting for payment, and 1 more.");
  });

  it("words suggested times and counts properly", () => {
    expect(patientNextStep({ ...idle, suggestion: { kind: "times", count: 1 } })!.detail).toBe(
      "Your physiotherapist suggested 1 time for your programme."
    );
    expect(patientNextStep({ ...idle, profileQuestionsLeft: 1 })!.detail).toMatch(/^1 question left/);
  });

  it("never points at a join button that is locked until payment: paying is the step", () => {
    const step = patientNextStep({
      ...idle,
      joinSessionWhen: "today at 6:00 am",
      joinHeldForPayment: true,
      awaitingPayment: busy.awaitingPayment,
    });
    expect(step?.kind).toBe("pay");
    expect(patientNextStep({ ...idle, joinSessionWhen: "today at 6:00 am", joinHeldForPayment: false })?.kind).toBe("join");
  });

  it("says a session under way has started, not that it is coming up", () => {
    const coming = patientNextStep({ ...idle, joinSessionWhen: "8 Dec 2026, 12:24 pm" });
    expect(coming?.title).toBe("Your session is coming up");
    const started = patientNextStep({ ...idle, joinSessionWhen: "8 Dec 2026, 12:24 pm", joinSessionStarted: true });
    expect(started).toMatchObject({
      kind: "join",
      title: "Your session has started",
      detail: "It began 8 Dec 2026, 12:24 pm. The join button is just below.",
      href: "#home-join",
    });
    // Held for payment, paying is still the step, started or not.
    expect(
      patientNextStep({ ...idle, joinSessionWhen: "8 Dec 2026, 12:24 pm", joinSessionStarted: true, joinHeldForPayment: true, awaitingPayment: busy.awaitingPayment })?.kind
    ).toBe("pay");
  });
});
