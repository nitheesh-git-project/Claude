"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { isValidStoredPhone } from "@/lib/phoneNumber";
import PhoneNumberField from "@/components/PhoneNumberField";

/**
 * The booking confirmation's one follow-up question for a patient who
 * skipped the phone number before paying. Optional: the reminder and the
 * session link go by email whether or not it is given. Saved to the
 * patient's own profile row (the same write Edit Profile makes).
 */
export default function AddPhoneAfterBooking() {
  const [phone, setPhone] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    if (!isValidStoredPhone(phone)) {
      setError("Please enter a valid phone number.");
      return;
    }
    setState("saving");
    const supabase = createClient();
    const { data } = await supabase.auth.getSession();
    const userId = data.session?.user.id;
    if (!userId) {
      setState("idle");
      setError("We couldn't save it just now. You can add it later in your profile.");
      return;
    }
    const { error: updateError } = await supabase.from("profiles").update({ phone: phone.trim() }).eq("id", userId);
    if (updateError) {
      setState("idle");
      setError("We couldn't save it just now. You can add it later in your profile.");
      return;
    }
    setState("saved");
  }

  if (state === "saved") {
    return (
      <p data-testid="booking-phone-saved" role="status" className="mt-6 rounded-2xl border border-teal-100 bg-teal-50 p-4 text-left text-base text-teal-900">
        Thanks. We&apos;ll call this number only if we need to reach you about your session.
      </p>
    );
  }

  return (
    <form method="post"
      data-testid="booking-add-phone"
      onSubmit={(e) => void save(e)}
      className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-left"
    >
      <p className="text-base font-bold text-slate-900">One more thing, if you like</p>
      <p className="mt-1 text-sm text-slate-700">
        A phone number lets the clinic reach you if your time has to change. Your link and reminders come by email either way.
      </p>
      <div className="mt-3">
        <PhoneNumberField value={phone} onChange={setPhone} labelClassName="block font-semibold mb-1.5 text-slate-900" />
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={state === "saving"}
        className="mt-3 min-h-12 w-full rounded-xl bg-teal-700 px-5 py-3 text-base font-bold text-white transition hover:bg-teal-800 disabled:opacity-60 sm:w-auto"
      >
        {state === "saving" ? "Saving..." : "Save phone number"}
      </button>
    </form>
  );
}
