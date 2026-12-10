import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { isDebugNavVisible } from "@/lib/debugNavVisible";
import { DEFAULT_STATS_DOOR_COPY, STATS_DOOR_COOKIE, statsDoorNotSetUp } from "@/lib/statsDoor";
import { statsDoorPassValid } from "@/lib/statsDoorSecret";
import { loadStatsDoorControls, statsDoorAdminAllowed } from "@/lib/statsDoorServer";
import StatsDoor from "./StatsDoor";
import {
  loadStatsCatalogInputs,
  loadStatsHealthInputs,
  loadStatsInputs,
  loadStatsTrustInputs,
} from "@/lib/statsDataServer";
import { buildStatsCatalog, buildStatsHealth, buildStatsTrust } from "@/lib/statsCatalogTrustHealth";
import { buildStatsSnapshot, parseStatsRange, parseStatsTab } from "@/lib/statsOverview";
import { buildStatsLive, buildStatsPeople, buildStatsSessions } from "@/lib/statsPeopleSessions";
import StatsBoard from "./StatsBoard";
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
 * the page (Overview, Money, People, Sessions, Live, Catalog, Trust and Health;
 * `?tab=` and `?range=`); anyone else sees the door. While "Also ask for an admin sign-in"
 * is on, a viewer who is not an admin with Money access gets a plain 404 --
 * the door says nothing about who it is for.
 *
 * A failed read of the door's settings shows the door with "we couldn't open
 * it", never the page: a check that could not run is not a pass.
 */
export default async function StatsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[]; range?: string | string[] }>;
}) {
  const belowDebugBar = isDebugNavVisible();
  const read = await loadStatsDoorControls(createAdminClient());
  if (read.status !== "ok") {
    return <StatsDoor copy={DEFAULT_STATS_DOOR_COPY} unreadable belowDebugBar={belowDebugBar} />;
  }
  const controls = read.controls;
  if (controls.requireAdmin && !(await statsDoorAdminAllowed())) notFound();

  // The live site never opens for the placeholder: until an admin sets an
  // identity of their own, no pass is honoured and the door says so.
  if (statsDoorNotSetUp(controls.identitySet, process.env.VERCEL_ENV)) {
    return <StatsDoor copy={controls.copy} notSetUp belowDebugBar={belowDebugBar} />;
  }

  const pass = (await cookies()).get(STATS_DOOR_COOKIE)?.value;
  if (statsDoorPassValid(pass, controls.cookieKey, nowTimestamp())) {
    const params = await searchParams;
    const tab = parseStatsTab(params.tab);
    const range = parseStatsRange(params.range);
    const nowMs = nowTimestamp();
    // Read only once the pass is good: nobody at the door causes a read of the books.
    const admin = createAdminClient();
    const data = await loadStatsInputs(admin);
    const unreadable = <StatsBoard snapshot={null} tab={tab} belowDebugBar={belowDebugBar} nowMs={nowMs} />;
    if (data.status !== "ok") return unreadable;
    const snapshot = buildStatsSnapshot(data.inputs, range, nowMs);
    // Catalog, Trust and Health read their own tables, only when shown.
    const catalogInputs = tab === "catalog" ? await loadStatsCatalogInputs(admin, data.people.appointments) : null;
    const trustInputs = tab === "trust" ? await loadStatsTrustInputs(admin) : null;
    const healthInputs = tab === "health" ? await loadStatsHealthInputs(admin, data.people.appointments, range, nowMs) : null;
    if ((tab === "catalog" && !catalogInputs) || (tab === "trust" && !trustInputs) || (tab === "health" && !healthInputs)) {
      return unreadable;
    }
    return (
      <StatsBoard
        snapshot={snapshot}
        people={tab === "people" ? buildStatsPeople(data.people, range, nowMs) : null}
        sessions={tab === "sessions" ? buildStatsSessions(data.people, range, nowMs) : null}
        live={tab === "live" ? buildStatsLive(data.people, nowMs) : null}
        catalog={catalogInputs ? buildStatsCatalog(catalogInputs, range, nowMs) : null}
        trust={trustInputs ? buildStatsTrust(trustInputs, range, nowMs) : null}
        health={healthInputs ? buildStatsHealth(healthInputs, snapshot.rangeNoun, nowMs) : null}
        tab={tab}
        belowDebugBar={belowDebugBar}
        nowMs={nowMs}
      />
    );
  }
  return <StatsDoor copy={controls.copy} belowDebugBar={belowDebugBar} />;
}

// Read per request, outside render's own body (react-hooks/purity).
function nowTimestamp() {
  return Date.now();
}
