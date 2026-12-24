import { createAdminClient } from "@/lib/supabase/admin";
import { countWrongTriesToday, loadStatsDoorControls } from "@/lib/statsDoorServer";
import { STATS_DOOR_PASS_HOURS, statsDoorNotSetUp } from "@/lib/statsDoor";
import Fold from "@/components/admin/Fold";
import StatsDoorForm from "@/components/admin/StatsDoorForm";

// Settings -> Who gets in -> Sign-in & security -> Stats page door.
// Self-fetching like PhoneLoginSettings; its route is requireAdminScope("settings").
// The identity's hash and the pass-signing key never leave the server: the
// form is told only whether an identity of the admin's own has been set.
export default async function StatsDoorSettings() {
  const admin = createAdminClient();
  const [read, wrongToday] = await Promise.all([loadStatsDoorControls(admin), countWrongTriesToday(admin, nowTimestamp())]);
  return (
    <Fold
      id="access-stats-door"
      icon="fa-door-closed"
      title="The door to your stats page"
      now={read.status === "unreadable" ? "Couldn't be checked just now" : read.controls.identitySet ? "Opens with your own word" : "Still on the word it came with. Change it"}
    >
      <div data-testid="stats-door-settings">
      <p className="text-sm text-slate-600 mb-4">
        {"Anybody who opens "}
        <span className="font-medium text-slate-800">/stats</span>
        {` is asked for one word. The right one lets that browser in for ${STATS_DOOR_PASS_HOURS} hours.`}
      </p>
      {read.status === "unreadable" ? (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          We couldn&apos;t read the door&apos;s settings just now, so the door is showing &quot;we couldn&apos;t open it&quot; to everyone.
          Refresh to try again.
        </p>
      ) : (
        <StatsDoorForm
          copy={read.controls.copy}
          maxTries={read.controls.maxTries}
          pauseMinutes={read.controls.pauseMinutes}
          requireAdmin={read.controls.requireAdmin}
          identitySet={read.controls.identitySet}
          notSetUp={statsDoorNotSetUp(read.controls.identitySet, process.env.VERCEL_ENV)}
          updatedAt={read.controls.updatedAt}
          wrongToday={wrongToday}
        />
      )}
      </div>
    </Fold>
  );
}

// Read per request, outside render's own body (react-hooks/purity).
function nowTimestamp() {
  return Date.now();
}
