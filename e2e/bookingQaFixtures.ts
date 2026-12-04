// Fixtures for the booking QA specs (booking-qa-*.spec.ts).
//
// Those specs book through the real routes, and a booking through a route
// writes an append-only credit-ledger row that points at the appointment --
// so a throwaway account that booked can never be deleted, and one fresh
// account per run would pile up for ever on a long-lived project. Each spec
// therefore uses ONE stable account per role (found or created, then reset),
// and tidies by the ledger's own rule: release each appointment's credit and
// cancel it, which leaves history intact and the balances in agreement.
// On the quality gate's fresh database nothing is found and everything is
// created, so the stable accounts cost nothing there.
import type { SupabaseClient } from "@supabase/supabase-js";
import { TERMS_METADATA, TEST_PASSWORD, markDashboardTourSeen } from "./helpers";

export type StableAccount = { id: string; email: string; name: string };

export async function stableAccount(
  db: SupabaseClient,
  role: "patient" | "therapist",
  key: string,
  profile: Record<string, unknown> = {}
): Promise<StableAccount> {
  const email = `e2e.bq-${key}@example.test`;
  const name = `E2E BQ ${key}`;
  const { data: found } = await db.from("profiles").select("id").eq("email", email).maybeSingle();
  let id = found?.id as string | undefined;
  if (!id) {
    const { data, error } = await db.auth.admin.createUser({
      email,
      password: TEST_PASSWORD,
      email_confirm: true,
      user_metadata: { ...TERMS_METADATA, role, full_name: name },
    });
    if (error || !data.user) throw new Error(`could not create ${email}: ${error?.message}`);
    id = data.user.id;
  } else {
    // The shared password may have changed since the account was made.
    await db.auth.admin.updateUserById(id, { password: TEST_PASSWORD, email_confirm: true });
  }
  const { error: profileError } = await db
    .from("profiles")
    .update({ role, full_name: name, approved: true, active: true, onboarding_seen_at: new Date().toISOString(), ...profile })
    .eq("id", id);
  if (profileError) throw new Error(`could not set up ${email}: ${profileError.message}`);
  await markDashboardTourSeen(email);
  return { id, email, name };
}

/**
 * Releases each live appointment's credit and cancels it -- the append-only
 * ledger's own way of undoing a booking. `column` is whose appointments.
 */
export async function releaseAndCancel(db: SupabaseClient, column: "patient_id" | "therapist_id", id: string): Promise<void> {
  const { data } = await db
    .from("appointments")
    .select("id, package_purchase_id, home_visit_purchase_id")
    .eq(column, id)
    .neq("status", "cancelled");
  for (const row of data ?? []) {
    await db.rpc("release_session_credit", {
      p_appointment_id: row.id,
      p_actor_id: null,
      p_actor_role: "system",
      p_reason: "booking QA spec tidy-up",
    });
    // The legacy counter is handed back alongside the ledger, as the real
    // cancellation does (cancelAppointment.ts), so the two keep agreeing.
    for (const [table, key, counter] of [
      ["patient_package_purchases", row.package_purchase_id, "sessions_used"],
      ["home_visit_package_purchases", row.home_visit_purchase_id, "visits_used"],
    ] as const) {
      if (!key) continue;
      const { data: purchase } = await db.from(table).select(counter).eq("id", key).maybeSingle();
      const used = (purchase as Record<string, number> | null)?.[counter];
      if (typeof used === "number" && used > 0) await db.from(table).update({ [counter]: used - 1 }).eq("id", key);
    }
    await db.from("appointments").update({ status: "cancelled" }).eq("id", row.id);
  }
}

/** Empties the patient's saved addresses so a spec counts from zero. A
 *  purchase's default address and a visit's address id fall back to null. */
export async function clearAddresses(db: SupabaseClient, patientId: string): Promise<void> {
  await db.from("appointments").update({ visit_address_id: null }).eq("patient_id", patientId).not("visit_address_id", "is", null);
  await db.from("home_visit_package_purchases").update({ default_address_id: null }).eq("patient_id", patientId).not("default_address_id", "is", null);
  const { error } = await db.from("patient_addresses").delete().eq("patient_id", patientId);
  if (error) console.warn(`[booking QA] could not clear addresses for ${patientId}: ${error.message}`);
}

/** Finds a row by a unique column or inserts it, then applies `patch`. */
export async function foundOrCreate(
  db: SupabaseClient,
  table: string,
  match: Record<string, string | number>,
  insert: Record<string, unknown>,
  patch: Record<string, unknown> = {}
): Promise<string> {
  let query = db.from(table).select("id");
  for (const [k, v] of Object.entries(match)) query = query.eq(k, v);
  const { data: found } = await query.limit(1).maybeSingle();
  if (found?.id) {
    await db.from(table).update({ ...patch }).eq("id", found.id);
    return found.id as string;
  }
  const { data, error } = await db.from(table).insert({ ...match, ...insert, ...patch }).select("id").single();
  if (error || !data) throw new Error(`could not create ${table} ${JSON.stringify(match)}: ${error?.message}`);
  return data.id as string;
}

/**
 * A stable patient's programmes from earlier runs: deleted where nothing
 * points at them, else closed (`cancelled`), so a new run counts from zero
 * and an old one can never be picked up by the next.
 */
export async function retirePurchases(db: SupabaseClient, patientId: string): Promise<void> {
  for (const table of ["patient_package_purchases", "home_visit_package_purchases"]) {
    const { error } = await db.from(table).delete().eq("patient_id", patientId);
    if (error) await db.from(table).update({ status: "cancelled" }).eq("patient_id", patientId).neq("status", "cancelled");
  }
}
