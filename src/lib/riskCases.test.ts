import { describe, expect, it } from "vitest";
import {
  CASE_CLOSE_CHOICES,
  caseFromView,
  caseHref,
  caseProblemCount,
  closeChoice,
  closeNote,
  evidenceLines,
  explainSignal,
  groupIntoCases,
  humanDuration,
  isAutoResolvingRule,
  resolutionFor,
  resolvedNote,
  sessionHref,
  type CaseSessionFacts,
  type ResolvableSession,
} from "./riskCases";
import type { RiskSeverity, RiskStatus, RiskSubjectKind } from "./riskSignals";

function sig(
  over: Partial<{
    id: string;
    subjectKind: RiskSubjectKind;
    subjectId: string;
    subjectName: string;
    severity: RiskSeverity;
    status: RiskStatus;
    detectedAt: string;
  }> = {}
) {
  return {
    id: "s1",
    subjectKind: "appointment" as RiskSubjectKind,
    subjectId: "a1",
    subjectName: "SS0008",
    severity: "medium" as RiskSeverity,
    status: "open" as RiskStatus,
    detectedAt: "2026-11-27T01:52:00Z",
    ...over,
  };
}

const FACTS: CaseSessionFacts = {
  id: "a1",
  code: "SS0008",
  status: "completed",
  slotTime: "2026-12-10T06:30:00Z", // 12:00 pm IST
  completedAt: "2026-11-27T01:52:00Z", // 7:22 am IST
  paymentStatus: "unpaid",
  paymentTerms: null,
  packagePurchaseId: null,
  homeVisitPurchaseId: null,
  cashCollectedAt: null,
  cashCollectedAmountPaise: null,
  visitMode: "online",
  patientId: "p1",
  patientName: "Asha Rao",
  therapistId: "t1",
  therapistName: "Dr Meera",
};

describe("groupIntoCases", () => {
  it("puts one session's signals from different rules into one case", () => {
    const cases = groupIntoCases([
      sig({ id: "early", severity: "medium" }),
      sig({ id: "unpaid", severity: "high", detectedAt: "2026-11-27T01:53:00Z" }),
      sig({ id: "other", subjectId: "a2", subjectName: "SS0009" }),
    ]);
    expect(cases).toHaveLength(2);
    expect(cases[0].subjectName).toBe("SS0008");
    expect(cases[0].signals.map((s) => s.id)).toEqual(["unpaid", "early"]);
    // The case is as serious as its most serious signal.
    expect(cases[0].severity).toBe("high");
    expect(caseProblemCount(cases[0].signals.length)).toBe("2 problems");
  });

  it("orders the most serious first, then the newest", () => {
    const cases = groupIntoCases([
      sig({ subjectId: "old-high", severity: "high", detectedAt: "2026-11-01T00:00:00Z" }),
      sig({ subjectId: "new-medium", severity: "medium", detectedAt: "2026-12-01T00:00:00Z" }),
      sig({ subjectId: "new-high", severity: "high", detectedAt: "2026-12-02T00:00:00Z" }),
    ]);
    expect(cases.map((c) => c.subjectId)).toEqual(["new-high", "old-high", "new-medium"]);
  });

  it("is open while any signal is open, then being looked at, then the newest closed status", () => {
    expect(groupIntoCases([sig({ status: "reviewing" }), sig({ id: "b", status: "open" })])[0].status).toBe("open");
    expect(groupIntoCases([sig({ status: "reviewing" }), sig({ id: "b", status: "resolved" })])[0].status).toBe(
      "reviewing"
    );
    expect(
      groupIntoCases([
        sig({ status: "dismissed", detectedAt: "2026-11-01T00:00:00Z" }),
        sig({ id: "b", status: "resolved", detectedAt: "2026-12-01T00:00:00Z" }),
      ])[0].status
    ).toBe("resolved");
  });
});

describe("explainSignal", () => {
  it("says what happened to an unpaid completed session, with names and clinic times", () => {
    const e = explainSignal(
      { ...sig(), ruleKey: "completion_without_payment", summary: "x", evidence: {} },
      FACTS
    );
    expect(e.headline).toBe("Completed, but nothing pays for it");
    expect(e.details[0]).toBe("Session SS0008 with Asha Rao and Dr Meera, booked for 10 Dec 2026, 12:00 pm.");
    expect(e.details[1]).toBe("Marked complete on 27 Nov 2026, 7:22 am.");
    expect(e.details[2]).toContain("no programme, no cash, not on pay-later");
    expect(e.likelyCauses.length).toBeGreaterThan(0);
    // Links to the screens that own each fix -- never an action of its own.
    const labels = e.fixes.map((f) => f.label);
    expect(labels).toEqual(["Open the session", "Open the patient", "Record a cash payment", "Let the patient pay later"]);
    expect(e.fixes[0].href).toBe(sessionHref("SS0008"));
    expect(e.fixes[1].href).toBe("/admin/dashboard/patients/p1");
  });

  it("says how early a session was closed, in days and hours", () => {
    const e = explainSignal({ ...sig(), ruleKey: "early_completion", summary: "x", evidence: {} }, FACTS);
    expect(e.headline).toBe("Marked complete before it was due");
    expect(e.details[1]).toBe(
      "Marked complete on 27 Nov 2026, 7:22 am, 13 days 4 hours before it was due to start."
    );
    expect(e.fixes.map((f) => f.label)).toContain("Open the therapist");
  });

  it("falls back to the detector's summary when the session could not be read", () => {
    const e = explainSignal(
      { ...sig(), ruleKey: "completion_without_payment", summary: "Session SS0008 was completed with no payment.", evidence: {} },
      null
    );
    expect(e.details).toEqual(["Session SS0008 was completed with no payment."]);
    expect(e.fixes[0].href).toBe(sessionHref("SS0008"));
  });

  it("names a cash variance in rupees", () => {
    const e = explainSignal(
      {
        ...sig(),
        ruleKey: "cash_variance",
        summary: "x",
        evidence: { expectedPaise: 150000, collectedPaise: 120000 },
      },
      { ...FACTS, visitMode: "home_visit" }
    );
    expect(e.details[0]).toMatch(/^Home visit SS0008/);
    expect(e.details[1]).toBe("₹1,200 was recorded as collected, against ₹1,500 expected - ₹300 short.");
  });

  it("explains a rule it does not know with the detector's words and links to the person", () => {
    const e = explainSignal(
      {
        ruleKey: "some_future_rule",
        subjectKind: "therapist",
        subjectId: "t9",
        subjectName: "Dr X",
        summary: "Contact details in 3 messages to patients in the last 7 days.",
        evidence: {},
      },
      null,
      "Phone numbers or emails in messages to patients."
    );
    expect(e.headline).toBe("Contact details in 3 messages to patients in the last 7 days.");
    expect(e.whyItMatters).toBe("Phone numbers or emails in messages to patients.");
    expect(e.fixes).toEqual([
      { label: "Open the therapist", href: "/admin/dashboard/therapists/t9", hint: expect.any(String) },
    ]);
  });
});

describe("evidenceLines", () => {
  it("turns ids into names, timestamps into clinic time and paise into rupees", () => {
    const lines = evidenceLines(
      {
        appointmentId: "a1",
        therapistId: "t1",
        slotTime: "2026-12-10T06:30:00Z",
        expectedPaise: 150000,
        flagIds: ["f1", "f2"],
        windowDays: 7,
        missing: null,
      },
      new Map([
        ["a1", "SS0008"],
        ["t1", "Dr Meera"],
      ])
    );
    expect(lines).toEqual([
      { label: "Session", value: "SS0008" },
      { label: "Therapist", value: "Dr Meera" },
      { label: "Booked for", value: "10 Dec 2026, 12:00 pm" },
      { label: "Expected", value: "₹1,500" },
      { label: "Flagged messages", value: "2 records" },
      { label: "Over the last (days)", value: "7" },
    ]);
  });

  it("never shows a bare uuid for an id it cannot name", () => {
    const [line] = evidenceLines({ patientId: "0b8e2c1a-1111-2222-3333-444444444444" }, new Map());
    expect(line).toEqual({ label: "Patient", value: "Record 0b8e2c1a" });
  });
});

describe("closing a case", () => {
  it("maps each choice to one of the three statuses a person can set", () => {
    expect(new Set(CASE_CLOSE_CHOICES.map((c) => c.outcome))).toEqual(new Set(["reviewing", "actioned", "dismissed"]));
    expect(closeChoice("test_data")?.outcome).toBe("dismissed");
    expect(closeChoice("fixed")?.outcome).toBe("actioned");
    expect(closeChoice("nope")).toBeNull();
  });

  it("stores the reason first so the history reads as a sentence", () => {
    expect(closeNote(closeChoice("test_data")!, "  Setup booking, cancelled. ")).toBe(
      "Test or setup data: Setup booking, cancelled."
    );
  });
});

describe("resolutionFor", () => {
  const unpaid: ResolvableSession = {
    status: "completed",
    slot_time: "2026-12-10T06:30:00Z",
    completed_at: "2026-12-10T07:30:00Z",
    payment_status: "unpaid",
    payment_terms: null,
    package_purchase_id: null,
    home_visit_purchase_id: null,
    cash_collected_at: null,
  };

  it("keeps an unpaid completed session open", () => {
    expect(resolutionFor("completion_without_payment", unpaid)).toBeNull();
  });

  it("closes it once anything pays for it, saying what", () => {
    expect(resolutionFor("completion_without_payment", { ...unpaid, payment_status: "paid" })).toBe(
      "It now has a payment recorded."
    );
    expect(resolutionFor("completion_without_payment", { ...unpaid, payment_terms: "pay_later" })).toMatch(/pays later/);
    expect(resolutionFor("completion_without_payment", { ...unpaid, package_purchase_id: "pp" })).toBe(
      "A programme now covers it."
    );
    expect(resolutionFor("completion_without_payment", { ...unpaid, cash_collected_at: "2026-12-10T08:00:00Z" })).toMatch(
      /Cash/
    );
  });

  it("closes it when the session was cancelled or deleted", () => {
    expect(resolutionFor("completion_without_payment", { ...unpaid, status: "cancelled" })).toBe(
      "It is no longer marked complete (it is now cancelled)."
    );
    expect(resolutionFor("completion_without_payment", null)).toBe("The session no longer exists.");
  });

  it("keeps an early completion open until it is reopened or the times agree", () => {
    const early = { ...unpaid, completed_at: "2026-11-27T01:52:00Z" };
    expect(resolutionFor("early_completion", early)).toBeNull();
    expect(resolutionFor("early_completion", { ...early, status: "confirmed" })).toBe(
      "It was reopened and is now confirmed."
    );
    expect(resolutionFor("early_completion", unpaid)).toBe("Its booking and completion times now agree.");
    // The rule's own threshold decides, not a fixed one.
    const tenMinEarly = { ...unpaid, completed_at: "2026-12-10T06:20:00Z" };
    expect(resolutionFor("early_completion", tenMinEarly, { minutesBefore: 30 })).not.toBeNull();
    expect(resolutionFor("early_completion", tenMinEarly, { minutesBefore: 5 })).toBeNull();
  });

  it("never closes a pattern rule on its own", () => {
    expect(isAutoResolvingRule("contact_leak")).toBe(false);
    expect(resolutionFor("contact_leak", null)).toBeNull();
  });

  it("writes a note the review table accepts", () => {
    expect(resolvedNote("It now has a payment recorded.").length).toBeGreaterThanOrEqual(10);
  });
});

describe("links", () => {
  it("round-trips a case preset", () => {
    const href = caseHref("a1");
    expect(href).toContain("section=today&tab=risk");
    const view = decodeURIComponent(new URL(href, "https://x").searchParams.get("view") ?? "");
    expect(caseFromView(view)).toBe("a1");
    expect(caseFromView("session:SS0008")).toBeNull();
    expect(caseFromView("case:")).toBeNull();
  });

  it("formats durations a person reads", () => {
    expect(humanDuration(19439)).toBe("13 days 11 hours");
    expect(humanDuration(310)).toBe("5 hours 10 minutes");
    expect(humanDuration(60)).toBe("1 hour");
    expect(humanDuration(45)).toBe("45 minutes");
  });
});

describe("a case read after it was fixed", () => {
  it("says the payment rather than what was missing", () => {
    const e = explainSignal(
      { ...sig(), ruleKey: "completion_without_payment", summary: "x", evidence: {} },
      { ...FACTS, paymentStatus: "paid" }
    );
    expect(e.details[2]).toBe("It is now marked paid.");
  });
});

describe("the pattern rules explain themselves", () => {
  const base = { subjectId: "x1", summary: "s", severity: "medium" as const };

  it("contact leak: who, how many, and the messages further down the screen", () => {
    const e = explainSignal(
      { ...base, ruleKey: "contact_leak", subjectKind: "therapist", subjectName: "Dr X", evidence: { flagIds: ["a", "b", "c"], windowDays: 7, threshold: 3 } },
      null
    );
    expect(e.headline).toBe("Shared contact details with patients");
    expect(e.details[0]).toBe("Dr X put a phone number or email in 3 messages to patients in the last 7 days.");
    expect(e.fixes.map((f) => f.href)).toEqual(["#risk-flagged-messages", "/admin/dashboard/therapists/x1"]);
  });

  it("contact leak with payment details reads as refused", () => {
    const e = explainSignal(
      { ...base, severity: "high", ruleKey: "contact_leak", subjectKind: "therapist", subjectName: "Dr X", evidence: { flagIds: ["a"], windowDays: 7 } },
      null
    );
    expect(e.headline).toBe("Tried to send payment details to patients");
    expect(e.details[0]).toMatch(/1 message to patients in the last 7 days\. The app refused to deliver them\./);
  });

  it("pay-later aged: the amount, the age and where to collect it", () => {
    const e = explainSignal(
      { ...base, ruleKey: "pay_later_aged", subjectKind: "patient", subjectName: "Asha", evidence: { owedPaise: 150000, oldestAgeDays: 40, thresholdDays: 30, appointmentIds: ["1", "2"] } },
      null
    );
    expect(e.details).toEqual([
      "Asha owes ₹1,500 across 2 sessions; the oldest is 40 days old.",
      "The clinic calls a balance worth chasing after 30 days.",
    ]);
    expect(e.fixes[0].href).toBe("/admin/dashboard/patients/x1");
    expect(e.fixes[1].href).toContain("section=money&tab=owing");
  });

  it.each([
    ["contact_reveal_volume", "therapist", { distinctPatients: 12, windowDays: 7 }],
    ["manual_adjustment_volume", "admin", { ledgerEntryIds: ["a", "b"], windowDays: 7 }],
    ["plan_conversion_low", "therapist", { accepted: 1, total: 9, windowDays: 30 }],
    ["post_consultation_dropout", "therapist", { onceOnly: 8, totalPatients: 10, windowDays: 30, maxDropoutRate: 0.6 }],
    ["pay_later_balance_high", "patient", { owedPaise: 900000, thresholdPaise: 500000 }],
    ["pay_later_declaration_rejected", "patient", { rejectedCount: 3, totalDeclaredPaise: 300000 }],
  ] as const)("%s has words, a reason and somewhere to go", (ruleKey, subjectKind, evidence) => {
    const e = explainSignal({ ...base, ruleKey, subjectKind, subjectName: "Someone", evidence }, null);
    expect(e.headline).not.toBe("s");
    expect(e.details.length).toBeGreaterThan(0);
    expect(e.details.join(" ")).toContain("Someone");
    expect(e.likelyCauses.length).toBeGreaterThan(0);
    expect(e.fixes.length).toBeGreaterThan(0);
  });

  it("shows a rate as a percentage", () => {
    expect(evidenceLines({ maxDropoutRate: 0.6 }, new Map())).toEqual([{ label: "Speaks up above", value: "60%" }]);
  });
});
