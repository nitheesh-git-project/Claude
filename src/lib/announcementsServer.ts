import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createAdminClient>;

/** A person a notification names, as the admin screen lists them. */
export type NotificationPerson = { id: string; name: string; role: string; code: string | null; active: boolean };

/** How far one notification has reached: people who saw the pop-up, read it
 *  (opened, saw the pop-up, or dismissed), and dismissed it. */
export type NotificationReach = { seen: number; read: number; dismissed: number };

/** Names and IDs of people, by id. A hospital is its organisation's name. */
export async function readNotificationPeople(admin: AdminClient, userIds: string[]): Promise<Map<string, NotificationPerson>> {
  const out = new Map<string, NotificationPerson>();
  if (userIds.length === 0) return out;
  const { data } = await admin
    .from("profiles")
    .select("id, role, active, full_name, organization_name, patient_code, therapist_code, hospital_code")
    .in("id", userIds);
  for (const p of (data ?? []) as {
    id: string;
    role: string;
    active: boolean | null;
    full_name: string | null;
    organization_name: string | null;
    patient_code: string | null;
    therapist_code: string | null;
    hospital_code: string | null;
  }[]) {
    out.set(p.id, {
      id: p.id,
      role: p.role,
      active: p.active !== false,
      name: (p.role === "hospital" ? p.organization_name || p.full_name : p.full_name) || "Unnamed",
      code: (p.role === "patient" ? p.patient_code : p.role === "therapist" ? p.therapist_code : p.hospital_code) ?? null,
    });
  }
  return out;
}

/**
 * For the admin's list: who each people-notice names, and each notice's
 * reach. Reach is null when it could not be counted (a failed read, or a
 * database without the function yet) -- the screen says so rather than
 * printing zeroes an admin would read as "nobody saw it".
 */
export async function readNotificationAdminExtras(
  admin: AdminClient,
  ids: string[]
): Promise<{ recipients: Record<string, NotificationPerson[]>; reach: Record<string, NotificationReach> | null }> {
  if (ids.length === 0) return { recipients: {}, reach: {} };
  const [reachRead, recipientRead] = await Promise.all([
    admin.rpc("announcement_reach", { p_ids: ids }),
    admin.from("announcement_recipients").select("announcement_id, user_id").in("announcement_id", ids).limit(10000),
  ]);

  let reach: Record<string, NotificationReach> | null = null;
  if (reachRead.error) {
    console.error("[announcements] reach read failed:", reachRead.error.message);
  } else {
    reach = Object.fromEntries(
      ((reachRead.data ?? []) as ({ announcement_id: string } & NotificationReach)[]).map((r) => [
        r.announcement_id,
        { seen: r.seen, read: r.read, dismissed: r.dismissed },
      ])
    );
  }

  const recipients: Record<string, NotificationPerson[]> = {};
  if (recipientRead.error) {
    if (recipientRead.error.code !== "42P01") {
      console.error("[announcements] recipient read failed:", recipientRead.error.message);
    }
    return { recipients, reach };
  }
  const links = (recipientRead.data ?? []) as { announcement_id: string; user_id: string }[];
  const people = await readNotificationPeople(admin, [...new Set(links.map((l) => l.user_id))]);
  for (const link of links) {
    (recipients[link.announcement_id] ??= []).push(
      people.get(link.user_id) ?? { id: link.user_id, name: "Deleted account", role: "", code: null, active: false }
    );
  }
  return { recipients, reach };
}
