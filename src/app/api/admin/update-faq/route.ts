import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { auditChanges } from "@/lib/auditChanges";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { serverError } from "@/lib/apiError";
import { FAQ_TOPIC_NOT_SAVED, parseFaqTopicInput } from "@/lib/faqTopics";

export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("catalog");
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{
    id?: string;
    question?: string;
    answer?: string;
    // The admin form posts an empty string for a blank number box.
    displayOrder?: number | string;
    active?: boolean;
    // A key from faqTopics.ts, "" / null for "place it by its words", or
    // absent to leave the topic as it is.
    topic?: string | null;
  }>(request);
  if (parseError) return parseError;
  const { id, question, answer, displayOrder, active } = body;
  if (!id || !question || !answer) {
    return NextResponse.json({ error: "Missing id, question, or answer" }, { status: 400 });
  }
  const topic = parseFaqTopicInput(body.topic);
  if (!topic.ok) {
    return NextResponse.json({ error: "Pick a topic from the list" }, { status: 400 });
  }

  const order = displayOrder === undefined || displayOrder === "" ? 0 : Number(displayOrder);
  if (Number.isNaN(order)) {
    return NextResponse.json({ error: "Order must be a number" }, { status: 400 });
  }

  const admin = createAdminClient();
  // Absence means "leave it alone", never "switch it on" -- see the same
  // correction on update-treatment-category. A default of `true` here meant
  // an admin fixing a typo silently republished an entry they had retired.
  const patch: Record<string, unknown> = {
    question,
    answer,
    display_order: Math.round(order),
  };
  if (active !== undefined) {
    patch.active = Boolean(active);
  }

  // The entry as it was, for the log's before/after (best effort).
  const { data: before } = await admin
    .from("faqs")
    .select(Object.keys(patch).join(", "))
    .eq("id", id)
    .maybeSingle();

  const { data: updated, error } = await admin
    .from("faqs")
    .update(patch)
    .eq("id", id)
    .select("id")
    .maybeSingle();

  if (error) {
    return serverError("admin/update-faq", error);
  }
  // A deleted or wrong id updated nothing: say so, and log nothing.
  if (!updated) {
    return NextResponse.json({ error: "That FAQ no longer exists. Refresh to see the current list." }, { status: 404 });
  }

  // The topic is its own read and write (data-schema: a new column is
  // migration-dependent), so a database without it keeps every other edit.
  let warning: string | undefined;
  let topicChange: { before: string | null; after: string | null } | null = null;
  if (topic.topic !== undefined) {
    const { data: beforeTopic } = await admin.from("faqs").select("topic").eq("id", id).maybeSingle();
    const { error: topicError } = await admin.from("faqs").update({ topic: topic.topic }).eq("id", id);
    if (topicError) {
      warning = FAQ_TOPIC_NOT_SAVED;
    } else {
      topicChange = { before: (beforeTopic as { topic: string | null } | null)?.topic ?? null, after: topic.topic };
    }
  }

  // Catalog rows decide what is sold and at what price, so every
  // create/update/delete belongs in the same log every other admin
  // action is read from.
  await recordAdminActivity(admin, adminUser.id, {
    action: "catalog.update",
    targetId: id,
    targetLabel: "FAQ",
    details: auditChanges(
      before || topicChange
        ? { ...((before as Record<string, unknown> | null) ?? {}), ...(topicChange ? { topic: topicChange.before } : {}) }
        : null,
      { ...patch, ...(topicChange ? { topic: topicChange.after } : {}) }
    ),
  });

  // /faq is ISR-cached (revalidate = 300), so without this the accordion
  // keeps serving the old questions for up to five minutes after a save.
  revalidatePath("/faq");

  return NextResponse.json({ success: true, ...(warning ? { warning } : {}) });
}
