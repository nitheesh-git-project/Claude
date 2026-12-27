import type { createAdminClient } from "@/lib/supabase/admin";
import {
  deletionDue,
  grievanceDue,
  type DataRequestStatus,
  type Due,
  type GrievanceStatus,
} from "@/lib/dataRequests";

/**
 * Every deletion request and complaint still open, soonest deadline first, for
 * the job on Home. A read that failed is an empty list here (Home then says
 * nothing about it); People -> Requests is the screen that says it couldn't
 * load.
 */
export async function readOpenDataCases(admin: ReturnType<typeof createAdminClient>): Promise<Due[]> {
  const [deletions, grievances] = await Promise.all([
    admin
      .from("data_requests")
      .select("created_at, status")
      .eq("kind", "deletion")
      .in("status", ["open", "in_progress"])
      .limit(200),
    admin.from("grievances").select("created_at, status").neq("status", "resolved").limit(200),
  ]);
  return [
    ...(deletions.data ?? []).map((r) => deletionDue({ created_at: r.created_at, status: r.status as DataRequestStatus })),
    ...(grievances.data ?? []).map((r) => grievanceDue({ created_at: r.created_at, status: r.status as GrievanceStatus })),
  ]
    .filter((d): d is Due => d !== null)
    .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());
}
