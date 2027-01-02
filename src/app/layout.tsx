import type { Metadata } from "next";
import { Suspense } from "react";
import localFont from "next/font/local";
import "./globals.css";
import Navbar from "@/components/Navbar";
import FarewellBanner from "@/components/FarewellBanner";
import Footer from "@/components/Footer";
import DebugNav from "@/components/DebugNav";
import ScrollHint from "@/components/ScrollHint";
import ScrollTopOnNavigate from "@/components/system/ScrollTopOnNavigate";
import PublicBookBar from "@/components/PublicBookBar";
import { SectionNavProvider } from "@/components/SectionNavContext";
import { getLayoutSettings } from "@/lib/siteSettingsCache";
import { devContactFromRow } from "@/lib/devReachout";
import { footerSocialLinks } from "@/lib/socialLinks";
import { DEFAULT_ADMIN_SETTINGS, parseAdminSettings } from "@/lib/adminSettings";
import { isDebugNavVisible } from "@/lib/debugNavVisible";
import SplashScreen from "@/components/system/SplashScreen";
import MotionProvider from "@/components/motion/MotionProvider";
import { loadHomeVisitSupply } from "@/lib/homeVisitFlag";
import { homeVisitBookable, resolveHomeVisitOffer } from "@/lib/homeVisitOffer";
import { publicContactLinks } from "@/lib/contactLinks";
import { readPublicTeam } from "@/lib/publicTeam";
import { isIndexableDeployment, siteOrigin, titleTemplate } from "@/lib/seo";
import RouteProgress from "@/components/system/RouteProgress";
import NavigationLoader from "@/components/system/NavigationLoader";
import DraftKeeper from "@/components/system/DraftKeeper";
import DeviceThemeFollower from "@/components/system/DeviceThemeFollower";
import { deviceThemeBootScript } from "@/lib/deviceTheme";
import { NAV_WIDTH_BOOT_SCRIPT } from "@/lib/navWidth";
import FormValidationChrome from "@/components/system/FormValidationChrome";
import ErrorAutoScroll from "@/components/system/ErrorAutoScroll";
import LinkProgress from "@/components/system/LinkProgress";
import NumericInputGuard from "@/components/system/NumericInputGuard";
import Analytics from "@/components/system/Analytics";
import VisitRecorder from "@/components/system/VisitRecorder";
import ToastViewport from "@/components/system/ToastViewport";
import OfflineBanner from "@/components/system/OfflineBanner";
import { ToastProvider } from "@/lib/toast";
import { PendingWorkProvider } from "@/lib/pendingWork";
import { PricingProvider, type PricingConfig } from "@/components/pricing/PricingProvider";
import { pricingPendingScript } from "@/lib/pricingPendingScript";
import { CLIP_BOOT_SCRIPT } from "@/lib/clipPlayback";
import { rowToPricing } from "@/lib/countryPricingServer";
import {
  DEFAULT_SPLASH_CONFIG,
  splashBootScript,
  type SplashConfig,
} from "@/lib/splashScreen";

// Inter for body copy - optimized for on-screen reading at small sizes,
// which matters here given how much clinical/pricing detail patients read.
// Plus Jakarta Sans for headings/display - geometric and confident without
// tipping into a cold "tech" register, which suits a healthcare brand.
//
// Both are self-hosted from files in this repo (src/app/fonts/, the Latin
// variable-weight cuts from Google Fonts, SIL Open Font License). They used
// to come through next/font/google, which downloads them at build time: when
// Google did not answer, the build failed - twice in one day, once on CI.
// A page load makes no runtime request to Google either way. display: "swap"
// means text paints immediately in the fallback and swaps once the file
// lands, rather than flashing invisible.
//
// These expose the raw families only. --font-sans / --font-display (the
// full stacks, fallbacks included) are composed from them in globals.css:
// if next/font wrote those names directly, a stylesheet declaring its own
// --font-sans would silently shadow the self-hosted family and quietly send
// everyone back to a system font.
const inter = localFont({
  src: "./fonts/inter-latin-var.woff2",
  variable: "--font-inter",
  weight: "100 900",
  display: "swap",
});
const jakarta = localFont({
  src: "./fonts/plus-jakarta-sans-latin-var.woff2",
  variable: "--font-jakarta",
  weight: "200 800",
  display: "swap",
});

const HOME_TITLE_LINE = "Physiotherapy by video or at home";
const SITE_META_DESCRIPTION =
  "One-to-one physiotherapy by video, or at your home. Licensed physiotherapists who watch how you move, then build your plan.";

/**
 * The tab title, link previews and indexing for every page (seo.ts).
 *
 * Pages set only their own name ("Conditions Treated") and the template adds
 * the clinic's name from Settings, so a rename reaches every tab. The read is
 * the same `getLayoutSettings()` the layout renders with, deduped within the
 * request, and an unreadable row falls back to the default name.
 *
 * Off the live site every page is `noindex, nofollow` on top of robots.txt
 * refusing crawlers: a Disallow stops crawling, not indexing a staging URL
 * that someone linked to.
 */
export async function generateMetadata(): Promise<Metadata> {
  const { brand: brandRow } = await getLayoutSettings();
  const { siteName } = parseAdminSettings(brandRow);
  const indexable = isIndexableDeployment(process.env);
  // Not the admin's tagline: that is display copy (set in capitals for the
  // splash and footer), and a search result needs to say what the clinic does.
  const homeTitle = `${siteName} | ${HOME_TITLE_LINE}`;
  return {
    metadataBase: new URL(siteOrigin(process.env)),
    title: { default: homeTitle, template: titleTemplate(siteName) },
    description: SITE_META_DESCRIPTION,
    applicationName: siteName,
    // No og:title / og:description here on purpose: Next fills both from
    // each page's own title and description, and a page that sets no
    // openGraph would otherwise inherit the home page's title whole. The
    // picture is opengraph-image.tsx.
    openGraph: { type: "website", siteName, locale: "en_IN" },
    twitter: { card: "summary_large_image" },
    ...(indexable ? {} : { robots: { index: false, follow: false } }),
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // On in every environment while the app is pre-launch - see
  // debugNavVisible.ts for why, and for the one kill switch.
  const showDebugNav = isDebugNavVisible();

  // Read together: the settings and who is published on /team (the nav and
  // footer drop "Our team" while the roster is empty).
  //
  // The home-visit supply (areas served, whether anything is priced) is read
  // in the same breath rather than after the switch is known: it is used
  // only when the switch is on, but waiting to find that out first put a
  // second round trip in front of every page in the app.
  const [layoutSettings, { hasTeam }, homeVisitSupply] = await Promise.all([
    getLayoutSettings(),
    readPublicTeam(),
    loadHomeVisitSupply().catch(() => ({ areas: [], hasPrice: null })),
  ]);

  // Brand & Contact Details (admin Site Content tab) -- the Navbar/Footer
  // used to hardcode these. Fetched here rather than in each component
  // since both need it and this is the one place they share: the root
  // layout. Public/anon client (no cookies()) so pages under this layout
  // can stay statically generated/ISR-cached; parseAdminSettings() already
  // degrades to the old hardcoded strings as defaults if the migration
  // adding these columns hasn't run yet.
  //
  // All five groups below are still five separate selects -- see
  // siteSettingsCache.ts for why a newer column must not be able to blank
  // the site name -- but they now run concurrently and the whole set is
  // cached under the `site-settings` tag. This layout wraps every page in
  // the app, so what used to be four serial Supabase round-trips before
  // first byte, on every single page load, is now usually none.
  const {
    brand: settingsRow,
    social: socialRow,
    homeVisit: homeVisitRow,
    farewell: farewellRow,
    splash: splashRow,
    devContact: devContactRow,
    pricing: pricingRow,
    themeMode,
  } = layoutSettings;
  // The developer credit under the footer's copyright. On unless an admin
  // switched it off -- and an unreadable row is "could not check", not "off".
  const devCreditEnabled = devContactFromRow(devContactRow).enabled;
  const brand = parseAdminSettings(settingsRow);
  // The footer's social icons -- only the networks the clinic has filled in,
  // and nothing at all on a database without the columns yet.
  const socialLinks = footerSocialLinks(socialRow);

  // Whether the Navbar shows its Home Visit link. Defaults to hidden when
  // the column doesn't exist yet, which is also the right answer for a
  // database that has never configured the feature.
  //
  // The switch alone is not "bookable": with no area served or nothing priced
  // the first step ("check my pincode") could only answer no, so the nav, the
  // footer and the sticky bar offer home visits only when all three hold
  // (homeVisitOffer.ts). The two extra reads happen only while the switch is
  // on, and are public ones the layout can make.
  const homeVisitSwitch = homeVisitRow?.home_visit_enabled === true;
  const homeVisitEnabled = homeVisitBookable(
    resolveHomeVisitOffer({
      enabled: homeVisitSwitch,
      ...(homeVisitSwitch ? homeVisitSupply : { areas: [], hasPrice: null }),
    })
  );
  // WhatsApp / call links for the menu and the sticky bar -- only numbers an
  // admin has actually filled in (the shipped placeholder is not a number).
  const contactLinks = publicContactLinks({
    whatsappNumber: brand.whatsappNumber,
    contactPhone: brand.contactPhone,
  });

  // How long the post-logout banner stays up.
  const farewellBannerSeconds =
    typeof farewellRow?.farewell_banner_seconds === "number"
      ? farewellRow.farewell_banner_seconds
      : DEFAULT_ADMIN_SETTINGS.farewellBannerSeconds;

  // The opening splash's four settings. Falls back to the defaults in
  // splashScreen.ts, which is what a database that has never configured the
  // greeting should get.
  const splash: SplashConfig = {
    enabled: splashRow?.splash_enabled ?? DEFAULT_SPLASH_CONFIG.enabled,
    // Blank (the default) means "follow the site name", so the greeting and
    // the navbar say the same thing unless an admin deliberately parts them.
    brandLine:
      typeof splashRow?.splash_brand_line === "string" && splashRow.splash_brand_line.trim()
        ? splashRow.splash_brand_line.trim()
        : brand.siteName,
    phrase:
      typeof splashRow?.splash_phrase === "string" && splashRow.splash_phrase.trim()
        ? splashRow.splash_phrase.trim()
        : DEFAULT_SPLASH_CONFIG.phrase,
    holdMs:
      typeof splashRow?.splash_hold_seconds === "number"
        ? Math.round(splashRow.splash_hold_seconds * 1000)
        : DEFAULT_SPLASH_CONFIG.holdMs,
    revisitAwayMs:
      typeof splashRow?.splash_revisit_minutes === "number"
        ? splashRow.splash_revisit_minutes * 60_000
        : DEFAULT_SPLASH_CONFIG.revisitAwayMs,
  };

  // Prices for visitors outside India (Catalog -> Countries & currency).
  // The same for everybody, so it can live in this cached layout; the
  // browser picks the visitor's own row. Rupees for everyone until the
  // master switch is on.
  const pricingConfig: PricingConfig = {
    internationalEnabled: pricingRow.settings?.international_pricing_enabled === true,
    pickerEnabled: pricingRow.settings?.country_picker_enabled !== false,
    homeVisitOutsideIndia: pricingRow.settings?.home_visit_outside_india === true,
    rows: pricingRow.rows.map(rowToPricing),
    debug: showDebugNav,
  };
  const pricingScript = pricingPendingScript(pricingConfig.internationalEnabled);
  // Light, dark, or the device (Settings -> Public Site -> Appearance).
  // Empty for light, so nothing can paint dark.
  const themeScript = deviceThemeBootScript(themeMode);

  return (
    // suppressHydrationWarning covers this one element's own attributes
    // (data-splash, data-theme from the appearance script and data-nav
    // from the side menu's):
    // the splash boot script below writes data-splash onto <html> before
    // React hydrates, so the server's markup and the live DOM legitimately
    // differ by that attribute. It does not reach any descendant, so a real
    // mismatch anywhere inside the page still warns.
    <html
      lang="en"
      // Next 16 no longer turns off globals.css's `scroll-behavior: smooth`
      // while it navigates; this asks it to, so a new page does not glide in
      // from the old page's scroll position (ScrollTopOnNavigate).
      data-scroll-behavior="smooth"
      suppressHydrationWarning
      className={`h-full antialiased ${inter.variable} ${jakarta.variable}`}
    >
      <head>
        {/* Decides whether this load gets the brand splash, and does it
            before the browser paints. It has to be inline and blocking:
            an effect runs after first paint, so the greeting would drop
            on top of a site the visitor can already see. See
            src/lib/splashScreen.ts - the script, the CSS in globals.css
            and the component all read their keys and timings from there.
            Omitted entirely when an admin has switched the splash off, so
            nothing can set the attribute the CSS paints on. */}
        {splash.enabled && (
          <script dangerouslySetInnerHTML={{ __html: splashBootScript(splash) }} />
        )}
        {/* Hides prices until PricingProvider has formatted them in the
            visitor's currency, so a foreign visitor never sees the rupee
            figure the cached HTML carries. Only when local prices are on. */}
        {pricingScript && <script dangerouslySetInnerHTML={{ __html: pricingScript }} />}
        {/* Dark before the first paint on a dark device, when the admin has
            switched "follow the device" on -- an effect would flash the
            light page first. src/lib/deviceTheme.ts. */}
        {themeScript && <script dangerouslySetInnerHTML={{ __html: themeScript }} />}
        {/* The dashboards' side menu at the width this person left it, before
            the first paint. src/lib/navWidth.ts. */}
        <script dangerouslySetInnerHTML={{ __html: NAV_WIDTH_BOOT_SCRIPT }} />
        {/* The public site's clips autoplay straight from the HTML, before
            React loads; this holds them still for reduced motion and fades
            them in once moving. Tiny, and a no-op on pages without one.
            src/lib/clipPlayback.ts. */}
        <script dangerouslySetInnerHTML={{ __html: CLIP_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col bg-slate-50 text-slate-800 font-sans">
        {/* Always in the HTML, painted only when the script above says so -
            keeping the markup constant is what stops this being a
            hydration mismatch on every page. */}
        {splash.enabled && <SplashScreen config={splash} />}
        {/* Wraps everything, because the work being waited on outlives the
            control that started it: a button's own spinner is unmounted the
            moment its row is refreshed away, and a navigation has no button
            left at all. One counter at the root is the only place that can
            still be watching when the new HTML lands. */}
        <PendingWorkProvider>
          {/* Above every route, so a confirmation raised by a control
              survives the router.refresh() that control fires -- the tree
              underneath re-renders, this does not unmount. */}
          <ToastProvider>
          <MotionProvider>
          <PricingProvider config={pricingConfig}>
          <DeviceThemeFollower mode={themeMode} />
          <RouteProgress />
          {/* The word-roll loader over the content while the next page loads;
              under every nav and sidebar, so they stay in place. */}
          {/* Suspense: it reads the search params to know a navigation has
              landed, which opts its subtree into client rendering. */}
          <Suspense fallback={null}>
            <NavigationLoader offsetTop={showDebugNav} />
          </Suspense>
          {/* Every link reports itself, not only the ones written through
              ProgressLink or useRouter. useSearchParams inside it makes this
              subtree opt into client rendering, hence the Suspense -- the
              pages under it stay statically rendered. */}
          <Suspense fallback={null}>
            <LinkProgress />
          </Suspense>
          <ToastViewport />
          {/* No connection: one plain banner everywhere, and the guard that
              rewrites the browser's bare "Load failed" text. */}
          <OfflineBanner />
          {/* Google Analytics, after consent, public pages only. */}
          <Analytics />
          <VisitRecorder />
          {/* Replaces the browser's own grey validation bubble everywhere at
              once. One listener at the root rather than a change to every
              form, because `invalid` is fired by the browser on every
              control it refuses and no form has to opt in. */}
          <FormValidationChrome />
          {/* The same idea for errors the browser cannot see: a red banner that
              appears off-screen after a tap is scrolled into view. */}
          <ErrorAutoScroll />
          {/* A number box takes digits and nothing else. The browser's own
              type="number" also accepts e, E and +, and then reports the
              value as empty -- so one listener here rather than a rule each
              of the app's number boxes has to remember. */}
          <NumericInputGuard />
          {/* Every free-text box marked data-draft keeps what is typed on
              this device until it is sent (src/lib/textDrafts.ts). */}
          <DraftKeeper />
        {showDebugNav && <DebugNav />}
        <Navbar
          offsetTop={showDebugNav}
          siteName={brand.siteName}
          siteTagline={brand.siteTagline}
          homeVisitEnabled={homeVisitEnabled}
          contact={contactLinks}
          teamVisible={hasTeam}
        />
        <Suspense fallback={null}>
          <FarewellBanner autoDismissSeconds={farewellBannerSeconds} />
        </Suspense>
        {/* Wraps the page and the scroll cue together: the page's section
            rail publishes its section list here, and the cue below reads it
            to know where the next section starts. */}
        <SectionNavProvider>
          <main className="flex-grow">{children}</main>
          <Footer
            siteName={brand.siteName}
            siteDescription={brand.siteDescription}
            contactEmail={brand.contactEmail}
            whatsappNumber={brand.whatsappNumber}
            contactPhone={brand.contactPhone}
            footerCopyrightText={brand.footerCopyrightText}
            socialLinks={socialLinks}
            homeVisitEnabled={homeVisitEnabled}
            teamVisible={hasTeam}
            devCreditEnabled={devCreditEnabled}
          />
          <ScrollHint />
          <ScrollTopOnNavigate />
          <PublicBookBar homeVisitEnabled={homeVisitEnabled} contact={contactLinks} />
        </SectionNavProvider>
          </PricingProvider>
          </MotionProvider>
          </ToastProvider>
        </PendingWorkProvider>
      </body>
    </html>
  );
}
