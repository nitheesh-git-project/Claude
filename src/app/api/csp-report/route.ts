import { NextResponse, type NextRequest } from "next/server";
import { CSP_REPORT_MAX_BYTES, parseCspReports, violationKey } from "@/lib/cspReport";

// Where browsers send Content-Security-Policy violations (next.config.ts
// names this in `report-uri` and `Reporting-Endpoints`). Each new violation
// is written to the server log as one `csp-violation` line, which is what is
// read before the policy is switched from report-only to enforced -- see
// docs/rules/ops-security.md.
//
// Anonymous by nature: a browser sends these with no session. So it stores
// nothing, answers 204 whatever it was sent, and bounds what it will write:
// a body over 16 KB is refused unread, and each server instance logs a given
// violation once per ten minutes and at most sixty lines a minute, so a
// flood costs log lines, not money or a database.

const REPEAT_WINDOW_MS = 10 * 60 * 1000;
const LINES_PER_MINUTE = 60;

const lastLogged = new Map<string, number>();
let minuteStart = 0;
let linesThisMinute = 0;

function mayLog(key: string, now: number): boolean {
  if (now - minuteStart >= 60_000) {
    minuteStart = now;
    linesThisMinute = 0;
  }
  if (linesThisMinute >= LINES_PER_MINUTE) return false;
  const seen = lastLogged.get(key);
  if (seen !== undefined && now - seen < REPEAT_WINDOW_MS) return false;
  if (lastLogged.size > 1000) lastLogged.clear();
  lastLogged.set(key, now);
  linesThisMinute++;
  return true;
}

export async function POST(request: NextRequest) {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > CSP_REPORT_MAX_BYTES) return new NextResponse(null, { status: 413 });
  const raw = await request.text();
  if (raw.length > CSP_REPORT_MAX_BYTES) return new NextResponse(null, { status: 413 });

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const now = Date.now();
  for (const violation of parseCspReports(body)) {
    if (mayLog(violationKey(violation), now)) {
      console.warn("csp-violation", JSON.stringify(violation));
    }
  }
  return new NextResponse(null, { status: 204 });
}
