import type { ClockShown } from "@/lib/companionScreen";
import { spoken, type SessionLanguage } from "@/lib/sessionHindi";

const TONE: Record<ClockShown["tone"], { text: string; ring: string }> = {
  ready: { text: "text-[#fcd34d]", ring: "#fcd34d" },
  go: { text: "text-white", ring: "#5eead4" },
  finished: { text: "text-[#5eead4]", ring: "#5eead4" },
};
const RADIUS = 46;
const AROUND = 2 * Math.PI * RADIUS;

/** The clock: a very large number in a ring that empties as a countdown runs.
 *  A stopwatch has a plain ring. It is a timer to assistive technology but
 *  never announces itself (a number changing every second would talk over the
 *  physiotherapist); the step's words are what is announced. `size` is any CSS
 *  length, so the patient view can size it by its own window. */
export default function BigClock({ clock, language = "en", size = "clamp(168px,34vmin,340px)" }: { clock: ClockShown; language?: SessionLanguage; size?: string }) {
  const label = spoken(clock.label, language);
  const tone = TONE[clock.tone];
  // "12:04" needs a smaller number than "9" to stay inside the ring.
  const fit = clock.text.length <= 2 ? 0.44 : clock.text.length <= 4 ? 0.31 : 0.24;
  return (
    <div role="timer" aria-label={clock.label} data-testid="big-clock" className="relative shrink-0 text-center" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" aria-hidden="true" className="absolute inset-0 h-full w-full -rotate-90">
        <circle cx="50" cy="50" r={RADIUS} fill="none" stroke="#334155" strokeWidth="6" />
        <circle
          cx="50"
          cy="50"
          r={RADIUS}
          fill="none"
          stroke={tone.ring}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={AROUND}
          strokeDashoffset={AROUND * (1 - (clock.tone === "finished" ? 1 : (clock.share ?? 1)))}
          className="motion-safe:transition-[stroke-dashoffset] motion-safe:duration-300 motion-safe:ease-linear"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <div className="font-bold leading-tight text-[#cbd5e1]" style={{ fontSize: `calc(${size} * 0.09)` }} lang={label.lang}>
          {label.text}
        </div>
        <div className={`font-display font-extrabold leading-none tabular-nums ${tone.text}`} style={{ fontSize: `calc(${size} * ${fit})` }} data-tone={clock.tone}>
          {clock.text}
        </div>
      </div>
    </div>
  );
}
