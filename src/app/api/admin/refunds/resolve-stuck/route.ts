import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { createRazorpayClient } from "@/lib/razorpayClient";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { isUuid } from "@/lib/uuid";
import { serverError } from "@/lib/apiError";
import { resolveStuckRefund } from "@/lib/moneyWatch";
import { failRefundAttempt, succeedRefundAttempt } from "@/lib/refundAttempt";
import { applyRazorpayRefundEvent } from "@/lib/razorpayRefundSyncServer";
import { serverNowMs } from "@/lib/debugClock";

// Money -> Refunds -> "No answer from Razorpay": settle a refund that was sent
// and never answered (QA Payment K3). It asks Razorpay what actually happened
// to that payment and acts on the answer, never on the admin's say-so:
//
//   - Razorpay has a refund of that amount  -> the money moved. The attempt is
//     recorded as succeeded, and the refund is mirrored onto the session or
//     purchase the same way a refund webhook would have.
//   - Razorpay has none                    -> the request never landed. The
//     attempt is closed as failed ("released"), which frees the session to be
//     refunded again from its own screen. Nothing is sent from here.
//   - Razorpay could not be asked          -> 503, and nothing changes: a check
//     that could not be run is not a check that came back negative.
//
// Request:  { attemptId: uuid }
// Response: 200 { success, outcome: "recorded" | "released", refundId? },
//           400, 403, 404, 409 (not stuck, or not old enough), 503.
const GRACE_MINUTES = 10;

export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("money");
  if (!adminUser) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { data: body, error: parseError } = await parseJsonBody<{ attemptId?: unknown }>(request);
  if (parseError) return parseError;
  if (typeof body.attemptId !== "string" || !isUuid(body.attemptId)) {
    return NextResponse.json({ error: "Unknown refund attempt." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: attempt, error: readError } = await admin
    .from("refund_attempts")
    .select("id, status, purpose, appointment_id, package_purchase_id, home_visit_purchase_id, razorpay_payment_id, amount_paise, created_at")
    .eq("id", body.attemptId)
    .maybeSingle();
  if (readError) return serverError("admin/refunds/resolve-stuck", readError);
  if (!attempt) return NextResponse.json({ error: "Unknown refund attempt." }, { status: 404 });
  if (attempt.status !== "processing") {
    return NextResponse.json({ error: "That refund already has an answer." }, { status: 409 });
  }
  // A refund younger than the grace window is a gateway call still running;
  // settling it now could release one that is about to land.
  const ageMinutes = (serverNowMs(request) - Date.parse(attempt.created_at)) / 60_000;
  if (!(ageMinutes >= GRACE_MINUTES)) {
    return NextResponse.json({ error: "That refund was only just sent. Give it a few minutes." }, { status: 409 });
  }

  let gatewayRefunds: { id: string; amountPaise: number; status?: string; createdAt: number | null }[] | null = null;
  try {
    const razorpay = createRazorpayClient();
    const list = (await razorpay.payments.fetchMultipleRefund(attempt.razorpay_payment_id)) as {
      items?: { id: string; amount: number; status?: string; created_at?: number }[];
    };
    gatewayRefunds = (list.items ?? []).map((r) => ({
      id: r.id,
      amountPaise: r.amount,
      status: r.status,
      createdAt: typeof r.created_at === "number" ? r.created_at : null,
    }));
  } catch (err) {
    console.error("Could not ask Razorpay about a stuck refund", attempt.id, err);
  }

  // A refund Razorpay already holds against an *earlier* attempt must not be
  // taken for this one: the ones another attempt has claimed are set aside.
  if (gatewayRefunds && gatewayRefunds.length > 0) {
    const { data: claimed } = await admin
      .from("refund_attempts")
      .select("razorpay_refund_id")
      .in("razorpay_refund_id", gatewayRefunds.map((r) => r.id));
    const taken = new Set((claimed ?? []).map((c) => c.razorpay_refund_id as string));
    gatewayRefunds = gatewayRefunds.filter((r) => !taken.has(r.id));
  }

  const verdict = resolveStuckRefund({ gatewayRefunds, attemptAmountPaise: attempt.amount_paise });
  if (verdict.action === "unknown") {
    return NextResponse.json(
      { error: "We couldn't reach Razorpay to check this refund. Nothing was changed - please try again in a moment." },
      { status: 503 }
    );
  }

  if (verdict.action === "record") {
    await succeedRefundAttempt(admin, attempt.id, verdict.gatewayRefundId);
    const match = gatewayRefunds!.find((r) => r.id === verdict.gatewayRefundId)!;
    try {
      await applyRazorpayRefundEvent(admin, {
        eventType: "refund.processed",
        refundId: match.id,
        paymentId: attempt.razorpay_payment_id,
        amountPaise: match.amountPaise,
        status: "processed",
        createdAt: match.createdAt ? new Date(match.createdAt * 1000).toISOString() : null,
        speed: null,
      });
    } catch (err) {
      // The attempt is settled; the mirror failing is reported, not hidden.
      console.error("Stuck refund recorded but could not be mirrored", attempt.id, err);
    }
    // The mirror treats a refund the app started as already recorded on its
    // subject -- the route that sent it would have written that. This one
    // lost its answer before it could, so the subject is written here, and
    // only where it does not already carry a refund id.
    const nowIso = new Date().toISOString();
    if (attempt.purpose === "appointment" && attempt.appointment_id) {
      const { data: row } = await admin
        .from("appointments")
        .select("refund_id, refund_amount_paise, amount_paid_paise")
        .eq("id", attempt.appointment_id)
        .maybeSingle();
      if (row && !row.refund_id) {
        const paid = row.amount_paid_paise ?? 0;
        const total = (row.refund_amount_paise ?? 0) + attempt.amount_paise;
        await admin
          .from("appointments")
          .update({
            refund_status: "processed",
            refund_amount_paise: paid > 0 ? Math.min(total, paid) : total,
            refund_id: verdict.gatewayRefundId,
            refunded_at: nowIso,
            refund_reason: "Refund confirmed with Razorpay after its answer was lost",
          })
          .eq("id", attempt.appointment_id);
      }
    } else if (attempt.purpose === "package_purchase" && attempt.package_purchase_id) {
      await admin
        .from("patient_package_purchases")
        .update({ refund_id: verdict.gatewayRefundId })
        .eq("id", attempt.package_purchase_id)
        .is("refund_id", null);
    } else if (attempt.purpose === "home_visit_purchase" && attempt.home_visit_purchase_id) {
      await admin
        .from("home_visit_package_purchases")
        .update({ refund_id: verdict.gatewayRefundId })
        .eq("id", attempt.home_visit_purchase_id)
        .is("refund_id", null);
    }
  } else {
    await failRefundAttempt(admin, attempt.id, "Released by an admin: Razorpay has no refund for this request, so it can be sent again.");
  }

  await recordAdminActivity(admin, adminUser.id, {
    action: "refund.resolve_stuck",
    targetId: null,
    targetLabel: `Stuck refund on ${attempt.razorpay_payment_id} ${verdict.action === "record" ? "recorded" : "released"}`,
    amountPaise: attempt.amount_paise,
    details: {
      what: verdict.action === "record" ? "recorded a refund Razorpay had made" : "released a refund Razorpay never received",
      attemptId: attempt.id,
      paymentId: attempt.razorpay_payment_id,
      ...(verdict.action === "record" ? { refundId: verdict.gatewayRefundId } : {}),
    },
  });

  return NextResponse.json(
    verdict.action === "record"
      ? { success: true, outcome: "recorded", refundId: verdict.gatewayRefundId }
      : { success: true, outcome: "released" }
  );
}
