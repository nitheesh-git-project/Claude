import { DEFAULT_ADMIN_SETTINGS, parseAdminSettings } from "@/lib/adminSettings";
import { securityTxt } from "@/lib/securityTxt";
import { siteOrigin } from "@/lib/seo";
import { getLayoutSettings } from "@/lib/siteSettingsCache";

// Re-built daily, which also keeps `Expires` rolling forward.
export const revalidate = 86400;

/** Where to report a security problem -- see src/lib/securityTxt.ts. */
export async function GET() {
  let brand = DEFAULT_ADMIN_SETTINGS;
  try {
    brand = parseAdminSettings((await getLayoutSettings()).brand);
  } catch {
    // The default address is the clinic's own and still true.
  }
  return new Response(
    securityTxt({ origin: siteOrigin(process.env), contactEmail: brand.contactEmail, now: new Date() }),
    { headers: { "Content-Type": "text/plain; charset=utf-8" } }
  );
}
