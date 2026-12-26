import OrthoSummaryCard from "@/components/profile/OrthoSummaryCard";
import NeuroSummaryCard from "@/components/profile/NeuroSummaryCard";
import PediatricsSummaryCard from "@/components/profile/PediatricsSummaryCard";
import IntakeAnswersCard from "@/components/profile/IntakeAnswersCard";
import type { IntakeQuestion } from "@/lib/conditionIntake";
import type { ConditionSpecialty } from "@/lib/conditionSpecialty";

// Picks the summary card for a profile's specialty.
//
// A `switch` with a `never` default rather than a
// Record<ConditionSpecialty, Component> map, deliberately: the switch is
// exhaustiveness-checked, so adding a fourth specialty makes the compiler
// point at this file and at every other site that has to choose, instead
// of a map silently returning undefined.
export default function SpecialtySummary({
  specialty,
  questions,
  data,
  lineAbove = null,
}: {
  specialty: ConditionSpecialty;
  questions: IntakeQuestion[];
  data: Record<string, string>;
  /** What the page has already said the patient came in with (saidAbove.ts). */
  lineAbove?: string | null;
}) {
  switch (specialty) {
    case "ortho":
      return <OrthoSummaryCard questions={questions} data={data} lineAbove={lineAbove} />;
    case "neuro":
      return <NeuroSummaryCard questions={questions} data={data} lineAbove={lineAbove} />;
    case "pediatrics":
      return <PediatricsSummaryCard questions={questions} data={data} lineAbove={lineAbove} />;
    // Phase 6a ships the data; the designed cards are phase 6b. Until then
    // every answered question is listed, so nothing on file is hidden.
    case "geriatric":
    case "cardiopulmonary":
      return <IntakeAnswersCard questions={questions} data={data} lineAbove={lineAbove} />;
    default: {
      const exhaustive: never = specialty;
      return exhaustive;
    }
  }
}
