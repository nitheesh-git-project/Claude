// The scored questions a patient can answer on their own phone before a video
// session ("Get ready"), so the call starts with the answers instead of the
// physiotherapist reading twenty questions aloud.
//
// What they answer is a hand-off, not a result: the guided check's step opens
// with it filled in, the physiotherapist goes over it with them and saves it
// there, live, through the same route as any reading (docs/rules/clinical.md
// "Everyday questions before the call"). Nothing is scored for the patient.
//
// Only a questionnaire a patient answers about themselves, in its own words,
// free to use: never one the physiotherapist marks from watching.

import { outcomeMeasure } from "@/lib/outcomeMeasures";
import type { SessionProtocol } from "@/lib/sessionProtocols";

export type PrepAnswers = (number | null)[];

type PrepQuestionnaire = {
  /** Asked over every item. */
  ask: string;
  /** The questionnaire's own marks, in its own words: a score only means
   *  something when it was asked as it was written. */
  options: readonly { value: number; label: string }[];
};

const QUESTIONNAIRES: Readonly<Record<string, PrepQuestionnaire>> = {
  lefs: {
    ask: "Today, do you have any difficulty with this, or would you?",
    options: [
      { value: 4, label: "No difficulty" },
      { value: 3, label: "A little difficulty" },
      { value: 2, label: "Moderate difficulty" },
      { value: 1, label: "Quite a bit of difficulty" },
      { value: 0, label: "Extreme difficulty, or unable" },
    ],
  },
};

export type PrepQuestions = PrepQuestionnaire & { measureKey: string; items: readonly string[]; maxBlanks: number };

export function prepQuestions(measureKey: string): PrepQuestions | null {
  const questionnaire = Object.hasOwn(QUESTIONNAIRES, measureKey) ? QUESTIONNAIRES[measureKey] : null;
  const sheet = outcomeMeasure(measureKey)?.scoreSheet;
  if (!questionnaire || !sheet?.itemLabels) return null;
  return { ...questionnaire, measureKey, items: sheet.itemLabels, maxBlanks: sheet.maxBlanks };
}

/** The step of a check whose questions the patient can answer beforehand. */
export function prepQuestionStep(protocol: SessionProtocol): { stepId: string; questions: PrepQuestions } | null {
  for (const step of protocol.steps) {
    for (const m of step.measures ?? []) {
      const questions = prepQuestions(m.measureKey);
      if (questions) return { stepId: step.id, questions };
    }
  }
  return null;
}

/** Answers as sent or stored: one mark or null for each item, or null when
 *  they are not that. */
export function parsePrepAnswers(measureKey: string, raw: unknown): PrepAnswers | null {
  const questions = prepQuestions(measureKey);
  if (!questions || !Array.isArray(raw) || raw.length !== questions.items.length) return null;
  const marks = new Set<unknown>(questions.options.map((o) => o.value));
  return raw.every((a) => a === null || marks.has(a)) ? (raw as PrepAnswers) : null;
}

export function answeredCount(answers: PrepAnswers): number {
  return answers.filter((a) => a !== null).length;
}

/** Enough of them for the score to stand. */
export function prepAnswersComplete(questions: PrepQuestions, answers: PrepAnswers): boolean {
  return answers.length - answeredCount(answers) <= questions.maxBlanks;
}

/** The tasks they marked hardest, for the physiotherapist to ask about. */
export function hardestTasks(questions: PrepQuestions, answers: PrepAnswers): string[] {
  return questions.items.filter((_, i) => answers[i] === 0 || answers[i] === 1);
}

/** Asked again only once a score is this old: a weekly patient is not asked
 *  twenty questions before every session, and a change over days is noise. */
export const PREP_QUESTIONS_AGAIN_MS = 14 * 24 * 60 * 60 * 1000;
