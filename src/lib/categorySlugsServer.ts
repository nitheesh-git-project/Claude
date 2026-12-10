import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Every condition's readable link name (`treatment_categories.slug`), by id.
 *
 * Its own query, always: the column is newer than the rest of the table, so
 * a database without it yet loses the readable links -- every link falls back
 * to the id, which `/book` and `/book-home-visit` still read -- rather than
 * the list of things a patient can book. Never throws.
 */
export async function loadCategorySlugs(client: SupabaseClient): Promise<Map<string, string>> {
  try {
    const { data, error } = await client.from("treatment_categories").select("id, slug");
    if (error || !data) return new Map();
    return new Map(
      (data as { id: string; slug: string | null }[])
        .filter((row) => typeof row.slug === "string" && row.slug)
        .map((row) => [row.id, row.slug as string])
    );
  } catch {
    return new Map();
  }
}

/** The rows, each with its slug when it has one. */
export function withSlugs<T extends { id: string }>(rows: T[], slugs: Map<string, string>): (T & { slug: string | null })[] {
  return rows.map((row) => ({ ...row, slug: slugs.get(row.id) ?? null }));
}
