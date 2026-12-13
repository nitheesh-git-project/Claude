// The vocabulary of the risk layer, with no database in it.
//
// Split from the detectors so the admin screen, the review route and the
// detectors themselves agree on what a rule is called and what a status
// means, and so the parts that are pure -- deciding whether a count crosses
// a threshold, wording a summary -- can be reasoned about without a
// connection. Same convention as the six money modules.

export const RISK_RULE_KEYS = [
  "contact_leak",
  "completion_without_payment",
  "early_completion",
  "cash_variance",
  "contact_reveal_volume",
  "manual_adjustment_volume",
  "plan_conversion_low",
  "post_consultation_dropout",
  "pay_later_aged",
  "pay_later_balance_high",
  "pay_later_declaration_rejected",
] as const;

export type RiskRuleKey = (typeof RISK_RULE_KEYS)[number];

export type RiskSubjectKind =
  | "therapist"
  | "patient"
  | "appointment"
  | "payment"
  | "entitlement"
  | "admin";

export type RiskSeverity = "low" | "medium" | "high";

/**
 * `open` and `reviewing` both hold the one-open-per-subject index, so a
 * signal an admin has picked up does not immediately reappear behind them.
 * `dismissed` and `actioned` release it -- if the behaviour continues, the
 * next sweep raises a fresh signal, which is the correct outcome: a
 * repeated finding after a dismissal is new information.
 *
 * `resolved` is the one status no person sets: the sweep writes it when the
 * condition a signal described no longer holds for its subject (the session
 * now has a payment, was reopened, was cancelled). It releases the slot like
 * the other two closed statuses, so the problem coming back is raised fresh.
 * See riskCases.ts.
 */
export type RiskStatus = "open" | "reviewing" | "dismissed" | "actioned" | "resolved";

/** The statuses that still want a person. Everything else is closed. */
export const RISK_OPEN_STATUSES: readonly RiskStatus[] = ["open", "reviewing"];
export const RISK_CLOSED_STATUSES: readonly RiskStatus[] = ["dismissed", "actioned", "resolved"];

export const RISK_STATUS_LABELS: Record<RiskStatus, string> = {
  open: "Open",
  reviewing: "Being looked at",
  dismissed: "Closed - explained",
  actioned: "Closed - fixed",
  resolved: "Resolved",
};

/**
 * How serious, as a word. Kept visibly different from the status words
 * above: the card used to show "Worth a look" beside "Needs a look", one a
 * severity and one a status, and an admin could not tell which was which.
 */
export const RISK_SEVERITY_LABELS: Record<RiskSeverity, string> = {
  low: "Low",
  medium: "Check soon",
  high: "Urgent",
};

export type RiskRule = {
  ruleKey: string;
  label: string;
  description: string;
  enabled: boolean;
  config: Record<string, unknown>;
};

export type RiskSignal = {
  id: string;
  ruleKey: string;
  subjectKind: RiskSubjectKind;
  subjectId: string;
  severity: RiskSeverity;
  summary: string;
  evidence: Record<string, unknown>;
  status: RiskStatus;
  detectedAt: string;
};

/** Minimum length of a review note, mirrored by the table's own CHECK. */
export const MIN_REVIEW_NOTE_LENGTH = 10;

/**
 * Reads one number out of a rule's free-form config.
 *
 * Every detector needs this and every detector would otherwise write its
 * own `typeof x === "number" ? x : fallback`, which is how one of them ends
 * up treating a missing key as zero and firing on the whole clinic.
 */
export function ruleNumber(
  config: Record<string, unknown>,
  key: string,
  fallback: number
): number {
  const value = config[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/**
 * Whether a rate crosses a floor, given enough observations to mean
 * anything.
 *
 * The sample-size guard is the point: a therapist with two recommendations
 * and one purchase has a 50% conversion rate and no story at all, and a
 * detector that says otherwise is what makes an admin stop reading the
 * queue.
 */
export function belowRate(
  numerator: number,
  denominator: number,
  minObservations: number,
  floor: number
): boolean {
  if (denominator < minObservations) return false;
  return numerator / denominator < floor;
}

/** Human count with the right plural, used in every detector's summary. */
export function countPhrase(n: number, singular: string, plural?: string): string {
  return `${n} ${n === 1 ? singular : (plural ?? `${singular}s`)}`;
}

/**
 * Which desk each rule belongs to.
 *
 * The queue was Master-Admin-only, on the reasoning that a signal names a
 * colleague and quotes what they wrote. That reasoning holds for the
 * *evidence trails* -- the flagged messages and the contact-reveal log --
 * and it does not hold for the findings themselves: a cash variance is
 * finance's work and a session completed with no payment behind it is the
 * money desk's question, and neither is answerable by somebody who never
 * sees it.
 *
 * So the findings are scoped by domain and the trails stay where they were.
 * A limited desk sees the rules it can act on, reviews them like any other
 * queue, and does not get the raw quoted text or the reveal log.
 */
export const RISK_RULE_DOMAIN: Record<RiskRuleKey, "sessions" | "money"> = {
  // A therapist and a patient arranging to carry on privately: clinical and
  // operations work, on the sessions screens where those two meet.
  contact_leak: "sessions",
  contact_reveal_volume: "sessions",
  // Delivery questions: was this session really run, and was it run early.
  early_completion: "sessions",
  post_consultation_dropout: "sessions",
  plan_conversion_low: "sessions",
  // Money questions, and the reason finance has a queue at all: a session
  // marked delivered with nothing behind it, cash that does not reconcile,
  // and an admin moving balances by hand.
  completion_without_payment: "money",
  cash_variance: "money",
  manual_adjustment_volume: "money",
  // Trusted patients. Money questions -- what is owed and for how long --
  // and the only automatic warning an arrangement with no ceiling has.
  pay_later_aged: "money",
  pay_later_balance_high: "money",
  pay_later_declaration_rejected: "money",
};

/** The rules a desk may read, given the sections it can work. A Master
 *  Admin passes every section and so gets all of them. */
export function riskRulesForSections(
  workableSections: readonly string[]
): RiskRuleKey[] {
  return RISK_RULE_KEYS.filter((key) =>
    workableSections.includes(RISK_RULE_DOMAIN[key])
  );
}
