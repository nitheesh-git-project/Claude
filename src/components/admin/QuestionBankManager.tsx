import { createAdminClient } from "@/lib/supabase/admin";
import Fold from "@/components/admin/Fold";
import IntakeQuestionBank from "@/components/admin/IntakeQuestionBank";
import IntakeSpecialtyToggles from "@/components/admin/IntakeSpecialtyToggles";
import PainMapQuestionEditor from "@/components/admin/PainMapQuestionEditor";
import { readEnabledSpecialties } from "@/lib/conditionProfileServer";
import type { IntakeQuestionOverrideRow } from "@/lib/conditionIntake";
import type { QuestionOverrideRow } from "@/lib/painMap";
import {
  CONDITION_SPECIALTIES,
  parseConditionSpecialty,
  type ConditionSpecialty,
} from "@/lib/conditionSpecialty";

// Global question-bank management for both Patient Care Intake and Pain
// Map - lives once on Settings -> Clinical Questions (not per-patient;
// this is config, not patient data), self-fetching like
// ConditionDetailContent so the tab's own big Promise.all in
// admin/dashboard/page.tsx doesn't grow for something this page-local.
export default async function QuestionBankManager() {
  const admin = createAdminClient();
  const [{ data: intakeOverrideRows }, { data: painMapOverrideRows }, enabledSpecialties] =
    await Promise.all([
      admin
        .from("intake_question_templates")
        .select("question_key, question_text, required, specialty"),
      admin.from("pain_map_question_templates").select("region, question_key, question_text"),
      readEnabledSpecialties(admin),
    ]);

  const overridesByRegion: Record<string, QuestionOverrideRow[]> = {};
  for (const row of painMapOverrideRows ?? []) {
    (overridesByRegion[row.region] ??= []).push(row);
  }

  // A row written before the bank became per-specialty carries no
  // specialty -- those are the orthopaedic overrides, since ortho is all
  // there was.
  const overrideRowsBySpecialty = Object.fromEntries(
    CONDITION_SPECIALTIES.map((s) => [s.key, [] as IntakeQuestionOverrideRow[]])
  ) as Record<ConditionSpecialty, IntakeQuestionOverrideRow[]>;
  for (const row of (intakeOverrideRows ?? []) as IntakeQuestionOverrideRow[]) {
    overrideRowsBySpecialty[parseConditionSpecialty(row.specialty)].push(row);
  }

  const reworded = (n: number) => (n === 0 ? "The built-in wording" : `${n} changed by you`);
  return (
    <>
      <Fold
        id="clinical-types"
        icon="fa-list-check"
        title="Conditions you treat"
        now={CONDITION_SPECIALTIES.filter((s) => enabledSpecialties.includes(s.key)).map((s) => s.label).join(", ")}
      >
        <IntakeSpecialtyToggles enabled={enabledSpecialties} />
      </Fold>
      <Fold id="clinical-profile" icon="fa-clipboard-question" title="Health Profile questions" now={reworded((intakeOverrideRows ?? []).length)}>
        <p className="mb-4 text-sm text-slate-600">
          What a patient is asked about their condition. You can reword a question and choose if it must be answered.
        </p>
        <IntakeQuestionBank overrideRowsBySpecialty={overrideRowsBySpecialty} enabledSpecialties={enabledSpecialties} />
      </Fold>
      <Fold id="clinical-pain-map" icon="fa-person" title="Pain Map questions" now={reworded((painMapOverrideRows ?? []).length)}>
        <p className="mb-4 text-sm text-slate-600">What a therapist fills in for a painful area. You can reword each one.</p>
        <PainMapQuestionEditor overridesByRegion={overridesByRegion} />
      </Fold>
    </>
  );
}
