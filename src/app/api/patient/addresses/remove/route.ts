import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { firstNonTextField, UNREADABLE_REQUEST_ERROR } from "@/lib/requestFields";
import { isUuid } from "@/lib/uuid";
import { isProfileActive, profileCheckUnavailable } from "@/lib/supabase/requireActiveProfile";
import { serverError } from "@/lib/apiError";

// Soft delete only. A past visit's visit_address_id points at this row, and
// hard-deleting it would break that link -- the appointment keeps its own
// address snapshot either way, but the reference is what lets "book again
// at the same place" work. Setting active = false takes it out of every
// picker while leaving history intact, which is what a patient means by
// "remove this address".
export async function POST(request: NextRequest) {
  // Who is asking, before anything the caller sent is looked at. An
  // anonymous request is refused here rather than after body validation,
  // so an unauthenticated caller never drives this route's parsing and is
  // never told what shape the request should have been.
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{ id?: string }>(request);
  if (parseError) return parseError;
  // Text where text is read, and ids shaped like ids: a number reached
  // `.trim()`, and a malformed id made the read fail, each answering 500/503.
  if (firstNonTextField(body, ["id"])) {
    return NextResponse.json({ error: UNREADABLE_REQUEST_ERROR }, { status: 400 });
  }
  if (typeof body.id === "string" && body.id.trim() && !isUuid(body.id.trim())) {
    return NextResponse.json({ error: "That id isn't a valid id." }, { status: 400 });
  }

  const { id } = body;
  if (!id) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }

  const activeStanding = await isProfileActive(user.id);
  if (activeStanding === null) return profileCheckUnavailable();
  if (!activeStanding) {
    return NextResponse.json({ error: "Your account has been suspended." }, { status: 403 });
  }

  const admin = createAdminClient();

  // is_default is cleared alongside: the partial unique index only counts
  // active rows, but leaving a retired address flagged as the default would
  // mean the next booking preselects nothing at all.
  const { data: removed, error } = await admin
    .from("patient_addresses")
    .update({ active: false, is_default: false, updated_at: new Date().toISOString() })
    .eq("id", id)
    .eq("patient_id", user.id)
    .select("id")
    .maybeSingle();

  if (error) {
    return serverError("patient/addresses/remove", error);
  }
  // An id that is not one of the caller's addresses matched nothing, and used
  // to answer success having changed nothing -- the same dishonest 200 the
  // save route's update branch was fixed for. Removing one's own address
  // twice still matches its row, so a double tap stays a success.
  if (!removed) {
    return NextResponse.json(
      { error: "That address no longer exists. Refresh to see your saved addresses." },
      { status: 404 }
    );
  }

  return NextResponse.json({ success: true });
}
