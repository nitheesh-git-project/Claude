import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { isDebugNavVisible } from "@/lib/debugNavVisible";
import { DEFAULT_STATS_DOOR_COPY, STATS_DOOR_COOKIE } from "@/lib/statsDoor";
import { statsDoorPassValid } from "@/lib/statsDoorSecret";
import { loadStatsDoorControls, statsDoorAdminAllowed } from "@/lib/statsDoorServer";
import StatsDoor from "./StatsDoor";
import StatsComingSoon from "./StatsComingSoon";
import "./stats-door.css";

export const metadata: Metadata = {
  title: "Stats | MoveRestore",
  // The door is not a page anybody should find by searching.
  robots: { index: false, follow: false },
};

// Per request: whether this browser holds a valid door pass is a cookie and
// a key that changes when the identity does, so nothing here can be cached.
export const dynamic = "force-dynamic";

/**
 * The stats page (/stats), behind its door. A browser with a valid pass sees
 * the page; anyone else sees the door. While "Also ask for an admin sign-in"
 * is on, a viewer who is not an admin with Money access gets a plain 404 --
 * the door says nothing about who it is for.
 *
 * A failed read of the door's settings shows the door with "we couldn't open
 * it", never the page: a check that could not run is not a pass.
 */
export default async function StatsPage() {
  const belowDebugBar = isDebugNavVisible();
  const read = await loadStatsDoorControls(createAdminClient());
  if (read.status !== "ok") {
    return <StatsDoor copy={DEFAULT_STATS_DOOR_COPY} unreadable belowDebugBar={belowDebugBar} />;
  }
  const controls = read.controls;
  if (controls.requireAdmin && !(await statsDoorAdminAllowed())) notFound();

  const pass = (await cookies()).get(STATS_DOOR_COOKIE)?.value;
  if (statsDoorPassValid(pass, controls.cookieKey, nowTimestamp())) {
    return <StatsComingSoon belowDebugBar={belowDebugBar} />;
  }
  return <StatsDoor copy={controls.copy} belowDebugBar={belowDebugBar} />;
}

// Read per request, outside render's own body (react-hooks/purity).
function nowTimestamp() {
  return Date.now();
}
