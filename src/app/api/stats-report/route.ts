import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseJsonBody } from "@/lib/parseJsonBody";
import { enforceRateLimit } from "@/lib/rateLimitServer";
import { checkStatsDoorPass } from "@/lib/statsDoorServer";
import { STATS_DOOR_COOKIE } from "@/lib/statsDoor";
import {
  BENTO_SECTION_WIDGETS,
  BENTO_WIDGET_IDS,
  bentoRangeLabel,
  bentoSectionLabel,
  parseBentoCountry,
  parseBentoMode,
  parseBentoRange,
  parseWidgetFilter,
  type BentoFilters,
  type BentoSection,
} from "@/lib/statsBento";
import { loadBentoInputs } from "@/lib/statsBentoServer";
import { buildAllBentoWidgets, type WidgetOverrides } from "@/lib/statsBentoWidgets";
import { REPORT_COLUMNS, statsReportRows } from "@/lib/statsBentoBlocks";
import { buildTablePdf, tablePdfFilename } from "@/lib/tablePdf";
import { isDebugNavVisible } from "@/lib/debugNavVisible";

// "Create report" -> PDF on the stats page (/stats). The same letterhead and
// table every admin data export prints (tablePdf.ts), so a stats report and
// an export look like one family of documents.
//
// POST { range, mode, country, overrides: { <widget>: "<mode>.<country>" }, sections: [...] }
//   200 application/pdf
//   400 no section asked for
//   401 no valid door pass   404 the door also asks for an admin sign-in this viewer lacks
//   429 several reports in a row   503 the door's settings could not be read
//
// Unlike the admin export route, this one re-reads the figures itself rather
// than typesetting what the browser sent: only the filters come from the
// client, so the document holds the clinic's figures and nothing posted. It
// always prints initials -- a document leaves the page, and full names are
// a 15-minute, logged, on-screen reveal (see /api/admin/stats-names).

const REPORT_SECTIONS: Exclude<BentoSection, "overview">[] = ["money", "sessions", "people", "live", "catalog", "trust", "health", "settings"];

export async function POST(request: NextRequest) {
  const limited = await enforceRateLimit(request, "statsReport");
  if (limited) return limited;

  const { data: body, error: parseError } = await parseJsonBody<Record<string, unknown>>(request);
  if (parseError) return parseError;

  const admin = createAdminClient();
  const nowMs = Date.now();
  const door = await checkStatsDoorPass(admin, request.cookies.get(STATS_DOOR_COOKIE)?.value, nowMs);
  if (!door.ok) return NextResponse.json({ error: door.error }, { status: door.status });

  const asked = Array.isArray(body.sections) ? body.sections : [];
  const sections = REPORT_SECTIONS.filter((s) => asked.includes(s));
  if (sections.length === 0) return NextResponse.json({ error: "Pick at least one section." }, { status: 400 });

  const filters: BentoFilters = {
    range: parseBentoRange(body.range),
    mode: parseBentoMode(body.mode),
    country: parseBentoCountry(body.country),
  };
  const overrides: WidgetOverrides = {};
  const askedOverrides = body.overrides && typeof body.overrides === "object" ? (body.overrides as Record<string, unknown>) : {};
  for (const id of BENTO_WIDGET_IDS) {
    const own = parseWidgetFilter(askedOverrides[id]);
    if (own) overrides[id] = own;
  }

  const inputs = await loadBentoInputs(admin, nowMs);
  const widgets = buildAllBentoWidgets(inputs, filters, overrides, nowMs, false);
  const rows = statsReportRows(sections.map((s) => ({ label: bentoSectionLabel(s), widgets: BENTO_SECTION_WIDGETS[s].map((id) => widgets[id]) })));

  const envName = isDebugNavVisible() ? "Staging" : "Production";
  const filterWords = [
    filters.mode === "online" ? "Online" : filters.mode === "home" ? "Home visits" : null,
    filters.country === "india" ? "India" : filters.country === "abroad" ? "Outside India" : null,
  ].filter(Boolean);
  const subtitle = [
    envName,
    bentoRangeLabel(filters.range),
    filterWords.join(" · ") || "every mode and country",
    sections.map(bentoSectionLabel).join(", "),
    "All times IST",
  ].join(" · ");

  const { data: settings } = await admin.from("site_settings").select("site_name, site_tagline, contact_email, contact_phone").maybeSingle();
  const generatedAt = new Date(nowMs);
  const pdf = await buildTablePdf({
    siteName: settings?.site_name ?? "MoveRestore Physiotherapy",
    tagline: settings?.site_tagline ?? null,
    contactEmail: settings?.contact_email ?? null,
    contactPhone: settings?.contact_phone ?? null,
    title: "Stats report",
    subtitle,
    columns: REPORT_COLUMNS,
    rows,
    generatedAt,
    generatedBy: "Stats page",
    provenance: "The stats page's figures as they stood when made, names as initials; not a statement of account.",
  });

  // A fresh ArrayBuffer, as the export route does: pdf-lib's view can sit
  // inside a larger pooled buffer.
  return new NextResponse(pdf.slice().buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${tablePdfFilename(`moverestore-stats-${envName.toLowerCase()}-${filters.range}`, generatedAt)}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
