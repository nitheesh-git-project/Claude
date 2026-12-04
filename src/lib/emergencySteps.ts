// What the physiotherapist does when a guided check turns into an emergency
// (QA L5 / L7): a safety question answered yes, or Stop test for symptoms or
// a near-fall. Dependency-free: the words and the "is this an emergency"
// decision live here so they can be tested without a screen, and the server
// route and the cockpit agree on the second.
//
// Every step is marked "to be verified by a senior physiotherapist" like the
// protocols' own scripts (the clinic's reviewer owns the final wording), and
// the first step is always about the person in front of the camera, before any
// paperwork. The patient's own screen is told only the fixed hold line
// (`PHASE_TEXT.paused`, assessmentRun.ts): it never learns why.

export type EmergencyTrigger = "red_flag" | "stop";

/** India's national emergency number; the clinic's reviewer may change it. */
export const EMERGENCY_NUMBER = "112";
/** India's ambulance number, the one the consent text already names. */
export const AMBULANCE_NUMBER = "108";

/** Stop reasons that mean the patient may be unwell or hurt, not a technical
 *  or personal stop. Mirrors the cockpit's follow-up (symptoms, near-fall). */
export const EMERGENCY_STOP_REASONS = ["symptoms", "near_fall"] as const;

export function isEmergencyStopReason(reason: unknown): boolean {
  return typeof reason === "string" && (EMERGENCY_STOP_REASONS as readonly string[]).includes(reason);
}

/** Whether a run's own events hold an emergency of this kind, worked out by
 *  the server from what was recorded, never from what the cockpit says. */
export function runHasEmergency(
  trigger: EmergencyTrigger,
  facts: { redFlagsFlagged: number; stoppedReasons: readonly (string | null)[] }
): boolean {
  if (trigger === "red_flag") return facts.redFlagsFlagged > 0;
  return facts.stoppedReasons.some((r) => isEmergencyStopReason(r));
}

export type EmergencyContact =
  | { status: "held"; name: string | null; phone: string }
  | { status: "none" }
  /** The read failed: never worded as "none". */
  | { status: "unknown" };

export type EmergencyStep = { id: string; text: string };

export function emergencySteps(input: { firstName: string; trigger: EmergencyTrigger; contact: EmergencyContact }): EmergencyStep[] {
  const who = input.firstName.trim() || "the patient";
  const steps: EmergencyStep[] = [
    {
      id: "safe_now",
      text:
        input.trigger === "stop"
          ? `Ask ${who} to stop, sit down if they can and stay where they are. Stay on the call.`
          : `Ask ${who} to sit down and stay where they are. Stay on the call.`,
    },
    {
      id: "call",
      text: `If ${who} is unwell right now (chest pain, struggling to breathe, faint, a fall with injury, cannot answer), call the emergency number for where ${who} is right now (in India: ${EMERGENCY_NUMBER}, or ${AMBULANCE_NUMBER} for an ambulance) straight away. Do not wait for the end of the check.`,
    },
    { id: "where", text: `Confirm exactly where ${who} is: the full address, and whether anyone is with them.` },
  ];
  if (input.contact.status === "held") {
    const named = input.contact.name ? `${input.contact.name}, ` : "";
    steps.push({ id: "contact", text: `Emergency contact held for ${who}: ${named}${input.contact.phone}. Call them if ${who} cannot, or once help is on the way.` });
  } else if (input.contact.status === "none") {
    steps.push({ id: "contact", text: `No emergency contact is held for ${who}. Ask who should be called and who is with them.` });
  } else {
    steps.push({ id: "contact", text: `We couldn't check whether an emergency contact is held for ${who}. Ask who should be called and who is with them.` });
  }
  steps.push({ id: "record", text: "End the guided check, then write what happened in the session note and tell the clinic." });
  return steps;
}

/** Ids of the steps, in order, for tests and the screen's keys. */
export const EMERGENCY_STEP_IDS = ["safe_now", "call", "where", "contact", "record"] as const;
