import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { enforceRateLimit } from "@/lib/rateLimitServer";
import { checkStatsDoorPass } from "@/lib/statsDoorServer";
import { STATS_DOOR_COOKIE } from "@/lib/statsDoor";
import { loadLiveView } from "@/lib/statsLiveServer";

// Live View on the stats page (/stats?s=liveview): the screen asks again
// every ten seconds while it is open, which is too often to read the whole
// page's sources, so it has a read of its own.
//
// GET
//   200 LiveView (src/lib/statsLive.ts); a figure that couldn't be read is null
//   401 no valid door pass   404 the door also asks for an admin sign-in this viewer lacks
//   429 asked too often      503 the door's settings could not be read
//
// The door is checked on every call, exactly as the page checks it: a changed
// identity ends an open Live View at its next read.

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const limited = await enforceRateLimit(request, "statsLive");
  if (limited) return limited;
  const admin = createAdminClient();
  const nowMs = Date.now();
  const door = await checkStatsDoorPass(admin, request.cookies.get(STATS_DOOR_COOKIE)?.value, nowMs);
  if (!door.ok) return NextResponse.json({ error: door.error }, { status: door.status });
  return NextResponse.json(await loadLiveView(admin, nowMs), { headers: { "Cache-Control": "private, no-store" } });
}
