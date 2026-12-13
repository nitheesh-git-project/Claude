import ClassicHome from "@/components/home/ClassicHome";
import MixHome from "@/components/home/mix/MixHome";
import { readHomeVariant } from "@/lib/homeVariantServer";

// No per-user content - cached and revalidated on a timer instead of hitting
// Supabase on every visit. Saving the home page choice revalidates `/` at
// once (update-setting), so the switch never waits out this window.
export const revalidate = 300;

/**
 * The home page: the current one, or the redesign the owner assembled on the
 * design canvas ("My Mix"), whichever Settings -> Your website -> Public site
 * -> Home page says is live (`site_settings.home_variant`, read on its own;
 * unreadable means the current page). Only `/` changes -- every other page
 * is the same under both. An admin previews the new page on their own
 * browser at `/home-preview` (see src/lib/homeVariant.ts).
 */
export default async function Home() {
  const variant = await readHomeVariant();
  return variant === "mix" ? <MixHome /> : <ClassicHome />;
}
