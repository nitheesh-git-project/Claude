import { Reveal, Stagger, StaggerItem } from "@/components/motion/primitives";
import RecoveryGist from "@/components/marketing/recovery/RecoveryGist";
import type { ShowcaseProfile } from "@/lib/healthProfileShowcase";

const WHAT_YOU_GET: { strong: string; rest: string; icon: string }[] = [
  { strong: "Pain Map and pain score", rest: ", updated at every review", icon: "fa-person-rays" },
  { strong: "A goal and milestones", rest: ", planned with your physio", icon: "fa-flag-checkered" },
  { strong: "A short summary", rest: " after each session", icon: "fa-file-lines" },
  { strong: "The whole chart", rest: ", as a PDF you keep", icon: "fa-file-pdf" },
];

/**
 * The dark "watch yourself get better" card: what a patient's own record
 * holds, beside the real RecoveryGist sample (a made-up patient, labelled as
 * one by RecoveryGist itself -- SAMPLE_NOTE). Drawn only when a sample
 * profile is switched on for an offered kind of care.
 */
export default function ProgressCard({ profiles }: { profiles: ShowcaseProfile[] }) {
  if (profiles.length === 0) return null;
  return (
    <section id="progress" aria-labelledby="mix-progress-title" className="bg-white px-4 pb-14 sm:px-6 sm:pb-20 lg:px-8">
      <div className="mx-auto grid max-w-7xl items-center gap-8 rounded-[32px] bg-slate-900 p-6 text-white sm:p-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-12 lg:p-14 2xl:max-w-[1440px]">
        <div>
          <Reveal>
            <h2 id="mix-progress-title" className="font-display text-3xl font-extrabold leading-tight tracking-tight text-white sm:text-4xl">
              After session one,
              <span className="block text-teal-300">you can watch yourself get better.</span>
            </h2>
          </Reveal>
          <Stagger className="mt-7 flex flex-col gap-3.5">
            {WHAT_YOU_GET.map((w) => (
              <StaggerItem key={w.strong} className="flex items-start gap-3 text-slate-200">
                <span aria-hidden="true" className="mt-0.5 flex h-8 w-8 flex-none items-center justify-center rounded-lg bg-teal-500/15 text-teal-300">
                  <i className={`fa-solid ${w.icon} text-sm`} />
                </span>
                <span className="pt-1 leading-relaxed">
                  <strong className="font-semibold text-white">{w.strong}</strong>
                  {w.rest}
                </span>
              </StaggerItem>
            ))}
          </Stagger>
        </div>
        <Reveal delay={0.1} className="min-w-0 rounded-3xl bg-white p-4 text-slate-900 shadow-2xl shadow-black/30 sm:p-6">
          <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.16em] text-teal-700">Example of what you get</p>
          <RecoveryGist profiles={profiles} />
        </Reveal>
      </div>
    </section>
  );
}
