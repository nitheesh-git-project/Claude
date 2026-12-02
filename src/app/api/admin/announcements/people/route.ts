import { NextRequest, NextResponse } from "next/server";
import { requireAdminScope } from "@/lib/supabase/requireAdmin";
import { createAdminClient } from "@/lib/supabase/admin";
import { cleanPatientSearch } from "@/lib/profileWidgets";
import { ANNOUNCEMENT_AUDIENCES } from "@/lib/announcements";

// The "Specific people" picker on the notification form: find a patient,
// therapist or hospital by name or by their ID (PAT…, the therapist and
// hospital codes). `people` scope, because it lists people -- the form only
// offers the picker to an admin who has it, and the save route checks it
// again for a notice sent to named people.
//
// Names and IDs only: an admin picking a recipient needs to tell two people
// apart, not their email or phone. Active accounts only -- a suspended one
// cannot open a dashboard to read it.
//
//   ?q=<name or ID>  -> 200 { people: [{ id, name, code, role }] } (at most
//                       15), 400 too short, 403, 503 unreadable.
type Row = {
  id: string;
  role: string;
  full_name: string | null;
  organization_name?: string | null;
  patient_code?: string | null;
  therapist_code?: string | null;
  hospital_code?: string | null;
};

export async function GET(request: NextRequest) {
  const adminUser = await requireAdminScope("people");
  if (!adminUser) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const search = cleanPatientSearch(request.nextUrl.searchParams.get("q"));
  if (!search.ok) {
    return NextResponse.json({ error: "Type at least 2 letters of a name, or an ID." }, { status: 400 });
  }
  // Quoted so a space in a name stays part of the value.
  const pattern = `"%${search.query}%"`;
  const admin = createAdminClient();
  const base = (select: string) =>
    admin
      .from("profiles")
      .select(select)
      .in("role", [...ANNOUNCEMENT_AUDIENCES])
      .eq("active", true)
      .order("full_name")
      .limit(15);

  const withCodes = await base("id, role, full_name, organization_name, patient_code, therapist_code, hospital_code")
    .or(
      [
        `full_name.ilike.${pattern}`,
        `organization_name.ilike.${pattern}`,
        `patient_code.ilike.${pattern}`,
        `therapist_code.ilike.${pattern}`,
        `hospital_code.ilike.${pattern}`,
      ].join(",")
    );
  // The code columns arrived by migration; without them, by name alone.
  const { data, error } =
    withCodes.error?.code === "42703"
      ? await base("id, role, full_name").ilike("full_name", `%${search.query}%`)
      : withCodes;
  if (error) {
    return NextResponse.json({ error: "We couldn't search just now. Please try again." }, { status: 503 });
  }

  return NextResponse.json({
    people: ((data ?? []) as unknown as Row[]).map((p) => ({
      id: p.id,
      role: p.role,
      name: (p.role === "hospital" ? p.organization_name || p.full_name : p.full_name) || "Unnamed",
      code:
        (p.role === "patient" ? p.patient_code : p.role === "therapist" ? p.therapist_code : p.hospital_code) ?? null,
    })),
  });
}
