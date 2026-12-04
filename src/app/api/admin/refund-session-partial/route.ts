import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { refundSessionPartial, type RefundSessionPartialBody } from "@/lib/adminRefundSession";

// A discretionary refund on one session, for an amount an admin chooses. The
// whole rule -- the claim, the ceiling, the gateway and trusted-patient lanes,
// the audit row -- lives in src/lib/adminRefundSession.ts, because an admin's
// "Excuse this no-show" (/api/admin/excuse-no-show) issues the same refund and
// must not carry a second copy of it.
export async function POST(request: NextRequest) {
  const context = await requireAdminScope("money");
  if (!context) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const parsed = await parseJsonBody<RefundSessionPartialBody>(request);
  if (parsed.error) return parsed.error;
  return refundSessionPartial(context, parsed.data);
}
