// The shape checks a route makes on a JSON body before it reads a field as
// text.
//
// Routes type their bodies as `{ appointmentId?: string }` and then call
// `.trim()` on what arrives. TypeScript's annotation is a promise about the
// caller, not a check of it: a body of `{ "appointmentId": 42 }` reaches
// `.trim()` as a number and the route answers 500 with an empty body. The
// browser never sends that, but "never trust the client" covers the shape as
// much as the values, and the honest answer to a malformed request is 400.
//
// Dependency-free, unit-tested.

/** What a caller is told when a field was not the text it should have been. */
export const UNREADABLE_REQUEST_ERROR = "That request couldn't be read. Please refresh the page and try again.";

/**
 * The first of `keys` that is present but is not a string, or null when all
 * of them are text or absent. `null` and `undefined` count as absent: every
 * route here already treats a missing field as its own case.
 */
export function firstNonTextField(body: unknown, keys: readonly string[]): string | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  for (const key of keys) {
    const value = record[key];
    if (value !== undefined && value !== null && typeof value !== "string") return key;
  }
  return null;
}

/**
 * A yes/no field: true or false when it is one, `undefined` when absent, and
 * null when it is anything else. `!!"false"` is true, so a flag read with `!!`
 * turns the text "false" into a yes -- which is how a no-show could be
 * recorded by a client that sent its checkbox as a string.
 */
export function optionalBoolean(value: unknown): boolean | undefined | null {
  if (value === undefined || value === null) return undefined;
  return typeof value === "boolean" ? value : null;
}

/**
 * A number from a request: a finite number, or the text of one ("15",
 * "12.5", "-3"), else null. `Number(raw)` is what the routes used, and it
 * reads `true` as 1, `[]` and "" as 0 and `["60"]` as 60 -- so a revenue share
 * of `true` was stored as 1% and a pay-later amount of `true` as one paisa.
 * Range checks stay with the caller.
 */
export function numberFromRequest(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== "string" || !/^\s*-?\d+(\.\d+)?\s*$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}
