"use client";

import { useState } from "react";
import PhoneCodeSignIn from "@/components/auth/PhoneCodeSignIn";
import { createClient } from "@/lib/supabase/client";
import { signInErrorMessage } from "@/lib/networkError";
import AuthSplitLayout from "./AuthSplitLayout";
import { isValidEmail } from "@/lib/validateEmail";
import { isValidStoredPhone } from "@/lib/phoneNumber";
import PhoneNumberField from "@/components/PhoneNumberField";
import ConfirmPasswordField from "./ConfirmPasswordField";
import EmailField from "./EmailField";
import PasswordField from "./PasswordField";
import { THERAPIST_SPECIALTIES } from "@/lib/therapistSpecialties";
import { MAX_YEARS_EXPERIENCE } from "@/lib/therapistExperience";
import PasswordInput from "./PasswordInput";
import TermsCheckbox, { TERMS_REQUIRED_MESSAGE } from "@/components/legal/TermsCheckbox";
import { signupTermsMetadata } from "@/lib/policyAcceptance";
import { MAX_NAME_LENGTH } from "@/lib/profileChangeValidation";

export default function TherapistAuthCard({
  phoneEnabled = false,
  returnTo = null,
}: {
  phoneEnabled?: boolean;
  /** A page inside this door's dashboard to open after signing in, already
   *  checked by safeReturnPath (src/lib/returnTo.ts); null for the front page. */
  returnTo?: string | null;
} = {}) {
  const [tab, setTab] = useState<"login" | "register">("login");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [registerEmail, setRegisterEmail] = useState("");
  const [termsAgreed, setTermsAgreed] = useState(false);
  const [registerPhone, setRegisterPhone] = useState("");
  const [registerPassword, setRegisterPassword] = useState("");
  const [registerConfirmPassword, setRegisterConfirmPassword] = useState("");
  const [forgotMode, setForgotMode] = useState(false);
  // Phone code sign-in / reset (PhoneCodeSignIn), offered only while an
  // admin has it switched on (the page reads that on the server).
  const [phoneMode, setPhoneMode] = useState<"signin" | "reset" | null>(null);
  const [forgotSubmitting, setForgotSubmitting] = useState(false);
  const [forgotSent, setForgotSent] = useState(false);
  const supabase = createClient();

  async function handleLogin(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    const formData = new FormData(e.currentTarget);
    const { error } = await supabase.auth.signInWithPassword({
      email: formData.get("email") as string,
      password: formData.get("password") as string,
    });
    if (error) {
      setLoading(false);
      setError(signInErrorMessage(error));
      return;
    }
    // Left in the loading state deliberately -- a hard navigation is about
    // to replace this page, so resetting it first just flashes the button
    // back to "Sign In" for however long that navigation takes. Hard nav so
    // the fresh cookies set by signInWithPassword are guaranteed to be sent
    // with the very next request to the proxy.
    window.location.href = returnTo ?? "/therapist/dashboard";
  }

  async function handleForgotPassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setForgotSubmitting(true);
    const formData = new FormData(e.currentTarget);
    const email = formData.get("email") as string;
    await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setForgotSubmitting(false);
    setForgotSent(true);
  }

  async function handleRegister(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    const formData = new FormData(e.currentTarget);
    const email = formData.get("email") as string;
    const password = formData.get("password") as string;
    const confirmPassword = formData.get("confirmPassword") as string;
    const fullName = formData.get("fullName") as string;
    const phone = formData.get("phone") as string;
    const credentials = formData.get("credentials") as string;
    const specialization = formData.get("specialization") as string;
    const yearsExperience = formData.get("yearsExperience") as string;

    if (!isValidEmail(email)) {
      setLoading(false);
      setError("Please enter a valid email address.");
      return;
    }

    if (!isValidStoredPhone(phone)) {
      setLoading(false);
      setError("Please enter a valid phone number.");
      return;
    }

    // Checked here as well as by the number box's own min/max, because the
    // box is only what a browser enforces and this is the value an admin
    // reads when deciding whether to approve the application.
    const years = Number(yearsExperience);
    if (
      yearsExperience.trim() === "" ||
      !Number.isInteger(years) ||
      years < 0 ||
      years > MAX_YEARS_EXPERIENCE
    ) {
      setLoading(false);
      setError(
        `Please enter your years of experience as a whole number between 0 and ${MAX_YEARS_EXPERIENCE}.`
      );
      return;
    }

    if (password !== confirmPassword) {
      setLoading(false);
      setError("Passwords do not match. Please re-enter them.");
      return;
    }

    if (!termsAgreed) {
      setLoading(false);
      setError(TERMS_REQUIRED_MESSAGE);
      return;
    }

    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        // specialization and years_experience ride along with credentials:
        // the trigger copies all three onto the profile row, and all three
        // are what an admin reads on the approvals queue.
        data: {
          role: "therapist",
          full_name: fullName,
          phone,
          credentials,
          specialization,
          years_experience: years,
          ...signupTermsMetadata(),
        },
      },
    });
    if (error) {
      setLoading(false);
      setError(signInErrorMessage(error));
      return;
    }

    // Same misconfiguration case as the patient card -- this app gates on
    // the admin's approval, never on email confirmation, for either
    // self-serve role.
    if (!data.session) {
      setLoading(false);
      console.error(
        "Therapist signup returned no session -- turn OFF Confirm email in Supabase Auth settings."
      );
      setError(
        "Your application was submitted but we couldn't sign you in. Please try signing in, or contact us if that doesn't work."
      );
      setTab("login");
      return;
    }

    // Left in the loading state deliberately -- see handleLogin's comment.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load on purpose: the auth cookies just changed
    window.location.href = "/pending-approval";
  }

  return (
    <AuthSplitLayout photo={tab === "register" ? "therapist-register" : "therapist"} kicker="For therapists" line="Your day, your patients and your earnings, in one place.">
      <div>
        <h2 className="text-2xl font-bold text-slate-900 text-center">
          Therapist Portal
        </h2>
        <p className="text-xs text-slate-500 text-center mt-1">
          Log in to your dashboard or apply to join the network
        </p>

        <div className="flex border-b border-slate-200 mt-6 mb-6">
          <button
            onClick={() => {
              setTab("login");
              setForgotMode(false);
              setRegisterEmail("");
              setRegisterPhone("");
              setRegisterPassword("");
              setRegisterConfirmPassword("");
            }}
            className={`flex-1 min-h-11 pb-2 font-bold text-sm ${
              tab === "login"
                ? "text-teal-700 border-b-2 border-teal-700"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Sign In
          </button>
          <button
            onClick={() => {
              setTab("register");
              setForgotMode(false);
              setRegisterEmail("");
              setRegisterPhone("");
              setRegisterPassword("");
              setRegisterConfirmPassword("");
            }}
            className={`flex-1 min-h-11 pb-2 font-bold text-sm ${
              tab === "register"
                ? "text-teal-700 border-b-2 border-teal-700"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Apply to Join
          </button>
        </div>

        {error && (
          <div role="alert" className="mb-4 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
            {error}
          </div>
        )}
        {info && (
          <div className="mb-4 text-xs text-teal-800 bg-teal-50 border border-teal-200 rounded-lg p-3">
            {info}
          </div>
        )}

        {tab === "login" && phoneMode ? (
          <PhoneCodeSignIn purpose={phoneMode} returnTo={returnTo} onCancel={() => setPhoneMode(null)} />
        ) : tab === "login" && forgotMode ? (
          forgotSent ? (
            <div className="text-xs space-y-4">
              <div className="bg-teal-50 border border-teal-200 rounded-lg p-3 text-teal-800">
                If an account exists for that email, we&apos;ve sent a
                password reset link. Check your inbox (and spam folder).
              </div>
              <button
                onClick={() => {
                  setForgotMode(false);
                  setForgotSent(false);
                }}
                className="text-teal-700 font-semibold hover:underline"
              >
                ← Back to Sign In
              </button>
              <p className="text-slate-500">
                Not a member yet?{" "}
                <button
                  onClick={() => {
                    setTab("register");
                    setForgotMode(false);
                    setForgotSent(false);
                  }}
                  className="text-teal-700 font-semibold hover:underline"
                >
                  Apply to Join
                </button>
              </p>
            </div>
          ) : (
            <form method="post" onSubmit={handleForgotPassword} className="space-y-4 text-xs">
              <p className="text-slate-500">
                Enter your account email and we&apos;ll send you a link to
                reset your password.
              </p>
              <label className="block">
                <span className="block font-semibold mb-1">Email Address</span>
                <input
                  type="email"
                  name="email"
                  autoComplete="email"
                  required
                  maxLength={254}
                  className="w-full p-3 rounded-xl border border-slate-300"
                />
              </label>
              <button
                type="submit"
                disabled={forgotSubmitting}
                className="w-full bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-bold min-h-12 px-4 rounded-xl transition"
              >
                {forgotSubmitting ? "Sending..." : "Send Reset Link"}
              </button>
              {phoneEnabled && (
                <button
                  type="button"
                  onClick={() => {
                    setForgotMode(false);
                    setPhoneMode("reset");
                  }}
                  className="w-full min-h-[44px] text-teal-700 font-semibold hover:underline"
                >
                  Text me a code instead
                </button>
              )}
              <button
                type="button"
                onClick={() => setForgotMode(false)}
                className="w-full text-slate-500 font-semibold"
              >
                ← Back to Sign In
              </button>
              <p className="text-center text-slate-500">
                Not a member yet?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setTab("register");
                    setForgotMode(false);
                  }}
                  className="text-teal-700 font-semibold hover:underline"
                >
                  Apply to Join
                </button>
              </p>
            </form>
          )
        ) : tab === "login" ? (
          <form method="post" onSubmit={handleLogin} className="space-y-4 text-xs">
            <label className="block">
              <span className="block font-semibold mb-1">Email Address</span>
              <input
                type="email"
                name="email"
                autoComplete="email"
                required
                maxLength={254}
                className="w-full p-3 rounded-xl border border-slate-300"
              />
            </label>
            <div>
              <label className="block">
                <span className="block font-semibold mb-1">Password</span>
                <PasswordInput
                  name="password"
                  autoComplete="current-password"
                  required
                  maxLength={72}
                  className="w-full p-3 rounded-xl border border-slate-300"
                />
              </label>
              <button
                type="button"
                onClick={() => setForgotMode(true)}
                className="inline-flex min-h-11 items-center text-teal-700 font-semibold hover:underline"
              >
                Forgot password?
              </button>
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-bold min-h-12 px-4 rounded-xl transition"
            >
              {loading ? "Signing in..." : "Sign In"}
            </button>
            {phoneEnabled && (
              <button
                type="button"
                onClick={() => setPhoneMode("signin")}
                className="w-full min-h-[44px] text-teal-700 font-semibold hover:underline"
              >
                Sign in with a phone code instead
              </button>
            )}
          </form>
        ) : (
          <form method="post" onSubmit={handleRegister} className="space-y-3 text-xs">
            <label className="block">
              <span className="block font-semibold mb-1">Full Name</span>
              <input
                type="text"
                name="fullName"
                autoComplete="name"
                required
                maxLength={MAX_NAME_LENGTH}
                className="w-full p-3 rounded-xl border border-slate-300"
              />
            </label>
            <EmailField value={registerEmail} onChange={setRegisterEmail} />
            <PhoneNumberField value={registerPhone} onChange={setRegisterPhone} required />
            <label className="block">
              <span className="block font-semibold mb-1">
                Qualifications & License / Council Reg No.
              </span>
              <input
                type="text"
                name="credentials"
                placeholder="e.g. BPT, MPT - Council Reg: PT-XXXXXX"
                required
                maxLength={200}
                className="w-full p-3 rounded-xl border border-slate-300"
              />
            </label>
            <label className="block">
              <span className="block font-semibold mb-1">Specialist In</span>
              <select
                name="specialization"
                required
                defaultValue=""
                className="w-full p-3 rounded-xl border border-slate-300 bg-white"
              >
                <option value="" disabled>
                  Choose your main area
                </option>
                {THERAPIST_SPECIALTIES.map((s) => (
                  <option key={s.key} value={s.label}>
                    {s.label}
                  </option>
                ))}
              </select>
              <span className="block text-slate-500 mt-1">
                Patients see this on your profile. Pick the one you mostly
                take - you can change it later from your dashboard.
              </span>
            </label>
            <label className="block">
              <span className="block font-semibold mb-1">Years of Experience</span>
              <input
                type="number"
                name="yearsExperience"
                inputMode="numeric"
                min={0}
                max={MAX_YEARS_EXPERIENCE}
                step={1}
                required
                placeholder="e.g. 6"
                className="w-full p-3 rounded-xl border border-slate-300"
              />
              <span className="block text-slate-500 mt-1">
                Whole years since you qualified. Patients see this beside your
                specialism.
              </span>
            </label>
            <PasswordField
              autoComplete="new-password"
              value={registerPassword}
              onChange={setRegisterPassword}
              label={
                <>
                  Create Password{" "}
                  <span className="font-normal text-slate-500">(for portal access)</span>
                </>
              }
            />
            <ConfirmPasswordField
              password={registerPassword}
              value={registerConfirmPassword}
              onChange={setRegisterConfirmPassword}
            />
            <TermsCheckbox id="therapist-register-terms" checked={termsAgreed} onChange={setTermsAgreed} />
            <button
              type="submit"
              disabled={loading}
              className="w-full bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-bold min-h-12 px-4 rounded-xl transition"
            >
              {loading ? "Submitting..." : "Submit Application"}
            </button>
          </form>
        )}
      </div>
    </AuthSplitLayout>
  );
}
