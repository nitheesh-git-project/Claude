"use client";

import { useEffect, useState } from "react";
import PhoneCodeSignIn from "@/components/auth/PhoneCodeSignIn";
import { createClient } from "@/lib/supabase/client";
import { signInErrorMessage } from "@/lib/networkError";
import AuthSplitLayout from "./AuthSplitLayout";
import { checkReferralCode, type ReferralCodeCheck } from "@/lib/checkReferralCode";
import { isValidEmail } from "@/lib/validateEmail";
import { isValidStoredPhone } from "@/lib/phoneNumber";
import PhoneNumberField from "@/components/PhoneNumberField";
import ConfirmPasswordField from "./ConfirmPasswordField";
import EmailField from "./EmailField";
import PasswordField from "./PasswordField";
import PasswordInput from "./PasswordInput";
import TermsCheckbox, { TERMS_REQUIRED_MESSAGE } from "@/components/legal/TermsCheckbox";
import { signupTermsMetadata } from "@/lib/policyAcceptance";
import { MAX_NAME_LENGTH } from "@/lib/profileChangeValidation";

export default function PatientAuthCard({
  /** `?tab=register` on /patient/login, read by the page: the bare
   *  /patient/register address (an invite page without its invite) sends
   *  people to the sign-up side. */
  initialTab = "login",
  /** Whether Settings -> Sign-in & Security has phone sign-in on. */
  phoneEnabled = false,
  initialReferralCode = "",
  returnTo = null,
}: {
  initialTab?: "login" | "register";
  phoneEnabled?: boolean;
  /** A hospital's code from its QR or short link: filled in and checked. */
  initialReferralCode?: string;
  /** A page inside this door's dashboard to open after signing in, already
   *  checked by safeReturnPath (src/lib/returnTo.ts); null for the front page. */
  returnTo?: string | null;
} = {}) {
  const [tab, setTab] = useState<"login" | "register">(initialTab);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [registerEmail, setRegisterEmail] = useState("");
  const [registerPhone, setRegisterPhone] = useState("");
  const [registerPassword, setRegisterPassword] = useState("");
  const [registerConfirmPassword, setRegisterConfirmPassword] = useState("");
  const [termsAgreed, setTermsAgreed] = useState(false);
  const [referralCheck, setReferralCheck] = useState<ReferralCodeCheck>({
    status: "idle",
  });
  const [forgotMode, setForgotMode] = useState(false);
  // What was typed in the sign-in box, carried to the reset box so a patient
  // who taps "Forgot password?" does not type the same address again.
  const [typedEmail, setTypedEmail] = useState("");
  // Phone code sign-in / reset (PhoneCodeSignIn), offered only while an
  // admin has it switched on (the page reads that on the server).
  const [phoneMode, setPhoneMode] = useState<"signin" | "reset" | null>(null);
  const [forgotSubmitting, setForgotSubmitting] = useState(false);
  const [forgotSent, setForgotSent] = useState(false);
  const supabase = createClient();

  // A code that arrived in the link is checked once on arrival, so the
  // patient sees "Referred by <hospital>" without touching the field.
  useEffect(() => {
    if (!initialReferralCode) return;
    let active = true;
    void checkReferralCode(initialReferralCode).then((check) => {
      if (active) setReferralCheck(check);
    });
    return () => {
      active = false;
    };
  }, [initialReferralCode]);

  async function handleReferralCodeBlur(e: React.FocusEvent<HTMLInputElement>) {
    const code = e.target.value;
    if (!code.trim()) {
      setReferralCheck({ status: "idle" });
      return;
    }
    setReferralCheck({ status: "checking" });
    setReferralCheck(await checkReferralCode(code));
  }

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
    // back to "Sign In" for however long that navigation takes. Hard nav
    // (not router.push) so the fresh cookies set by signInWithPassword are
    // guaranteed to be sent with the very next request to the proxy - a
    // client-side soft nav can race the cookie write.
    window.location.href = returnTo ?? "/patient/dashboard";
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
    // Always show the same confirmation regardless of whether the email is
    // registered, so this can't be used to probe which emails have accounts.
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
    const referralCode = (formData.get("referralCode") as string)?.trim();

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

    if (referralCheck.status === "invalid") {
      setLoading(false);
      setError(
        "That referral code isn't recognized. Please double-check it or clear the field to continue without one."
      );
      return;
    }

    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          role: "patient",
          full_name: fullName,
          phone,
          referral_code: referralCode || undefined,
          ...signupTermsMetadata(),
        },
      },
    });
    if (error) {
      setLoading(false);
      setError(signInErrorMessage(error));
      return;
    }

    // No session back means the Supabase project has email confirmation
    // switched on, which this app deliberately does not use: a patient is
    // gated by the admin's approval, not by clicking a link in their inbox,
    // and asking for both was two queues to clear before anyone could book.
    // So this is a misconfiguration, not a step -- say something a patient
    // can act on and leave the detail in the server logs.
    // See "Registration and approval" in README.md.
    if (!data.session) {
      setLoading(false);
      console.error(
        "Patient signup returned no session -- turn OFF Confirm email in Supabase Auth settings."
      );
      setError(
        "Your account was created but we couldn't sign you in. Please try signing in, or contact us if that doesn't work."
      );
      setTab("login");
      return;
    }

    // Not straight to the dashboard: a brand-new patient account starts
    // unapproved and the proxy would bounce them to /pending-approval
    // anyway, so send them there directly. Left in the loading state
    // deliberately -- see handleLogin's comment.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load on purpose: the auth cookies just changed
    window.location.href = "/pending-approval";
  }

  return (
    <AuthSplitLayout photo={tab === "register" ? "patient-register" : "patient"} kicker="For patients" line="Care that comes to you, at home or on a video call.">
      <div>
        <h2 className="text-2xl font-bold text-slate-900 text-center">
          {tab === "register" ? "Create your patient account" : "Patient Portal Login"}
        </h2>
        <p className="text-xs text-slate-500 text-center mt-1">
          {tab === "register"
            ? "The clinic checks new accounts - you can book straight away"
            : "Access your sessions and your exercise plan"}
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
            Register Account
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
                Don&apos;t have an account?{" "}
                <button
                  onClick={() => {
                    setTab("register");
                    setForgotMode(false);
                    setForgotSent(false);
                  }}
                  className="text-teal-700 font-semibold hover:underline"
                >
                  Register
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
                  defaultValue={typedEmail}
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
                Don&apos;t have an account?{" "}
                <button
                  type="button"
                  onClick={() => {
                    setTab("register");
                    setForgotMode(false);
                  }}
                  className="text-teal-700 font-semibold hover:underline"
                >
                  Register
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
                onChange={(e) => setTypedEmail(e.target.value)}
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
            <label className="block">
              <span className="block font-semibold mb-1">
                Referral Code{" "}
                <span className="font-normal text-slate-500">(optional)</span>
              </span>
              <input
                type="text"
                name="referralCode"
                defaultValue={initialReferralCode}
                placeholder="e.g. from your hospital/clinic"
                maxLength={40}
                onChange={() => setReferralCheck({ status: "idle" })}
                onBlur={handleReferralCodeBlur}
                className="w-full p-3 rounded-xl border border-slate-300"
              />
              {referralCheck.status === "checking" && (
                <p className="text-slate-500 mt-1">Checking code...</p>
              )}
              {referralCheck.status === "valid" && (
                <p className="text-teal-700 font-semibold mt-1">
                  <i className="fa-solid fa-circle-check mr-1"></i>
                  Valid - referred by {referralCheck.hospitalName ?? "your partner hospital"}
                </p>
              )}
              {referralCheck.status === "invalid" && (
                <p className="text-red-600 font-semibold mt-1">
                  <i className="fa-solid fa-circle-exclamation mr-1"></i>
                  Code not recognized - double-check it or leave blank
                </p>
              )}
            </label>
            <p className="text-slate-500 leading-relaxed">
              Our team checks every new account. You don&apos;t have to wait for
              that: book your first session straight away and your account opens as you book.
            </p>
            <TermsCheckbox id="patient-register-terms" checked={termsAgreed} onChange={setTermsAgreed} />
            <button
              type="submit"
              disabled={loading}
              className="w-full bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-bold min-h-12 px-4 rounded-xl transition"
            >
              {loading ? "Creating account..." : "Create Account"}
            </button>
          </form>
        )}
      </div>
    </AuthSplitLayout>
  );
}
