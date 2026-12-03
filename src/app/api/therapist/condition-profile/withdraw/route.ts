import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { recordUserActivity } from "@/lib/userActivityLog";
import { isProfileActiveAndApproved, profileCheckUnavailable } from "@/lib/supabase/requireActiveProfile";
import { serverError } from "@/lib/apiError";
import { WITHDRAW_MESSAGES, withdrawPendingChange } from "@/lib/conditionWithdraw";

// A therapist takes back a change THEY sent that is still waiting for the
// clinic. Assignment is deliberately not required: a therapist who has since
// lost the patient must still be able to clear their own change, because it
// is what is blocking the patient. Only the sender may withdraw it.
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const { data: body, error: parseError } = await parseJsonBody<{ patientId?: string }>(request);
  if (parseError) return parseError;
  if (!body.patientId || typeof body.patientId !== "string") {
    return NextResponse.json({ error: "Missing patientId" }, { status: 400 });
  }

  const standing = await isProfileActiveAndApproved(user.id);
  if (standing === null) return profileCheckUnavailable();
  if (!standing) {
    return NextResponse.json(
      { error: "Your account is not active - it is either awaiting admin approval or has been suspended." },
      { status: 403 }
    );
  }

  const admin = createAdminClient();
  const { data: actor, error: actorError } = await admin.from("profiles").select("role").eq("id", user.id).single();
  if (actorError) return serverError("therapist/condition-profile/withdraw (role)", actorError);
  if (actor?.role !== "therapist") return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const outcome = await withdrawPendingChange(admin, body.patientId, user.id);
  if (!outcome.ok) {
    if (outcome.reason === "unreadable" || outcome.reason === "profile_not_restored") {
      return serverError("therapist/condition-profile/withdraw", outcome.error);
    }
    const m = WITHDRAW_MESSAGES[outcome.reason];
    return NextResponse.json({ error: m.error }, { status: m.status });
  }

  await recordUserActivity(admin, {
    action: "health_profile.withdrawn",
    actor: { id: user.id, role: "therapist" },
    patientId: body.patientId,
  });
  return NextResponse.json({ success: true });
}
