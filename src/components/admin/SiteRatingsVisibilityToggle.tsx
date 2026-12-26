"use client";

import { SettingSwitch } from "@/components/admin/SettingRows";
import { useToast } from "@/lib/toast";

/**
 * Settings -> Your website -> Public site: therapists' ratings, sitewide. It
 * has a route of its own because the three cached public pages are refreshed
 * with it: waiting the cache out would keep publishing figures the clinic has
 * just decided not to show.
 */
export default function SiteRatingsVisibilityToggle({ visible }: { visible: boolean }) {
  const { show } = useToast();

  async function save(next: boolean) {
    const res = await fetch("/api/admin/set-ratings-visible-publicly", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ visible: next }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error ?? "Could not save. Please try again.");
    }
    show(next ? "Ratings are shown on the website." : "Ratings are hidden from the website. They are still collected.");
  }

  return (
    <SettingSwitch
      save={save}
      title="Show therapists' ratings"
      help="On the home page and the team page. Off hides every number; ratings are still collected."
      value={visible}
    />
  );
}
