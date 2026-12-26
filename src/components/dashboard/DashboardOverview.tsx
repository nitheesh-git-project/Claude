import ProgressLink from "@/components/system/ProgressLink";
import type { ReactNode } from "react";
import StatStrip, { type StatCell } from "@/components/dashboard/StatStrip";
import SurfaceCard from "@/components/dashboard/SurfaceCard";
import ActivityFeed from "@/components/dashboard/ActivityFeed";
import type { FeedItem } from "@/lib/dashboardFeed";

export type QuickAction = {
  label: string;
  hint?: string;
  icon: string;
  href: string;
  /** The one action this role is most likely to want. Rendered filled. */
  primary?: boolean;
};

/**
 * The first screen of every dashboard - patient, therapist, hospital and
 * admin all render this exact component with their own numbers.
 *
 * The order is the answer to three questions people actually open a
 * dashboard for, in the order they ask them: how am I doing (the strip),
 * what needs me (the feed), what do I do next (the actions). Each role
 * used to answer these differently or not at all - the patient landed on a
 * booking form, the therapist on an availability grid, the hospital on a
 * referral form - so nobody could tell at a glance whether anything was
 * waiting on them.
 */
export default function DashboardOverview({
  banner,
  greeting,
  headline,
  lead,
  brief,
  cells,
  stripFooter,
  feed,
  feedTitle = "What's happening",
  feedSubtitle = "Newest first. Anything waiting on you is pinned to the top.",
  feedEmptyBody,
  feedPageSize,
  hideEmptyFeed = false,
  actions = [],
  aside,
  queues,
  spotlight,
}: {
  /** Anything that must be read before the dashboard itself -- today only the
   *  admin's red System Health line. Above the greeting on purpose: a warning
   *  under the figures is a warning below the fold on a phone. */
  banner?: ReactNode;
  greeting?: string;
  /** One sentence naming the single most important fact right now - the
   *  next session, the next payout, the queue that is longest. */
  headline?: ReactNode;
  /** Right under the headline, full width: the patient's Home shortcuts
   *  (programme, "Same again?", Book / Chat to book). Read before the
   *  figures because it is what most patients come to Home to do. */
  lead?: ReactNode;
  cells: StatCell[];
  stripFooter?: ReactNode;
  feed: FeedItem[];
  feedTitle?: string;
  feedSubtitle?: string;
  feedEmptyBody?: string;
  /** Rows of the feed before its pager. */
  feedPageSize?: number;
  /** The patient's Home: with no updates there is no card, rather than a card
   *  saying there is nothing in it. */
  hideEmptyFeed?: boolean;
  /** Left out by the patient, whose bar and sidebar already hold them all:
   *  the feed then takes the full width. */
  actions?: QuickAction[];
  /** Anything role-specific that belongs beside the feed rather than in
   *  its own section - the admin's queue counts, a patient's next visit. */
  aside?: ReactNode;
  /** The queues waiting on this person -- the admin's "what needs you". Its own
   *  block, unlike `aside`, because on a phone it must be read BEFORE the
   *  activity feed (the feed is a log of what happened; this is what to do),
   *  while from a laptop up it still sits in the right-hand column under the
   *  quick actions, where `aside` always was. */
  queues?: ReactNode;
  /** A card that outranks the feed -- the admin's Recommendations, which is
   *  where the clinic's revenue starts. Rendered above the feed, in its
   *  column, so it is read before the log of what happened. */
  spotlight?: ReactNode;
  /** Under the headline, in the same card: the admin's Morning Brief (most
   *  urgent jobs and today's sessions), the patient's one line on how they
   *  are doing (HomeProgressCard). Other dashboards leave it out. */
  brief?: ReactNode;
}) {
  const hasSide = actions.length > 0 || !!aside || !!queues;
  return (
    // One set of blocks, placed by width (`.overview-grid` in globals.css):
    // stacked on a phone; on a laptop the feed and the actions side by side
    // under the figures; on a desktop the headline and the actions become a
    // panel on the right, so the figures and the feed get the middle
    // column's full width. Nothing is rendered twice.
    <section id="overview" className={`overview-grid scroll-mt-24 ${hasSide ? "" : "overview-grid-single"}`}>
      {banner && <div className="ov-banner">{banner}</div>}
      {(greeting || headline) && (
        <div className="ov-head scroll-mt-24 rounded-2xl border border-slate-200 bg-gradient-to-br from-teal-50/80 via-white to-white p-5 shadow-sm sm:p-6">
          {greeting && (
            <p className="text-[13px] font-semibold uppercase tracking-wide text-teal-700">{greeting}</p>
          )}
          {headline && (
            <div className="mt-1 font-display text-lg font-bold leading-snug text-slate-800 sm:text-xl">
              {headline}
            </div>
          )}
        </div>
      )}

      {lead && <div className="ov-lead">{lead}</div>}

      {brief && <div className="ov-brief">{brief}</div>}

      {cells.length > 0 && (
        <div className="ov-strip">
          <StatStrip cells={cells} footer={stripFooter} />
        </div>
      )}

      {queues && <div className="ov-queues space-y-5">{queues}</div>}

      {(spotlight || feed.length > 0 || !hideEmptyFeed) && (
      <div className="ov-feed space-y-5">
        {spotlight}
        <SurfaceCard title={feedTitle} icon="fa-bell" subtitle={feedSubtitle}>
          <ActivityFeed items={feed} emptyBody={feedEmptyBody} pageSize={feedPageSize} />
        </SurfaceCard>
      </div>
      )}

      {(actions.length > 0 || aside) && (
      <div className="ov-side space-y-5">
        {actions.length > 0 && (
        <SurfaceCard title="Quick actions" icon="fa-bolt">
          <ul className="space-y-2">
            {actions.map((action) => (
              <li key={action.href + action.label}>
                <ProgressLink
                  href={action.href}
                  className={`flex items-center gap-3 rounded-xl px-3.5 py-3 transition ${
                    action.primary
                      ? "bg-teal-700 text-white hover:bg-teal-800"
                      : "border border-slate-200 bg-white text-slate-700 hover:border-teal-300 hover:bg-teal-50/40"
                  }`}
                >
                  <i
                    aria-hidden
                    className={`fa-solid ${action.icon} w-4 text-center text-sm ${
                      action.primary ? "text-white" : "text-teal-600"
                    }`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{action.label}</span>
                    {action.hint && (
                      <span
                        className={`block text-[13px] ${action.primary ? "text-teal-50" : "text-slate-500"}`}
                      >
                        {action.hint}
                      </span>
                    )}
                  </span>
                  <i
                    aria-hidden
                    className={`fa-solid fa-arrow-right text-[11px] ${
                      action.primary ? "text-teal-100" : "text-slate-300"
                    }`}
                  />
                </ProgressLink>
              </li>
            ))}
          </ul>
        </SurfaceCard>
        )}

        {aside}
      </div>
      )}
    </section>
  );
}
