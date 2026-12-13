// Risk signals as cases a person can close: what happened, in words, and
// where to go to put it right. No database in here.
//
// A signal used to show its detector's one-line summary, a block of raw JSON
// ids under "What this is based on", and a three-way radio. An admin had to
// find the session, the patient and the screen that could fix it on their
// own, and a signal stayed open after the cause was fixed until somebody
// typed a note. This module is what the Risk screen and the sweep now share:
//
// - groupIntoCases: one case per subject, so a session that broke two rules
//   reads as one thing with two problems, not two unrelated cards;
// - explainSignal: the finding in plain words, why it matters, the usual
//   causes, and links to the screens that own each fix;
// - resolutionFor: whether a signal's condition still holds for its subject,
//   which is what lets the sweep close a case once the fix is in;
// - CASE_CLOSE_CHOICES / closeNote: how a person closes one that needs no fix.
//
// The links go to the screen that owns the action -- the session drawer, the
// patient's page -- and never perform it from here. That separation is the
// Risk screen's founding rule (docs/rules/ops-security.md): a heuristic is
// never right often enough to change a booking or a payment by itself, and
// each fix keeps its own screen, its own checks and its own audit row.

import { adminScreenHref } from "./adminNav";
import { formatClinicDateTime } from "./formatDateTime";
import { formatInr } from "./formatMoney";
import {
  RISK_STATUS_LABELS,
  type RiskSeverity,
  type RiskStatus,
  type RiskSubjectKind,
} from "./riskSignals";

// ---------------------------------------------------------------------------
// Links to the screens that own each fix
// ---------------------------------------------------------------------------

/** The session's drawer on Sessions -> All (it opens on the code). */
export function sessionHref(code: string | null): string {
  return code ? adminScreenHref("sessions", "all", `session:${code}`) : adminScreenHref("sessions", "all");
}

export function patientHref(patientId: string): string {
  return `/admin/dashboard/patients/${patientId}`;
}

export function therapistHref(therapistId: string): string {
  return `/admin/dashboard/therapists/${therapistId}`;
}

/** The Risk screen narrowed to one case. Used by System Health. */
export function caseHref(subjectId: string): string {
  return adminScreenHref("today", "risk", `case:${subjectId}`);
}

/** The subject id a `case:` preset names, or null for any other view. */
export function caseFromView(view: string | null | undefined): string | null {
  if (!view || !view.startsWith("case:")) return null;
  const id = view.slice("case:".length).trim();
  return id.length > 0 ? id : null;
}

// ---------------------------------------------------------------------------
// Grouping
// ---------------------------------------------------------------------------

type GroupableSignal = {
  subjectKind: RiskSubjectKind;
  subjectId: string;
  subjectName: string;
  severity: RiskSeverity;
  status: RiskStatus;
  detectedAt: string;
};

export type RiskCase<S extends GroupableSignal> = {
  /** `${subjectKind}:${subjectId}` -- stable, and the anchor the screen uses. */
  key: string;
  subjectKind: RiskSubjectKind;
  subjectId: string;
  subjectName: string;
  /** Newest first. */
  signals: S[];
  /** The most serious of its signals. */
  severity: RiskSeverity;
  /** Open if any signal is open, else being looked at if any is, else the
   *  newest closed signal's status. */
  status: RiskStatus;
  latestAt: string;
};

const SEVERITY_RANK: Record<RiskSeverity, number> = { high: 3, medium: 2, low: 1 };

/**
 * One case per subject, the most serious and newest first.
 *
 * Signals for the same session from different rules are one case because
 * they are one thing to look at: the person who opens SS0008 to record its
 * payment should see in the same place that it was also closed early.
 */
export function groupIntoCases<S extends GroupableSignal>(signals: readonly S[]): RiskCase<S>[] {
  const byKey = new Map<string, S[]>();
  for (const s of signals) {
    const key = `${s.subjectKind}:${s.subjectId}`;
    const list = byKey.get(key) ?? [];
    list.push(s);
    byKey.set(key, list);
  }
  const cases: RiskCase<S>[] = [];
  for (const [key, list] of byKey) {
    const sorted = [...list].sort((a, b) => b.detectedAt.localeCompare(a.detectedAt));
    const severity = sorted.reduce<RiskSeverity>(
      (top, s) => (SEVERITY_RANK[s.severity] > SEVERITY_RANK[top] ? s.severity : top),
      "low"
    );
    const status: RiskStatus = sorted.some((s) => s.status === "open")
      ? "open"
      : sorted.some((s) => s.status === "reviewing")
        ? "reviewing"
        : sorted[0].status;
    cases.push({
      key,
      subjectKind: sorted[0].subjectKind,
      subjectId: sorted[0].subjectId,
      subjectName: sorted[0].subjectName,
      signals: sorted,
      severity,
      status,
      latestAt: sorted[0].detectedAt,
    });
  }
  return cases.sort(
    (a, b) =>
      SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || b.latestAt.localeCompare(a.latestAt)
  );
}

/** "SS0008: 2 problems" -- the count a case's heading carries. */
export function caseProblemCount(n: number): string {
  return n === 1 ? "1 problem" : `${n} problems`;
}

// ---------------------------------------------------------------------------
// The facts a case is explained from
// ---------------------------------------------------------------------------

/** What the screen reads about a session subject to explain it. */
export type CaseSessionFacts = {
  id: string;
  code: string | null;
  status: string | null;
  slotTime: string | null;
  completedAt: string | null;
  paymentStatus: string | null;
  paymentTerms: string | null;
  packagePurchaseId: string | null;
  homeVisitPurchaseId: string | null;
  cashCollectedAt: string | null;
  cashCollectedAmountPaise: number | null;
  visitMode: string | null;
  patientId: string | null;
  patientName: string | null;
  therapistId: string | null;
  therapistName: string | null;
};

export type FixLink = {
  label: string;
  href: string;
  /** What to do once there: the link opens a screen, not an action. */
  hint: string;
};

export type SignalExplanation = {
  headline: string;
  /** The facts, one sentence each, in the order a person reads them. */
  details: string[];
  whyItMatters: string;
  likelyCauses: string[];
  fixes: FixLink[];
};

type ExplainableSignal = {
  ruleKey: string;
  subjectKind: RiskSubjectKind;
  subjectId: string;
  subjectName: string;
  summary: string;
  evidence: Record<string, unknown>;
};

/** "13 days 12 hours", "5 hours 10 minutes", "45 minutes". */
export function humanDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  const mins = total % 60;
  const part = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  if (days > 0) return hours > 0 ? `${part(days, "day")} ${part(hours, "hour")}` : part(days, "day");
  if (hours > 0) return mins > 0 ? `${part(hours, "hour")} ${part(mins, "minute")}` : part(hours, "hour");
  return part(mins, "minute");
}

function when(value: string | null): string {
  return value ? formatClinicDateTime(value) : "an unrecorded time";
}

function sessionLabel(facts: CaseSessionFacts | null, fallback: string): string {
  return facts?.code ?? fallback;
}

function withWhom(facts: CaseSessionFacts): string {
  const patient = facts.patientName ?? "an unnamed patient";
  const therapist = facts.therapistName ? ` and ${facts.therapistName}` : " (no therapist assigned)";
  const mode = facts.visitMode === "home_visit" ? "Home visit" : "Session";
  return `${mode} ${facts.code ?? ""} with ${patient}${therapist}, booked for ${when(facts.slotTime)}.`
    .replace(/ {2,}/g, " ");
}

function paymentWords(facts: CaseSessionFacts): string {
  // Read today, so a case closed by a payment says the payment, not a list
  // of what was missing when it was raised.
  if (facts.paymentStatus === "paid") return "It is now marked paid.";
  const parts = [`Its payment status is "${(facts.paymentStatus ?? "unknown").replace(/_/g, " ")}"`];
  const missing: string[] = [];
  if (!facts.packagePurchaseId && !facts.homeVisitPurchaseId) missing.push("no programme");
  if (!facts.cashCollectedAt) missing.push("no cash");
  if (facts.paymentTerms !== "pay_later") missing.push("not on pay-later");
  return missing.length > 0 ? `${parts[0]}, with ${missing.join(", ")}.` : `${parts[0]}.`;
}

function sessionFixes(facts: CaseSessionFacts | null, code: string | null): FixLink[] {
  const links: FixLink[] = [
    {
      label: "Open the session",
      href: sessionHref(code),
      hint: "See its payment and history, reopen it, or cancel it from the session's own panel.",
    },
  ];
  if (facts?.patientId) {
    links.push({
      label: "Open the patient",
      href: patientHref(facts.patientId),
      hint: "Their sessions, payments, programmes and pay-later arrangement.",
    });
  }
  return links;
}

/**
 * The finding in words a person can act on.
 *
 * The rules with a session behind them get the full treatment, because those
 * are the ones a desk resolves by changing a record. The pattern rules (a
 * therapist's messages, a patient's balance) explain themselves with the
 * detector's own summary and the rule's description, and link to the person.
 */
export function explainSignal(
  signal: ExplainableSignal,
  facts: CaseSessionFacts | null,
  ruleDescription?: string | null
): SignalExplanation {
  const code = facts?.code ?? (signal.subjectKind === "appointment" ? signal.subjectName : null);

  if (signal.ruleKey === "completion_without_payment") {
    const details = facts
      ? [
          withWhom(facts),
          facts.completedAt
            ? `Marked complete on ${when(facts.completedAt)}.`
            : "Marked complete (the time was not recorded).",
          paymentWords(facts),
        ]
      : [signal.summary];
    return {
      headline: "Completed, but nothing pays for it",
      details,
      whyItMatters:
        "The clinic delivered a session it has no record of being paid for. Until it is explained, revenue and the therapist's payout for it cannot be trusted.",
      likelyCauses: [
        "A test or setup booking that was never a real session",
        "Paid outside the app (a transfer to the clinic) and never recorded",
        "The wrong session was marked complete",
      ],
      fixes: [
        ...sessionFixes(facts, code),
        ...(facts?.patientId
          ? [
              {
                label: "Record a cash payment",
                href: patientHref(facts.patientId),
                hint: `On the patient's page, find ${sessionLabel(facts, "the session")} and use Paid by cash.`,
              },
              {
                label: "Let the patient pay later",
                href: patientHref(facts.patientId),
                hint: "The Pay later card on the patient's page moves the debt to Owed by Patients.",
              },
            ]
          : []),
      ],
    };
  }

  if (signal.ruleKey === "early_completion") {
    const slot = facts?.slotTime ?? (typeof signal.evidence.slotTime === "string" ? signal.evidence.slotTime : null);
    const done =
      facts?.completedAt ?? (typeof signal.evidence.completedAt === "string" ? signal.evidence.completedAt : null);
    const gap = slot && done ? (new Date(slot).getTime() - new Date(done).getTime()) / 60_000 : null;
    const details = facts ? [withWhom(facts)] : [];
    details.push(
      done ? `Marked complete on ${when(done)}${gap !== null && gap > 0 ? `, ${humanDuration(gap)} before it was due to start` : ""}.` : signal.summary
    );
    return {
      headline: "Marked complete before it was due",
      details,
      whyItMatters:
        "A session cannot have happened before its start time, so either the completion was a mistake or the booking time is wrong. Payouts and ratings are worked out from completed sessions.",
      likelyCauses: [
        "A test or setup booking closed while the clinic was being set up",
        "The wrong session was closed",
        "The booking was moved to a later time after it was completed",
      ],
      fixes: [
        ...sessionFixes(facts, code),
        ...(facts?.therapistId
          ? [
              {
                label: "Open the therapist",
                href: therapistHref(facts.therapistId),
                hint: "Their other sessions, to see whether this happened once or keeps happening.",
              },
            ]
          : []),
      ],
    };
  }

  if (signal.ruleKey === "cash_variance") {
    const expected = typeof signal.evidence.expectedPaise === "number" ? signal.evidence.expectedPaise : null;
    const collected = typeof signal.evidence.collectedPaise === "number" ? signal.evidence.collectedPaise : null;
    const details = facts ? [withWhom(facts)] : [];
    details.push(
      expected !== null && collected !== null
        ? `${formatInr(collected)} was recorded as collected, against ${formatInr(expected)} expected - ${formatInr(Math.abs(collected - expected))} ${collected > expected ? "over" : "short"}.`
        : signal.summary
    );
    return {
      headline: "Cash collected does not match the price",
      details,
      whyItMatters:
        "Cash the therapist remits is checked against this figure, so a wrong amount becomes a wrong payout or a wrong remittance.",
      likelyCauses: [
        "The amount was corrected by an admin (the correction has its own reason)",
        "The visit was priced differently from its package",
        "A typing mistake when the cash was recorded",
      ],
      fixes: sessionFixes(facts, code),
    };
  }

  // The pattern rules.
  const fixes: FixLink[] = [];
  if (signal.subjectKind === "therapist") {
    fixes.push({
      label: "Open the therapist",
      href: therapistHref(signal.subjectId),
      hint: "Their sessions, messages and history.",
    });
  } else if (signal.subjectKind === "patient") {
    fixes.push({
      label: "Open the patient",
      href: patientHref(signal.subjectId),
      hint: "Their sessions, payments and pay-later arrangement.",
    });
  } else if (signal.subjectKind === "appointment") {
    fixes.push(...sessionFixes(facts, code));
  }
  return {
    headline: signal.summary,
    details: [],
    whyItMatters: ruleDescription?.trim() || "A pattern the checks were set up to notice.",
    likelyCauses: [],
    fixes,
  };
}

// ---------------------------------------------------------------------------
// The evidence, readable
// ---------------------------------------------------------------------------

const EVIDENCE_LABELS: Record<string, string> = {
  appointmentId: "Session",
  therapistId: "Therapist",
  patientId: "Patient",
  slotTime: "Booked for",
  completedAt: "Marked complete",
  expectedPaise: "Expected",
  collectedPaise: "Collected",
  differencePaise: "Difference",
  windowDays: "Over the last (days)",
  threshold: "Threshold",
  flagIds: "Flagged messages",
};

function labelFor(key: string): string {
  if (EVIDENCE_LABELS[key]) return EVIDENCE_LABELS[key];
  const words = key
    .replace(/Paise$/, "")
    .replace(/Ids?$/, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/**
 * The evidence as label/value lines: names for ids, clinic time for
 * timestamps, rupees for paise, a count for a list of ids. The raw object is
 * still copied whole by the card's Copy button, for a developer.
 */
export function evidenceLines(
  evidence: Record<string, unknown>,
  names: ReadonlyMap<string, string>
): { label: string; value: string }[] {
  const lines: { label: string; value: string }[] = [];
  for (const [key, value] of Object.entries(evidence)) {
    if (value === null || value === undefined) continue;
    let text: string;
    if (Array.isArray(value)) {
      text = value.length === 1 ? "1 record" : `${value.length} records`;
    } else if (typeof value === "number") {
      text = /Paise$/.test(key) ? formatInr(value) : value.toLocaleString("en-IN");
    } else if (typeof value === "boolean") {
      text = value ? "Yes" : "No";
    } else if (typeof value === "string") {
      if (/Id$/.test(key)) text = names.get(value) ?? `Record ${value.slice(0, 8)}`;
      else if (ISO_DATE.test(value)) text = formatClinicDateTime(value);
      else text = value;
    } else {
      continue;
    }
    lines.push({ label: labelFor(key), value: text });
  }
  return lines;
}

// ---------------------------------------------------------------------------
// Closing a case
// ---------------------------------------------------------------------------

export type CaseCloseChoice = {
  key: "looking" | "fixed" | "test_data" | "paid_outside" | "known_correction" | "other";
  outcome: "reviewing" | "actioned" | "dismissed";
  label: string;
  /** Shown under the note box: what a useful note says. */
  prompt: string;
};

/**
 * How a person records what they found. The three statuses underneath are
 * unchanged; these say them in terms of what was done, and the explained
 * ones carry a reason a later reader can filter on.
 */
export const CASE_CLOSE_CHOICES: readonly CaseCloseChoice[] = [
  { key: "fixed", outcome: "actioned", label: "I fixed it", prompt: "What did you change, and where?" },
  {
    key: "test_data",
    outcome: "dismissed",
    label: "Test or setup data",
    prompt: "Which test was it, and has the booking been cancelled?",
  },
  {
    key: "paid_outside",
    outcome: "dismissed",
    label: "Paid outside the app",
    prompt: "How was it paid, when, and where is the record?",
  },
  {
    key: "known_correction",
    outcome: "dismissed",
    label: "A known correction",
    prompt: "Who made the correction, and why?",
  },
  { key: "other", outcome: "dismissed", label: "Something else - nothing wrong", prompt: "Why is nothing wrong here?" },
  { key: "looking", outcome: "reviewing", label: "I'm looking into it", prompt: "What are you checking?" },
];

export function closeChoice(key: string | null | undefined): CaseCloseChoice | null {
  return CASE_CLOSE_CHOICES.find((c) => c.key === key) ?? null;
}

/** The stored note: the reason first, so the history reads "Test or setup data: ...". */
export function closeNote(choice: CaseCloseChoice, note: string): string {
  return `${choice.label}: ${note.trim()}`;
}

// ---------------------------------------------------------------------------
// Closing itself once the cause is fixed
// ---------------------------------------------------------------------------

/** The rules whose condition can be re-checked for one session. */
export const AUTO_RESOLVING_RULES = ["completion_without_payment", "early_completion"] as const;

export function isAutoResolvingRule(ruleKey: string): boolean {
  return (AUTO_RESOLVING_RULES as readonly string[]).includes(ruleKey);
}

/** The session columns resolutionFor reads. */
export type ResolvableSession = {
  status: string | null;
  slot_time: string | null;
  completed_at: string | null;
  payment_status: string | null;
  payment_terms: string | null;
  package_purchase_id: string | null;
  home_visit_purchase_id: string | null;
  cash_collected_at: string | null;
};

/**
 * Whether a signal's condition still holds for its session, re-checked from
 * the session itself.
 *
 * Returns null while it still holds, and otherwise the sentence the case's
 * history records -- which is also the record of what fixed it.
 *
 * Deliberately not "the detector didn't find it this time": the detectors
 * read a lookback window, so a session simply ageing out of the window
 * would read as fixed. This looks at the one session and its own columns,
 * with the detector's own threshold.
 */
export function resolutionFor(
  ruleKey: string,
  row: ResolvableSession | null,
  config: Record<string, unknown> = {}
): string | null {
  if (!isAutoResolvingRule(ruleKey)) return null;
  if (!row) return "The session no longer exists.";

  if (row.status !== "completed") {
    const now = (row.status ?? "unknown").replace(/_/g, " ");
    return ruleKey === "early_completion"
      ? `It was reopened and is now ${now}.`
      : `It is no longer marked complete (it is now ${now}).`;
  }

  if (ruleKey === "completion_without_payment") {
    if (row.payment_status === "paid") return "It now has a payment recorded.";
    if (row.payment_terms === "pay_later") return "The patient now pays later for it, so it is on Owed by Patients.";
    if (row.package_purchase_id) return "A programme now covers it.";
    if (row.home_visit_purchase_id) return "A home-visit package now covers it.";
    if (row.cash_collected_at) return "Cash collected for it is now recorded.";
    return null;
  }

  // early_completion
  if (!row.completed_at) return "It no longer has a completion time.";
  if (!row.slot_time) return null;
  const minutesBefore =
    typeof config.minutesBefore === "number" && Number.isFinite(config.minutesBefore) ? config.minutesBefore : 30;
  const gap = (new Date(row.slot_time).getTime() - new Date(row.completed_at).getTime()) / 60_000;
  return gap > minutesBefore ? null : "Its booking and completion times now agree.";
}

/** The note the sweep writes on a case it closes. */
export function resolvedNote(reason: string): string {
  return `Resolved automatically: ${reason}`;
}

/** The status a case shows, in words, for the heading. */
export function caseStatusLabel(status: RiskStatus): string {
  return RISK_STATUS_LABELS[status];
}
