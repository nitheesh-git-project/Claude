import { createAdminClient } from "@/lib/supabase/admin";
import { getAdminContext } from "@/lib/supabase/requireAdmin";
import { scopeCanManage } from "@/lib/adminScope";
import { ANNOUNCEMENT_SELECT, ANNOUNCEMENT_SELECT_BASE, type AnnouncementRow } from "@/lib/announcements";
import { readNotificationAdminExtras } from "@/lib/announcementsServer";
import AdminAnnouncementsManager from "@/components/admin/AdminAnnouncementsManager";

// Settings -> Notifications (the announcements). Self-fetching like ProfileWidgetSettings, so
// the dashboard's big Promise.all does not grow for one screen; rendered
// only on the Settings section, which no scope but a Master Admin's is
// sent, and every route behind it is requireAdminScope("settings").
//
// An unreadable table says so rather than drawing an empty list: "you have
// no announcements" would be a lie an admin acts on by posting one twice.
//
// Beside the rows: who each people-notice names and each one's reach, and
// whether this admin may pick named people at all (`people` scope -- the
// save route checks it again).
export default async function AnnouncementSettings() {
  const admin = createAdminClient();
  const readRows = (select: string) =>
    admin
      .from("announcements")
      .select(select)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false })
      .limit(500)
      .then((r) => r);
  let read = await readRows(ANNOUNCEMENT_SELECT);
  // A database without the notifications columns still lists what it has.
  if (read.error?.code === "42703") read = await readRows(ANNOUNCEMENT_SELECT_BASE);
  const { data, error } = read;

  if (error) {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
        <p className="font-semibold">We couldn&apos;t load the notifications just now.</p>
        <p className="mt-1">
          Nothing has been changed. Refresh the page to try again. If this is a new database, the announcements
          tables may not have been created yet.
        </p>
      </div>
    );
  }

  const rows = (data ?? []) as unknown as AnnouncementRow[];
  const [extras, context] = await Promise.all([
    readNotificationAdminExtras(
      admin,
      rows.map((r) => r.id)
    ),
    getAdminContext(),
  ]);
  return (
    <AdminAnnouncementsManager
      rows={rows}
      serverNow={nowTimestamp()}
      recipientsById={extras.recipients}
      reachById={extras.reach}
      canPickPeople={!!context && scopeCanManage(context.scope, "people")}
    />
  );
}

function nowTimestamp() {
  return Date.now();
}
