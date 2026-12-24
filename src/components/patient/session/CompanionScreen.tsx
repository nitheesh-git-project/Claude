"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { clockShown, companionMoment, liveAnnouncement, showsUnreadable } from "@/lib/companionScreen";
import LiveScreen from "@/components/patient/session/LiveScreen";
import BiggerScreenHelp from "@/components/patient/session/BiggerScreenHelp";
import WaitingState from "@/components/patient/session/WaitingState";
import { useLiveDisplay, type LiveDisplayInitial } from "@/components/patient/session/useLiveDisplay";
import CameraMeasurePanel from "@/components/patient/session/camera/CameraMeasurePanel";
import { useSessionLanguage } from "@/lib/sessionLanguage";
import { useCameraAsk } from "@/components/patient/session/camera/useCameraAsk";

/**
 * The patient's companion screen for a guided check: dark, high
 * contrast, display only. It follows the physiotherapist live (realtime, with
 * a three-second poll as the fallback) and otherwise waits calmly. The only
 * things on it that can be pressed are the way back to the dashboard -- at the
 * foot while waiting, and in a quiet row above the live area during a check,
 * so a patient is never stuck on this screen -- and, on a phone during a
 * check, the folded "Use a bigger screen" help below the live area. The live
 * area itself stays display only. Where the clinic offers Hindi, the same row
 * holds the one language button.
 *
 * The one exception: when the physiotherapist asks this screen to measure a
 * movement with its camera, the camera panel opens over the live screen
 * (CameraMeasurePanel) -- the patient chooses to turn the camera on, and can
 * say "Not now", which keeps that ask closed on this screen.
 */
export default function CompanionScreen({
  patientId,
  initial,
  hindiOffered = false,
}: {
  patientId: string;
  initial: LiveDisplayInitial;
  /** The clinic's Hindi switch (Settings). */
  hindiOffered?: boolean;
}) {
  const [language, setLanguage] = useSessionLanguage(hindiOffered);
  const { view, offsetMs, failing, unreadable } = useLiveDisplay(patientId, initial);

  // "Now" starts as the server's own moment, so the first client render is the
  // server's render; from there it follows this device's clock, read in an
  // effect and corrected by the offset against the server.
  const [nowMs, setNowMs] = useState<number | null>(null);
  const ticking = !!view?.clock;
  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    tick();
    const id = window.setInterval(tick, ticking ? 250 : 5000);
    return () => window.clearInterval(id);
  }, [ticking]);
  const now = (nowMs ?? Date.parse(initial.serverNow)) + (nowMs === null ? 0 : offsetMs);

  const moment = companionMoment(view, now);
  const clock = moment.kind === "live" ? clockShown(moment.view, now, 0) : null;

  const ask = useCameraAsk(moment.kind === "live");
  const [declined, setDeclined] = useState<string | null>(null);
  const showCamera = moment.kind === "live" && ask && ask.requestedAt !== declined ? ask : null;

  const languageSwitch = hindiOffered && (
    <button
      type="button"
      lang={language === "hi" ? "en" : "hi"}
      data-testid="companion-language"
      onClick={() => setLanguage(language === "hi" ? "en" : "hi")}
      className="inline-flex min-h-[44px] items-center rounded-lg border border-[#475569] px-4 text-base font-bold text-white hover:border-[#5eead4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5eead4]"
    >
      {language === "hi" ? "English" : "हिन्दी"}
    </button>
  );

  return (
    <main data-testid="companion" className="min-h-dvh bg-[#0f172a] text-white">
      <div role="status" aria-live="polite" className="sr-only">
        {liveAnnouncement(moment, unreadable)}
      </div>
      {moment.kind === "live" ? (
        <>
          <nav aria-label="Guided check" className="flex h-14 items-center justify-between px-2">
            <Link
              href="/patient/dashboard"
              data-testid="companion-back"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-base font-semibold text-[#94a3b8] underline underline-offset-4 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5eead4]"
            >
              <span aria-hidden="true">←</span> Back to your dashboard
            </Link>
            {languageSwitch}
          </nav>
          <LiveScreen view={moment.view} clock={clock} language={language} />
          <BiggerScreenHelp />
          {showCamera && (
            <CameraMeasurePanel
              key={showCamera.requestedAt}
              runId={moment.view.runId}
              ask={showCamera}
              onNotNow={() => setDeclined(showCamera.requestedAt)}
            />
          )}
        </>
      ) : (
        <>
          <WaitingState language={language} ended={moment.kind === "ended"} unreadable={showsUnreadable(moment, unreadable)} />
          <div className="fixed inset-x-0 bottom-4 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 px-4">
            <Link
              href="/patient/dashboard"
              className="inline-flex min-h-[44px] items-center rounded-lg px-4 text-base font-semibold text-[#94a3b8] underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5eead4]"
            >
              Back to your dashboard
            </Link>
            {languageSwitch}
          </div>
        </>
      )}
      {failing && (
        <p data-testid="companion-reconnecting" className="fixed inset-x-0 top-3 text-center text-sm text-[#94a3b8]">
          Reconnecting
        </p>
      )}
    </main>
  );
}
