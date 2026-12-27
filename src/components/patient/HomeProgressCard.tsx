import ProgressLink from "@/components/system/ProgressLink";
import type { ProgressWin } from "@/lib/patientProgress";

/**
 * How the patient is doing, on Home, in one line that opens My progress:
 * their pain then and now once it has come down, and the sessions they have
 * had. It says only what is on their record: a reading that has not
 * improved is not raised here (My progress words it, with the
 * physiotherapist beside it), and with no session yet there is no card.
 */
export default function HomeProgressCard({ sessionsDone, pain }: { sessionsDone: number; pain: Pick<ProgressWin, "from" | "to"> | null }) {
  if (sessionsDone === 0) return null;
  const sessions = `${sessionsDone} ${sessionsDone === 1 ? "session" : "sessions"} done`;
  return (
    <ProgressLink
      href="/patient/dashboard/health-profile"
      data-testid="home-progress"
      className={`flex items-center justify-between gap-4 rounded-2xl border p-4 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 sm:p-5 ${
        pain ? "border-emerald-300 bg-emerald-50 hover:border-emerald-500" : "border-slate-200 bg-white hover:border-teal-400"
      }`}
    >
      <span className="min-w-0">
        <span className="block text-lg font-bold leading-snug text-slate-900">
          {pain ? `Your pain is down from ${pain.from} to ${pain.to} out of 10` : sessions}
        </span>
        <span className="mt-0.5 block text-sm text-slate-700">{pain ? `${sessions}. See my progress` : "See my progress"}</span>
      </span>
      <i aria-hidden="true" className="fa-solid fa-arrow-right shrink-0 text-sm text-teal-700" />
    </ProgressLink>
  );
}
