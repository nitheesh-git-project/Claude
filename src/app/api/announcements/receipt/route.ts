import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { enforceRateLimit } from "@/lib/rateLimitServer";
import { serverError } from "@/lib/apiError";
import { readDashboardViewer } from "@/lib/dashboardViewer";
import {
  ANNOUNCEMENT_INBOX_MAX,
  isAnnouncementAudience,
  isAnnouncementLive,
  recipientModeOf,
} from "@/lib/announcements";

// A person closes a banner or dismisses a notification, their dashboard
// records that the pop-up has opened by itself once, or they open one under
// the bell (or "Mark all read"). One row per person per announcement.
//
// Everything that says who is re-derived: the person is the session's user
// and the role is read from their profile. The announcement must be live
// and for that role -- a receipt cannot be written against a draft, another
// role's notice, or an id somebody made up -- a notice sent to named people
// must name this person, and "dismiss" is refused for one the admin marked
// as not closable.
//
// An admin signed in as this person changes nothing: the answer is success
// so their view behaves, and no row is written, because their visit must
// not close the person's banner, use up their one pop-up or read their
// notifications for them.
//
// Request:  { id: string, action: "dismiss" | "seen" | "read" }
//           { ids: string[], action: "read" }   ("Mark all read")
// Response: 200 { success: true }, 400, 401, 403, 404, 429, 503.
const ID = /^[0-9a-f-]{36}$/i;

export async function POST(request: NextRequest) {
  const viewer = await readDashboardViewer();
  if (viewer.status === "anonymous") return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (viewer.status === "unreadable") {
    return NextResponse.json({ error: "We couldn't check your account just now. Please try again." }, { status: 503 });
  }

  const { data: body, error: parseError } = await parseJsonBody<{ id?: unknown; ids?: unknown; action?: unknown }>(
    request
  );
  if (parseError) return parseError;
  if (body.action !== "dismiss" && body.action !== "seen" && body.action !== "read") {
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  }
  const action = body.action;

  let ids: string[];
  if (action === "read" && Array.isArray(body.ids)) {
    ids = [...new Set(body.ids.filter((v): v is string => typeof v === "string" && ID.test(v)))];
    if (ids.length === 0 || ids.length !== body.ids.length || ids.length > ANNOUNCEMENT_INBOX_MAX) {
      return NextResponse.json({ error: "Unknown announcement." }, { status: 400 });
    }
  } else if (typeof body.id === "string" && ID.test(body.id)) {
    ids = [body.id];
  } else {
    return NextResponse.json({ error: "Unknown announcement." }, { status: 400 });
  }

  const limited = await enforceRateLimit(request, "announcementReceipt", { identifier: viewer.userId });
  if (limited) return limited;

  if (!viewer.active || !isAnnouncementAudience(viewer.role)) {
    return NextResponse.json({ error: "Announcements are not shown on this account." }, { status: 403 });
  }
  const role = viewer.role;

  const admin = createAdminClient();
  const readRows = (select: string) => admin.from("announcements").select(select).in("id", ids).then((r) => r);
  let read = await readRows("id, audiences, published_at, starts_at, ends_at, dismissible, recipient_mode");
  if (read.error?.code === "42703") read = await readRows("id, audiences, published_at, starts_at, ends_at, dismissible");
  if (read.error) return serverError("announcements/receipt:read", read.error);
  const rows = (read.data ?? []) as unknown as {
    id: string;
    audiences: string[];
    published_at: string | null;
    starts_at: string | null;
    ends_at: string | null;
    dismissible: boolean;
    recipient_mode?: string | null;
  }[];

  // A notice for named people must name this person. Read only when one of
  // them is such a notice; a failed read refuses rather than lets it through.
  let named = new Set<string>();
  const peopleIds = rows.filter((r) => recipientModeOf(r) === "people").map((r) => r.id);
  if (peopleIds.length > 0) {
    const { data, error } = await admin
      .from("announcement_recipients")
      .select("announcement_id")
      .eq("user_id", viewer.userId)
      .in("announcement_id", peopleIds);
    if (error) return serverError("announcements/receipt:recipients", error);
    named = new Set((data ?? []).map((r) => r.announcement_id as string));
  }

  const nowMs = Date.now();
  const allowed = rows.filter(
    (r) =>
      isAnnouncementLive(r, nowMs) &&
      r.audiences.includes(role) &&
      (recipientModeOf(r) === "roles" || named.has(r.id))
  );
  if (allowed.length === 0 || (ids.length === 1 && allowed.length !== 1)) {
    return NextResponse.json({ error: "That announcement is no longer showing." }, { status: 404 });
  }
  if (action === "dismiss" && !allowed[0].dismissible) {
    return NextResponse.json({ error: "This announcement stays until it ends." }, { status: 403 });
  }

  if (viewer.impersonating) return NextResponse.json({ success: true });

  const now = new Date().toISOString();
  // Closing a banner also counts as having seen it -- a pop-up must not
  // spring open for something the person already waved away -- and all
  // three count as read, so the bell stops counting it.
  const patch: Record<string, string> =
    action === "dismiss"
      ? { dismissed_at: now, popup_seen_at: now, read_at: now }
      : action === "seen"
        ? { popup_seen_at: now, read_at: now }
        : { read_at: now };
  const write = (p: Record<string, string>) =>
    admin
      .from("announcement_receipts")
      .upsert(
        allowed.map((r) => ({ announcement_id: r.id, user_id: viewer.userId, ...p })),
        { onConflict: "announcement_id,user_id" }
      )
      .then((r) => r);
  let { error } = await write(patch);
  if (error?.code === "42703") {
    // A database without `read_at`: keep what it can record. "Read" alone
    // has nothing to write there, and is not a failure.
    const { read_at: _ignored, ...older } = patch;
    void _ignored;
    error = Object.keys(older).length > 0 ? (await write(older)).error : null;
  }
  if (error) return serverError("announcements/receipt", error);

  return NextResponse.json({ success: true });
}
