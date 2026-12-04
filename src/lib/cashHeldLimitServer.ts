import "server-only";
import { createClient } from "@/lib/supabase/server";
import { normaliseCashLimitPaise } from "@/lib/cashHeldLimit";

/**
 * How much of the clinic's cash this therapist is holding, and the limit the
 * clinic has set (cashHeldLimit.ts). Read with the therapist's own session, so
 * it is only ever their own visits. `null` when either read fails: a prompt we
 * could not compute is no prompt, never a wrong one.
 */
export async function readTherapistCashHeld(
  therapistId: string
): Promise<{ heldPaise: number; limitPaise: number | null } | null> {
  const supabase = await createClient();
  const [{ data: rows, error }, { data: settings, error: settingsError }] = await Promise.all([
    supabase
      .from("appointments")
      .select("cash_collected_amount_paise")
      .eq("therapist_id", therapistId)
      .not("cash_collected_at", "is", null)
      .is("cash_remitted_at", null)
      .limit(1000),
    supabase.from("site_settings").select("therapist_cash_limit_paise").maybeSingle(),
  ]);
  if (error) return null;
  const heldPaise = (rows ?? []).reduce((sum, r) => sum + (Number(r.cash_collected_amount_paise) || 0), 0);
  // A missing column or unreadable setting is "no limit", never a made-up one.
  const limitPaise = settingsError
    ? null
    : normaliseCashLimitPaise((settings as { therapist_cash_limit_paise?: unknown } | null)?.therapist_cash_limit_paise);
  return { heldPaise, limitPaise };
}
