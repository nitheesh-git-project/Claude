import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { isUuid } from "@/lib/uuid";
import { serverNowMs } from "@/lib/debugClock";
import { reassignProgrammeTherapist } from "@/lib/reassignProgramme";

// Moves a whole programme's remaining sessions to a new therapist in one
// action. The rules (only sessions still ahead, the assign rule per session,
// skipped-with-reason, the compare-and-set lock, one timeline event) live in
// src/lib/reassignProgramme.ts, shared with its online/home-visit twin.
export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("programmes");
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{
    purchaseId?: string;
    therapistId?: string;
  }>(request);
  if (parseError) return parseError;
  const { purchaseId, therapistId } = body;
  if (!purchaseId || !therapistId) {
    return NextResponse.json({ error: "Missing purchaseId or therapistId" }, { status: 400 });
  }
  if (typeof purchaseId !== "string" || typeof therapistId !== "string" || !isUuid(purchaseId) || !isUuid(therapistId)) {
    return NextResponse.json({ error: "That isn't a valid id." }, { status: 400 });
  }

  const admin = createAdminClient();
  const result = await reassignProgrammeTherapist(admin, {
    kind: "home_visit",
    purchaseId,
    therapistId,
    adminId: adminUser.id,
    nowMs: serverNowMs(request),
  });

  if (result.status === 200) {
    const reassigned = (result.body.reassigned as string[]).length;
    const skipped = (result.body.skipped as unknown[]).length;
    await recordAdminActivity(admin, adminUser.id, {
      action: "package.reassign_therapist",
      targetId: purchaseId,
      details: {
        oldTherapistId: result.body.oldTherapistId,
        newTherapistId: therapistId,
        reassignedCount: reassigned,
        skippedCount: skipped,
      },
    });
  }
  return NextResponse.json(result.body, { status: result.status });
}
