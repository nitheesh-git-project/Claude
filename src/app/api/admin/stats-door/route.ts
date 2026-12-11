import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { serverError } from "@/lib/apiError";
import { parseStatsDoorSettings } from "@/lib/statsDoor";
import { newStatsDoorCookieKey, newStatsDoorIdentityHash } from "@/lib/statsDoorSecret";
import { loadStatsDoorControls } from "@/lib/statsDoorServer";

// Settings -> Sign-in & security -> Stats page door. "settings" scope.
//
// Request:  { heading, helper, buttonLabel, wrongText, okText, maxTries,
//             pauseMinutes, requireAdmin, newIdentity? }
// Response: 200 { success: true, identityChanged }, 400, 403, 503 (nothing changed).
//
// A new identity is hashed here and never stored or logged as typed. Setting
// one also replaces the pass-signing key, so every browser the old identity
// let in meets the door again. The `stats_door.set` audit row names the
// fields that changed -- the identity only as "changed", never its value.
export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("settings");
  if (!adminUser) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { data: body, error: parseError } = await parseJsonBody<Record<string, unknown>>(request);
  if (parseError) return parseError;
  const parsed = parseStatsDoorSettings(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const input = parsed.value;

  const admin = createAdminClient();
  const read = await loadStatsDoorControls(admin);
  if (read.status !== "ok") {
    return NextResponse.json({ error: "We couldn't read the current door settings. Nothing was changed - please try again." }, { status: 503 });
  }
  const before = read.controls;

  const update: Record<string, unknown> = {
    heading: input.copy.heading,
    helper: input.copy.helper,
    button_label: input.copy.buttonLabel,
    wrong_text: input.copy.wrongText,
    ok_text: input.copy.okText,
    max_tries: input.maxTries,
    pause_minutes: input.pauseMinutes,
    require_admin: input.requireAdmin,
    updated_by: adminUser.id,
    updated_at: new Date().toISOString(),
  };
  if (input.newIdentity) {
    const { hash, salt } = newStatsDoorIdentityHash(input.newIdentity);
    update.identity_hash = hash;
    update.identity_salt = salt;
    update.cookie_key = newStatsDoorCookieKey();
  }

  const { error } = await admin.from("stats_door_controls").update(update).eq("id", 1);
  if (error) return serverError("admin/stats-door", error);

  const changed: string[] = [];
  if (before.copy.heading !== input.copy.heading) changed.push("heading");
  if (before.copy.helper !== input.copy.helper) changed.push("helper");
  if (before.copy.buttonLabel !== input.copy.buttonLabel) changed.push("button");
  if (before.copy.wrongText !== input.copy.wrongText) changed.push("wrong message");
  if (before.copy.okText !== input.copy.okText) changed.push("welcome message");
  if (before.maxTries !== input.maxTries) changed.push("wrong tries");
  if (before.pauseMinutes !== input.pauseMinutes) changed.push("pause");
  if (before.requireAdmin !== input.requireAdmin) changed.push("admin sign-in");
  if (input.newIdentity) changed.push("identity");

  if (changed.length > 0) {
    await recordAdminActivity(admin, adminUser.id, {
      action: "stats_door.set",
      targetLabel: "Stats page door",
      details: {
        changed,
        maxTries: input.maxTries,
        pauseMinutes: input.pauseMinutes,
        requireAdmin: input.requireAdmin,
      },
    });
  }
  return NextResponse.json({ success: true, identityChanged: !!input.newIdentity });
}
