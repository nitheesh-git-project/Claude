import type { Metadata } from "next";
import SectionNav, { type SectionNavItem } from "@/components/SectionNav";
import PageHero from "@/components/marketing/PageHero";
import Section from "@/components/marketing/Section";
import StepStrip, { type Step } from "@/components/marketing/StepStrip";
import IconCard from "@/components/marketing/IconCard";
import ExploreSection from "@/components/marketing/ExploreSection";
import ClosingCta from "@/components/marketing/ClosingCta";
import { Stagger, StaggerItem } from "@/components/motion/primitives";
import {
  readEnabledIntakeSpecialties,
  readHomeVisitBookable,
  readOnlineBookingRules,
} from "@/lib/homeVisitFlag";
import { createPublicClient } from "@/lib/supabase/public";
import { oneToOneLine, refundWindowLine } from "@/lib/sessionLengthCopy";
import Link from "@/components/system/ProgressLink";
import TreatmentGoals from "@/components/marketing/TreatmentGoals";
import HealthProfileShowcase from "@/components/marketing/HealthProfileShowcase";
import { SCENE_CLIPS } from "@/lib/sceneClips";
import { enabledShowcaseProfiles } from "@/lib/healthProfileShowcase";

// No per-user content, and createPublicClient() never touches cookies(), so
// this caches and revalidates on a timer rather than hitting Supabase on
// every visit -- same as /home-visit and /conditions.
export const revalidate = 300;

export const metadata: Metadata = {
  title: "How It Works",
  description:
    "Four steps: book a slot, send your reports, meet your physiotherapist one-to-one, then follow the plan they build for you.",
};

/**
 * The four steps, as four photographs.
 *
 * Previously a scroll-driven scroller that revealed one step at a time. The
 * question this page is asked is "how long will this take and what do I have
 * to do?", and an answer you can only see one quarter of at a time is not an
 * answer. Bodies are one line each on purpose.
 */
function stepsFor(homeVisitEnabled: boolean, sessionLine: string): Step[] {
  return [
    {
      photoId: "step-book",
      alt: "A patient smiling as she books her session on her phone at home",
      title: "Book a slot",
      body: homeVisitEnabled
        ? "Video call or home visit. Your timezone, paid over UPI."
        : "A time in your own timezone, paid over UPI.",
    },
    {
      photoId: "reports",
      alt: "A physiotherapist studying a patient's X-ray on a tablet before the session",
      title: "Send your reports",
      body: "Attach your scans. They are read before you meet.",
    },
    {
      photoId: "step-assess",
      alt: "A physiotherapist smiling on the call, mid-assessment",
      title: "Get assessed",
      // The catalogue's own length, never a typed "an hour".
      body: `${sessionLine} They find the cause.`,
    },
    {
      photoId: "step-progress",
      alt: "A couple following their exercise plan on mats at home, laptop open between them",
      title: "Follow your plan",
      body: "Your exercise plan, and a short summary after each session.",
    },
  ];
}

// What keeps happening after session one -- the part that decides whether
// someone books a second time. One line each; the detail belongs on the page
// that owns it, which is what the connector strip at the foot is for.
function afterFirstSession(refundHours: number) {
  // "One therapist, all the way" was a third card here; it is a promise, and
  // /mission's "What every patient gets" already says it.
  return [
  {
    icon: "fa-rotate",
    title: "Reschedule yourself",
    body: refundWindowLine(refundHours),
  },
  {
    icon: "fa-hospital",
    title: "Referred by a hospital",
    body: "Your referral code carries across. They see your progress.",
  },
  ];
}

const SECTION_NAV_ITEMS: SectionNavItem[] = [
  { id: "the-steps", label: "The Four Steps", icon: "fa-route" },
  { id: "goals", label: "Treatment Goals", icon: "fa-bullseye" },
  { id: "health-profile", label: "Your Health Profile", icon: "fa-notes-medical" },
  { id: "after-the-first", label: "After Session One", icon: "fa-layer-group" },
  { id: "explore", label: "Explore the Site", icon: "fa-compass" },
  { id: "book-now", label: "Book Now", icon: "fa-calendar-check" },
];

export default async function HowItWorksPage() {
  // Every mention of home visits on this page is gated on the same flag the
  // booking route reads: describing a mode the clinic has switched off sends
  // people to a 404.
  const [homeVisitEnabled, enabledSpecialties, rules, lengthRows] = await Promise.all([
    readHomeVisitBookable(),
    readEnabledIntakeSpecialties(),
    // The notice and the refund window are admin settings; the session length
    // is the catalogue's. None of them is typed into this page.
    readOnlineBookingRules(),
    createPublicClient().from("treatment_categories").select("duration_minutes").eq("active", true),
  ]);
  const showcaseProfiles = enabledShowcaseProfiles(enabledSpecialties);
  // Bands alternate plain and tint. The health profile band is the one that
  // can be absent, and without it the two after it swap so no two tints meet.
  const hasProfile = showcaseProfiles.length > 0;

  return (
    <>
      <SectionNav
        items={
          hasProfile
            ? SECTION_NAV_ITEMS
            : SECTION_NAV_ITEMS.filter((item) => item.id !== "health-profile")
        }
      />

      <PageHero
        eyebrow="How it works"
        title="Booking to recovery, in four steps"
        // Says what the clip shows: a physiotherapist explaining a plan on a video call.
        subtitle="Pick a slot, meet your physio on video, then keep the plan."
        primary={{ href: "/book", label: "Book a video session", icon: "fa-calendar-check" }}
        secondary={{ href: "/faq", label: "Read common questions" }}
        clip={SCENE_CLIPS["hero-how-it-works"]}
        overlay={{
          icon: "fa-clock",
          title: "About two minutes",
          body: "To book your first session.",
        }}
      />

      <Section
        id="the-steps"
        eyebrow="The four steps"
        title="What happens, in order"
        lede="About a week, booking to written plan."
      >
        <StepStrip steps={stepsFor(homeVisitEnabled, oneToOneLine(lengthRows.data ?? []))} />
      </Section>

      {/* What the steps lead to, one kind of care at a time: a sweep from
          the first visit to the goal (TreatmentGoals). It lived on
          /conditions; it sits here, straight after the four steps, because
          "what happens" is the question this page answers. */}
      <Section
        id="goals"
        tone="tint"
        eyebrow="What treatment works towards"
        title="From your first visit to your goal"
      >
        <TreatmentGoals />
      </Section>

      {/* The profile a patient opens, per kind of care, and what it watches
          over a course -- shown through the real components with sample
          data. Only the condition types the clinic offers. */}
      {hasProfile && (
        <Section
          id="health-profile"
          eyebrow="Your health profile"
          title="Everything is tracked. All of it is yours to see."
          lede="A sample profile for each kind of care."
        >
          <HealthProfileShowcase profiles={showcaseProfiles} />
        </Section>
      )}

      <Section
        id="after-the-first"
        tone={hasProfile ? "tint" : "plain"}
        eyebrow="And after that"
        title="Recovery is a course, not one appointment"
      >
        <Stagger className="mx-auto grid max-w-4xl gap-5 md:grid-cols-2">
          {afterFirstSession(rules.refundHours).map((item) => (
            <StaggerItem key={item.title} className="h-full">
              <IconCard icon={item.icon} title={item.title} body={item.body} />
            </StaggerItem>
          ))}
        </Stagger>
        {/* The questions people hesitate over live on /faq, once; this page
            used to repeat four of them in its own words. */}
        <p className="mt-10 text-center">
          <Link
            href="/faq"
            className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal-800 underline-offset-4 hover:underline"
          >
            More questions? Read the FAQ
            <i aria-hidden="true" className="fa-solid fa-arrow-right text-xs" />
          </Link>
        </p>
      </Section>

      <ExploreSection current="how-it-works" homeVisitEnabled={homeVisitEnabled} />

      <ClosingCta
        id="book-now"
        title="Step one takes two minutes."
        body="Pick a slot. Your reports are read before you meet."
        primary={{ href: "/book", label: "Book a video session", icon: "fa-video" }}
        secondary={
          homeVisitEnabled
            ? { href: "/book-home-visit", label: "Book a home visit" }
            : undefined
        }
        photoId="cta-start"
        photoAlt="A patient at his kitchen table waving hello as his video session opens on the laptop"
      />
    </>
  );
}
