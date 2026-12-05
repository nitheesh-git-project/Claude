import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { revokeAllSessions, SESSION_REVOKE_WARNING } from "@/lib/supabase/revokeSessions";
import { revalidatePath } from "next/cache";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { isUuid } from "@/lib/uuid";
import { serverError } from "@/lib/apiError";
import { noteAvailabilityChanged } from "@/lib/affectedSessions";
import { serverNowMs } from "@/lib/debugClock";
import { affectedSummary } from "@/lib/affectedSessionsRules";

export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("people");
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{
    therapistId?: string;
    active?: boolean;
  }>(request);
  if (parseError) return parseError;
  const { therapistId, active } = body;
  if (!therapistId || typeof active !== "boolean") {
    return NextResponse.json(
      { error: "Missing therapistId or active" },
      { status: 400 }
    );
  }
  // Anything but an id here made Postgres raise and this route answer 500.
  if (!isUuid(therapistId)) {
    return NextResponse.json({ error: "That therapistId isn't a valid id." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: updated, error } = await admin
    .from("profiles")
    .update({ active })
    .eq("id", therapistId)
    .eq("role", "therapist")
    .select("id")
    .maybeSingle();

  if (error) {
    return serverError("admin/set-therapist-active", error);
  }
  if (!updated) {
    return NextResponse.json({ error: "Therapist not found" }, { status: 404 });
  }

  // /team is ISR-cached, so a therapist who is no longer public stays on the
  // page until that window happens to lapse. The public view already
  // excludes them (`approved and active and visible_on_team`); this is what
  // makes the site agree with it now rather than in five minutes. Same rule
  // set-therapist-team-visibility has always followed -- an admin write a
  // public page renders must invalidate that page.
  revalidatePath("/team");

  // Suspending writes `active = false`, which src/proxy.ts and
  // requireActiveProfile both refuse on -- but those are this app, and a
  // session cookie reaches PostgREST without passing either. An account
  // that has been suspended must not still be signed in anywhere.
  let sessionsRevoked = true;
  if (!active) {
    const revoke = await revokeAllSessions(admin, therapistId);
    sessionsRevoked = revoke.revoked;
  }

  await recordAdminActivity(admin, adminUser.id, {
    action: "account.set_active",
    targetId: therapistId,
    details: { role: "therapist", active, sessionsRevoked },
  });

  const affected = await noteAvailabilityChanged(admin, therapistId, serverNowMs(request));
  return NextResponse.json({
    success: true,
    active,
    affectedCount: affected.affected.length,
    affectedSummary: affectedSummary(affected.affected.length),
    ...(sessionsRevoked ? {} : { warning: SESSION_REVOKE_WARNING }),
  });
}
