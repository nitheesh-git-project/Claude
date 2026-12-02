import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { firstNonTextField, UNREADABLE_REQUEST_ERROR } from "@/lib/requestFields";
import { isUuid } from "@/lib/uuid";
import { serverError } from "@/lib/apiError";

export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("money");
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{ requestId?: unknown }>(request);
  if (parseError) return parseError;
  // Text where text is read, and ids shaped like ids: a number reached
  // `.trim()`, and a malformed id made the read fail, each answering 500.
  if (firstNonTextField(body, ["requestId"])) {
    return NextResponse.json({ error: UNREADABLE_REQUEST_ERROR }, { status: 400 });
  }
  if (typeof body.requestId === "string" && body.requestId.trim() && !isUuid(body.requestId.trim())) {
    return NextResponse.json({ error: "That requestId isn't a valid id." }, { status: 400 });
  }

  if (typeof body.requestId !== "string") {
    return NextResponse.json({ error: "Missing requestId" }, { status: 400 });
  }

  const admin = createAdminClient();

  // Atomic conditional update, not a check-then-write -- guards against two
  // admin tabs (or two admins) both tapping "Start Review" on the same
  // request at once, same pattern settle-therapist-payout already uses for
  // its per-row claims. A losing request gets a clean 409, not a silent
  // double-transition.
  const { data: updated, error } = await admin
    .from("therapist_payout_requests")
    .update({
      status: "reviewing",
      reviewing_at: new Date().toISOString(),
      reviewing_by: adminUser.id,
    })
    .eq("id", body.requestId)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();

  if (error) {
    return serverError("admin/start-review-payout-request", error);
  }
  if (!updated) {
    return NextResponse.json(
      { error: "This request is no longer pending - please refresh." },
      { status: 409 }
    );
  }

  await recordAdminActivity(admin, adminUser.id, {
    action: "payout_request.start_review",
    targetId: typeof body.requestId === "string" ? body.requestId : null,
  });

  return NextResponse.json({ success: true });
}
