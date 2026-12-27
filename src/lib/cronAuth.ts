import crypto from "crypto";
import { NextResponse, type NextRequest } from "next/server";

/**
 * The scheduled routes' only door: the shared `CRON_SECRET` as a bearer
 * token, compared in constant time. Null lets the call through; otherwise the
 * answer to send. Unset is a 503, so a missing setting reads as "not set up"
 * rather than as a working schedule.
 */
export function refuseUnlessCron(request: NextRequest): NextResponse | null {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "Maintenance schedule not configured" }, { status: 503 });
  const header = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  const valid = header.length === expected.length && crypto.timingSafeEqual(header, expected);
  return valid ? null : NextResponse.json({ error: "Forbidden" }, { status: 403 });
}
