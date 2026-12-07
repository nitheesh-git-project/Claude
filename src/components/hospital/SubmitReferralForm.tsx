"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "@/lib/useRouter";
import PhoneNumberField from "@/components/PhoneNumberField";
import { isValidStoredPhone } from "@/lib/phoneNumber";
import { MIN_HOME_VISIT_ADDRESS_LENGTH, REFERRAL_LIMITS } from "@/lib/referralLimits";
import { forgetDraft } from "@/lib/textDrafts";

/** The typed fields kept as drafts until the referral is sent. */
/** One-tap reasons for the Medical Issue box: the hospital taps, edits if it
 *  wants, and sends. Words a ward nurse would use, not a catalog's. */
const ISSUE_CHIPS = ["Back pain", "Neck pain", "Knee pain", "Shoulder pain", "After surgery", "Stroke recovery", "Sports injury", "Balance or falls"] as const;

const REFERRAL_DRAFT_FIELDS = ["patient_name", "patient_email", "address", "pincode", "medical_issue", "treatment_needed"] as const;

export default function SubmitReferralForm({
  homeVisitEnabled,
  languages,
}: {
  // Master switch from site_settings -- a hospital shouldn't be offered a
  // delivery mode the platform hasn't turned on yet, same gate the public
  // booking wizards already honour.
  homeVisitEnabled: boolean;
  // The languages the clinic books in (site_settings.booking_languages).
  // A picker rather than free text: the route refuses anything else.
  languages: string[];
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [visitMode, setVisitMode] = useState<"online" | "home_visit">("online");
  // Not a FormData field like the rest: PhoneNumberField owns a country code
  // and a national number and composes the stored E.164 string, so the value
  // lives in state and is reset by hand below rather than by form.reset().
  const [patientPhone, setPatientPhone] = useState("");
  // PhoneNumberField seeds its country/national state from `value` on first
  // render only (deliberately -- see its comment), so clearing the string
  // after a submit does not clear what is on screen. Bumping this key
  // remounts it, which is what actually empties the field.
  const [phoneFieldKey, setPhoneFieldKey] = useState(0);
  const [submittedName, setSubmittedName] = useState("");
  const successRef = useRef<HTMLDivElement>(null);
  const issueRef = useRef<HTMLTextAreaElement>(null);

  // Appends a chip to the box through the native setter and an input event,
  // so the draft keeper (and anything else listening) sees it like typing.
  function addIssue(chip: string) {
    const box = issueRef.current;
    if (!box) return;
    const current = box.value.trim();
    if (current.toLowerCase().includes(chip.toLowerCase())) return;
    const next = current ? `${current}, ${chip.toLowerCase()}` : chip;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(box, next);
    box.dispatchEvent(new Event("input", { bubbles: true }));
    box.focus();
  }
  const router = useRouter();

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuccess(false);

    const formData = new FormData(e.currentTarget);
    const pincode = (formData.get("pincode") as string) || "";
    if (visitMode === "home_visit" && !/^[1-9]\d{5}$/.test(pincode.trim())) {
      setLoading(false);
      setError("Enter the patient's 6-digit pincode for a home visit referral.");
      return;
    }
    // Required, because the clinic phones this patient before sending them a
    // registration link -- a referral with no number means going back to the
    // hospital to ask for one, which is the delay this field removes.
    if (!isValidStoredPhone(patientPhone)) {
      setLoading(false);
      setError("Enter the patient's phone number so our team can reach them.");
      return;
    }
    const ageText = ((formData.get("patient_age") as string) || "").trim();
    const age = Number(ageText);
    if (!/^\d{1,3}$/.test(ageText) || age > 120) {
      setLoading(false);
      setError("Enter the patient's age in years.");
      return;
    }
    const email = ((formData.get("patient_email") as string) || "").trim();
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      setLoading(false);
      setError("That email address doesn't look right. Leave it blank if the patient has none.");
      return;
    }
    if (formData.get("patient_consent") !== "on") {
      setLoading(false);
      setError("Confirm the patient has agreed to be referred and to share these details.");
      return;
    }

    // Through a route rather than straight into the table. The insert
    // policy only ever checked that the row named this hospital, so a
    // suspended or never-approved partner could keep filing referrals, and
    // every rule above was enforced in this file alone -- see the route's
    // own comment. The checks here stay, because catching a blank field in
    // the browser is faster and kinder than a round trip; they are no
    // longer the only place they happen.
    let res: Response;
    try {
      res = await fetch("/api/hospital/submit-referral", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientName: formData.get("patient_name") as string,
          patientPhone,
          patientAge: age,
          patientEmail: email,
          patientConsent: true,
          address: (formData.get("address") as string) || "",
          preferredLanguage: (formData.get("preferred_language") as string) || "",
          medicalIssue: formData.get("medical_issue") as string,
          treatmentNeeded: (formData.get("treatment_needed") as string) || "",
          visitMode,
          pincode: visitMode === "home_visit" ? pincode.trim() : "",
        }),
      });
    } catch {
      // A request that died on a bad connection must leave the form exactly
      // as it was, with everything the hospital typed still in it.
      setLoading(false);
      setError("Could not reach us just now. Please check your connection and try again.");
      return;
    }

    setLoading(false);
    if (!res.ok) {
      // The route answers with a sentence naming what it refused -- a
      // suspended account, a pincode, a withdrawn home-visit service. Read
      // it rather than replacing all of them with one generic line.
      const payload = await res.json().catch(() => null);
      setError(
        (payload as { error?: string } | null)?.error ??
          "Could not submit the referral. Please try again."
      );
      return;
    }
    setSubmittedName((formData.get("patient_name") as string) || "the patient");
    setSuccess(true);
    REFERRAL_DRAFT_FIELDS.forEach((n) => forgetDraft(`referral:${n}`));
    setVisitMode("online");
    setPatientPhone("");
    setPhoneFieldKey((k) => k + 1);
    (e.target as HTMLFormElement).reset();
    router.refresh();
    // The form is long: on a phone the confirmation sits above the fold the
    // person has just scrolled past. Bring it into view and focus it so a
    // screen reader reads it too.
    requestAnimationFrame(() => {
      successRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      successRef.current?.focus();
    });
  }

  if (success) {
    return (
      <div
        ref={successRef}
        tabIndex={-1}
        role="status"
        className="rounded-xl border border-teal-200 bg-teal-50 p-5 text-teal-900 outline-none"
      >
        <p className="text-base font-bold">Referral sent</p>
        <p className="mt-1 text-base">
          We&apos;ll call {submittedName}; track it in{" "}
          <Link href="/hospital/dashboard/referrals" className="font-semibold underline">
            Your Referrals
          </Link>
          .
        </p>
        <button
          type="button"
          onClick={() => setSuccess(false)}
          className="mt-4 min-h-11 rounded-xl bg-blue-700 px-5 font-bold text-white hover:bg-blue-800"
        >
          Refer another
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 text-base sm:text-sm">
      {error && (
        <div className="text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
          {error}
        </div>
      )}

      <label className="block">
        <span className="block font-semibold mb-1">Patient Full Name</span>
        <input data-draft="referral:patient_name"
          name="patient_name"
          required
          maxLength={REFERRAL_LIMITS.patientName}
          className="w-full min-h-11 p-2.5 rounded-lg border border-slate-300 text-base sm:text-sm"
        />
      </label>
      <PhoneNumberField
        key={phoneFieldKey}
        value={patientPhone}
        onChange={setPatientPhone}
        name="patient_phone"
        label="Patient Phone Number"
        required
        defaultCountry="IN"
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="block font-semibold mb-1">Patient Age</span>
          <input
            name="patient_age"
            type="number"
            inputMode="numeric"
            min={0}
            max={120}
            required
            className="w-full min-h-11 p-2.5 rounded-lg border border-slate-300 text-base sm:text-sm"
          />
        </label>
      </div>
      {homeVisitEnabled && (
        <div>
          <label className="block font-semibold mb-1">Session Type</label>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setVisitMode("online")}
              className={`flex-1 min-h-11 rounded-lg border px-3 py-2 font-semibold transition ${
                visitMode === "online"
                  ? "border-blue-700 bg-blue-50 text-blue-800"
                  : "border-slate-300 text-slate-600"
              }`}
            >
              Online Consultation
            </button>
            <button
              type="button"
              onClick={() => setVisitMode("home_visit")}
              className={`flex-1 min-h-11 rounded-lg border px-3 py-2 font-semibold transition ${
                visitMode === "home_visit"
                  ? "border-blue-700 bg-blue-50 text-blue-800"
                  : "border-slate-300 text-slate-600"
              }`}
            >
              Home Visit
            </button>
          </div>
        </div>
      )}
      {visitMode === "home_visit" && (
        <>
          <label className="block">
            <span className="block font-semibold mb-1">
              Address <span className="font-normal text-slate-500">(where the therapist will visit)</span>
            </span>
            <input
              data-draft="referral:address"
              name="address"
              required
              minLength={MIN_HOME_VISIT_ADDRESS_LENGTH}
              maxLength={REFERRAL_LIMITS.address}
              className="w-full min-h-11 p-2.5 rounded-lg border border-slate-300 text-base sm:text-sm"
            />
          </label>
          <label className="block">
            <span className="block font-semibold mb-1">Pincode</span>
            <input
              data-draft="referral:pincode"
              name="pincode"
              inputMode="numeric"
              maxLength={6}
              required
              className="w-full min-h-11 p-2.5 rounded-lg border border-slate-300 text-base sm:text-sm sm:w-1/2"
            />
          </label>
        </>
      )}
      <label className="block">
        <span className="block font-semibold mb-1">Medical Issue</span>
        <span className="mb-2 flex flex-wrap gap-1.5" role="group" aria-label="Common reasons, tap to add">
          {ISSUE_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => addIssue(chip)}
              className="min-h-9 rounded-full border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 transition hover:border-blue-500 hover:text-blue-800"
            >
              + {chip}
            </button>
          ))}
        </span>
        <textarea
          ref={issueRef}
          data-draft="referral:medical_issue"
          name="medical_issue"
          rows={2}
          required
          maxLength={REFERRAL_LIMITS.medicalIssue}
          className="w-full min-h-11 p-2.5 rounded-lg border border-slate-300 text-base sm:text-sm"
        />
      </label>
      {/* Only what the clinic needs to call the patient is asked up front;
          the rest is one tap away, so a referral takes about 30 seconds. */}
      <details className="rounded-lg border border-slate-200 p-3">
        <summary className="cursor-pointer font-semibold text-slate-700">More details (optional)</summary>
        <div className="mt-3 space-y-3">
          <label className="block">
            <span className="block font-semibold mb-1">Patient Email</span>
            <input data-draft="referral:patient_email" name="patient_email" type="email" autoComplete="off" maxLength={254} className="w-full min-h-11 p-2.5 rounded-lg border border-slate-300 text-base sm:text-sm" />
          </label>
          <label className="block">
            <span className="block font-semibold mb-1">Preferred Language</span>
            <select name="preferred_language" defaultValue="" className="w-full min-h-11 p-2.5 rounded-lg border border-slate-300 text-base sm:text-sm bg-white">
              <option value="">No preference</option>
              {languages.map((language) => (
                <option key={language} value={language}>
                  {language}
                </option>
              ))}
            </select>
          </label>
          {visitMode === "online" && (
            <label className="block">
              <span className="block font-semibold mb-1">Address</span>
              <input data-draft="referral:address" name="address" maxLength={REFERRAL_LIMITS.address} className="w-full min-h-11 p-2.5 rounded-lg border border-slate-300 text-base sm:text-sm" />
            </label>
          )}
          <label className="block">
            <span className="block font-semibold mb-1">Treatment Needed</span>
            <textarea data-draft="referral:treatment_needed" name="treatment_needed" rows={2} maxLength={REFERRAL_LIMITS.treatmentNeeded} className="w-full min-h-11 p-2.5 rounded-lg border border-slate-300 text-base sm:text-sm" />
          </label>
        </div>
      </details>
      {/* A hospital passing a patient's health details on needs their
          agreement, and the clinic needs to be able to show it had it. */}
      <label className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
        <input type="checkbox" name="patient_consent" required className="mt-1 h-4 w-4" />
        <span>
          The patient has agreed to be referred to MoveRestore and to these details being shared with the
          clinic for their care.
        </span>
      </label>
      <button
        type="submit"
        disabled={loading}
        className="w-full bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white font-bold min-h-11 py-3 rounded-xl transition"
      >
        {loading ? "Submitting..." : "Submit Referral"}
      </button>
    </form>
  );
}
