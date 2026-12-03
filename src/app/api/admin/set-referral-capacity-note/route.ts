import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { firstNonTextField, UNREADABLE_REQUEST_ERROR } from "@/lib/requestFields";
import { isUuid } from "@/lib/uuid";
import { serverError } from "@/lib/apiError";

export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("people");
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{
    referralId?: string;
    note?: string;
  }>(request);
  if (parseError) return parseError;
  // Text where text is read, and ids shaped like ids: a number reached
  // `.trim()`, and a malformed id made the read fail, each answering 500.
  if (firstNonTextField(body, ["referralId", "note"])) {
    return NextResponse.json({ error: UNREADABLE_REQUEST_ERROR }, { status: 400 });
  }
  if (typeof body.referralId === "string" && body.referralId.trim() && !isUuid(body.referralId.trim())) {
    return NextResponse.json({ error: "That referralId isn't a valid id." }, { status: 400 });
  }
  const { referralId, note } = body;
  if (!referralId) {
    return NextResponse.json({ error: "Missing referralId" }, { status: 400 });
  }

  const admin = createAdminClient();
  const trimmed = typeof note === "string" ? note.trim() : "";

  const { data: updated, error } = await admin
    .from("patient_referrals")
    .update({ capacity_note: trimmed || null })
    .eq("id", referralId)
    .select("id");

  if (error) {
    return serverError("admin/set-referral-capacity-note", error);
  }
  // An id that matches no referral updated nothing, and used to say "success".
  if (!updated || updated.length === 0) {
    return NextResponse.json({ error: "That referral couldn't be found." }, { status: 404 });
  }

  // Who changed this, and to what. Best-effort and after the write,
  // per the audit-log rule in AGENTS.md.
  await recordAdminActivity(admin, adminUser.id, {
    action: "referral.set_capacity_note",
    targetId: referralId,
    // The length, deliberately, not the text: this log is readable by
    // every admin, and a note written about one patient should not be
    // reproduced on a screen the whole back office reads. The entry says
    // who rewrote it and when, which is the part with audit value.
    details: { noteLength: String(note ?? "").length },
  });

  return NextResponse.json({ success: true });
}
