/**
 * Whether an answer already stands, whole, in the line above it. A chart's
 * first card leads with what the patient came in with, and may add an age or a
 * date after " · ". An answer that is longer than that line (a second
 * paragraph, say) is not said yet, so it is never hidden.
 */
export function saidAbove(answer: string | null | undefined, line: string | null | undefined): boolean {
  const text = (answer ?? "").trim();
  const above = (line ?? "").trim();
  if (!text || !above) return false;
  return above === text || above.split(" · ").includes(text);
}
