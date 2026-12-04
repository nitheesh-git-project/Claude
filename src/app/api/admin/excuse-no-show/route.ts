import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { excuseNoShow, type ExcuseNoShowBody } from "@/lib/adminExcuseNoShow";

// Excuses a no-show: the patient is made whole in the way the booking was
// paid and the therapist is re-priced under the excused policy. The rule is
// in src/lib/adminExcuseNoShow.ts; this route is the Sessions door to it, and
// the lane it takes (credit, refund, write-off) re-checks the scope that lane
// needs.
export async function POST(request: NextRequest) {
  const context = await requireAdminScope("sessions");
  if (!context) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = await parseJsonBody<ExcuseNoShowBody>(request);
  if (parsed.error) return parsed.error;
  return excuseNoShow(context, parsed.data);
}
