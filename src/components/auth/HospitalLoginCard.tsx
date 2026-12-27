"use client";

import { useState } from "react";
import PhoneCodeSignIn from "@/components/auth/PhoneCodeSignIn";
import { createClient } from "@/lib/supabase/client";
import { signInErrorMessage } from "@/lib/networkError";
import AuthSplitLayout from "./AuthSplitLayout";
import PasswordInput from "./PasswordInput";

export default function HospitalLoginCard({
  phoneEnabled = false,
  returnTo = null,
}: {
  phoneEnabled?: boolean;
  /** A page inside this door's dashboard to open after signing in, already
   *  checked by safeReturnPath (src/lib/returnTo.ts); null for the front page. */
  returnTo?: string | null;
} = {}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
    window.location.href = returnTo ?? "/hospital/dashboard";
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

  return (
    <AuthSplitLayout photo={"hospital"} kicker="For hospitals" line="Refer a patient for physiotherapy and follow their progress.">
      <div>
        <div className="w-14 h-14 bg-teal-100 text-teal-700 rounded-xl flex items-center justify-center text-2xl mx-auto mb-4">
          <i className="fa-solid fa-hospital"></i>
        </div>
        <h1 className="text-xl font-bold text-slate-900 text-center">
          Partner Portal Login
        </h1>
        <p className="text-xs text-slate-500 text-center mt-1">
          For onboarded hospital & clinic partners
        </p>

        {error && (
          <div role="alert" className="mt-6 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
            {error}
          </div>
        )}

        {phoneMode ? (
          <PhoneCodeSignIn purpose={phoneMode} returnTo={returnTo} onCancel={() => setPhoneMode(null)} />
        ) : forgotMode ? (
          forgotSent ? (
            <div className="text-xs space-y-4 mt-6">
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
            </div>
          ) : (
            <form method="post" onSubmit={handleForgotPassword} className="space-y-4 text-xs mt-6">
              <p className="text-slate-500">
                Enter your partner account email and we&apos;ll send you a
                link to reset your password.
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
            </form>
          )
        ) : (
          <>
            <form method="post" onSubmit={handleLogin} className="space-y-4 text-xs mt-6">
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

            <p className="text-[11px] text-slate-500 text-center mt-4">
              Interested in partnering?{" "}
              <a href="/hospitals" className="text-teal-700 font-semibold">
                Learn more
              </a>
            </p>
          </>
        )}
      </div>
    </AuthSplitLayout>
  );
}
