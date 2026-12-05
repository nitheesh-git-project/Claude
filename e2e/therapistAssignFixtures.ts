// Shared fixtures for the therapist-assign specs (therapist-assign-*.spec.ts).
//
// Every case builds the therapist it needs rather than borrowing a shared QA
// one: a roster, a leave flag or a revenue share is exactly the thing a
// neighbouring spec would trip over, and the quality gate runs on a fresh,
// empty database where no weekly roster exists to borrow. A throwaway
// therapist is `createFixtureAccount` plus the role and the roster, and goes
// when its account does (appointments are deleted first).
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  BASE,
  adminClient,
  clinicSlot,
  cookieHeaderFor,
  createFixtureAccount,
  deleteFixtureAccount,
  QA_EMAILS,
} from "./helpers";

export const db: SupabaseClient = adminClient();

export type Fixture = { id: string; email: string; name: string };

/** Hours 6..23 on every day: "works whenever a session could be". */
export const ALL_HOURS = Array.from({ length: 18 }, (_, i) => i + 6);

export async function makeTherapist(
  label: string,
  opts: {
    hours?: number[] | null; // null/[] = no weekly schedule at all
    share?: number | null;
    onLeave?: boolean;
    leaveFrom?: string | null;
    leaveTo?: string | null;
    approved?: boolean;
    active?: boolean;
    specialization?: string | null;
  } = {}
): Promise<Fixture> {
  const t = await createFixtureAccount(label, {
    role: "therapist",
    revenue_share_percent: opts.share === undefined ? 60 : opts.share,
    on_leave: opts.onLeave ?? false,
    on_leave_from: opts.leaveFrom ?? null,
    on_leave_to: opts.leaveTo ?? null,
    approved: opts.approved ?? true,
    active: opts.active ?? true,
    specialization: opts.specialization === undefined ? "Orthopaedic" : opts.specialization,
  });
  const hours = opts.hours === undefined ? ALL_HOURS : opts.hours ?? [];
  await setWeekly(t.id, hours);
  return t;
}

export async function setWeekly(therapistId: string, hours: number[]): Promise<void> {
  await db.from("therapist_availability_template").delete().eq("therapist_id", therapistId);
  if (!hours.length) return;
  const rows = [0, 1, 2, 3, 4, 5, 6].flatMap((day) =>
    hours.map((hour) => ({ therapist_id: therapistId, day_of_week: day, hour }))
  );
  const { error } = await db.from("therapist_availability_template").insert(rows);
  if (error) throw new Error(`could not seed a weekly schedule: ${error.message}`);
}

export async function makePatient(label: string): Promise<Fixture> {
  return createFixtureAccount(label);
}

export async function removeAccounts(ids: (string | undefined)[]): Promise<void> {
  for (const id of ids) {
    if (!id) continue;
    // A therapist's sessions belong to their patients; unassign rather than
    // delete, then the profile can go.
    await db.from("appointments").update({ therapist_id: null }).eq("therapist_id", id);
    await db.from("therapist_availability_template").delete().eq("therapist_id", id);
    await db.from("therapist_availability_override").delete().eq("therapist_id", id);
    await deleteFixtureAccount(id);
  }
}

let slotCounter = 0;
/** A whole-hour slot far enough ahead to clear every lead time, unique per call. */
export function farSlot(hour = 10): { slot: string; dayOffset: number } {
  slotCounter += 1;
  const dayOffset = 40 + Math.floor(Math.random() * 120) + slotCounter;
  return { slot: clinicSlot(dayOffset, hour), dayOffset };
}

export const MARKER = `E2E therapist-assign ${Date.now()}`;

export async function seedSession(
  patientId: string,
  fields: Record<string, unknown> = {}
): Promise<string> {
  const { data, error } = await db
    .from("appointments")
    .insert({
      patient_id: patientId,
      concern: MARKER,
      status: "requested",
      payment_status: "paid",
      amount_paid_paise: 100_000,
      visit_mode: "online",
      duration_minutes: 60,
      slot_time: farSlot().slot,
      ...fields,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(`could not seed a session: ${error?.message}`);
  return data.id as string;
}

export async function appt(id: string) {
  const { data } = await db.from("appointments").select("*").eq("id", id).single();
  return data!;
}

export type Call = { status: number; body: Record<string, unknown> };

const cookies = new Map<string, string>();
export async function cookieFor(email: string): Promise<string> {
  let c = cookies.get(email);
  if (!c) {
    c = await cookieHeaderFor(email);
    cookies.set(email, c);
  }
  return c;
}

export async function post(
  path: string,
  body: unknown,
  as: string | null = QA_EMAILS.admin,
  raw = false
): Promise<Call> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (as) headers.Cookie = await cookieFor(as);
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers,
    body: raw ? (body as string) : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { _text: text };
  }
  return { status: res.status, body: parsed };
}

export const assign = (appointmentId: string, therapistId: string, as?: string | null) =>
  post("/api/admin/assign-appointment", { appointmentId, therapistId }, as);

export async function logRows(appointmentId: string) {
  const { data } = await db
    .from("appointment_reassignment_log")
    .select("*")
    .eq("appointment_id", appointmentId)
    .order("changed_at", { ascending: true });
  return data ?? [];
}

export async function activityRows(action: string, targetId: string) {
  const { data } = await db
    .from("admin_activity_log")
    .select("*")
    .eq("action", action)
    .eq("target_id", targetId);
  return data ?? [];
}

export async function emailRows(appointmentId: string) {
  const { data } = await db.from("appointment_emails").select("event").eq("appointment_id", appointmentId);
  return (data ?? []).map((r) => r.event as string);
}

export async function setSetting(patch: Record<string, unknown>): Promise<() => Promise<void>> {
  const { data: before } = await db.from("site_settings").select(Object.keys(patch).join(",")).maybeSingle();
  const { error } = await db.from("site_settings").update(patch).not("id", "is", null);
  if (error) throw new Error(`could not set ${Object.keys(patch).join(",")}: ${error.message}`);
  return async () => {
    await db.from("site_settings").update((before ?? {}) as Record<string, unknown>).not("id", "is", null);
  };
}

/**
 * Puts every therapist except `keepIds` on leave, so a case about "exactly
 * one eligible therapist" is about the fixtures it built rather than about
 * whoever else the project holds. Returns the function that puts them back
 * (only the ones this call moved).
 */
export async function isolateTherapists(keepIds: string[]): Promise<() => Promise<void>> {
  const { data } = await db
    .from("profiles")
    .select("id, on_leave")
    .eq("role", "therapist")
    .or("on_leave.is.null,on_leave.eq.false");
  const moved = (data ?? []).map((r) => r.id as string).filter((id) => !keepIds.includes(id));
  if (moved.length) {
    const { error } = await db.from("profiles").update({ on_leave: true }).in("id", moved);
    if (error) throw new Error(`could not isolate the fixtures: ${error.message}`);
  }
  return async () => {
    if (moved.length) await db.from("profiles").update({ on_leave: false }).in("id", moved);
  };
}
