import PersonPicture from "@/components/exercises/PersonPicture";
import SpokenLine from "@/components/patient/session/SpokenLine";
import { UNREADABLE_TEXT, WAITING_TEXT } from "@/lib/companionScreen";
import type { SessionLanguage } from "@/lib/sessionHindi";

/** The calm screen before a guided check starts, between checks, and a while
 *  after one ends. Nothing to press; it changes by itself. Waiting is two
 *  lines (P4): who will start, and keep the call open. */
export default function WaitingState({ ended = false, unreadable = false, language = "en" }: { ended?: boolean; unreadable?: boolean; language?: SessionLanguage }) {
  return (
    <div
      data-testid={unreadable ? "companion-unreadable" : "companion-waiting"}
      className="flex min-h-dvh flex-col items-center justify-center gap-[clamp(16px,3vw,32px)] px-[clamp(16px,4vw,48px)] pt-[clamp(20px,4vw,48px)] pb-32 text-center"
    >
      {unreadable ? (
        <span aria-hidden="true" className="relative grid h-[clamp(96px,18vw,160px)] w-[clamp(96px,18vw,160px)] place-items-center">
          <span className="absolute inset-0 rounded-full bg-[#5eead4]/15 motion-safe:animate-pulse" />
          <span className="absolute inset-[18%] rounded-full bg-[#5eead4]/30" />
          <span className="h-[28%] w-[28%] rounded-full bg-[#5eead4]" />
        </span>
      ) : (
        <div aria-hidden="true" className="w-full max-w-[min(88vw,48dvh)]">
          <PersonPicture picture={ended ? "resting" : "talking"} label="" />
        </div>
      )}
      <h1 className="max-w-[20ch] font-display text-[clamp(28px,5.5vw,56px)] font-extrabold leading-[1.15] text-white [text-wrap:balance]">
        {unreadable ? UNREADABLE_TEXT.title : ended ? "All done" : <SpokenLine line={WAITING_TEXT.title} language={language} />}
      </h1>
      {!unreadable && !ended ? (
        <p data-testid="companion-keep-call" className="max-w-[30ch] text-[clamp(18px,2.6vw,28px)] font-medium leading-[1.4] text-[#e2e8f0]">
          <SpokenLine line={WAITING_TEXT.keepCallOpen} language={language} />
        </p>
      ) : (
        <>
          <p className="max-w-[30ch] text-[clamp(18px,2.6vw,28px)] font-medium leading-[1.4] text-[#e2e8f0]">
            {unreadable ? UNREADABLE_TEXT.line : <SpokenLine line="That is everything for today. Thank you." language={language} />}
          </p>
          <p className="text-[clamp(16px,2vw,22px)] text-[#94a3b8]">{unreadable ? UNREADABLE_TEXT.calm : "You can close this screen."}</p>
        </>
      )}
    </div>
  );
}
