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
  BENTO_WIDGET_IDS,
  parseBentoCountry,
  parseBentoMode,
  parseBentoRange,
  parseWidgetFilter,
  type BentoFilters,
} from "@/lib/statsBento";
import { loadBentoInputs } from "@/lib/statsBentoServer";
import { bentoBadges, buildAllBentoWidgets, type WidgetOverrides } from "@/lib/statsBentoWidgets";
import { livePulse } from "@/lib/statsBentoLive";
import BentoBoard from "./BentoBoard";
import "./stats-door.css";
import "./stats-bento.css";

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
 * the Bento board: nine sections (`?s=`), one set of filters for every widget
 * (`?range=`, `?mode=`, `?country=`) and a widget's own override
 * (`?f_<widget>=mode.country`); anyone else sees the door. While "Also ask for an admin sign-in"
 * is on, a viewer who is not an admin with Money access gets a plain 404 --
 * the door says nothing about who it is for.
 *
 * A failed read of the door's settings shows the door with "we couldn't open
 * it", never the page: a check that could not run is not a pass.
 */
export default async function StatsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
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
    const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
    const filters: BentoFilters = {
      range: parseBentoRange(one(params.range)),
      mode: parseBentoMode(one(params.mode)),
      country: parseBentoCountry(one(params.country)),
    };
    const overrides: WidgetOverrides = {};
    for (const id of BENTO_WIDGET_IDS) {
      const own = parseWidgetFilter(one(params[`f_${id}`]));
      if (own) overrides[id] = own;
    }
    const nowMs = nowTimestamp();
    // Read only once the pass is good: nobody at the door causes a read of the
    // books. Each source that fails to read greys out its own widgets only.
    const inputs = await loadBentoInputs(createAdminClient(), nowMs);
    const widgets = buildAllBentoWidgets(inputs, filters, overrides, nowMs);
    const pulse = livePulse({ inputs, nowMs });
    return (
      <BentoBoard
        widgets={widgets}
        filters={filters}
        overrides={overrides}
        badges={bentoBadges(widgets, inputs, nowMs)}
        envName={belowDebugBar ? "Staging" : "Production"}
        live={pulse ? { now: pulse.now } : null}
        nowMs={nowMs}
        belowDebugBar={belowDebugBar}
      />
    );
  }
  return <StatsDoor copy={controls.copy} belowDebugBar={belowDebugBar} />;
}

// Read per request, outside render's own body (react-hooks/purity).
function nowTimestamp() {
  return Date.now();
}
