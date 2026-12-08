import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * `site_settings.booking_hindi_enabled`: whether the booking wizard offers its
 * Hindi switch to visitors in India (bookingCopy.ts hindiOffered). Its own
 * query, so a database without the column yet costs this one switch rather
 * than every other setting. Null when it could not be read, so the admin
 * screen can say so instead of showing a guess as the saved value.
 */
export async function readBookingHindiEnabled(admin: SupabaseClient): Promise<boolean | null> {
  try {
    const { data, error } = await admin.from("site_settings").select("booking_hindi_enabled").maybeSingle();
    if (error) return null;
    const value = (data as { booking_hindi_enabled?: unknown } | null)?.booking_hindi_enabled;
    return typeof value === "boolean" ? value : null;
  } catch {
    return null;
  }
}
