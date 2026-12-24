/** How far along the check is, as one short bar per step ("Step 3 of 9"). The words beside it say the same, so it is hidden from a screen reader. */
export default function StepTrail({ progress, className = "" }: { progress: string; className?: string }) {
  const m = /(\d+) of (\d+)$/.exec(progress);
  if (!m) return null;
  const [at, total] = [Number(m[1]), Number(m[2])];
  return (
    <div aria-hidden="true" className={`flex w-full gap-[clamp(3px,0.6vmin,6px)] ${className}`}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={`h-[clamp(5px,0.9vmin,9px)] flex-1 rounded-full ${i + 1 < at ? "bg-[#5eead4]/60" : i + 1 === at ? "bg-[#5eead4]" : "bg-[#334155]"}`} />
      ))}
    </div>
  );
}
