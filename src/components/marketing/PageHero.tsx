import Image from "next/image";
import { Reveal, MotionButton } from "@/components/motion/primitives";
import { photo, type PhotoId } from "@/lib/marketingPhotos";
import HeroScrollCue from "@/components/marketing/HeroScrollCue";
import SceneClip from "@/components/marketing/SceneClip";
import type { SceneClip as Clip } from "@/lib/sceneClips";

/** `value` is a node so a price can be a `<Price>`, which follows the
 *  visitor's currency. */
export type HeroStat = { value: React.ReactNode; label: string };
export type HeroCta = { href: string; label: string; icon?: string };

/**
 * The opening screen of every public page.
 *
 * All seven pages share it so the site reads as one product rather than
 * seven landing pages - the previous version gave each page its own hero
 * shape, which is part of why moving between them felt like moving between
 * different sites.
 *
 * The photograph is the load-bearing part, not decoration: a visitor should
 * be able to tell what this page is about with the text blurred out. That is
 * why `photo` and `alt` are required rather than optional, and why the alt
 * text describes the care being delivered rather than naming the file.
 *
 * A page can open on a clip instead (`clip`, from `SCENE_CLIPS`): then the
 * hero is the clip, full bleed, filling the first screen, and the words sit
 * on it at the foot, over a dark scrim deep enough that every line passes
 * WCAG AA whatever frame is showing (VideoHero). Its still is in the server
 * HTML and fetched first, the clip starts from the HTML too, and the clip's
 * label is the alt text. Either a photograph or a clip, never both.
 */
type HeroMedia =
  | { photoId: PhotoId; alt: string; clip?: never }
  | { clip: Clip; photoId?: never; alt?: never };

export default function PageHero({
  eyebrow,
  title,
  subtitle,
  primary,
  secondary,
  stats,
  photoId,
  alt,
  clip,
  overlay,
  size = "default",
  extras,
  shortPhotoOnMobile = false,
  scrollCue = true,
}: {
  eyebrow: string;
  title: React.ReactNode;
  /** Under 25 words. The hero answers "what is this", not "everything". */
  subtitle: string;
  primary?: HeroCta;
  secondary?: HeroCta;
  stats?: HeroStat[];
  /** Small card floated over the photo - one fact, never a paragraph. */
  overlay?: { icon: string; title: string; body: string };
  size?: "default" | "large";
  /** Under the buttons: tappable chips, a "WhatsApp us" line, an inline
   *  pincode box. One short row, never a paragraph. */
  extras?: React.ReactNode;
  /** On a phone, crop the photograph to a short 16:9 band so the figures
   *  below it stay in the first screens. From lg it is the full photograph. */
  shortPhotoOnMobile?: boolean;
  /** A bobbing "scroll for more" arrow under the hero, on large screens only.
   *  On by default: every public page but the home page needs it (the home
   *  page has its own corner arrow and a much taller opening). */
  scrollCue?: boolean;
} & HeroMedia) {
  if (clip) {
    return (
      <VideoHero
        clip={clip}
        eyebrow={eyebrow}
        title={title}
        subtitle={subtitle}
        primary={primary}
        secondary={secondary}
        stats={stats}
        overlay={overlay}
        extras={extras}
        scrollCue={scrollCue}
      />
    );
  }
  const img = photo(photoId!);
  const large = size === "large";

  return (
    <div data-page-hero="" className="relative overflow-hidden border-b border-slate-100 bg-gradient-to-b from-teal-50/80 via-white to-white">
      {/* Two soft washes rather than the old animated orbs: the hero now
          carries a photograph, and moving shapes behind it competed with
          the one thing the visitor is meant to look at. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-32 -top-40 h-96 w-96 rounded-full bg-teal-200/30 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 top-32 h-80 w-80 rounded-full bg-emerald-100/40 blur-3xl"
      />

      <div
        // Copy column slightly wider than the photo: at 1280-1536px an even
        // split wrapped every hero headline onto an extra line.
        className={`relative mx-auto grid max-w-7xl items-center gap-8 px-4 sm:px-6 lg:grid-cols-[1.08fr_0.92fr] lg:gap-x-14 lg:gap-y-8 lg:px-8 ${
          large ? "py-12 sm:py-16 lg:py-20" : "py-12 sm:py-14 lg:py-20"
        }`}
      >
        {/* Three blocks in a grid rather than two columns: on a phone the
            order is words, photograph, figures (the photograph used to sit
            under the figures, a full screen below the buttons); from lg the
            figures return under the words and the photograph spans both. */}
        <Reveal className="lg:col-start-1 lg:row-start-1 lg:self-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-teal-200 bg-teal-50 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-teal-800">
            <span className="h-1.5 w-1.5 rounded-full bg-teal-500" />
            {eyebrow}
          </span>

          <h1
            // Sized so the home headline sits on three lines beside the
            // photograph from 1024px up; at 3.6rem it took four and pushed
            // the figures below the fold.
            className={`font-display mt-5 font-extrabold leading-[1.05] tracking-[-0.03em] text-slate-900 text-balance ${
              large
                ? "text-[2.25rem] sm:text-[3rem] xl:text-[3.25rem]"
                : "text-[2rem] sm:text-[2.6rem] xl:text-[2.9rem]"
            }`}
          >
            {title}
          </h1>

          <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
            {subtitle}
          </p>

          {(primary || secondary) && (
            <div className="mt-8 flex flex-wrap items-center gap-3">
              {primary && (
                <MotionButton href={primary.href} variant="primary">
                  {primary.icon && <i className={`fa-solid ${primary.icon}`} />}
                  {primary.label}
                </MotionButton>
              )}
              {secondary && (
                <MotionButton href={secondary.href} variant="secondary">
                  {secondary.icon && (
                    <i className={`fa-solid ${secondary.icon} text-teal-600`} />
                  )}
                  {secondary.label}
                </MotionButton>
              )}
            </div>
          )}

          {extras}

          {/* From lg the figures close the copy column (see the photograph's
              note); on a phone they follow the photograph instead. */}
          {stats && stats.length > 0 && (
            <div className="mt-8 hidden lg:block">
              <HeroStats stats={stats} />
            </div>
          )}
        </Reveal>

        {/* The photograph keeps its own landscape shape (a stretched crop lost
            the laptop, and every photo here has to show the screen) and is
            centred against the copy column, which from lg carries the
            figures too: the two columns are one pair, so the hero no longer
            ends on a gap under whichever side was shorter. */}
        <Reveal delay={0.12} className="lg:col-start-2 lg:row-start-1 lg:self-center">
          <div className="relative">
            <div className={`relative overflow-hidden rounded-[1.75rem] bg-slate-100 shadow-[0_24px_64px_-24px_rgba(15,23,42,0.35)] ring-1 ring-slate-900/5 ${
                shortPhotoOnMobile ? "aspect-[16/9] lg:aspect-auto" : ""
              }`}>
              <Image
                src={img}
                alt={alt ?? ""}
                // Preloaded, not lazy: this is the LCP element on every one
                // of these pages. `priority` is deprecated in Next 16.
                preload
                sizes="(max-width: 1024px) 100vw, 50vw"
                // The short phone/tablet band is a centre crop of a 4:3
                // photograph, which cut the laptop off: anchored lower, the
                // screen stays in frame with the face.
                className={`h-full w-full object-cover ${
                  shortPhotoOnMobile ? "object-[50%_68%] lg:object-center" : ""
                }`}
              />
            </div>

            {overlay && (
              <div className="absolute -bottom-5 left-4 right-4 rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-lg backdrop-blur sm:left-6 sm:right-auto sm:max-w-xs">
                <div className="flex items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                    <i className={`fa-solid ${overlay.icon} text-sm`} />
                  </span>
                  <div>
                    <p className="text-sm font-bold text-slate-900">{overlay.title}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                      {overlay.body}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </Reveal>

        {stats && stats.length > 0 && (
          <Reveal delay={0.06} className="lg:hidden">
            <HeroStats stats={stats} />
          </Reveal>
        )}
      </div>

      {/* Breathing room for the overlay card, which hangs past the photo. */}
      {overlay && <div className="h-6" />}

      {scrollCue && <HeroScrollCue />}
    </div>
  );
}

/**
 * The clip hero: the clip fills the first screen edge to edge (no card), and
 * the copy sits at its foot, left-aligned, white on a dark scrim.
 *
 * - Height: the first screen less the site's own bars (`.hero-video`,
 *   globals.css), so the words and the "See what's below" cue are always on
 *   it, and capped on very tall screens.
 * - From sm the words sit low on the clip, because its people are framed in
 *   its upper half: the scrim is deepest at the foot, under the copy, and
 *   almost clear over faces (`.hero-video-scrim`). Deep enough under the
 *   copy for AA contrast in any frame, plus a soft shadow on the headline.
 * - On a phone a clip that filled the screen's height showed one person of
 *   two: there the clip is a full-width band above the words, as tall as
 *   they leave, fading into the dark ground the words sit on.
 * - Pause/play is always on screen, top right, not only on hover: a clip
 *   this large is the page's background and must be stoppable (WCAG 2.2.2).
 * - The cue is white on the clip, and shows at every width: the clip fills
 *   the first screen on a phone too, so nothing below it shows.
 */
function VideoHero({
  clip,
  eyebrow,
  title,
  subtitle,
  primary,
  secondary,
  stats,
  overlay,
  extras,
  scrollCue,
}: {
  clip: Clip;
  eyebrow: string;
  title: React.ReactNode;
  subtitle: string;
  primary?: HeroCta;
  secondary?: HeroCta;
  stats?: HeroStat[];
  overlay?: { icon: string; title: string; body: string };
  extras?: React.ReactNode;
  scrollCue: boolean;
}) {
  return (
    <div data-page-hero="video" className="hero-video relative isolate flex flex-col overflow-hidden bg-[#03161a] text-white">
      {/* The clip. From sm it lies under the whole hero; on a phone it is the
          band above the words, taking whatever height they leave, so the
          crop stays wide enough for both people in the clip (filling a
          phone's full height left room for one). */}
      <div className="relative min-h-[12rem] flex-1 sm:absolute sm:inset-0 sm:min-h-0">
        <SceneClip clip={clip} priority variant="hero" />
        <div aria-hidden="true" className="hero-video-scrim pointer-events-none absolute inset-0 z-[1]" />
      </div>

      {/* Pointer events pass through the empty parts to the clip (a click
          there pauses it, as on every clip); the words and buttons take them. */}
      <div className="pointer-events-none relative z-[2] mx-auto -mt-6 flex w-full max-w-7xl flex-col justify-end px-4 sm:mt-0 sm:flex-1 sm:px-6 sm:pt-24 lg:px-8">
        {/* From lg the one-fact card sits at the right, level with the
            buttons, so the copy column stays short and low on the clip. */}
        <div className="lg:flex lg:items-end lg:justify-between lg:gap-10">
        <Reveal className="pointer-events-auto max-w-2xl">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-white backdrop-blur-sm">
            <span className="h-1.5 w-1.5 rounded-full bg-teal-300" />
            {eyebrow}
          </span>

          <h1 className="font-display mt-4 text-[2.25rem] font-extrabold leading-[1.05] tracking-[-0.03em] text-white text-balance [text-shadow:0_2px_24px_rgba(2,6,23,0.45)] sm:mt-5 sm:text-[3rem] xl:text-[3.5rem]">
            {title}
          </h1>

          <p className="mt-4 max-w-xl text-base leading-relaxed text-slate-100 sm:mt-5 sm:text-lg">{subtitle}</p>

          {(primary || secondary) && (
            <div className="mt-7 flex flex-wrap items-center gap-3">
              {primary && (
                <MotionButton href={primary.href} variant="primary">
                  {primary.icon && <i className={`fa-solid ${primary.icon}`} />}
                  {primary.label}
                </MotionButton>
              )}
              {secondary && (
                <MotionButton href={secondary.href} variant="secondary">
                  {secondary.icon && <i className={`fa-solid ${secondary.icon} text-teal-600`} />}
                  {secondary.label}
                </MotionButton>
              )}
            </div>
          )}

          {extras}

          {stats && stats.length > 0 && (
            <div className="mt-7">
              <HeroStats stats={stats} tone="glass" />
            </div>
          )}
        </Reveal>

        {overlay && (
          <Reveal delay={0.1} className="pointer-events-auto mt-6 flex max-w-sm shrink-0 items-start gap-3 rounded-2xl border border-white/20 bg-white/10 p-4 backdrop-blur lg:mt-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15 text-teal-200">
              <i className={`fa-solid ${overlay.icon} text-sm`} />
            </span>
            <div>
              <p className="text-sm font-bold text-white">{overlay.title}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-200">{overlay.body}</p>
            </div>
          </Reveal>
        )}
        </div>

        {scrollCue ? <HeroScrollCue tone="light" everywhere /> : <div className="h-10" />}
      </div>
    </div>
  );
}

/** The figures under a hero, as one strip of equal cells. */
function HeroStats({ stats, tone = "light" }: { stats: HeroStat[]; tone?: "light" | "glass" }) {
  // One strip of equal cells, so the figures read as one line. Columns
  // follow the count (the home page's third is a real rating, and there is
  // not always one to quote). Each cell is a reversed column -- dt before
  // dd, as a definition list requires, value drawn first -- and
  // `justify-end` is what keeps the values on one line: a reversed column
  // stacks from the bottom, so a label that wrapped lifted its own value
  // above the others, so a label may wrap onto a second line (at 390px a
  // third of the strip is too narrow for "Initial assessment", and cutting
  // it to "Initial assess..." hid the point). On a clip hero the strip is
  // glass: a white card there read as a grey slab over the video.
  const glass = tone === "glass";
  return (
    <dl
      className={`grid max-w-xl divide-x overflow-hidden rounded-2xl border shadow-sm backdrop-blur ${
        glass ? "divide-white/15 border-white/20 bg-white/10" : "divide-slate-200 border-slate-200 bg-white/80"
      } ${
        stats.length >= 3 ? "grid-cols-3" : "grid-cols-2"
      }`}
    >
      {stats.map((stat) => (
        <div
          key={stat.label}
          className="flex min-w-0 flex-col-reverse justify-end px-3 py-3 sm:px-5 sm:py-4"
        >
          <dt className={`mt-0.5 block text-xs font-medium leading-snug sm:text-sm ${glass ? "text-slate-200" : "text-slate-500"}`}>
            {stat.label}
          </dt>
          <dd className={`font-display block whitespace-nowrap text-lg font-bold leading-tight sm:text-2xl ${glass ? "text-white" : "text-slate-900"}`}>
            {stat.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
