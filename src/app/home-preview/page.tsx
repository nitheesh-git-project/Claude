import type { Metadata } from "next";
import ClassicHome from "@/components/home/ClassicHome";
import MixHome from "@/components/home/mix/MixHome";
import { getAdminContext } from "@/lib/supabase/requireAdmin";
import { readHomeVariant } from "@/lib/homeVariantServer";

// Per request, never cached: what it shows depends on who is asking.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/**
 * What `/` shows while the home preview cookie is set (the proxy rewrites to
 * here; the address bar still says `/`). An active admin sees the new home
 * page, with the spots still waiting for a video marked; anybody else --
 * a copied cookie, a signed-out admin, someone who opens this path by hand
 * -- sees exactly the live home page, so nothing here reveals a preview, a
 * setting or the back office. See src/lib/homeVariant.ts.
 */
export default async function HomePreview() {
  const admin = await getAdminContext();
  if (admin) return <MixHome preview />;
  const variant = await readHomeVariant();
  return variant === "mix" ? <MixHome /> : <ClassicHome />;
}
