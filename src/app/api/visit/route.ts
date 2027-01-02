import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { enforceRateLimit } from "@/lib/rateLimitServer";
import { geoCountryFromHeaders } from "@/lib/countryGeo";
import { IMPERSONATION_COOKIE } from "@/lib/impersonation";
import { validateVisitReport, visitCity, visitDevice } from "@/lib/visitRecord";

// Records a visit to the public pages (src/components/system/VisitRecorder.tsx),
// for the clinic's own stats page.
//
// Public: most visitors are not signed in. The table has no policy and no
// grant, so this route is the only way in. The browser says which pages and
// steps; who is signed in, the place, the device and the time are worked out
// here, and whether they agreed to be followed is checked in the database
// (record_site_visit). No IP address is stored.
//
// POST body: { counted: true } for somebody who is only counted, or
//   { visitorId, policyVersion, source, steps: [{ k, p?, w?, ago? }] }
// -> 200 { success: true, recorded }, 400 a malformed body, 429, 500.
export async function POST(request: NextRequest) {
  const { data: body, error: parseError } = await parseJsonBody<Record<string, unknown>>(request);
  if (parseError) return parseError;

  const checked = validateVisitReport(body, Date.now());
  if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });

  // A robot, or a staff member looking at the site as somebody else, is not a visit.
  const device = visitDevice(request.headers.get("user-agent"));
  if (!device || request.cookies.get(IMPERSONATION_COOKIE)) return NextResponse.json({ success: true, recorded: false });

  const limited = await enforceRateLimit(request, "siteVisit");
  if (limited) return limited;

  const admin = createAdminClient();
  const report = checked.value;
  if (report.kind === "counted") {
    const { error } = await admin.from("site_visits").insert({});
    if (!error) return NextResponse.json({ success: true, recorded: true });
    console.error("Could not count a visit", error.message);
    return NextResponse.json({ error: "Could not count this visit." }, { status: 500 });
  }

  // A failed read is "not signed in" rather than a refusal: the visit still happened.
  let userId: string | null = null;
  try {
    const { data } = await (await createClient()).auth.getUser();
    userId = data.user?.id ?? null;
  } catch {
    userId = null;
  }

  const { data, error } = await admin.rpc("record_site_visit", {
    p_visitor: report.visitorId,
    p_user: userId,
    p_policy_version: report.policyVersion,
    p_steps: report.steps,
    p_country: geoCountryFromHeaders(request.headers),
    p_city: visitCity(request.headers.get("x-vercel-ip-city")),
    p_device: device,
    p_source: report.source,
  });
  if (error) {
    console.error("Could not record a visit", error.message);
    return NextResponse.json({ error: "Could not record this visit." }, { status: 500 });
  }
  return NextResponse.json({ success: true, recorded: data === "started" || data === "added" });
}
