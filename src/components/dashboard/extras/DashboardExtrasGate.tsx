import { createAdminClient } from "@/lib/supabase/admin";
import { readDashboardViewer } from "@/lib/dashboardViewer";
import {
  ANNOUNCEMENT_SELECT,
  ANNOUNCEMENT_SELECT_BASE,
  announcementsForDashboard,
  type AnnouncementAudience,
  type AnnouncementReceipt,
  type AnnouncementRow,
  type DashboardAnnouncement,
} from "@/lib/announcements";
import DashboardExtrasProvider, { type DashboardExtras } from "./DashboardExtrasProvider";

/**
 * Mounted in each of the three dashboard layouts: starts the read of who is
 * looking and what is announced to their role right now, and hands the
 * **promise** to every screen below. Nothing here is awaited, so the
 * dashboard renders at once and the banner and the notebook button stream
 * in beside it (WithDashboardExtras).
 *
 * Read with the service role after the role is established, like the other
 * dashboard reads: the page decides what renders. `announcements` also
 * carries the same rule as an RLS policy, so the two cannot disagree about
 * what a role may see. The announcements and this person's receipts are
 * read together -- the receipts by person, not by announcement, so neither
 * waits for the other.
 *
 * **A read that fails shows no banner.** "We couldn't read the
 * announcements" is not something to put in front of a patient opening
 * their dashboard, and a missing banner costs nobody anything -- the failure
 * is logged here instead. The notebook is still offered: it does its own
 * reads when it is opened, and says so itself if they fail.
 *
 * A wrong-role visit (the proxy redirects those before a page renders, but
 * a layout must not rely on it) gets no announcements and no notebook.
 *
 * **Notices sent to named people** are read through this person's own rows
 * in `announcement_recipients`. If that read fails, no people notice is shown
 * -- `announcementsForDashboard` is handed null and drops them -- because
 * showing one patient's message to another is the failure that matters here.
 *
 * The notifications columns are newer than the table. A database that has
 * not had them applied answers 42703 to the full select; the base columns
 * are read instead, and every row behaves as it did before (role-wide,
 * banner shown), so the bell lists them and nothing disappears.
 */
export default function DashboardExtrasGate({
  role,
  children,
}: {
  role: AnnouncementAudience;
  children: React.ReactNode;
}) {
  return <DashboardExtrasProvider value={loadExtras(role)}>{children}</DashboardExtrasProvider>;
}

async function loadExtras(role: AnnouncementAudience): Promise<DashboardExtras | null> {
  try {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const admin = createAdminClient();
    // Started before the viewer is known: the announcements depend only on
    // the role this layout is for, so they need not wait for it.
    const readRows = (select: string) =>
      admin
        .from("announcements")
        .select(select)
        .not("published_at", "is", null)
        .lte("starts_at", nowIso)
        .gt("ends_at", nowIso)
        .contains("audiences", [role])
        .limit(100)
        .then((r) => r);
    const rowsRead = readRows(ANNOUNCEMENT_SELECT).then((r) =>
      r.error?.code === "42703" ? readRows(ANNOUNCEMENT_SELECT_BASE) : r
    );

    const viewer = await readDashboardViewer();
    const mine = viewer.status === "ok" && viewer.role === role && viewer.active;
    if (viewer.status !== "ok" || !mine) {
      void rowsRead;
      return null;
    }

    const readReceipts = (select: string) =>
      admin
        .from("announcement_receipts")
        .select(select)
        .eq("user_id", viewer.userId)
        .order("announcement_id")
        .limit(1000)
        .then((r) => r);
    const [{ data: rows, error }, { data: receipts, error: receiptError }, recipientIds] = await Promise.all([
      rowsRead,
      readReceipts("announcement_id, dismissed_at, popup_seen_at, read_at").then((r) =>
        r.error?.code === "42703" ? readReceipts("announcement_id, dismissed_at, popup_seen_at") : r
      ),
      admin
        .from("announcement_recipients")
        .select("announcement_id")
        .eq("user_id", viewer.userId)
        .limit(1000)
        .then(({ data, error: recipientError }): ReadonlySet<string> | null => {
          if (recipientError) {
            // A missing table (no people notices can exist) and a failed
            // read end the same way: none shown.
            if (recipientError.code !== "42P01") {
              console.error("[announcements] recipient read failed:", recipientError.message);
            }
            return null;
          }
          return new Set((data ?? []).map((r) => r.announcement_id as string));
        }),
    ]);

    let announcements: DashboardAnnouncement[] = [];
    if (error) {
      console.error("[announcements] dashboard read failed:", error.message);
    } else if (receiptError) {
      // Without the receipts a closed banner would come back and a seen
      // pop-up would open again. Showing nothing this once is the smaller
      // wrong.
      console.error("[announcements] receipt read failed:", receiptError.message);
    } else {
      announcements = announcementsForDashboard(
        (rows ?? []) as unknown as AnnouncementRow[],
        (receipts ?? []) as unknown as AnnouncementReceipt[],
        role,
        nowMs,
        recipientIds
      );
    }

    return {
      role,
      announcements,
      notebook: {
        enabled: !viewer.impersonating,
        ownerFirstName: viewer.fullName ? viewer.fullName.split(/\s+/)[0] ?? null : null,
      },
    };
  } catch (error) {
    console.error("[announcements] dashboard extras failed:", error);
    return null;
  }
}
