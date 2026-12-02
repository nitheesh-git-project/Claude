import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { firstNonTextField, UNREADABLE_REQUEST_ERROR } from "@/lib/requestFields";
import { isPainMapRegion, getDefaultQuestionsForRegion } from "@/lib/painMap";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { serverError } from "@/lib/apiError";

// Admin overrides one Pain Map question's wording for a region. Only
// question_text is editable - input type and display order stay
// code-defined (src/lib/painMap.ts) so an edit can't corrupt how the form
// renders. Past pain_assessments rows already snapshot the wording shown
// at the time, so this never rewrites what a historical answer was
// actually responding to.
export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("settings");
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{
    region?: string;
    questionKey?: string;
    questionText?: string;
  }>(request);
  if (parseError) return parseError;
  // Text where text is read, and ids shaped like ids: a number reached
  // `.trim()`, and a malformed id made the read fail, each answering 500/503.
  if (firstNonTextField(body, ["questionKey", "questionText", "region"])) {
    return NextResponse.json({ error: UNREADABLE_REQUEST_ERROR }, { status: 400 });
  }
  const { region, questionKey, questionText } = body;
  if (!region || !isPainMapRegion(region) || !questionKey || !questionText?.trim()) {
    return NextResponse.json({ error: "Missing or invalid region/questionKey/questionText" }, { status: 400 });
  }

  const validKeys = new Set(getDefaultQuestionsForRegion(region).map((q) => q.key));
  if (!validKeys.has(questionKey)) {
    return NextResponse.json({ error: "Unknown questionKey for this region" }, { status: 400 });
  }

  const defaults = getDefaultQuestionsForRegion(region);
  const inputType = defaults.find((q) => q.key === questionKey)!.inputType;

  const admin = createAdminClient();
  const { error } = await admin.from("pain_map_question_templates").upsert(
    {
      region,
      question_key: questionKey,
      question_text: questionText.trim(),
      input_type: inputType,
      updated_by: adminUser.id,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "region,question_key" }
  );
  if (error) {
    return serverError("admin/pain-map-questions/update", error);
  }

  // Who changed this, and to what. Best-effort and after the write,
  // per the audit-log rule in AGENTS.md.
  await recordAdminActivity(admin, adminUser.id, {
    action: "clinical_questions.update_pain_map",
    details: { region, questionKey },
  });

  return NextResponse.json({ success: true });
}
