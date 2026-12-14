import { Reveal, Stagger, StaggerItem } from "@/components/motion/primitives";
import ProgressDashboardDeck from "@/components/home/mix/ProgressDashboardDeck";
import type { ShowcaseProfile } from "@/lib/healthProfileShowcase";
import { DASHBOARD_REVIEWS, progressDashboards } from "@/lib/progressDashboard";

const WHAT_YOU_GET: { strong: string; rest: string; icon: string }[] = [
  { strong: "Your headline score", rest: ", set beside your first visit", icon: "fa-gauge-high" },
  { strong: "A goal in your own words", rest: ", with milestones planned with your physio", icon: "fa-flag-checkered" },
  { strong: "A short summary", rest: " and your exercise plan after each session", icon: "fa-file-lines" },
  { strong: "The whole chart", rest: ", as a PDF you keep", icon: "fa-file-pdf" },
];

/**
 * The dark "watch yourself get better" band: what a patient's own record
 * holds, beside a sample patient's dashboard for every kind of care the
 * clinic offers (progressDashboard.ts), each labelled as a sample. Drawn
 * only when a sample profile is switched on for an offered kind of care.
 */
export default function ProgressCard({ profiles }: { profiles: ShowcaseProfile[] }) {
  if (profiles.length === 0) return null;
  const dashboards = progressDashboards(profiles);
  return (
    <section id="progress" aria-labelledby="mix-progress-title" className="bg-white px-4 pb-14 sm:px-6 sm:pb-20 lg:px-8">
      <div className="relative mx-auto grid max-w-7xl items-center gap-8 overflow-hidden rounded-[32px] bg-slate-900 px-4 py-7 text-white sm:p-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-12 lg:p-14 2xl:max-w-[1440px]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-1/3 right-0 h-[90%] w-[70%] bg-[radial-gradient(closest-side,rgba(45,212,191,0.16),transparent)]"
        />
        <div className="relative px-1 sm:px-0">
          <Reveal>
            <h2 id="mix-progress-title" className="font-display text-3xl font-extrabold leading-tight tracking-tight text-white sm:text-4xl lg:text-[44px]">
              After session one,
              <span className="block text-teal-300">you can watch yourself get better.</span>
            </h2>
            <p className="mt-3.5 max-w-md text-[15px] leading-relaxed text-slate-300 sm:text-base">
              Every review adds to your own dashboard: your scores, your goal and how close you are to each milestone. Swipe to see it for each
              kind of care.
            </p>
          </Reveal>
          <Stagger className="mt-6 hidden flex-col gap-3 sm:flex">
            {WHAT_YOU_GET.map((w) => (
              <StaggerItem key={w.strong} className="flex items-start gap-3 text-slate-300">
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
        <div className="relative min-w-0">
          <ProgressDashboardDeck dashboards={dashboards} reviews={[...DASHBOARD_REVIEWS]} />
        </div>
      </div>
    </section>
  );
}
