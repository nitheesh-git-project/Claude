import type { createAdminClient } from "@/lib/supabase/admin";
import {
  AUTO_RESOLVING_RULES,
  resolutionFor,
  resolvedNote,
  type ResolvableSession,
} from "@/lib/riskCases";

type AdminClient = ReturnType<typeof createAdminClient>;

// The sweep's first step: close the Risk cases whose cause has been fixed.
// Its own module, apart from riskDetectors, so it carries no server-only
// import and the e2e spec can drive it directly rather than wait out the
// sweep's five-minute interval.

const RESOLVE_BATCH = 200;

/**
 * Closes the open signals whose cause has since been fixed.
 *
 * For each open or reviewing signal of a rule in AUTO_RESOLVING_RULES, the
 * signal's own session is read again and resolutionFor decides, with the
 * rule's own threshold, whether the condition still holds. When it does not,
 * the signal moves to 'resolved' with a compare-and-set on its status (an
 * admin closing it at the same moment wins), and a review row with no
 * reviewer records what fixed it -- so the case's history says "Resolved
 * automatically: It now has a payment recorded." rather than going quiet.
 *
 * Never throws; a failure here only means the case stays open until the next
 * sweep or a person closes it.
 */
export async function resolveFixedSignals(admin: AdminClient): Promise<number> {
  try {
    const { data: signals, error } = await admin
      .from("risk_signals")
      .select("id, rule_key, subject_id, status")
      .in("rule_key", [...AUTO_RESOLVING_RULES])
      .eq("subject_kind", "appointment")
      .in("status", ["open", "reviewing"])
      .order("detected_at", { ascending: true })
      .limit(RESOLVE_BATCH);
    if (error || !signals || signals.length === 0) return 0;

    const { data: ruleRows } = await admin
      .from("risk_rules")
      .select("rule_key, config")
      .in("rule_key", [...AUTO_RESOLVING_RULES]);
    const configs = new Map<string, Record<string, unknown>>(
      (ruleRows ?? []).map((r) => [r.rule_key as string, (r.config ?? {}) as Record<string, unknown>])
    );

    const ids = [...new Set(signals.map((s) => s.subject_id as string))];
    const { data: rows, error: rowsError } = await admin
      .from("appointments")
      .select(
        "id, status, slot_time, completed_at, payment_status, payment_terms, package_purchase_id, home_visit_purchase_id, cash_collected_at"
      )
      .in("id", ids);
    // A failed read is "could not check", never "the session is gone".
    if (rowsError || !rows) return 0;
    const byId = new Map(rows.map((r) => [r.id as string, r as unknown as ResolvableSession]));

    let resolved = 0;
    for (const signal of signals) {
      const reason = resolutionFor(
        signal.rule_key as string,
        byId.get(signal.subject_id as string) ?? null,
        configs.get(signal.rule_key as string) ?? {}
      );
      if (!reason) continue;
      const { data: claimed, error: claimError } = await admin
        .from("risk_signals")
        .update({ status: "resolved" })
        .eq("id", signal.id)
        .in("status", ["open", "reviewing"])
        .select("id");
      if (claimError || !claimed || claimed.length === 0) continue;
      const { error: reviewError } = await admin.from("risk_reviews").insert({
        signal_id: signal.id,
        reviewer_id: null,
        outcome: "resolved",
        note: resolvedNote(reason),
      });
      if (reviewError) {
        // A closed case with no word of why reads as tampering. Put it back.
        console.error("Risk auto-resolve could not record its reason", signal.id, reviewError);
        await admin.from("risk_signals").update({ status: signal.status }).eq("id", signal.id).eq("status", "resolved");
        continue;
      }
      resolved += 1;
    }
    return resolved;
  } catch (error) {
    console.error("Risk auto-resolve failed", error);
    return 0;
  }
}
