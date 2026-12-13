// What is removed from an error report before it leaves for Sentry.
//
// Sentry is a third party, and this app holds health records. So a report
// carries **what broke and where in the code**, never who it happened to or
// what they had typed:
//
//   - no user (id, email, IP address), no cookies, no request headers or
//     body, no query strings -- a URL here can carry a reset token, a
//     referral token or an appointment id, so every URL keeps its origin
//     and path only (the same rule as the CSP reports, cspReport.ts);
//   - email addresses and long digit runs (phone numbers, Aadhaar-like ids)
//     in an error message or breadcrumb are masked, because a thrown
//     message can quote the value it choked on;
//   - console breadcrumbs and anything typed into a form are dropped whole.
//
// Session replay and performance tracing are not enabled at all (see
// src/lib/sentryOptions.ts). Dependency-free so these rules are tested.

import { withoutQuery } from "./cspReport";

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// Seven or more digits, allowing the spaces and dashes a phone is written with.
const LONG_NUMBER = /\+?\d(?:[\s-]?\d){6,}/g;
const MAX_TEXT = 2000;

/** A message with emails and long numbers masked. */
export function maskText(value: string): string {
  return value.slice(0, MAX_TEXT).replace(EMAIL, "[email]").replace(LONG_NUMBER, "[number]");
}

function maskUrl(value: unknown): unknown {
  return typeof value === "string" && value.length > 0 ? withoutQuery(value) || value.split(/[?#]/)[0] : value;
}

type Obj = Record<string, unknown>;

export interface ScrubbableBreadcrumb {
  category?: string;
  message?: string;
  data?: Obj;
  [key: string]: unknown;
}

/** A breadcrumb fit to send, or null to drop it. */
export function scrubBreadcrumb<B extends ScrubbableBreadcrumb>(crumb: B): B | null {
  if (crumb.category === "console" || crumb.category === "ui.input") return null;
  const out = { ...crumb };
  if (typeof out.message === "string") out.message = maskText(out.message);
  if (out.data) {
    const data: Obj = {};
    for (const [key, value] of Object.entries(out.data)) {
      if (key === "url" || key === "from" || key === "to") data[key] = maskUrl(value);
      else if (key === "method" || key === "status_code" || key === "reason") data[key] = value;
      // Anything else (a request body size, a response header) is not needed.
    }
    out.data = data;
  }
  return out;
}

export interface ScrubbableEvent {
  user?: unknown;
  request?: Obj;
  message?: string;
  exception?: { values?: { value?: string; [key: string]: unknown }[] };
  breadcrumbs?: ScrubbableBreadcrumb[];
  extra?: unknown;
  [key: string]: unknown;
}

/** An event fit to send to Sentry: see the rules at the top of the file. */
export function scrubEvent<E extends ScrubbableEvent>(event: E): E {
  const out = { ...event };
  delete out.user;
  delete out.extra;
  if (out.request) {
    out.request = {
      ...(typeof out.request.url === "string" ? { url: maskUrl(out.request.url) } : {}),
      ...(typeof out.request.method === "string" ? { method: out.request.method } : {}),
    };
  }
  if (typeof out.message === "string") out.message = maskText(out.message);
  if (out.exception?.values) {
    out.exception = {
      ...out.exception,
      values: out.exception.values.map((v) => (typeof v.value === "string" ? { ...v, value: maskText(v.value) } : v)),
    };
  }
  if (out.breadcrumbs) {
    out.breadcrumbs = out.breadcrumbs.map((b) => scrubBreadcrumb(b)).filter((b): b is ScrubbableBreadcrumb => b !== null);
  }
  return out;
}
