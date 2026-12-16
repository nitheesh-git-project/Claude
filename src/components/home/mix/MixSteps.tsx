import { AnimatedCard, Reveal, Stagger } from "@/components/motion/primitives";
import VideoSlot from "@/components/home/mix/VideoSlot";
import StepClip from "@/components/home/mix/StepClip";
import type { HomeClip } from "@/lib/homeClips";

type Step = {
  n: number;
  title: string;
  bullets: string[];
  video: { code: string; label: string };
  /** The encoded clip, once added (homeClips.ts); null keeps the placeholder. */
  clip: HomeClip | null;
  tone: "slate" | "mint" | "teal";
};

const TONE: Record<Step["tone"], { card: string; badge: string; list: string; title: string }> = {
  slate: { card: "bg-slate-50", badge: "bg-teal-100 text-teal-900", list: "text-slate-600", title: "text-slate-900" },
  mint: { card: "bg-teal-50", badge: "bg-teal-100 text-teal-900", list: "text-slate-600", title: "text-slate-900" },
  teal: { card: "bg-teal-700", badge: "bg-white text-teal-800", list: "text-teal-50", title: "text-white" },
};

/**
 * "How MoveRestore works", three steps. The copy is built by the caller
 * from live facts (whether a visit can be booked, the catalogue's session
 * length), never typed here.
 *
 * With `showVideos` each step is a row beside its clip, alternating sides
 * on wide screens; once a row wraps (phones, portrait tablets) every step
 * reads the same way, text first and its clip under it.
 * The caller sets it once every clip is in (allHomeClipsReady), and in the
 * admin preview, where a step still without its clip shows the placeholder
 * naming it. Without, the three are cards side by side -- the live page
 * never shows an empty frame.
 */
export default function MixSteps({ steps, showVideos }: { steps: Step[]; showVideos: boolean }) {
  return (
    <section id="how-it-works" aria-labelledby="mix-how-title" className="bg-white px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
      <div className="mx-auto flex max-w-7xl flex-col gap-7 2xl:max-w-[1440px]">
        <Reveal>
          <h2 id="mix-how-title" className="font-display text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
            How MoveRestore <span className="rounded-lg bg-teal-200 px-1.5 text-slate-900">works</span>
          </h2>
        </Reveal>

        {showVideos ? (
          <div className="flex flex-col gap-6">
            {steps.map((s, i) => {
              const t = TONE[s.tone];
              return (
                <Reveal key={s.n}>
                  <div
                    className={`flex flex-wrap items-center gap-6 rounded-[28px] p-5 sm:p-8 ${t.card} ${
                      i % 2 === 1 ? "flex-row-reverse" : ""
                    }`}
                  >
                    <StepText step={s} />
                    <div className="min-w-0 flex-[1_1_26rem]">
                      {s.clip ? <StepClip clip={s.clip} /> : <VideoSlot code={s.video.code} label={s.video.label} />}
                    </div>
                  </div>
                </Reveal>
              );
            })}
          </div>
        ) : (
          <Stagger className="grid gap-4 md:grid-cols-3">
            {steps.map((s) => (
              <AnimatedCard key={s.n} className={`h-full rounded-[28px] p-6 sm:p-7 ${TONE[s.tone].card}`}>
                <StepText step={s} />
              </AnimatedCard>
            ))}
          </Stagger>
        )}
      </div>
    </section>
  );
}

function StepText({ step }: { step: Step }) {
  const t = TONE[step.tone];
  return (
    <div className="flex min-w-0 flex-[1_1_20rem] flex-col gap-2.5">
      <span className={`self-start rounded-full px-2.5 py-0.5 text-xs font-bold tracking-wide ${t.badge}`}>
        STEP {step.n}
      </span>
      <h3 className={`font-display text-2xl font-bold ${t.title}`}>{step.title}</h3>
      <ul className={`list-disc space-y-1 pl-5 leading-relaxed ${t.list}`}>
        {step.bullets.map((b) => (
          <li key={b}>{b}</li>
        ))}
      </ul>
    </div>
  );
}

export type { Step as MixStep };
