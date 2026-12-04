import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { MAX_RESTORE_REASON_LENGTH, restoreProgrammeCredit } from "@/lib/restoreProgrammeCredit";

// The home-visit twin of /api/admin/restore-package-session -- hands a
// visit back to a programme's balance after it was forfeited (a late
// cancellation or a no-show, both of which deliberately leave visits_used
// untouched, same counter semantics as sessions_used). Admin override only;
// never happens automatically.
// The rule itself is in src/lib/restoreProgrammeCredit.ts, shared with
// "Excuse this no-show".
export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("programmes");
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{
    purchaseId?: string;
    appointmentId?: string;
    reason?: string;
  }>(request);
  if (parseError) return parseError;
  const { purchaseId, appointmentId, reason } = body;

  if (!purchaseId || !appointmentId) {
    return NextResponse.json({ error: "Missing purchaseId or appointmentId" }, { status: 400 });
  }
  if (reason && reason.length > MAX_RESTORE_REASON_LENGTH) {
    return NextResponse.json(
      { error: `Reason must be ${MAX_RESTORE_REASON_LENGTH} characters or fewer.` },
      { status: 400 }
    );
  }
  return restoreProgrammeCredit(adminUser, { kind: "home_visit", purchaseId, appointmentId, reason });
}
