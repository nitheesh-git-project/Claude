// How many saved addresses a patient keeps (owner's decision, Dec 2026): five.
// Bound by trg_patient_addresses_enforce_limit in schema.sql as well, since a
// patient can insert their own row directly; keep the two numbers together.

export const MAX_SAVED_ADDRESSES = 5;

export const ADDRESS_LIMIT_ERROR = `You can save up to ${MAX_SAVED_ADDRESSES} addresses. Remove one to add another.`;

/** Whether the "Add an address" control should be offered. */
export function canAddAddress(savedCount: number): boolean {
  return savedCount < MAX_SAVED_ADDRESSES;
}
