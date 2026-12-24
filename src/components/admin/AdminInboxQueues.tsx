import AdminScreenLink from "@/components/admin/AdminScreenLink";
import { adminScreenHref, type InboxGroup } from "@/lib/adminNav";
import SurfaceCard, { EmptyState } from "@/components/dashboard/SurfaceCard";

/**
 * The queues an admin still has to work, beside the activity feed on the
 * Today screen.
 *
 * This used to be its own tab (Action Inbox) next to an Overview showing
 * the same counts as figures. Two screens answering "what needs me today"
 * meant an admin read one and missed the other, so the counts, the feed
 * and the queues are now one screen: the strip says how much, the feed
 * says what happened, this says what to open.
 */
export default function AdminInboxQueues({
  groups: visibleGroups,
  othersAbove,
}: {
  /** What this admin can work, minus the jobs Most urgent already names
   *  (splitUrgentJobs) -- so never a row they cannot act on, and never one
   *  that is already on the screen. */
  groups: InboxGroup[];
  /** Most urgent has jobs: an empty list here is "nothing else", not "clear". */
  othersAbove: boolean;
}) {
  return (
    <SurfaceCard title="Queues" icon="fa-inbox" subtitle={othersAbove ? "Everything else waiting on a person." : "Everything waiting on a person, grouped by what it is."}>
      {visibleGroups.length === 0 ? (
        <EmptyState
          icon="fa-circle-check"
          title={othersAbove ? "Nothing else is waiting" : "Every queue is clear"}
          body={
            othersAbove
              ? "The jobs under Most urgent are all there is."
              : "No approvals, change requests, unassigned sessions or failed syncs are waiting."
          }
        />
      ) : (
        <div className="space-y-4">
          {visibleGroups.map((group) => (
            <div key={group.title}>
              <p
                data-queue-group=""
                className="mb-2 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500"
              >
                <i aria-hidden className={`fa-solid ${group.icon} text-[10px]`} />
                {group.title}
              </p>
              <ul className="space-y-1.5">
                {group.items.map((item) => (
                  <li key={item.label}>
                    <AdminScreenLink
                      href={adminScreenHref(item.section, item.tab, item.view)}
                      className={`flex items-center gap-3 rounded-xl border px-3.5 py-2.5 transition hover:bg-teal-50/40 ${
                        item.urgent ? "border-red-200 bg-red-50/40" : "border-slate-200 hover:border-teal-300"
                      }`}
                    >
                      <span
                        className={`min-w-[1.75rem] rounded-lg px-2 py-1 text-center text-xs font-bold tabular-nums ${
                          item.urgent ? "bg-red-100 text-red-700" : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {item.count}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-slate-800">{item.label}</span>
                        {item.hint && <span className="block text-[11px] text-slate-500">{item.hint}</span>}
                      </span>
                      <i aria-hidden className="fa-solid fa-arrow-right text-[11px] text-slate-300" />
                    </AdminScreenLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </SurfaceCard>
  );
}
