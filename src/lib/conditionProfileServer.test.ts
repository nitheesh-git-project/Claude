import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { saveIntakeDraft } from "@/lib/conditionProfileServer";

// A one-row stand-in for patient_condition_profiles: enough of the query
// builder for saveIntakeDraft, with the row changing under it on purpose.
type Row = Record<string, unknown> & { patient_id: string };

function fakeAdmin(row: Row | null) {
  const store = { row };
  const admin = {
    from: () => ({
      insert: async (values: Row) => {
        if (store.row) return { error: { code: "23505", message: "duplicate" } };
        store.row = values;
        return { error: null };
      },
      update: (values: Record<string, unknown>) => {
        const filters: [string, unknown][] = [];
        const chain = {
          eq: (key: string, value: unknown) => {
            filters.push([key, value]);
            return chain;
          },
          select: () => chain,
          maybeSingle: async () => {
            const hit = !!store.row && filters.every(([k, v]) => store.row![k] === v);
            if (hit) store.row = { ...store.row!, ...values };
            return { data: hit ? { patient_id: store.row!.patient_id } : null, error: null };
          },
        };
        return chain;
      },
    }),
  };
  return { store, admin: admin as unknown as Parameters<typeof saveIntakeDraft>[0] };
}

const DRAFT = { draft_data: { pain_location: "Knee" }, draft_saved_by_role: "therapist" };

describe("saveIntakeDraft", () => {
  it("opens the row as a draft when there is none", async () => {
    const { admin, store } = fakeAdmin(null);
    expect(await saveIntakeDraft(admin, "p", { exists: false, updatedAt: null, status: "not_started" }, DRAFT)).toEqual({ status: "saved" });
    expect(store.row).toMatchObject({ patient_id: "p", status: "draft", ...DRAFT });
  });

  it("never puts back to draft a profile that was submitted while it was on its way", async () => {
    // Read before anything was on file; the submission landed first.
    const first = fakeAdmin({ patient_id: "p", status: "active", updated_at: "t2", draft_data: null });
    expect(await saveIntakeDraft(first.admin, "p", { exists: false, updatedAt: null, status: "not_started" }, DRAFT)).toEqual({ status: "superseded" });
    expect(first.store.row).toMatchObject({ status: "active", draft_data: null });
    // Read as a draft; the submission moved updated_at.
    const second = fakeAdmin({ patient_id: "p", status: "active", updated_at: "t2", draft_data: null });
    expect(await saveIntakeDraft(second.admin, "p", { exists: true, updatedAt: "t1", status: "draft" }, DRAFT)).toEqual({ status: "superseded" });
    expect(second.store.row).toMatchObject({ status: "active", draft_data: null });
  });

  it("keeps a live profile's status when its owner starts an edit", async () => {
    const { admin, store } = fakeAdmin({ patient_id: "p", status: "active", updated_at: "t1", draft_data: null });
    expect(await saveIntakeDraft(admin, "p", { exists: true, updatedAt: "t1", status: "active" }, DRAFT)).toEqual({ status: "saved" });
    expect(store.row).toMatchObject({ status: "active", ...DRAFT });
  });
});
