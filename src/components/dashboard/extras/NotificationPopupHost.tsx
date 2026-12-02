"use client";

import { useEffect, useRef, useState } from "react";
import { useToast } from "@/lib/toast";
import type { DashboardAnnouncement } from "@/lib/announcements";
import { WithDashboardExtras } from "./DashboardExtrasProvider";
import AnnouncementDialog from "./AnnouncementDialog";
import { markSeen, useNotificationState } from "./notificationStore";

/**
 * The "pop-up first" delivery: a notice the admin asked to open by itself,
 * opened once for each person, the next time they open any screen of their
 * dashboard. Closed, it waits under the bell already read, and a short note
 * says so -- otherwise "where did that go?" is the next question.
 *
 * Mounted once by the shell (there are two bells on a page and only one
 * pop-up may open). Not over another dialog -- the first-visit tutorial, a
 * session-timeout warning: whatever is already up was asked for more
 * urgently than a notice. Seen is recorded the moment it opens, so leaving
 * the page with it open does not bring it back.
 */
export default function NotificationPopupHost() {
  return <WithDashboardExtras render={(extras) => <Host source={extras.announcements} />} />;
}

function Host({ source }: { source: DashboardAnnouncement[] }) {
  const { closed, read } = useNotificationState();
  const { show } = useToast();
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = useRef(false);

  useEffect(() => {
    if (opened.current) return;
    const first = source.find((a) => a.autoOpen && !read.has(a.id) && !(a.dismissible && closed.has(a.id)));
    if (!first) return;
    const timer = window.setTimeout(() => {
      if (opened.current) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      opened.current = true;
      setOpenId(first.id);
      markSeen(first.id);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [source, read, closed]);

  const open = openId ? source.find((a) => a.id === openId) ?? null : null;
  if (!open) return null;
  return (
    <AnnouncementDialog
      announcement={open}
      onClose={() => {
        setOpenId(null);
        show("Kept under the bell - open it again any time.", "info");
      }}
    />
  );
}
