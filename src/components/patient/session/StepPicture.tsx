import PersonPicture from "@/components/exercises/PersonPicture";
import type { LiveDisplayText, LivePhase } from "@/lib/assessmentRun";
import { PICTURE_DESCRIPTIONS } from "@/lib/companionScreen";
import { personPictureLabel, shownPicture, WIDE_PICTURES } from "@/lib/stepPictures";

// The step's picture on the patient's screen, on the patient view in the call
// and in the cockpit's preview: this step's own movement (stepPictures.ts),
// two of them when the step has two parts, and the numbers to choose from on a
// step that asks for one.

// The two answer scales (P5): numbers the patient says out loud, drawn large.
// Fixed text only; nothing is ever marked on them, so no answer reaches this
// screen. Green to red runs from the best answer to the worst. Sized by its own
// box (cqi), so the numbers stay apart in the cockpit's small preview too.
const SCALES = {
  scale_0_10: {
    stops: ["#86efac", "#a7f3a0", "#bef264", "#d9f99d", "#fef08a", "#fde047", "#fdba74", "#fb923c", "#f87171", "#ef4444", "#dc2626"],
    ends: ["None", "Worst"] as const,
    labels: null,
  },
  scale_0_4: {
    stops: ["#fca5a5", "#fdba74", "#fde047", "#bef264", "#86efac"],
    ends: null,
    labels: ["Unable", "Very hard", "Hard", "A little hard", "Easy"],
  },
} as const;

function ScalePicture({ picture }: { picture: "scale_0_10" | "scale_0_4" }) {
  const scale = SCALES[picture];
  return (
    <div role="img" aria-label={PICTURE_DESCRIPTIONS[picture]} data-picture={picture} className="w-full max-w-[960px] shrink-0 [container-type:inline-size]">
      <div className="grid gap-[clamp(2px,0.9cqi,8px)]" style={{ gridTemplateColumns: `repeat(${scale.stops.length}, minmax(0, 1fr))` }}>
        {scale.stops.map((bg, n) => (
          <div
            key={n}
            className="flex flex-col items-center justify-center rounded-[clamp(4px,1.7cqi,12px)] py-[clamp(8px,min(4cqi,max(14px,3.4vmin)),30px)] text-[#0f172a]"
            style={{ backgroundColor: bg }}
          >
            <span className="font-display text-[clamp(11px,min(5.4cqi,max(19px,5vmin)),44px)] font-extrabold leading-none">{n}</span>
            {scale.labels && <span className="mt-1 text-[clamp(10px,min(3.1cqi,max(11px,2vmin)),18px)] font-semibold leading-tight">{scale.labels[n]}</span>}
          </div>
        ))}
      </div>
      {scale.ends && (
        <div className="mt-2 flex justify-between text-[clamp(12px,min(4.2cqi,max(15px,2.6vmin)),24px)] font-semibold text-[#cbd5e1]">
          <span>{scale.ends[0]}</span>
          <span>{scale.ends[1]}</span>
        </div>
      )}
    </div>
  );
}

/**
 * What to draw for a step at this moment. While the step is being explained or
 * done the person moves; resting and waiting are still. The words on the
 * screen carry the instruction; each picture describes itself to a screen reader.
 */
export default function StepPicture({ text, phase, playing = true }: { text: Pick<LiveDisplayText, "title" | "picture">; phase?: LivePhase; playing?: boolean }) {
  const { scale, pictures, moves } = shownPicture(text, phase);
  const two = pictures.length === 2;
  const square = two && !pictures.some((key) => WIDE_PICTURES.has(key));
  return (
    <div data-testid="step-picture" className="flex w-full flex-col items-center gap-[clamp(12px,2.4vmin,24px)]">
      {pictures.length > 0 && (
        <div className={`grid w-full gap-[clamp(8px,1.6vmin,16px)] ${two ? "grid-cols-2" : scale ? "max-w-[clamp(180px,34vmin,360px)]" : ""}`}>
          {pictures.map((key, i) => (
            <div key={key} className="relative">
              <PersonPicture picture={key} label={personPictureLabel(key)} playing={playing && moves} square={square} />
              {two && (
                <span
                  aria-hidden="true"
                  className="absolute left-[4%] top-[5%] grid aspect-square w-[clamp(26px,5vmin,48px)] place-items-center rounded-full bg-[#0f172a] font-display text-[clamp(15px,2.8vmin,26px)] font-extrabold text-white"
                >
                  {i + 1}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
      {scale && <ScalePicture picture={scale} />}
    </div>
  );
}
