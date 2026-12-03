import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_BOOKING_HORIZON_DAYS } from "@/lib/bookingHorizon";

/**
 * `site_settings.booking_horizon_days`, in its own read so a database without
 * the column yet keeps the default rather than failing the route that asked.
 */
export async function readBookingHorizonDays(admin: SupabaseClient): Promise<number> {
  try {
    const { data, error } = await admin.from("site_settings").select("booking_horizon_days").maybeSingle();
    const days = (data as { booking_horizon_days?: unknown } | null)?.booking_horizon_days;
    if (error || typeof days !== "number" || !Number.isInteger(days) || days < 1 || days > 365) {
      return DEFAULT_BOOKING_HORIZON_DAYS;
    }
    return days;
  } catch {
    return DEFAULT_BOOKING_HORIZON_DAYS;
  }
}
