import { cache } from "react";
import { createPublicClient } from "@/lib/supabase/public";
import { resolveHomeVariant, type HomeVariant } from "@/lib/homeVariant";

/**
 * The live home page. Its own read, never part of `SITE_SETTINGS_SELECT`:
 * `home_variant` is newer than every other column, and a database a step
 * behind must keep showing the current page rather than fail the whole
 * settings read. A failed read is "couldn't check", which means the current
 * page -- the new one goes live only on a value somebody saved.
 */
export const readHomeVariant = cache(async (): Promise<HomeVariant> => {
  try {
    const { data, error } = await createPublicClient()
      .from("site_settings")
      .select("home_variant")
      .maybeSingle();
    if (error) return "classic";
    return resolveHomeVariant((data as { home_variant?: unknown } | null)?.home_variant);
  } catch {
    return "classic";
  }
});
