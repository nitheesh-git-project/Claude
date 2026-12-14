import { createPublicClient } from "@/lib/supabase/public";
import SectionNav, { type SectionNavItem } from "@/components/SectionNav";
import ClinicStructuredData from "@/components/system/ClinicStructuredData";
import Section from "@/components/marketing/Section";
import ExploreGrid from "@/components/marketing/ExploreGrid";
import ClosingCta from "@/components/marketing/ClosingCta";
import { RealBenefitsList, SubHeading } from "@/components/marketing/WhyChooseUs";
import type { PublicTestimonial } from "@/components/marketing/Testimonials";
import HomeMixMarker from "@/components/home/mix/HomeMixMarker";
import ConditionPicker, { type PickerCondition } from "@/components/home/mix/ConditionPicker";
import NumbersBand from "@/components/home/mix/NumbersBand";
import MixSteps, { type MixStep } from "@/components/home/mix/MixSteps";
import ProgressCard from "@/components/home/mix/ProgressCard";
import StoryBubbles from "@/components/home/mix/StoryBubbles";
import HomeFaq from "@/components/home/mix/HomeFaq";
import { loadCategorySlugs } from "@/lib/categorySlugsServer";
import { categoryLinkKey, categoryServiceOption } from "@/lib/serviceOptions";
import { readEnabledIntakeSpecialties, readHomeVisitOffer } from "@/lib/homeVisitFlag";
import { homeVisitBookable, listPlaces } from "@/lib/homeVisitOffer";
import { readPublicContact } from "@/lib/publicContact";
import { readPublicTeam } from "@/lib/publicTeam";
import { readPublicSectionVisibility } from "@/lib/publicSectionVisibilityServer";
import { consentedPublicTestimonials } from "@/lib/testimonialTrust";
import { readConsentedStoryIds } from "@/lib/testimonialConsentServer";
import { enabledShowcaseProfiles } from "@/lib/healthProfileShowcase";
import { homeConnectors } from "@/lib/marketingNav";
import { MIN_PUBLIC_RATINGS, ratingCountLabel } from "@/lib/publicRatings";
import { closingSessionLine, durationRangeLabel, oneToOneLine } from "@/lib/sessionLengthCopy";
import { homeFigures, pickHeroConditions } from "@/lib/homeMix";
import { readPublicFaqs } from "@/lib/publicFaqsServer";
import { adminScreenHref } from "@/lib/adminNav";
import { allHomeClipsReady, homeClipFor } from "@/lib/homeClips";

/** How many of /faq's answers lead "Before you book". */
const HOME_FAQ_COUNT = 4;

/**
 * The new home page ("My Mix", `site_settings.home_variant = 'mix'`), the
 * order the owner assembled on the design canvas:
 *
 *   What hurts? picker -> numbers -> how it works -> progress card ->
 *   what changes for you -> stories -> before you book -> closing band ->
 *   explore. (Footer and the phone's bottom bar are the layout's.)
 *
 * Everything on it is live: conditions, prices and lengths from the
 * catalogue; figures only when real (homeFigures); stories only with
 * consent; answers from /faq; home visits only while bookable. Sections
 * with nothing real to show are not drawn, and the rail lists only the ones
 * that are, in page order.
 *
 * `preview` is the admin preview (/home-preview): it adds a banner saying
 * so, and draws the video slots that are still to be filled. The live page
 * never shows an empty slot: it lays the steps beside their clips only once
 * all three are in (homeClips.ts).
 */
export default async function MixHome({ preview = false }: { preview?: boolean }) {
  const supabase = createPublicClient();

  // The catalogue, then each migration-dependent column in its own read, so
  // a database a step behind loses that column's detail and nothing else --
  // the same convention as the current home page.
  const { data: categories } = await supabase
    .from("treatment_categories")
    .select("id, title, description, points, price_paise, duration_minutes")
    .eq("active", true)
    .order("display_order", { ascending: true })
    .order("id", { ascending: true });
  const rows = categories ?? [];

  const [{ data: images }, { data: focals }, { data: featured }, slugById] = await Promise.all([
    supabase.from("treatment_categories").select("id, image_url"),
    supabase.from("treatment_categories").select("id, image_focal_x, image_focal_y"),
    supabase.from("treatment_categories").select("id, featured"),
    loadCategorySlugs(supabase),
  ]);
  const imageById = new Map((images ?? []).map((r) => [r.id, r.image_url as string | null]));
  const focalById = new Map(
    (focals ?? []).map((r) => [r.id, { image_focal_x: r.image_focal_x, image_focal_y: r.image_focal_y }])
  );
  const featuredById = new Map((featured ?? []).map((r) => [r.id, r.featured as boolean | null]));

  const { shown, hasMore } = pickHeroConditions(
    rows.map((c) => ({ ...c, featured: featuredById.get(c.id) ?? false, image_url: imageById.get(c.id) ?? null }))
  );
  const conditions: PickerCondition[] = shown.map((c) => {
    const option = categoryServiceOption({
      ...c,
      slug: slugById.get(c.id) ?? null,
      ...(focalById.get(c.id) ?? {}),
    });
    return {
      id: c.id,
      linkKey: categoryLinkKey({ id: c.id, slug: slugById.get(c.id) ?? null }),
      title: c.title,
      description: option.summary,
      points: option.points,
      pricePaise: c.price_paise,
      lengthLabel: durationRangeLabel([c]),
      imageUrl: option.imageUrl,
      focalX: option.focalX,
      focalY: option.focalY,
    };
  });

  const offer = await readHomeVisitOffer();
  const homeVisitEnabled = homeVisitBookable(offer);

  const [{ hasTeam }, sectionsShown, enabledSpecialties, faqs, teamCount, ratingSummary, contact] = await Promise.all([
    readPublicTeam(),
    readPublicSectionVisibility(),
    readEnabledIntakeSpecialties(),
    readPublicFaqs(),
    // A failed count is "unknown", and an unknown figure is left out.
    (async () => {
      const { count, error } = await supabase
        .from("public_therapist_profiles")
        .select("full_name", { count: "exact", head: true });
      return error ? null : count;
    })(),
    (async () => {
      const { data } = await supabase.from("public_rating_summary").select("avg_rating, rating_count").maybeSingle();
      return data ? { avg: Number(data.avg_rating), count: Number(data.rating_count) } : null;
    })(),
    readPublicContact(),
  ]);

  const figures = homeFigures({
    rating: ratingSummary,
    minRatings: MIN_PUBLIC_RATINGS,
    teamCount,
    conditionCount: rows.length,
    sessionLength: durationRangeLabel(rows),
    ratingLabel: ratingCountLabel,
  });

  // Consented stories only, never the seeded samples; two at most.
  let stories: PublicTestimonial[] = [];
  if (sectionsShown.testimonials) {
    const [{ data: testimonialRows }, consentedIds, { data: avatars }] = await Promise.all([
      supabase
        .from("testimonials")
        .select("id, patient_name, quote, rating, condition_label")
        .eq("active", true)
        .order("display_order", { ascending: true })
        .order("id", { ascending: true })
        .limit(50),
      readConsentedStoryIds(supabase),
      supabase.from("testimonials").select("id, avatar_url"),
    ]);
    const avatarById = new Map((avatars ?? []).map((r) => [r.id, r.avatar_url as string | null]));
    stories = consentedPublicTestimonials(testimonialRows, consentedIds)
      .slice(0, 2)
      .map((t) => ({ ...t, avatar_url: avatarById.get(t.id) ?? null }));
  }

  const showcaseProfiles = enabledShowcaseProfiles(enabledSpecialties);
  const connectors = homeConnectors(homeVisitEnabled, hasTeam);
  const homeFaqs = faqs.rows.slice(0, HOME_FAQ_COUNT);

  const steps: MixStep[] = [
    {
      n: 1,
      title: "Book in a few minutes",
      bullets: [
        homeVisitEnabled ? "Video or home visit, in your timezone" : "A video session, in your timezone",
        "Pay by UPI, price shown first",
        "Attach scans; they're read before you meet",
      ],
      video: { code: "V7", label: "Booking on a phone" },
      clip: homeClipFor("V7"),
      tone: "slate",
    },
    {
      n: 2,
      title: "Get assessed, one-to-one",
      bullets: [
        oneToOneLine(rows).replace(/\.$/, ""),
        "They check how you move and find the cause",
        "You leave knowing what to do next",
      ],
      video: { code: "V5", label: "Assessment close-up" },
      clip: homeClipFor("V5"),
      tone: "mint",
    },
    {
      n: 3,
      title: "Follow your plan, see your progress",
      bullets: [
        "Your exercise plan, built for your space",
        "Pain Map and pain score at every review",
        "A short summary after each session",
      ],
      video: { code: "V6", label: "Exercising at home" },
      clip: homeClipFor("V6"),
      tone: "teal",
    },
  ];

  // Page order, so the rail's arrow walks it top to bottom.
  const sectionNavItems: SectionNavItem[] = [
    { id: "what-hurts", label: "What Hurts?", icon: "fa-hand-holding-medical" },
    { id: "how-it-works", label: "How It Works", icon: "fa-route" },
    ...(showcaseProfiles.length > 0 ? [{ id: "progress", label: "Your Progress", icon: "fa-chart-line" }] : []),
    { id: "benefits", label: "What Changes", icon: "fa-heart-pulse" },
    ...(stories.length > 0 ? [{ id: "stories", label: "Patient Stories", icon: "fa-comment-dots" }] : []),
    ...(homeFaqs.length > 0 ? [{ id: "faq", label: "Before You Book", icon: "fa-circle-question" }] : []),
    { id: "get-started", label: "Book a Session", icon: "fa-rocket" },
    { id: "explore", label: "Explore the Site", icon: "fa-compass" },
  ];

  return (
    <>
      <HomeMixMarker />
      <ClinicStructuredData />
      <SectionNav items={sectionNavItems} />

      {preview && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-center text-sm text-amber-900" data-testid="home-preview-banner">
          <i className="fa-solid fa-eye mr-2" aria-hidden="true" />
          Preview of the new home page - only you can see it. Visitors see the current one.{" "}
          <a
            href={`${adminScreenHref("settings", "website", undefined, "public")}#public-home-page`}
            className="font-semibold underline underline-offset-2"
          >
            Back to Settings
          </a>
        </div>
      )}

      <ConditionPicker
        conditions={conditions}
        homeVisitBookable={homeVisitEnabled}
        homeVisitPlace={listPlaces(offer.cities) || null}
        whatsappHref={contact.whatsapp}
        hasMore={hasMore}
        subtitle={
          conditions.length > 0
            ? "Pick one. You'll see what the physio works on, then book."
            : "Book a licensed physiotherapist, one-to-one."
        }
      />

      <NumbersBand figures={figures} />

      <MixSteps steps={steps} showVideos={preview || allHomeClipsReady()} />

      <ProgressCard profiles={showcaseProfiles} />

      <Section id="benefits" tone="tint">
        <SubHeading eyebrow="The real benefits" title="What changes for you" />
        <RealBenefitsList compact />
      </Section>

      <StoryBubbles stories={stories} />

      <HomeFaq faqs={homeFaqs} />

      <ClosingCta
        title="Start with one assessment."
        body={closingSessionLine(rows)}
        primary={{ href: "/book", label: "Book a video session", icon: "fa-calendar-check" }}
        secondary={
          homeVisitEnabled
            ? { href: "/book-home-visit", label: "Book a home visit" }
            : { href: "/how-it-works", label: "See how it works" }
        }
        photoId="cta-book"
        photoAlt="A patient on her sofa, laptop on her knees, smiling as she books her session on her phone"
      />

      <Section
        id="explore"
        tone="panel"
        eyebrow="Explore"
        title="The whole site, in one place"
        lede={`${connectors.length - 1} more pages, plus booking.`}
      >
        <ExploreGrid connectors={connectors} />
      </Section>
    </>
  );
}
