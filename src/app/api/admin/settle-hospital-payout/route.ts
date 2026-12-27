import { NextRequest, NextResponse } from "next/server";
import { ACTIVITY_LOG_WARNING, recordAdminActivity } from "@/lib/adminActivityLog";
import { serverError } from "@/lib/apiError";
import { readHospitalBalance } from "@/lib/hospitalEarningsServer";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { firstNonTextField, UNREADABLE_REQUEST_ERROR } from "@/lib/requestFields";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { isUuid } from "@/lib/uuid";

const METHODS = ["cash", "online"];
const MAX_NOTE = 500;

/**
 * Records that a hospital has been paid everything it is owed, whether or not
 * it asked. It moves no money: the admin has already handed it over or sent it,
 * as with a therapist. The amount is worked out here, never taken from the
 * page.
 */
export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("money");
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{
    hospitalId?: string;
    method?: string;
    note?: string;
  }>(request);
  if (parseError) return parseError;
  if (firstNonTextField(body, ["hospitalId", "method", "note"])) {
    return NextResponse.json({ error: UNREADABLE_REQUEST_ERROR }, { status: 400 });
  }
  const { hospitalId, method } = body;
  const note = body.note?.trim() || null;
  if (!hospitalId || !isUuid(hospitalId)) {
    return NextResponse.json({ error: "Choose which hospital you paid." }, { status: 400 });
  }
  if (!method || !METHODS.includes(method)) {
    return NextResponse.json({ error: "Say whether you paid in cash or online." }, { status: 400 });
  }
  if (note && note.length > MAX_NOTE) {
    return NextResponse.json({ error: `Keep the note under ${MAX_NOTE} characters.` }, { status: 400 });
  }

  const couldNotRead = () =>
    NextResponse.json(
      { error: "Couldn't work out what this hospital is owed just now. Nothing was recorded. Try again." },
      { status: 503 }
    );

  const admin = createAdminClient();
  const { data: hospital, error: hospitalError } = await admin
    .from("profiles")
    .select("id, full_name, organization_name, revenue_share_percent")
    .eq("id", hospitalId)
    .eq("role", "hospital")
    .maybeSingle();
  if (hospitalError) return couldNotRead();
  if (!hospital) {
    return NextResponse.json({ error: "Hospital not found" }, { status: 404 });
  }

  const read = await readHospitalBalance(admin, hospital.id, hospital.revenue_share_percent ?? 0);
  if (!read) return couldNotRead();
  const { balance } = read;
  if (balance.toPayPaise <= 0) {
    return NextResponse.json({ error: "There's nothing to pay this hospital just now." }, { status: 400 });
  }

  // One statement: the payment, its sessions and the answer to an open request
  // land together, and only if nobody else has paid since the balance was read.
  const { data: batchId, error } = await admin.rpc("settle_hospital_payout", {
    p_hospital_id: hospital.id,
    p_method: method,
    p_note: note,
    p_settled_by: adminUser.id,
    p_expected_paid_paise: balance.paidPaise,
    p_lines: balance.paymentLines,
  });
  if (error) return serverError("admin/settle-hospital-payout", error);
  if (!batchId) {
    return NextResponse.json(
      { error: "This hospital was paid a moment ago. Refresh to see what is left." },
      { status: 409 }
    );
  }

  const settledCount = balance.paymentLines.filter((l) => l.amount_paise > 0).length;
  const logged = await recordAdminActivity(admin, adminUser.id, {
    action: "payout.settle_hospital",
    targetId: hospital.id,
    targetLabel: hospital.organization_name ?? hospital.full_name,
    amountPaise: balance.toPayPaise,
    details: { batchId, method, settledCount, takenBackPaise: balance.takenBackPaise },
  });

  return NextResponse.json({
    success: true,
    settledCount,
    settledAmountPaise: balance.toPayPaise,
    ...(logged ? {} : { warning: ACTIVITY_LOG_WARNING }),
  });
}
