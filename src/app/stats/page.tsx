import { Suspense } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { isDebugNavVisible } from "@/lib/debugNavVisible";
import { DEFAULT_STATS_DOOR_COPY, STATS_DOOR_COOKIE, STATS_NAMES_COOKIE, statsDoorNotSetUp } from "@/lib/statsDoor";
import { readStatsNamesPass, statsDoorPassValid } from "@/lib/statsDoorSecret";
import { loadStatsDoorControls, statsDoorAdminAllowed } from "@/lib/statsDoorServer";
import StatsDoor from "./StatsDoor";
import {
  BENTO_SECTION_WIDGETS,
  BENTO_WIDGET_IDS,
  parseBentoFilters,
  parseWidgetFilter,
  type BentoFilters,
} from "@/lib/statsBento";
import { loadBentoInputs } from "@/lib/statsBentoServer";
import { bentoBadges, buildAllBentoWidgets, buildBentoWidget, type WidgetOverrides } from "@/lib/statsBentoWidgets";
import { buildRegistrations, buildToday, buildVisitors, visitFacts } from "@/lib/statsPeople";
import { buildSettingsInUse } from "@/lib/statsSettings";
import { livePulse } from "@/lib/statsBentoLive";
import { scopeCanManage } from "@/lib/adminScope";
import { statsDrillLinks } from "@/lib/statsDrill";
import type { AdminContext } from "@/lib/supabase/requireAdmin";
import BentoBoard from "./BentoBoard";
import BoardSkeleton from "./BoardSkeleton";
import "./stats-door.css";
import "./stats-bento.css";

export const metadata: Metadata = {
  title: "Stats",
  // The door is not a page anybody should find by searching.
  robots: { index: false, follow: false },
};

// Per request: whether this browser holds a valid door pass is a cookie and
// a key that changes when the identity does, so nothing here can be cached.
export const dynamic = "force-dynamic";

/**
 * The stats page (/stats), behind its door. A browser with a valid pass sees
 * the board: its sections (`?s=`), one set of filters for every card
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

  const jar = await cookies();
  const pass = jar.get(STATS_DOOR_COOKIE)?.value;
  if (statsDoorPassValid(pass, controls.cookieKey, nowTimestamp())) {
    // Every check that can answer 404 has run: from here the board streams,
    // and the grey skeleton stands in while its sources are read.
    return (
      <Suspense fallback={<BoardSkeleton belowDebugBar={belowDebugBar} />}>
        <StatsBoard searchParams={searchParams} cookieKey={controls.cookieKey} belowDebugBar={belowDebugBar} />
      </Suspense>
    );
  }
  return <StatsDoor copy={controls.copy} belowDebugBar={belowDebugBar} />;
}

/** The board, once the pass is good: reads every source, then draws. */
async function StatsBoard({
  searchParams,
  cookieKey,
  belowDebugBar,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
  cookieKey: string;
  belowDebugBar: boolean;
}) {
  const jar = await cookies();
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const nowMs = nowTimestamp();
  const filters: BentoFilters = parseBentoFilters((key) => one(params[key]), nowMs);
  const overrides: WidgetOverrides = {};
  for (const id of BENTO_WIDGET_IDS) {
    const own = parseWidgetFilter(one(params[`f_${id}`]));
    if (own) overrides[id] = own;
  }
  // Read only once the pass is good: nobody at the door causes a read of the
  // books. Each source that fails to read greys out its own widgets only.
  const [inputs, viewer] = await Promise.all([loadBentoInputs(createAdminClient(), nowMs), signedInAdmin()]);
  // Names: initials for everyone, full names only for a signed-in admin who
  // can manage People, while the pass they were given (after the reveal was
  // logged) is in date and names them. Anyone else holding it sees initials.
  const canReveal = !!viewer && scopeCanManage(viewer.scope, "people");
  const namesPass = readStatsNamesPass(jar.get(STATS_NAMES_COOKIE)?.value, cookieKey, nowMs);
  const names = canReveal && !!namesPass && namesPass.adminId === viewer?.id;
  const widgets = buildAllBentoWidgets(inputs, filters, overrides, nowMs, names);
  const viewerName = viewer ? inputs.profiles?.find((p) => p.id === viewer.id)?.full_name ?? viewer.email ?? null : null;
  const pulse = livePulse({ inputs, nowMs });
  // The lists of people stand for everybody, whatever the cards are filtered
  // to: today's visitors unless a time is picked, and a month of registrations.
  const everybody: BentoFilters = { ...filters, mode: "all", country: "all" };
  const lists = {
    visitors: one(params.range) ? everybody : ({ range: "today", mode: "all", country: "all" } satisfies BentoFilters),
    registrations: everybody,
  };
  const facts = visitFacts({ inputs, f: everybody, nowMs, names });
  const under = (s: keyof typeof lists) => Object.fromEntries(BENTO_SECTION_WIDGETS[s].map((id) => [id, buildBentoWidget(id, inputs, lists[s], overrides, nowMs, names)]));
  return (
    <BentoBoard
      widgets={widgets}
      filters={filters}
      overrides={overrides}
      today={buildToday({ inputs, f: filters, nowMs, names }, facts)}
      people={{
        visitors: { filters: lists.visitors, data: buildVisitors({ inputs, f: lists.visitors, nowMs, names }, facts), widgets: under("visitors") },
        registrations: { filters: lists.registrations, data: buildRegistrations({ inputs, f: lists.registrations, nowMs, names }, facts), widgets: under("registrations") },
      }}
      settings={buildSettingsInUse(inputs)}
      badges={bentoBadges(inputs, nowMs)}
      envName={belowDebugBar ? "Staging" : "Production"}
      live={pulse ? { now: pulse.now } : null}
      nowMs={nowMs}
      belowDebugBar={belowDebugBar}
      canReveal={canReveal}
      namesUntil={names && namesPass ? namesPass.expiresAtMs : null}
      viewerInitials={viewer ? initialsOf(viewerName) : null}
      // Links into the back office: a signed-in admin's own screens only, and
      // nothing at all for anyone else who got through the door.
      drills={statsDrillLinks(viewer?.scope ?? null)}
    />
  );
}

/** The signed-in admin looking at the page, if any. Any failure is "nobody": it only ever hides the reveal. */
async function signedInAdmin(): Promise<AdminContext | null> {
  try {
    const { getAdminContext } = await import("@/lib/supabase/requireAdmin");
    return await getAdminContext();
  } catch {
    return null;
  }
}

/** "Asha Rao" -> "AR", for the header's avatar. */
function initialsOf(name: string | null): string {
  const words = (name ?? "").replace(/^dr\.?\s+/i, "").split(/[\s@.]+/).filter(Boolean);
  const letters = words.slice(0, 2).map((w) => Array.from(w)[0]?.toUpperCase() ?? "").join("");
  return letters || "A";
}

// Read per request, outside render's own body (react-hooks/purity).
function nowTimestamp() {
  return Date.now();
}
