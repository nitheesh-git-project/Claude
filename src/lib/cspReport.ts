// Reading the reports a browser sends when a page breaks the
// Content-Security-Policy (next.config.ts), so the policy can be enforced
// once they show it would break nothing real.
//
// Browsers send two shapes: the older `application/csp-report`
// (`{"csp-report": {...}}`, from `report-uri`) and the Reporting API's
// `application/reports+json` (an array of `{type: "csp-violation", body}`,
// from `report-to`). Both reduce to the same short record here.
//
// **No query string or fragment is ever kept.** The page and the blocked
// address are logged, and on this site a URL can carry a referral token,
// a password-reset token or an appointment id. Only the origin and path
// survive. Dependency-free so that rule is tested.

export const CSP_REPORT_MAX_BYTES = 16 * 1024;
/** One request may batch several reports; more than this is not a browser. */
const MAX_REPORTS_PER_REQUEST = 20;
const MAX_FIELD = 200;

export interface CspViolation {
  directive: string;
  blocked: string;
  page: string;
  source: string | null;
  disposition: "enforce" | "report";
}

type Raw = Record<string, unknown>;

function text(value: unknown): string {
  return typeof value === "string" ? value.slice(0, MAX_FIELD * 4) : "";
}

/**
 * A URL with its query and fragment removed. Keywords a browser reports in
 * place of a URL ("inline", "eval", "data", "blob") pass through as they are.
 */
export function withoutQuery(value: unknown): string {
  const raw = text(value).trim();
  if (raw === "") return "";
  try {
    const url = new URL(raw);
    if (url.protocol === "http:" || url.protocol === "https:" || url.protocol === "wss:") {
      return `${url.origin}${url.pathname}`.slice(0, MAX_FIELD);
    }
    return url.protocol.replace(/:$/, "");
  } catch {
    return raw.split(/[?#]/)[0].slice(0, MAX_FIELD);
  }
}

function violation(fields: {
  directive: unknown;
  blocked: unknown;
  page: unknown;
  source: unknown;
  disposition: unknown;
}): CspViolation | null {
  const directive = text(fields.directive).trim().slice(0, 60);
  if (!directive) return null;
  const source = withoutQuery(fields.source);
  return {
    directive,
    blocked: withoutQuery(fields.blocked) || "(none)",
    page: withoutQuery(fields.page) || "(unknown)",
    source: source || null,
    disposition: fields.disposition === "enforce" ? "enforce" : "report",
  };
}

/** Every violation in a report body, or [] for anything else. */
export function parseCspReports(body: unknown): CspViolation[] {
  if (Array.isArray(body)) {
    return body
      .slice(0, MAX_REPORTS_PER_REQUEST)
      .filter((r): r is Raw => !!r && typeof r === "object" && (r as Raw).type === "csp-violation")
      .map((r) => {
        const b = (r.body ?? {}) as Raw;
        return violation({
          directive: b.effectiveDirective ?? b.violatedDirective,
          blocked: b.blockedURL,
          page: b.documentURL ?? r.url,
          source: b.sourceFile,
          disposition: b.disposition,
        });
      })
      .filter((v): v is CspViolation => v !== null);
  }
  if (body && typeof body === "object" && "csp-report" in body) {
    const r = ((body as Raw)["csp-report"] ?? {}) as Raw;
    const v = violation({
      directive: r["effective-directive"] ?? r["violated-directive"],
      blocked: r["blocked-uri"],
      page: r["document-uri"],
      source: r["source-file"],
      disposition: r.disposition,
    });
    return v ? [v] : [];
  }
  return [];
}

/** The same violation from a thousand page loads is one line of news. */
export function violationKey(v: CspViolation): string {
  return `${v.disposition}|${v.directive}|${v.blocked}|${v.page}`;
}
