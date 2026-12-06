import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { readConsentOnFile } from "@/lib/policyAcceptanceServer";
import { isUuid } from "@/lib/uuid";

// Whether the signed-in patient's telehealth consent is already on file for
// this service at today's terms (src/lib/policyAcceptance.ts consentOnFile),
// so the booking wizard can skip the box (owner-approved, Dec 2026).
//
// GET ?categoryId=<uuid>
// 200 { onFile: boolean }
// 400 a malformed id · 401 not signed in · 503 could not check (the wizard
// then asks for the box, as it always did)
export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const categoryId = request.nextUrl.searchParams.get("categoryId") ?? "";
  if (!isUuid(categoryId)) return NextResponse.json({ error: "Pass categoryId as an id." }, { status: 400 });
  const onFile = await readConsentOnFile(createAdminClient(), user.id, categoryId);
  if (onFile === null) return NextResponse.json({ error: "We couldn't check your consent just now." }, { status: 503 });
  return NextResponse.json({ onFile });
}
