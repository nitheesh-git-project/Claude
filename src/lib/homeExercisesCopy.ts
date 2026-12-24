// The words on the patient's Home exercises card (phase 7d-2), in the
// patient's voice or, for a child's record, the parent's. Plain, calm, and
// never "care plan" (that is the programme recommendation). Pure, so the
// wording is tested, not hoped for.

export type HomeExercisesVoice = "patient" | "parent";

export function homeExercisesCopy(voice: HomeExercisesVoice) {
  const parent = voice === "parent";
  return {
    heading: parent ? "Home exercises for your child" : "Your home exercises",
    intro: parent
      ? "Do these together at home. Tap an exercise to see how it is done."
      : "Do these at home. Tap an exercise to see how it is done.",
    unreadable: "We couldn't load your home exercises just now. Please try again in a moment.",
    steps: "How to do it",
    play: "Play",
    pause: "Pause",
    safety: "Take care",
    note: "From your physiotherapist",
    set: (dateText: string) => `Set by your physiotherapist on ${dateText}.`,
    // The patient's own note on this device (exerciseDays.ts), never a report.
    doneButton: parent ? "We've done these today" : "I've done these today",
    doneTitle: parent ? "Lovely work, both of you" : "Well done. That's today finished",
    doneCount: (days: number) => `${days} days in the last week`,
    donePrivate: "Only this device remembers this. Your physiotherapist doesn't see it, so tell them how it went, and straight away if anything hurt more than usual.",
    undo: "Undo",
  };
}
