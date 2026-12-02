// One test for "is this a database id", for the routes that take one from a
// request body. Passing anything else to `.eq("id", ...)` on a uuid column
// makes Postgres raise and the route answer 500, where the honest answer to
// a malformed request is 400.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}
