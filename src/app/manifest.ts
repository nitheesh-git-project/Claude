import type { MetadataRoute } from "next";
import { DEFAULT_ADMIN_SETTINGS, parseAdminSettings } from "@/lib/adminSettings";
import { manifestShortName } from "@/lib/seo";
import { getLayoutSettings } from "@/lib/siteSettingsCache";

// Re-read hourly so a renamed clinic reaches the home-screen label.
export const revalidate = 3600;

/**
 * What a phone uses when someone adds the site to their home screen: the
 * name under the icon, the icon itself and the colour of the bar.
 *
 * `display: "browser"` on purpose. "standalone" would open the site as an
 * app window with its own cookie jar on iPhones, and both Google sign-in and
 * a UPI payment hop out to another app and come back -- in a standalone
 * window that return can land in Safari instead, leaving the patient signed
 * out or mid-checkout in the wrong place. A home-screen shortcut that opens
 * the browser loses nothing a patient would notice.
 */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  let brand = DEFAULT_ADMIN_SETTINGS;
  try {
    brand = parseAdminSettings((await getLayoutSettings()).brand);
  } catch {
    // Keep the defaults -- never fail the build over a manifest.
  }
  return {
    name: brand.siteName,
    short_name: manifestShortName(brand.siteName),
    description: brand.siteDescription,
    start_url: "/",
    scope: "/",
    display: "browser",
    background_color: "#ffffff",
    theme_color: "#0f766e",
    lang: "en-IN",
    icons: [
      { src: "/brand/app-icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/app-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/brand/app-icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
