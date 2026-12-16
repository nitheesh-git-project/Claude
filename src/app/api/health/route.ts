import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

// What an uptime monitor pings (docs/rules/ops-security.md, "Error
// monitoring"). 200 means the app is serving and can read its database;
// 503 means it is up but the database is not answering, which a page-load
// check on the home page would miss -- public pages are statically cached.
//
// Says nothing else: no version, no timing, no error text. An anonymous
// caller learns only up or down. The read is one row of a one-row table.
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET() {
  try {
    const { error } = await createAdminClient()
      .from("site_settings")
      .select("id", { head: true, count: "exact" })
      .limit(1);
    if (error) {
      return NextResponse.json({ status: "degraded" }, { status: 503, headers: NO_STORE });
    }
    return NextResponse.json({ status: "ok" }, { headers: NO_STORE });
  } catch {
    return NextResponse.json({ status: "degraded" }, { status: 503, headers: NO_STORE });
  }
}
