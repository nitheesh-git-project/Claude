import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { MAX_RESTORE_REASON_LENGTH, restoreProgrammeCredit } from "@/lib/restoreProgrammeCredit";

// Hands a session back to a package's balance after it was forfeited --
// a late cancellation (inside the 24-hour window) or a no-show, both of
// which deliberately leave sessions_used untouched (see the
// counter-semantics comment in schema.sql). This is the admin override for
// "the patient had a genuine emergency, waive the forfeiture" -- it never
// happens automatically.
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
  return restoreProgrammeCredit(adminUser, { kind: "package", purchaseId, appointmentId, reason });
}
