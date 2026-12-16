import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { serverError } from "@/lib/apiError";
import { FAQ_TOPIC_NOT_SAVED, parseFaqTopicInput } from "@/lib/faqTopics";

export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("catalog");
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{
    question?: string;
    answer?: string;
    // The admin form posts an empty string for a blank number box.
    displayOrder?: number | string;
    // A key from faqTopics.ts, or "" / null for "place it by its words".
    topic?: string | null;
  }>(request);
  if (parseError) return parseError;
  const { question, answer, displayOrder } = body;
  if (!question || !answer) {
    return NextResponse.json({ error: "Missing question or answer" }, { status: 400 });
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
  const { data, error } = await admin
    .from("faqs")
    .insert({ question, answer, display_order: Math.round(order) })
    .select("id")
    .single();

  if (error) {
    return serverError("admin/create-faq", error);
  }

  // Its own write (data-schema: a new column is migration-dependent), so a
  // database without the column loses the topic and keeps the question.
  let warning: string | undefined;
  if (topic.topic) {
    const { error: topicError } = await admin.from("faqs").update({ topic: topic.topic }).eq("id", data.id);
    if (topicError) warning = FAQ_TOPIC_NOT_SAVED;
  }

  // Catalog rows decide what is sold and at what price, so every
  // create/update/delete belongs in the same log every other admin
  // action is read from.
  await recordAdminActivity(admin, adminUser.id, {
    action: "catalog.create",
    targetId: null,
    targetLabel: "FAQ",
    ...(topic.topic && !warning ? { details: { topic: topic.topic } } : {}),
  });

  // /faq is ISR-cached (revalidate = 300), so without this the accordion
  // keeps serving the old questions for up to five minutes after a save.
  revalidatePath("/faq");

  return NextResponse.json({ success: true, id: data.id, ...(warning ? { warning } : {}) });
}
