import { NextResponse } from "next/server";
import { serverError } from "@/lib/apiError";
import { readHospitalBalance } from "@/lib/hospitalEarningsServer";
import { createAdminClient } from "@/lib/supabase/admin";
import { describeProfileStanding, getProfileStanding } from "@/lib/supabase/requireActiveProfile";
import { createClient } from "@/lib/supabase/server";
import { recordUserActivity } from "@/lib/userActivityLog";

/**
 * A hospital asks to be paid what it is owed. There is no body: the amount is
 * worked out here, from the same reading its Earnings screen shows and the Pay
 * button records.
 */
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }
  const standing = await getProfileStanding(user.id, "hospital");
  if (!standing.ok) {
    const { status, error } = describeProfileStanding(standing.reason);
    return NextResponse.json({ error }, { status });
  }

  const couldNotRead = () =>
    NextResponse.json(
      { error: "We couldn't work out what you're owed just now. Please try again." },
      { status: 503 }
    );

  const admin = createAdminClient();
  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("revenue_share_percent")
    .eq("id", user.id)
    .single();
  if (profileError || !profile) return couldNotRead();

  const read = await readHospitalBalance(admin, user.id, profile.revenue_share_percent ?? 0);
  if (!read) return couldNotRead();
  const owedPaise = read.balance.toPayPaise;
  if (owedPaise <= 0) {
    return NextResponse.json({ error: "There's nothing to pay you just now." }, { status: 400 });
  }

  const { data: inserted, error } = await admin
    .from("hospital_payout_requests")
    .insert({ hospital_id: user.id, requested_amount_paise: owedPaise })
    .select("id")
    .single();
  if (error) {
    // hospital_payout_requests_one_open_idx: two taps, or two tabs.
    if (error.code === "23505") {
      return NextResponse.json({ error: "You have already asked. The clinic will pay you soon." }, { status: 409 });
    }
    return serverError("hospital/request-payout", error);
  }

  await recordUserActivity(admin, {
    action: "payout.requested",
    actor: { id: user.id, role: "hospital" },
    amountPaise: owedPaise,
    dedupeKey: `hospital_payout_requested:${inserted.id}`,
  });

  return NextResponse.json({ success: true, requestId: inserted.id, requestedAmountPaise: owedPaise });
}
