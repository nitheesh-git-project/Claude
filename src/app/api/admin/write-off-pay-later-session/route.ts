import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { writeOffPayLaterSession, type WriteOffPayLaterBody } from "@/lib/adminPayLaterWriteOff";

// Forgiving what a trusted patient owes for a session -- and taking that back.
// The rule (a write-off is a cost, never a revenue reduction; the order of the
// two writes; the reason in both directions) lives in
// src/lib/adminPayLaterWriteOff.ts, because "Excuse this no-show" writes off a
// pay-later no-show through the same code.
//
// `requireAdminScope("money")`: deciding not to collect is a money capability
// whatever screen the control sits on.
export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("money");
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const { data: body, error: parseError } = await parseJsonBody<WriteOffPayLaterBody>(request);
  if (parseError) return parseError;
  return writeOffPayLaterSession(adminUser, body);
}
