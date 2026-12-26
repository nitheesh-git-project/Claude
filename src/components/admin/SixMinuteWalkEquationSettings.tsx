import { createAdminClient } from "@/lib/supabase/admin";
import { loadSixMinuteWalkEquation } from "@/lib/outcomeServer";
import { sixMinuteWalkEquationOptions } from "@/lib/sixMinuteWalkEquation";
import Fold from "@/components/admin/Fold";
import SixMinuteWalkEquationPicker from "@/components/admin/SixMinuteWalkEquationPicker";

// Settings -> Clinical Questions: the six-minute walk's equation, self-fetching
// like LicensedMeasureSettings beside it. Read through
// loadSixMinuteWalkEquation -- its own call -- and rendered only on the
// Settings screen, which no scope but a Master Admin's is sent.
export default async function SixMinuteWalkEquationSettings() {
  const read = await loadSixMinuteWalkEquation(createAdminClient());
  const options = sixMinuteWalkEquationOptions();
  const chosen = read.status === "ok" && read.chosen ? read.key : null;
  return (
    <Fold
      id="clinical-walk"
      icon="fa-person-walking"
      title="Six-minute walk formula"
      now={read.status !== "ok" ? "Couldn't be checked just now" : (options.find((o) => o.key === chosen)?.label ?? "Not chosen yet")}
    >
      <SixMinuteWalkEquationPicker options={options} chosen={chosen} readable={read.status === "ok"} />
    </Fold>
  );
}
