import { NextRequest, NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { enforceRateLimit } from "@/lib/rateLimitServer";
import {
  STAGING_GATE_COOKIE,
  STAGING_GATE_COOKIE_DAYS,
  gateEnabled,
  gateEnvFrom,
  issueGateCookie,
  passwordMatches,
} from "@/lib/stagingGate";

// The unlock for the staging password page (src/lib/stagingGate.ts). It is on
// the gate's allow list because the visitor has no cookie yet -- that is what
// it hands out. Answers 404 where no gate is configured, so on production it
// is not an endpoint at all.
export async function POST(request: NextRequest) {
  const env = gateEnvFrom(process.env);
  if (!gateEnabled(env)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const limited = await enforceRateLimit(request, "stagingGate");
  if (limited) return limited;

  const { data: body, error: parseError } = await parseJsonBody<{ password?: unknown }>(request);
  if (parseError) return parseError;

  if (!passwordMatches(body.password, env.password as string)) {
    return NextResponse.json({ error: "That password isn't right." }, { status: 401 });
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(STAGING_GATE_COOKIE, await issueGateCookie(env.password as string, Date.now()), {
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: "/",
    maxAge: STAGING_GATE_COOKIE_DAYS * 24 * 60 * 60,
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
