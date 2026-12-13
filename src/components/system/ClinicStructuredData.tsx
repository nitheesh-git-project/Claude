import { DEFAULT_ADMIN_SETTINGS, parseAdminSettings } from "@/lib/adminSettings";
import { siteOrigin } from "@/lib/seo";
import { footerSocialLinks } from "@/lib/socialLinks";
import { getLayoutSettings } from "@/lib/siteSettingsCache";
import { clinicJsonLd, jsonLdScriptBody } from "@/lib/structuredData";

/**
 * The clinic's business details for search engines, from Settings -> Brand &
 * Contact Details. Rendered on the home page only -- it describes the
 * clinic, not a page. See src/lib/structuredData.ts for what is published
 * and what is deliberately left out.
 */
export default async function ClinicStructuredData() {
  let brand = DEFAULT_ADMIN_SETTINGS;
  let socialProfiles: string[] = [];
  try {
    const settings = await getLayoutSettings();
    brand = parseAdminSettings(settings.brand);
    // WhatsApp is a chat link, not a profile page about the clinic.
    socialProfiles = footerSocialLinks(settings.social)
      .filter((link) => link.platform !== "whatsapp")
      .map((link) => link.href);
  } catch {
    // Keep the defaults: the name and the site are still true.
  }
  const data = clinicJsonLd({
    origin: siteOrigin(process.env),
    siteName: brand.siteName,
    siteDescription: brand.siteDescription,
    contactEmail: brand.contactEmail,
    contactPhone: brand.contactPhone,
    socialProfiles,
  });
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScriptBody(data) }} />;
}
