"use client";

import { useState } from "react";
import { shareScreenScript } from "@/lib/companionScreen";
import SendScreenLink from "@/components/therapist/assessment/SendScreenLink";

/**
 * The optional patient screen, folded under the Start panel's button (T6;
 * it was "Step 0"). Sending it is one tap (SendScreenLink). Whether it
 * actually opened is shown in the cockpit once the run starts ("Open on
 * <name>'s side"), from the screen's own heartbeat, never assumed.
 */
export default function ShareScreenStep({ firstName }: { firstName: string }) {
  const [link, setLink] = useState<{ display: string; href: string } | null>(null);

  return (
    <details data-testid="share-screen-step" className="group rounded-xl border border-slate-200 px-3.5">
      <summary className="flex min-h-[48px] cursor-pointer items-center justify-between gap-2 text-[15px] font-semibold text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600">
        <span>
          Send {firstName} the screen link <span className="font-normal text-slate-700">(optional)</span>
        </span>
        <span aria-hidden="true" className="text-slate-600 group-open:rotate-180">▾</span>
      </summary>
      <div className="space-y-3 pb-3.5">
        <p className="text-[14px] text-slate-700">
          If {firstName} joined from the MoveRestore page, the check is already there as a green bar at the top - nothing to send.
          For a bigger screen, send this. Without it, talk {firstName} through on the call as usual.
        </p>
        <SendScreenLink firstName={firstName} onLink={setLink} />
        <div className="rounded-xl bg-teal-50 px-3.5 py-2.5">
          <p className="text-xs font-bold uppercase tracking-wider text-teal-800">Or say to {firstName}</p>
          <p data-testid="share-script" className="mt-1 text-base font-medium leading-relaxed text-slate-900">
            {shareScreenScript(link?.display ?? "the link I send you")}
          </p>
        </div>
      </div>
    </details>
  );
}
