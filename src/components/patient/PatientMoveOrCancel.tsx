"use client";

import { useRef, type ComponentProps } from "react";
import RescheduleSessionButton, {
  type RescheduleSessionHandle,
} from "@/components/patient/RescheduleSessionButton";
import CancelSessionButton from "@/components/CancelSessionButton";

/**
 * "Reschedule" and "Cancel Session" for a session the patient may still move
 * themselves (`patientRescheduleBlock` returned null). Together because the
 * cancel button offers "Move it instead" first, and choosing it opens this
 * session's own picker -- a move keeps the booking and the money, a
 * cancellation inside the window keeps neither.
 */
export default function PatientMoveOrCancel({
  reschedule,
  cancel,
  cutoffHours,
}: {
  reschedule: Omit<ComponentProps<typeof RescheduleSessionButton>, "ref">;
  cancel: Omit<ComponentProps<typeof CancelSessionButton>, "onMoveInstead" | "moveInsteadCutoffHours">;
  /** `patient_reschedule_cutoff_hours`. */
  cutoffHours: number;
}) {
  const picker = useRef<RescheduleSessionHandle>(null);
  return (
    <>
      <RescheduleSessionButton ref={picker} {...reschedule} />
      <CancelSessionButton
        {...cancel}
        onMoveInstead={() => picker.current?.open()}
        moveInsteadCutoffHours={cutoffHours}
      />
    </>
  );
}
