import type { Metadata } from "next";
import { createPublicClient } from "@/lib/supabase/public";
import TeamTherapistPopup, { type TeamTherapist } from "@/components/TeamTherapistPopup";
import SectionNav, { type SectionNavItem } from "@/components/SectionNav";
import PageHero from "@/components/marketing/PageHero";
import { SCENE_CLIPS } from "@/lib/sceneClips";
import Section from "@/components/marketing/Section";
import IconCard from "@/components/marketing/IconCard";
import ExploreSection from "@/components/marketing/ExploreSection";
import ClosingCta from "@/components/marketing/ClosingCta";
import { Stagger, StaggerItem } from "@/components/motion/primitives";
import { readHomeVisitBookable } from "@/lib/homeVisitFlag";
import { WHY_CHOOSE_US } from "@/lib/whyChooseUs";
import { Reveal } from "@/components/motion/primitives";

export const metadata: Metadata = {
  title: "Our Team",
  description:
    "Meet the licensed physiotherapists who deliver every session - tap a profile to read their background and request them for your booking.",
};

// No per-user content on this page - cache and revalidate on a timer
// instead of hitting Supabase on every single visit. Reads from the
// public_therapist_profiles view, which already excludes anything
// non-public (email, phone, etc.) - see schema.sql.
export const revalidate = 300;

// languages/public_display_note are new/migration-dependent columns on the
// public_therapist_profiles view (see schema.sql's Feature 38 section) --
// selecting them errors outright against the view's pre-migration column
// list (unlike a plain table, a view can't silently return null for a
// column it was never defined with), so this falls back to the original
// column list on error rather than breaking the whole page.
const FULL_SELECT =
  "id, full_name, credentials, specialization, years_experience, bio, languages, avatar_url, avg_rating, rating_count, public_display_note";
const BASE_SELECT =
  "id, full_name, credentials, specialization, years_experience, bio, avatar_url, avg_rating, rating_count";

// What choosing a specialist here actually does. Stated plainly because it is
// a request, not an assignment -- only the admin can see whether that
// therapist is free for your slot.
const HOW_CHOOSING_WORKS = [
  {
    icon: "fa-hand-pointer",
    title: "Tap a profile",
    body: "Background, credentials, languages.",
  },
  {
    icon: "fa-paper-plane",
    title: "Request them",
    body: "Your booking carries it through. A preference, not a slot.",
  },
  {
    icon: "fa-circle-check",
    title: "We confirm",
    body: "Free at your time? Yours. If not, an equal colleague.",
  },
];

export default async function TeamPage() {
  const supabase = createPublicClient();
  let { data: therapists } = await supabase
    .from("public_therapist_profiles")
    .select(FULL_SELECT)
    .order("full_name", { ascending: true })
    .returns<TeamTherapist[]>();
  if (!therapists) {
    const fallback = await supabase
      .from("public_therapist_profiles")
      .select(BASE_SELECT)
      .order("full_name", { ascending: true })
      .returns<TeamTherapist[]>();
    therapists = fallback.data;
  }

  const homeVisitEnabled = await readHomeVisitBookable();
  // The "tap a profile" wording is only true when there are profiles to tap.
  const hasTherapists = !!therapists && therapists.length > 0;

  // The credentials point, moved here from /mission: this is the page where
  // a visitor is judging who will treat them. One copy, in whyChooseUs.ts.
  const qualified = WHY_CHOOSE_US.find((item) => item.key === "physios");

  const sectionNavItems: SectionNavItem[] = [
    ...(qualified ? [{ id: "qualified", label: "Qualified", icon: "fa-id-badge" }] : []),
    { id: "the-team", label: "The Team", icon: "fa-user-doctor" },
    ...(hasTherapists ? [{ id: "choosing", label: "Choosing One", icon: "fa-hand-pointer" }] : []),
    { id: "explore", label: "Explore the Site", icon: "fa-compass" },
    { id: "get-started", label: "Book a Session", icon: "fa-calendar-check" },
  ];

  return (
    <>
      <SectionNav items={sectionNavItems} />

      <PageHero
        eyebrow="Our team"
        // The clip shows a whole team, so the words say how you meet it: one
        // of them, chosen by you, every session ("no rotating pool" under a
        // crowd read as a contradiction).
        title={"One team. One\u00a0physio who stays with you."}
        // Picking here is a request, not a booking (see "Choosing a
        // specialist"), and an empty roster has nobody to pick.
        subtitle={
          hasTherapists
            ? "Request one below when you book. Then it's the same physio, every session."
            : "We match you with one when you book. Then it's the same physio, every session."
        }
        primary={{ href: "/book", label: "Book a video session", icon: "fa-calendar-check" }}
        secondary={hasTherapists ? { href: "#the-team", label: "Meet the physios" } : undefined}
        clip={SCENE_CLIPS["hero-team"]}
        overlay={{
          icon: "fa-id-badge",
          title: "Licensed, every one",
          body: hasTherapists ? "Credentials on every profile." : "Every physiotherapist is checked before they see a patient.",
        }}
      />

      {qualified && (
        <Section id="qualified" tone="tint" eyebrow="Qualified, every one" title={qualified.title}>
          <Reveal>
            <div className="mx-auto flex max-w-3xl flex-col gap-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-start sm:p-8">
              <span className="flex h-12 w-12 flex-none items-center justify-center rounded-2xl bg-teal-700 text-lg text-white shadow-sm">
                <i aria-hidden="true" className={`fa-solid ${qualified.icon}`} />
              </span>
              <div className="min-w-0">
                <p className="font-display text-lg font-semibold leading-snug text-slate-900">{qualified.line}</p>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{qualified.detail}</p>
              </div>
            </div>
          </Reveal>
        </Section>
      )}

      <Section
        id="the-team"
        eyebrow="Meet the specialists"
        title="Who you will be working with"
        lede={hasTherapists ? "Tap a profile. Request them when you book." : "You are matched with a physiotherapist when you book."}
      >
        {!therapists || therapists.length === 0 ? (
          <p className="py-12 text-center text-sm text-slate-500">
            Our specialist roster is being updated - check back shortly.
          </p>
        ) : (
          <TeamTherapistPopup therapists={therapists} />
        )}
      </Section>

      {hasTherapists && (
      <Section
        id="choosing"
        tone="tint"
        eyebrow="Choosing a specialist"
        title="What picking someone here does"
        lede="A request, not a booking. We confirm who is free."
      >
        <Stagger className="grid gap-5 md:grid-cols-3">
          {HOW_CHOOSING_WORKS.map((item) => (
            <StaggerItem key={item.title} className="h-full">
              <IconCard icon={item.icon} title={item.title} body={item.body} />
            </StaggerItem>
          ))}
        </Stagger>
      </Section>
      )}

      <ExploreSection current="team" homeVisitEnabled={homeVisitEnabled} />

      <ClosingCta
        title="Book the specialist you picked."
        body="Or book the standard assessment and we will match you."
        primary={{ href: "/book", label: "Book a video session", icon: "fa-calendar-check" }}
        secondary={{ href: "/conditions", label: "See what we treat" }}
        photoId="cta-team"
        photoAlt="A physiotherapist smiling at her laptop as a session begins"
      />
    </>
  );
}
