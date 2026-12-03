import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordUserActivity } from "@/lib/userActivityLog";
import { isProfileActiveAndApproved, profileCheckUnavailable } from "@/lib/supabase/requireActiveProfile";
import { serverError } from "@/lib/apiError";
import { WITHDRAW_MESSAGES, withdrawPendingChange } from "@/lib/conditionWithdraw";

// The patient takes back a change of their own that is still waiting for the
// clinic. The patient is always the caller's own id -- there is no body, so
// there is no id to forge.
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const standing = await isProfileActiveAndApproved(user.id);
  if (standing === null) return profileCheckUnavailable();
  if (!standing) {
    return NextResponse.json(
      { error: "Your account is not active - it is either awaiting admin approval or has been suspended." },
      { status: 403 }
    );
  }

  const admin = createAdminClient();
  const outcome = await withdrawPendingChange(admin, user.id, user.id);
  if (!outcome.ok) {
    if (outcome.reason === "unreadable" || outcome.reason === "profile_not_restored") {
      return serverError("patient/condition-profile/withdraw", outcome.error);
    }
    const m = WITHDRAW_MESSAGES[outcome.reason];
    return NextResponse.json({ error: m.error }, { status: m.status });
  }

  await recordUserActivity(admin, {
    action: "health_profile.withdrawn",
    actor: { id: user.id, role: "patient" },
    patientId: user.id,
  });
  return NextResponse.json({ success: true });
}
