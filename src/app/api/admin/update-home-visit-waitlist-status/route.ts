import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { firstNonTextField, UNREADABLE_REQUEST_ERROR } from "@/lib/requestFields";
import { isUuid } from "@/lib/uuid";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { serverError } from "@/lib/apiError";

// Mirrors /api/admin/update-lead-status for the b2b_leads pipeline -- same
// shape, same reasoning. The waitlist is demand we had to turn away, and
// working through it is how the next service area gets chosen.
const ALLOWED_STATUSES = new Set(["new", "contacted", "served", "declined"]);

export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("catalog");
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{
    id?: string;
    status?: string;
  }>(request);
  if (parseError) return parseError;
  // Text where text is read, and ids shaped like ids: a number reached
  // `.trim()`, and a malformed id made the read fail, each answering 500/503.
  if (firstNonTextField(body, ["id", "status"])) {
    return NextResponse.json({ error: UNREADABLE_REQUEST_ERROR }, { status: 400 });
  }
  if (typeof body.id === "string" && body.id.trim() && !isUuid(body.id.trim())) {
    return NextResponse.json({ error: "That id isn't a valid id." }, { status: 400 });
  }

  const { id, status } = body;
  if (!id) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }
  if (typeof status !== "string" || !ALLOWED_STATUSES.has(status)) {
    return NextResponse.json({ error: "Unknown status" }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: updated, error } = await admin
    .from("home_visit_waitlist")
    .update({ status })
    .eq("id", id)
    .select("id")
    .maybeSingle();

  if (error) {
    return serverError("admin/update-home-visit-waitlist-status", error);
  }
  // Nothing matched: not a success, and not something to log.
  if (!updated) {
    return NextResponse.json({ error: "That waitlist entry no longer exists. Refresh to see the list." }, { status: 404 });
  }

  // Who changed this, and to what. Best-effort and after the write,
  // per the audit-log rule in AGENTS.md.
  await recordAdminActivity(admin, adminUser.id, {
    action: "home_visit.waitlist_status",
    targetId: id,
    details: { status },
  });

  return NextResponse.json({ success: true });
}
