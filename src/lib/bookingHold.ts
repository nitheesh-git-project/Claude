// The patient's side of the booking hold (openHours.ts, HeldClaim): once Pay
// has made the booking, its time is kept for BOOKING_HOLD_MINUTES while they
// pay, and the wizard says how long is left. Pure, tested.
import { BOOKING_HOLD_MINUTES } from "./openHours";

export function holdSecondsLeft(heldAtMs: number, nowMs: number): number {
  return Math.max(0, Math.ceil((heldAtMs + BOOKING_HOLD_MINUTES * 60_000 - nowMs) / 1000));
}

/** "We're keeping this time for you for 9:05." / the hold has run out. */
export function holdLine(secondsLeft: number): string {
  if (secondsLeft <= 0) return "Your hold on this time has ended. You can still pay - if someone else took the time, we'll ask you to pick another.";
  const m = Math.floor(secondsLeft / 60);
  const s = String(secondsLeft % 60).padStart(2, "0");
  return `We're keeping this time for you for ${m}:${s}.`;
}
