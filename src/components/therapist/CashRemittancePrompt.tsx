import { cashLimitState, therapistRemittancePrompt } from "@/lib/cashHeldLimit";

/**
 * Above the greeting once a therapist is holding cash near or over the limit
 * the clinic set. Says what is held and what to do; nothing is blocked.
 */
export default function CashRemittancePrompt({
  heldPaise,
  limitPaise,
}: {
  heldPaise: number;
  limitPaise: number | null;
}) {
  const text = therapistRemittancePrompt(heldPaise, limitPaise);
  if (!text) return null;
  const over = cashLimitState(heldPaise, limitPaise) === "over";
  return (
    <section
      aria-label="Cash to hand over"
      data-testid="cash-remittance-prompt"
      className={`rounded-2xl border p-4 text-sm ${
        over ? "border-red-200 bg-red-50 text-red-900" : "border-amber-200 bg-amber-50/70 text-amber-900"
      }`}
    >
      <p className="font-bold">{over ? "Cash to hand over now" : "Cash to hand over soon"}</p>
      <p className="mt-1">{text}</p>
    </section>
  );
}
