import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { isUuid } from "@/lib/uuid";
import { serverNowMs } from "@/lib/debugClock";
import { refreshAffectedSessions } from "@/lib/affectedSessions";
import { affectedSummary } from "@/lib/affectedSessionsRules";

/**
 * The sessions a therapist can no longer take (QA Therapist Assign L3):
 * future requested/confirmed sessions held by a therapist who is on leave,
 * suspended, or without the hours the session sits in. Judged live by the same
 * rule an admin assigning is held to, so the list is never staler than the
 * roster; reading it also stamps/clears the "affected since" marks.
 *
 * GET ?therapistId=<uuid>. Sessions scope, like the rest of the session queue.
 * A roster that could not be read answers 503, never "nothing affected".
 */
export async function GET(request: NextRequest) {
  const adminUser = await requireAdminScope("sessions");
  if (!adminUser) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const therapistId = request.nextUrl.searchParams.get("therapistId") ?? "";
  if (!isUuid(therapistId)) {
    return NextResponse.json({ error: "That therapistId isn't a valid id." }, { status: 400 });
  }
  const result = await refreshAffectedSessions(createAdminClient(), therapistId, serverNowMs(request));
  if (!result.ok) {
    return NextResponse.json(
      { error: "We couldn't check this therapist's sessions just now. Please try again." },
      { status: 503 }
    );
  }
  return NextResponse.json({
    affected: result.affected,
    unreadable: result.unreadable,
    summary: affectedSummary(result.affected.length),
  });
}
