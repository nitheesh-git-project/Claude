import "server-only";
import type { createAdminClient } from "@/lib/supabase/admin";
import { readAllRows } from "@/lib/supabase/readAllRows";
import { googleRequest } from "@/lib/googleApi";
import { loadGaWidget } from "@/lib/googleAnalyticsServer";
import { istDayStart } from "@/lib/statsBento";
import { DAY_MS } from "@/lib/statsBentoCommon";
import type { BAppt, BPayment } from "@/lib/statsBentoInputs";
import { WIDGET_RANGE, widgetFigures, widgetSheetConfig, widgetSheetRows, type WidgetRows } from "@/lib/statsWidget";

// Writes today's totals to the owner's private Google Sheet, which their phone
// widget reads (statsWidget.ts has what is counted and why it goes this way).
//
//   STATS_WIDGET_SHEET_ID              the sheet's id, from its address
//   STATS_WIDGET_ACCOUNT_EMAIL         a service account the sheet is shared with, as Editor
//   STATS_WIDGET_ACCOUNT_PRIVATE_KEY   its private key (PEM; "\n" may be escaped)
//
// All server-only. Any of them unset and nothing is read or written.

type AdminClient = ReturnType<typeof createAdminClient>;

const SCOPE = "https://www.googleapis.com/auth/spreadsheets";
const TIMEOUT_MS = 8_000;
const PAYMENT = "id, purpose, status, amount_paise, captured_amount_paise, refunded_paise, target_appointment_id, target_package_purchase_id, target_home_visit_purchase_id, patient_id, created_at, captured_at";
const CASH = "id, patient_id, visit_mode, pricing_country, discount_paise, category_id, promo_code_id, cash_collected_amount_paise, cash_collected_at";

async function readRows(admin: AdminClient, nowMs: number): Promise<WidgetRows> {
  const day = istDayStart(nowMs);
  const since = new Date(day - DAY_MS).toISOString();
  const all = async <T>(build: () => PromiseLike<{ data: unknown[] | null; error: unknown }>): Promise<T[] | null> => {
    try {
      const r = await readAllRows<T>(build as never);
      return r.error || r.truncated ? null : r.rows;
    } catch {
      return null;
    }
  };
  const [payments, appointments, razorpayRefunds, sessions] = await Promise.all([
    // Opened since yesterday, or paid since: a checkout opened earlier can be paid today.
    all<BPayment>(() => admin.from("payments").select(PAYMENT).or(`created_at.gte.${since},captured_at.gte.${since}`).order("id")),
    all<BAppt>(() => admin.from("appointments").select(CASH).gte("cash_collected_at", since).order("id")),
    all<NonNullable<WidgetRows["razorpayRefunds"]>[number]>(() =>
      admin.from("razorpay_refunds").select("amount_paise, status, appointment_id, patient_id, first_seen_at, processed_at, failed_at, gateway_created_at").or(`processed_at.gte.${since},first_seen_at.gte.${since}`).order("razorpay_refund_id")
    ),
    all<NonNullable<WidgetRows["sessions"]>[number]>(() =>
      admin.from("appointments").select("slot_time, status, payment_status, payment_terms").gte("slot_time", new Date(day).toISOString()).lt("slot_time", new Date(day + DAY_MS).toISOString()).order("id")
    ),
  ]);
  return { payments, appointments, razorpayRefunds, sessions };
}

/** One write of the sheet. "not-set-up" when the settings are missing; throws when Google refuses the write. */
export async function writeStatsWidget(admin: AdminClient, nowMs: number = Date.now()): Promise<"written" | "not-set-up"> {
  const config = widgetSheetConfig(process.env);
  if (!config) return "not-set-up";
  const [rows, ga] = await Promise.all([readRows(admin, nowMs), loadGaWidget(nowMs)]);
  await googleRequest(
    { kind: "service-account", email: config.email, key: config.key, scopes: [SCOPE] },
    {
      url: `https://sheets.googleapis.com/v4/spreadsheets/${config.sheetId}/values:batchUpdate`,
      method: "POST",
      // RAW: every value is kept as it is, so nothing is ever read as a formula or a date.
      data: { valueInputOption: "RAW", data: [{ range: WIDGET_RANGE, values: widgetSheetRows(widgetFigures(rows, ga, nowMs)) }] },
      timeout: TIMEOUT_MS,
    }
  );
  return "written";
}
