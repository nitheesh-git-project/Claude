import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { auditChanges } from "@/lib/auditChanges";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { firstNonTextField, optionalBoolean, UNREADABLE_REQUEST_ERROR } from "@/lib/requestFields";
import { isUuid } from "@/lib/uuid";
import { normalizePincode, isValidPincodeShape, parseTravelFeeInr } from "@/lib/homeVisitAreas";
import { serverError } from "@/lib/apiError";

export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("catalog");
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{
    id?: string;
    city?: string;
    areaName?: string | null;
    pincode?: string;
    travelFeeInr?: number | string;
    notes?: string | null;
    active?: boolean;
  }>(request);
  if (parseError) return parseError;
  // Text where text is read, and ids shaped like ids: a number reached
  // `.trim()`, and a malformed id made the read fail, each answering 500/503.
  if (firstNonTextField(body, ["id", "areaName", "city", "notes", "pincode"])) {
    return NextResponse.json({ error: UNREADABLE_REQUEST_ERROR }, { status: 400 });
  }
  if (typeof body.id === "string" && body.id.trim() && !isUuid(body.id.trim())) {
    return NextResponse.json({ error: "That id isn't a valid id." }, { status: 400 });
  }

  const { id } = body;
  if (!id) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }

  const columns: Record<string, string | number | boolean | null> = {};

  if (body.city !== undefined) {
    const city = typeof body.city === "string" ? body.city.trim() : "";
    if (!city) return NextResponse.json({ error: "City is required." }, { status: 400 });
    columns.city = city;
  }

  if (body.areaName !== undefined) {
    columns.area_name = typeof body.areaName === "string" ? body.areaName.trim() || null : null;
  }

  if (body.pincode !== undefined) {
    const pincode = normalizePincode(body.pincode);
    if (!isValidPincodeShape(pincode)) {
      return NextResponse.json({ error: "Enter a valid 6-digit pincode." }, { status: 400 });
    }
    columns.pincode = pincode;
  }

  if (body.travelFeeInr !== undefined) {
    const fee = parseTravelFeeInr(body.travelFeeInr);
    if (typeof fee !== "number") return NextResponse.json(fee, { status: 400 });
    columns.travel_fee_paise = fee;
  }

  if (body.notes !== undefined) {
    columns.notes = typeof body.notes === "string" ? body.notes.trim() || null : null;
  }

  if (body.active !== undefined) {
    // A real yes or no: `Boolean("false")` is true, so the text "false"
    // switched an area on.
    const active = optionalBoolean(body.active);
    if (active === null) {
      return NextResponse.json({ error: "Say whether the area is active with true or false." }, { status: 400 });
    }
    if (active !== undefined) columns.active = active;
  }

  if (Object.keys(columns).length === 0) {
    return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
  }

  const admin = createAdminClient();
  // The area as it was, for the log's before/after (best effort).
  const { data: before } = await admin
    .from("home_visit_areas")
    .select(["pincode", ...Object.keys(columns).filter((k) => k !== "pincode")].join(", "))
    .eq("id", id)
    .maybeSingle();
  const { data: updated, error } = await admin
    .from("home_visit_areas")
    .update(columns)
    .eq("id", id)
    .select("id");

  if (error) {
    // pincode carries a unique constraint -- another area already covers it.
    if (error.code === "23505") {
      return NextResponse.json(
        { error: "Another service area already covers that pincode." },
        { status: 400 }
      );
    }
    return serverError("admin/update-home-visit-area", error);
  }
  // An id that matches no area updated nothing, and used to say "success".
  if (!updated || updated.length === 0) {
    return NextResponse.json({ error: "That service area no longer exists." }, { status: 404 });
  }

  revalidatePath("/home-visit");
  // /faq carries a live answer built from these rows (faqLiveFacts.ts).
  revalidatePath("/faq");

  // Catalog rows decide what is sold and at what price, so every
  // create/update/delete belongs in the same log every other admin
  // action is read from.
  await recordAdminActivity(admin, adminUser.id, {
    action: "catalog.update",
    targetId: id,
    targetLabel: `Service area ${(columns.pincode as string | undefined) ?? (before as { pincode?: string } | null)?.pincode ?? ""}`.trim(),
    ...(typeof columns.travel_fee_paise === "number" ? { amountPaise: columns.travel_fee_paise } : {}),
    details: auditChanges((before as Record<string, unknown> | null) ?? null, columns),
  });

  return NextResponse.json({ success: true });
}
