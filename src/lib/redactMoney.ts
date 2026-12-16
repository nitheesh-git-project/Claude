// Money fields a Sessions screen must not send to an admin without the Money
// section.
//
// The Sessions screens (Schedule, All sessions, Delivery) hide their money
// columns when `canSeeMoney` is false, but a prop reaches the browser whether
// or not the component renders it: every row arrived with the therapist's
// payout and share, the partner's share, the list price, the discount and
// its reason, and the gateway refund reference. Hiding is not withholding.
// The page passes each row through these first when the viewer's scope has
// no Money access (docs/rules/admin.md).
//
// Two levels, because the screens need different things:
//
// - `redactMoney` (Schedule, All sessions and the session drawer). Keeps what
//   a desk that manages sessions acts on: what was paid and is due, the
//   refund amount and reason, travel fee and cash collected, the Razorpay
//   payment id and the payout date. The cancel dialog tells the admin
//   cancelling a paid session what goes back to the patient, and the
//   home-visit panel says what cash the therapist collected; both are
//   Operations' and Clinical's work, not a finance question.
// - `redactAllMoney` (Delivery). That screen shows counts and rates only, so
//   it gets no amount at all.
//
// Fields are set to null, not deleted, so every row keeps the shape its
// component's type expects and every reader's `?? fallback` still applies.
// Statuses always stay (`payment_status`, `refund_status`,
// `pay_later_approval`).
//
// Dependency-free so it can be unit-tested (CLAUDE.md, "business maths lives
// in src/lib").

/** What no Sessions screen needs: the books' side of a session. */
export const SESSION_MONEY_FIELDS = [
  "therapist_payout_amount_paise",
  "therapist_payout_method",
  "therapist_payout_note",
  "therapist_payout_batch_id",
  "therapist_share_percent_at_completion",
  "hospital_share_percent_at_completion",
  "hospital_id_at_completion",
  "list_price_paise",
  "home_list_price_paise",
  "discount_paise",
  "discount_source",
  "discount_reason",
  "pay_later_forgiven_paise",
  "refund_id",
] as const;

/** Every amount and money reference, for a screen that shows none. */
export const ALL_MONEY_FIELDS = [
  ...SESSION_MONEY_FIELDS,
  "amount_paid_paise",
  "amount_due_paise",
  "travel_fee_paise",
  "cash_collected_amount_paise",
  "refund_amount_paise",
  "refund_reason",
  "razorpay_payment_id",
  "therapist_payout_paid_at",
] as const;

function nullFields<T extends object>(row: T, fields: readonly string[]): T {
  const out = { ...row } as Record<string, unknown>;
  for (const field of fields) {
    if (field in out) out[field] = null;
  }
  return out as T;
}

export function redactMoney<T extends object>(row: T): T {
  return nullFields(row, SESSION_MONEY_FIELDS);
}

export function redactAllMoney<T extends object>(row: T): T {
  return nullFields(row, ALL_MONEY_FIELDS);
}

/** `rows` unchanged for a viewer who can see money, redacted otherwise. */
export function moneyFor<T extends object>(
  rows: readonly T[],
  canSeeMoney: boolean,
  level: "sessions" | "all" = "sessions"
): T[] {
  if (canSeeMoney) return [...rows];
  return rows.map(level === "all" ? redactAllMoney : redactMoney);
}
