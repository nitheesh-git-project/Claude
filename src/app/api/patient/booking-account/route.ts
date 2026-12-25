import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { firstNonTextField, UNREADABLE_REQUEST_ERROR } from "@/lib/requestFields";
import { SITE_SETTINGS_SELECT, parseAdminSettings } from "@/lib/adminSettings";
import { isValidStoredPhone } from "@/lib/phoneNumber";
import { validateBookingAccountDetails } from "@/lib/bookingAccountDetails";

// The details of an account the booking wizard made, while it is still only
// a booking in progress.
//
// The wizard creates the patient's account the moment they leave Step 2
// (BookingWizard.beginSignup), so that the Pay tap does not wait on it. The
// cost was that a typo became permanent: once the account existed, Step 2
// read "Booking as <name> (<email>)" with nothing to change, after Back and
// after a refresh alike, and the only way out was a second email address.
//
// Two answers, both only for an account that is still nothing but a booking
// in progress -- made by the wizard, not yet approved, and with nothing the
// clinic would keep it for (`abandoned_checkout_kept_reason`, the same rule
// the nightly purge and People -> Signed up, didn't pay use):
//
//   update   -- correct the name, email or phone. Every field stays editable
//               until the patient pays (owner's decision, Dec 2026).
//   discard  -- "Start over": the account and its unpaid draft go, so the
//               email is free to use again. Exactly what the purge would do
//               to it after `abandoned_booking_account_days`, done now
//               because its owner asked.
//
// Anything else -- a paid patient, an account made at /patient/register, a
// therapist -- is refused: their details change from their Profile.

type Body = {
  action?: string;
  fullName?: string;
  email?: string;
  phone?: string | null;
};

const NOT_EDITABLE =
  "Your booking is already paid, so your details now change from your Profile.";

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const { data: body, error: parseError } = await parseJsonBody<Body>(request);
  if (parseError) return parseError;
  if (firstNonTextField(body, ["action", "fullName", "email", "phone"])) {
    return NextResponse.json({ error: UNREADABLE_REQUEST_ERROR }, { status: 400 });
  }
  const action = body.action;
  if (action !== "update" && action !== "discard") {
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  }

  const admin = createAdminClient();

  // Is this still an account the wizard made for a booking nobody has paid
  // for? Re-derived from the database on every call; nothing the browser
  // says about itself is read.
  const [{ data: authUser, error: authError }, { data: profile, error: profileError }, { data: settingsRow, error: settingsError }] =
    await Promise.all([
      admin.auth.admin.getUserById(user.id),
      admin.from("profiles").select("role, approved, email").eq("id", user.id).maybeSingle(),
      admin.from("site_settings").select(SITE_SETTINGS_SELECT).maybeSingle(),
    ]);
  if (authError || profileError || settingsError || !authUser?.user) {
    return NextResponse.json({ error: "We couldn't check your account just now. Please try again." }, { status: 503 });
  }
  const madeByWizard = authUser.user.user_metadata?.signup_source === "booking";
  if (!madeByWizard || !profile || profile.role !== "patient" || profile.approved !== false) {
    return NextResponse.json({ error: NOT_EDITABLE }, { status: 403 });
  }
  const tryLimit = parseAdminSettings(settingsRow).paymentTriesBeforeAccess;
  const { data: keptReason, error: keptError } = await admin.rpc("abandoned_checkout_kept_reason", {
    p_id: user.id,
    p_try_limit: tryLimit,
  });
  if (keptError) {
    return NextResponse.json({ error: "We couldn't check your account just now. Please try again." }, { status: 503 });
  }
  if (keptReason) return NextResponse.json({ error: NOT_EDITABLE }, { status: 403 });

  if (action === "discard") {
    // Exactly what the purge does (purge_abandoned_booking_accounts): the
    // failed-attempt records reference the account with no ON DELETE, so
    // they go first; deleting the account then takes its unpaid draft with
    // it. Nothing about it was paid or assigned -- the kept-reason says so.
    const { error: failuresError } = await admin.from("payment_failure_log").delete().eq("patient_id", user.id);
    const { error: deleteError } = failuresError
      ? { error: failuresError }
      : await admin.auth.admin.deleteUser(user.id);
    if (deleteError) {
      console.error("booking-account discard failed", user.id, deleteError);
      return NextResponse.json(
        {
          error:
            "We couldn't clear that booking just now. You can still start over with a different email, and the unfinished one is removed automatically.",
        },
        { status: 500 }
      );
    }
    return NextResponse.json({ success: true });
  }

  const checked = validateBookingAccountDetails(
    { fullName: body.fullName ?? "", email: body.email ?? "", phone: body.phone ?? "" },
    isValidStoredPhone
  );
  if (!checked.ok) return NextResponse.json({ error: checked.error, field: checked.field }, { status: 400 });
  const { fullName, email, phone } = checked.value;

  const emailChanged = email !== (authUser.user.email ?? "").toLowerCase();
  const { error: updateAuthError } = await admin.auth.admin.updateUserById(user.id, {
    ...(emailChanged ? { email, email_confirm: true } : {}),
    user_metadata: { ...authUser.user.user_metadata, full_name: fullName, phone },
  });
  if (updateAuthError) {
    if (/already|registered|exists/i.test(updateAuthError.message)) {
      return NextResponse.json(
        { error: "That email already has an account. Use a different email, or sign in with it.", field: "email" },
        { status: 409 }
      );
    }
    console.error("booking-account update failed", user.id, updateAuthError);
    return NextResponse.json({ error: "We couldn't save your details. Please try again." }, { status: 500 });
  }
  const { error: updateProfileError } = await admin
    .from("profiles")
    .update({ full_name: fullName, email, phone: phone || null })
    .eq("id", user.id);
  if (updateProfileError) {
    console.error("booking-account profile update failed", user.id, updateProfileError);
    return NextResponse.json({ error: "We couldn't save your details. Please try again." }, { status: 500 });
  }
  return NextResponse.json({ success: true, fullName, email, phone });
}
