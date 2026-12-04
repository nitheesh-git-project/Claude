"use client";

import { useEffect, useState } from "react";
import { postEmergency } from "@/components/therapist/assessment/api";
import { emergencySteps, type EmergencyContact, type EmergencyTrigger } from "@/lib/emergencySteps";

/**
 * The clinic's emergency steps (QA L5 / L7), shown the moment a safety
 * question is answered yes or a test is stopped for symptoms or a near-fall:
 * keep the patient where they are, call for help if they are unwell, confirm
 * where they are, the emergency contact the clinic holds, then end the check.
 * Opening it is written down by the server, which also answers with the
 * contact held (a failed read says so, never "none"). The words are marked to
 * be verified by a senior physiotherapist.
 */
export default function EmergencyPanel({ runId, trigger, firstName }: { runId: string; trigger: EmergencyTrigger; firstName: string }) {
  const key = `${runId}:${trigger}`;
  const [result, setResult] = useState<{ key: string; contact: EmergencyContact } | null>(null);
  // Only the answer for THIS run and trigger counts; anything older is still loading.
  const contact: EmergencyContact | "loading" = result && result.key === key ? result.contact : "loading";

  useEffect(() => {
    let live = true;
    void postEmergency({ runId, trigger }).then((r) => {
      if (live) setResult({ key, contact: r.ok ? r.data.contact : { status: "unknown" } });
    });
    return () => {
      live = false;
    };
  }, [runId, trigger, key]);

  const steps = emergencySteps({ firstName, trigger, contact: contact === "loading" ? { status: "unknown" } : contact });
  return (
    <section
      role="alert"
      aria-label="Emergency steps"
      data-testid="emergency-panel"
      className="rounded-2xl border-2 border-red-700 bg-red-50 px-4 py-3.5 text-red-950"
    >
      <h2 className="font-display text-lg font-extrabold">If {firstName} is unwell: emergency steps</h2>
      <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-[15px] font-semibold">
        {steps.map((s) => (
          <li key={s.id} data-testid={`emergency-step-${s.id}`}>
            {contact === "loading" && s.id === "contact" ? "Checking whether an emergency contact is held..." : s.text}
          </li>
        ))}
      </ol>
      <p className="mt-2 text-xs text-red-900">
        Opening these steps is written to the activity log. {firstName}&apos;s screen is asking them to stop and stay where they are.
      </p>
    </section>
  );
}
