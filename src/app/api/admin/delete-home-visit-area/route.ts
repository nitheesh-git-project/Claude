import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { firstNonTextField, UNREADABLE_REQUEST_ERROR } from "@/lib/requestFields";
import { isUuid } from "@/lib/uuid";
import { serverError } from "@/lib/apiError";

export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("catalog");
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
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

  const admin = createAdminClient();
  const { error } = await admin.from("home_visit_areas").delete().eq("id", id);

  if (error) {
    // Past visits and saved addresses both reference this area. Deleting it
    // would strip the fee context off completed visits, so the UI only
    // offers Delete for an untouched area and falls back to Deactivate --
    // this is the server-side backstop for that.
    if (error.code === "23503") {
      return NextResponse.json(
        {
          error:
            "This area has visits or saved addresses against it and can't be deleted. Turn it off (Active) instead to stop taking new bookings there.",
        },
        { status: 400 }
      );
    }
    return serverError("admin/delete-home-visit-area", error);
  }

  revalidatePath("/home-visit");
  // /faq carries a live answer built from these rows (faqLiveFacts.ts).
  revalidatePath("/faq");

  // Catalog rows decide what is sold and at what price, so every
  // create/update/delete belongs in the same log every other admin
  // action is read from.
  await recordAdminActivity(admin, adminUser.id, {
    action: "catalog.delete",
    targetId: id,
    targetLabel: "Service area",
  });

  return NextResponse.json({ success: true });
}
