import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { pendingBlockedMessage, withdrawPendingChange } from "./conditionWithdraw";

// A tiny stand-in for the query builder: every method returns the builder, and
// awaiting it (or maybeSingle) resolves to whatever the script says for that
// table + operation.
type Script = {
  pending?: { data: unknown; error: unknown };
  deleted?: { data: unknown; error: unknown };
  restored?: { error: unknown };
};

function fake(script: Script) {
  const calls: string[] = [];
  const client = {
    from(table: string) {
      let op = "select";
      const b: Record<string, unknown> = {};
      const chain = () => b;
      b.select = chain;
      b.delete = () => {
        op = "delete";
        return b;
      };
      b.update = () => {
        op = "update";
        return b;
      };
      b.eq = chain;
      b.maybeSingle = async () => {
        calls.push(`${table}.${op}`);
        return script.pending ?? { data: null, error: null };
      };
      b.then = (resolve: (v: unknown) => unknown) => {
        calls.push(`${table}.${op}`);
        if (op === "delete") return resolve(script.deleted ?? { data: [], error: null });
        if (op === "update") return resolve(script.restored ?? { error: null });
        return resolve({ data: null, error: null });
      };
      return b;
    },
  };
  return { client: client as unknown as SupabaseClient, calls };
}

describe("withdrawPendingChange", () => {
  it("withdraws the sender's own pending change and puts the profile back to active", async () => {
    const { client, calls } = fake({
      pending: { data: { id: "r1", submitted_by: "me" }, error: null },
      deleted: { data: [{ id: "r1" }], error: null },
    });
    expect(await withdrawPendingChange(client, "patient", "me")).toEqual({ ok: true });
    expect(calls).toContain("patient_condition_profiles.update");
  });

  it("says there is nothing to withdraw", async () => {
    const { client } = fake({});
    expect(await withdrawPendingChange(client, "patient", "me")).toEqual({ ok: false, reason: "nothing_pending" });
  });

  it("refuses a change somebody else sent, and touches nothing", async () => {
    const { client, calls } = fake({ pending: { data: { id: "r1", submitted_by: "someone-else" }, error: null } });
    expect(await withdrawPendingChange(client, "patient", "me")).toEqual({ ok: false, reason: "not_yours" });
    expect(calls.some((c) => c.endsWith(".delete") || c.endsWith(".update"))).toBe(false);
  });

  it("refuses when an admin decided it between the read and the delete, and leaves the profile alone", async () => {
    const { client, calls } = fake({
      pending: { data: { id: "r1", submitted_by: "me" }, error: null },
      deleted: { data: [], error: null },
    });
    expect(await withdrawPendingChange(client, "patient", "me")).toEqual({ ok: false, reason: "already_reviewed" });
    expect(calls).not.toContain("patient_condition_profiles.update");
  });

  it("a failed read is 'unreadable', never 'nothing pending'", async () => {
    const { client } = fake({ pending: { data: null, error: { message: "down" } } });
    const out = await withdrawPendingChange(client, "patient", "me");
    expect(out).toMatchObject({ ok: false, reason: "unreadable" });
  });

  it("reports a profile that could not be moved back", async () => {
    const { client } = fake({
      pending: { data: { id: "r1", submitted_by: "me" }, error: null },
      deleted: { data: [{ id: "r1" }], error: null },
      restored: { error: { message: "nope" } },
    });
    expect(await withdrawPendingChange(client, "patient", "me")).toMatchObject({
      ok: false,
      reason: "profile_not_restored",
    });
  });
});

describe("pendingBlockedMessage", () => {
  it("names a therapist's change and says it clears on review", async () => {
    const { client } = fake({ pending: { data: { submitted_by_role: "therapist" }, error: null } });
    expect(await pendingBlockedMessage(client, "p")).toMatch(/therapist sent in a change/);
  });
  it("tells the patient their own change can be withdrawn", async () => {
    const { client } = fake({ pending: { data: { submitted_by_role: "patient" }, error: null } });
    expect(await pendingBlockedMessage(client, "p")).toMatch(/Withdraw it/);
  });
  it("falls back to the plain sentence when it cannot tell", async () => {
    const { client } = fake({});
    expect(await pendingBlockedMessage(client, "p")).toMatch(/still being checked/);
  });
});
