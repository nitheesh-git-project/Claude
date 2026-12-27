"use client";

import { useOptimistic, useState, useTransition } from "react";
import { useSaveSetting } from "@/lib/useSaveSetting";
import { useRouter } from "@/lib/useRouter";
import Fold from "@/components/admin/Fold";
import { SettingSwitch } from "@/components/admin/SettingRows";
import type { AdminSettings, ContactScanMode } from "@/lib/adminSettings";

const SCAN_MODE_COPY: Record<ContactScanMode, { label: string; help: string }> = {
  flag_and_block: {
    label: "Stop payment details, note the rest",
    help: "A UPI id or payment link is not sent, and they are told why. Phone numbers, emails and links are sent and noted for you.",
  },
  flag_only: {
    label: "Only note it",
    help: "Everything is sent. You see what the check found.",
  },
  off: {
    label: "Off",
    help: "Nothing is checked or noted.",
  },
};

/**
 * The two controls that decide how hard the platform holds on to its own
 * conversations.
 *
 * Both exist as settings rather than constants because their right value is
 * a judgement about this clinic's people, not a fact about the software: a
 * small team who all know each other may want the scan recording only, and
 * a clinic whose therapists routinely call ahead may find masking more
 * friction than it is worth. Getting either wrong should cost a click, not
 * a deploy.
 */
export default function ContactControlsForm({ settings }: { settings: AdminSettings }) {
  const saveSetting = useSaveSetting();
  const router = useRouter();

  const [optimisticMode, setOptimisticMode] = useOptimistic(settings.contactScanMode);
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function save(mode: ContactScanMode) {
    setError(null);
    startTransition(async () => {
      setOptimisticMode(mode);
      try {
        await saveSetting("contact_scan_mode", mode);
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not save. Please try again.");
      }
    });
  }

  return (
    <Fold
      id="access-contact"
      icon="fa-user-shield"
      title="Phone numbers and payment details"
      now={`Numbers ${settings.contactMaskingEnabled ? "hidden until a therapist asks" : "shown to therapists"}. Messages ${settings.contactScanMode === "off" ? "not checked" : "checked"}`}
    >
      <SettingSwitch
        settingKey="contact_masking_enabled"
        title="Hide patient numbers until a therapist asks"
        help="They see the last three digits. They can show the full number around the time of a session, and each time is recorded."
        value={settings.contactMaskingEnabled}
      />
      <fieldset className="mt-5 border-t border-slate-100 pt-5">
        <legend className="float-left mb-1 w-full text-sm font-semibold text-slate-900">Check what therapists write to patients</legend>
        <p className="clear-both text-sm text-slate-600">
          So nobody is asked to pay outside the clinic. Doses, repetitions and dates are never affected.
        </p>
        <div className="mt-3 space-y-2">
          {(Object.keys(SCAN_MODE_COPY) as ContactScanMode[]).map((mode) => (
            <label
              key={mode}
              className={`flex cursor-pointer gap-3 rounded-xl border p-3 transition ${
                optimisticMode === mode ? "border-teal-600 bg-teal-50/60" : "border-slate-200 hover:bg-slate-50"
              }`}
            >
              <input
                type="radio"
                name="contact_scan_mode"
                className="mt-1"
                checked={optimisticMode === mode}
                disabled={isPending}
                onChange={() => save(mode)}
              />
              <span>
                <span className="block text-sm font-semibold text-slate-900">{SCAN_MODE_COPY[mode].label}</span>
                <span className="mt-0.5 block text-sm text-slate-600">{SCAN_MODE_COPY[mode].help}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {error && (
        <p role="alert" className="mt-4 text-sm font-semibold text-red-700">
          {error}
        </p>
      )}
    </Fold>
  );
}
