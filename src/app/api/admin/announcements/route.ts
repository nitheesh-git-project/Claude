import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { recordAdminActivity } from "@/lib/adminActivityLog";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { serverError } from "@/lib/apiError";
import { scopeCanManage } from "@/lib/adminScope";
import { readNotificationAdminExtras, readNotificationPeople, type NotificationPerson } from "@/lib/announcementsServer";
import {
  ANNOUNCEMENT_AUDIENCES,
  ANNOUNCEMENT_SELECT,
  isAnnouncementAudience,
  parseAnnouncementInput,
  readRecipientIds,
  type AnnouncementInput,
  type AnnouncementRow,
} from "@/lib/announcements";

// Settings -> Announcements: the list, and the one save.
//
// Announcements are a Settings screen, so both verbs are
// requireAdminScope("settings") -- Master Admin, like every other screen in
// that section. The dashboards never call this: they are handed their own
// live announcements by AnnouncementsGate, on the server.
//
// Every announcement is also a notification under the bell. A notice sent
// to **named people** (`recipientMode: "people"`, `recipientIds`) needs the
// `people` scope as well, since it chooses individual patients; the people
// are read from their profiles here -- their roles become `audiences` -- and
// never taken from the browser. Each must be an active patient, therapist or
// hospital.
//
// GET  -> 200 { announcements: AnnouncementRow[], now: string,
//               recipients: { [id]: Person[] }, reach: { [id]: Reach } }
//         `now` is the server's clock, so the screen's "live / scheduled /
//         ended" is worked out against the same time the dashboards use.
//         `reach` is null when it could not be counted -- the screen says
//         so rather than printing zeroes.
// POST -> body: AnnouncementInput & { id?: string, recipientIds?: string[] }
//         200 { success: true, id }, 400 validation, 403, 404 unknown id.
export async function GET() {
  const adminUser = await requireAdminScope("settings");
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("announcements")
    .select(ANNOUNCEMENT_SELECT)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) return serverError("admin/announcements:list", error);
  const rows = (data ?? []) as AnnouncementRow[];
  const { recipients, reach } = await readNotificationAdminExtras(
    admin,
    rows.map((r) => r.id)
  );

  return NextResponse.json({
    announcements: rows,
    now: new Date().toISOString(),
    recipients,
    reach,
  });
}

export async function POST(request: NextRequest) {
  const adminUser = await requireAdminScope("settings");
  if (!adminUser) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: body, error: parseError } = await parseJsonBody<AnnouncementInput & { id?: unknown }>(request);
  if (parseError) return parseError;

  const admin = createAdminClient();
  const id = typeof body.id === "string" && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : null;
  if (body.id !== undefined && body.id !== null && !id) {
    return NextResponse.json({ error: "Unknown announcement." }, { status: 400 });
  }

  let alreadyPublishedAt: string | null = null;
  if (id) {
    const { data: existing, error: readError } = await admin
      .from("announcements")
      .select("id, published_at")
      .eq("id", id)
      .maybeSingle();
    if (readError) return serverError("admin/announcements:read", readError);
    if (!existing) {
      return NextResponse.json({ error: "That announcement no longer exists." }, { status: 404 });
    }
    alreadyPublishedAt = existing.published_at;
  }

  // Named people: who they are decides which dashboards read it.
  let recipientIds: string[] = [];
  if (body.recipientMode === "people") {
    if (!scopeCanManage(adminUser.scope, "people")) {
      return NextResponse.json(
        { error: "Sending to named people needs access to People. Send it to a whole group instead." },
        { status: 403 }
      );
    }
    const read = readRecipientIds((body as { recipientIds?: unknown }).recipientIds);
    if (!read.ok) return NextResponse.json({ error: read.error }, { status: 400 });
    const people = await readNotificationPeople(admin, read.ids);
    const usable = read.ids.map((uid) => people.get(uid));
    if (usable.some((p) => !p || !p.active || !isAnnouncementAudience(p.role))) {
      return NextResponse.json(
        { error: "One of those people can't receive notifications (removed, suspended, or not a patient, therapist or hospital)." },
        { status: 400 }
      );
    }
    recipientIds = read.ids;
    const roles = new Set(usable.map((p) => (p as NotificationPerson).role));
    body.audiences = ANNOUNCEMENT_AUDIENCES.filter((a) => roles.has(a));
  }

  const parsed = parseAnnouncementInput(body, Date.now(), alreadyPublishedAt);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const row = { ...parsed.value, updated_at: new Date().toISOString() };

  let savedId = id;
  if (id) {
    const { error } = await admin.from("announcements").update(row).eq("id", id);
    if (error) return serverError("admin/announcements:update", error);
  } else {
    // New ones go to the front: the newest notice is the one people should
    // meet first, and the admin can drag it elsewhere.
    const { data: first } = await admin
      .from("announcements")
      .select("sort_order")
      .order("sort_order", { ascending: true })
      .limit(1)
      .maybeSingle();
    const { data, error } = await admin
      .from("announcements")
      .insert({ ...row, created_by: adminUser.id, sort_order: (first?.sort_order ?? 0) - 1 })
      .select("id")
      .single();
    if (error) return serverError("admin/announcements:create", error);
    savedId = data.id;
  }

  // The recipient list follows the row: exactly these people for a people
  // notice, nobody for a role-wide one. Written after the row, so a failure
  // here leaves a people notice naming too few -- shown to fewer people,
  // never to the wrong ones -- and the admin is told to save again.
  const { error: clearError } =
    recipientIds.length > 0
      ? await admin
          .from("announcement_recipients")
          .delete()
          .eq("announcement_id", savedId as string)
          .not("user_id", "in", `(${recipientIds.join(",")})`)
      : await admin.from("announcement_recipients").delete().eq("announcement_id", savedId as string);
  const { error: recipientError } =
    recipientIds.length > 0
      ? await admin
          .from("announcement_recipients")
          .upsert(
            recipientIds.map((user_id) => ({ announcement_id: savedId as string, user_id })),
            { onConflict: "announcement_id,user_id", ignoreDuplicates: true }
          )
      : { error: null };
  if ((clearError && clearError.code !== "42P01") || recipientError) {
    return serverError("admin/announcements:recipients", (clearError ?? recipientError)!);
  }

  await recordAdminActivity(admin, adminUser.id, {
    action: "setting.update",
    targetId: savedId,
    targetLabel: `Announcement: ${parsed.value.title}`,
    details: {
      what: id ? "edited" : "created",
      published: parsed.value.published_at !== null,
      audiences: parsed.value.audiences,
      recipient_mode: parsed.value.recipient_mode,
      recipients: recipientIds.length,
      delivery: parsed.value.auto_open ? "popup" : "inbox",
      banner: parsed.value.show_banner,
      starts_at: parsed.value.starts_at,
      ends_at: parsed.value.ends_at,
    },
  });

  return NextResponse.json({ success: true, id: savedId });
}
