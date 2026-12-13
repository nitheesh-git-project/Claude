import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import {
  HOME_PREVIEW_COOKIE,
  HOME_PREVIEW_MAX_AGE_SECONDS,
} from "@/lib/homeVariant";

/**
 * Turns the new home page preview on or off for this browser only
 * (Settings -> Your website -> Public site -> Home page).
 *
 * It writes nothing to the database and changes nothing any visitor sees:
 * it sets or clears a cookie that asks the proxy to show `/home-preview`
 * in place of `/`, and that page checks the admin session again on every
 * request -- so a copied cookie shows a non-admin the live page, never the
 * preview. Settings scope, the same as the live switch beside it.
 */
export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("settings");
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{ on?: unknown }>(request);
  if (parseError) return parseError;
  if (typeof body.on !== "boolean") {
    return NextResponse.json({ error: "Say whether to turn the preview on or off." }, { status: 400 });
  }

  const response = NextResponse.json({ success: true, on: body.on });
  if (body.on) {
    response.cookies.set(HOME_PREVIEW_COOKIE, "1", {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: request.nextUrl.protocol === "https:",
      maxAge: HOME_PREVIEW_MAX_AGE_SECONDS,
    });
  } else {
    response.cookies.set(HOME_PREVIEW_COOKIE, "", { path: "/", maxAge: 0 });
  }
  return response;
}
