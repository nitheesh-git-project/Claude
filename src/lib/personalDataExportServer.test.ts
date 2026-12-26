import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadPersonalDataDoc } from "./personalDataExportServer";

/** A client that answers every read of a table with the rows given for it. */
function client(tables: Record<string, unknown[] | "fails">): SupabaseClient {
  return {
    from(table: string) {
      const rows = tables[table] ?? [];
      const answer = rows === "fails" ? { data: null, error: { message: "down" } } : { data: rows, error: null };
      const single = rows === "fails" ? answer : { data: rows[0] ?? null, error: null };
      const query: unknown = new Proxy(
        {},
        {
          get: (_t, key) => {
            if (key === "then") return (ok: (v: unknown) => unknown) => Promise.resolve(answer).then(ok);
            if (key === "single" || key === "maybeSingle") return () => Promise.resolve(single);
            return () => query;
          },
        }
      );
      return query;
    },
  } as unknown as SupabaseClient;
}

const TABLES = {
  profiles: [{ id: "p1", role: "patient", full_name: "Test Patient", email: "p@example.test", phone: null, created_at: "2026-12-01T04:00:00Z" }],
  appointments: [
    { slot_time: "2026-12-20T04:30:00Z", category_id: null, visit_mode: "home_visit", status: "cancelled", payment_status: "paid", amount_paid_paise: 150_000, session_code: "S1", razorpay_payment_id: null, refund_status: "processed", refund_amount_paise: 165_000, refund_id: "rfnd_A" },
    { slot_time: "2026-12-19T04:30:00Z", category_id: null, visit_mode: "online", status: "completed", payment_status: "paid", amount_paid_paise: 50_000, session_code: "S2", razorpay_payment_id: "pay_2", refund_status: null, refund_amount_paise: null, refund_id: null },
  ],
  payments: [
    { created_at: "2026-12-18T04:00:00Z", purpose: "home_visit_package", amount_paise: 165_000, captured_amount_paise: 165_000, refunded_paise: 0, razorpay_payment_id: "pay_1", status: "captured" },
    { created_at: "2026-12-17T04:00:00Z", purpose: "consultation", amount_paise: 50_000, captured_amount_paise: 50_000, refunded_paise: 0, razorpay_payment_id: "pay_2", status: "captured" },
  ],
  razorpay_refunds: [
    { razorpay_refund_id: "rfnd_A", razorpay_payment_id: "pay_1", amount_paise: 165_000, status: "processed", source: "app", processed_at: "2026-12-18T06:00:00Z" },
  ],
};

async function block(tables: Record<string, unknown[] | "fails">, heading: string) {
  const doc = await loadPersonalDataDoc(client(tables), "p1", "patient", { siteName: "Test", reference: "R1", generatedAtLabel: "today", contactEmail: "c@example.test" });
  return JSON.parse(JSON.stringify(doc)).sections.find((s: { heading: string }) => s.heading === heading).blocks[0];
}

describe("a patient's own data", () => {
  it("shows what was refunded on each payment", async () => {
    const { rows } = await block(TABLES, "Payments and refunds");
    expect(rows[0].slice(2)).toEqual(["Rs. 1,650", "Rs. 1,650", "Refunded"]);
    expect(rows[1].slice(2)).toEqual(["Rs. 500", "-", "Captured"]);
  });

  it("says the part could not be read when the refunds were not, rather than showing none", async () => {
    const answer = await block({ ...TABLES, razorpay_refunds: "fails" }, "Payments and refunds");
    expect(answer.kind).toBe("note");
    expect(answer.text).toContain("could not be read");
  });

  it("names a home visit as one", async () => {
    const { rows } = await block(TABLES, "Sessions");
    expect(rows.map((r: string[]) => r[2])).toEqual(["Home visit", "Video"]);
  });
});
