import { createAdminClient } from "@/lib/supabase/admin";
import { loadPhoneLoginControls } from "@/lib/phoneLoginServer";
import Fold from "@/components/admin/Fold";
import PhoneLoginSwitch from "@/components/admin/PhoneLoginSwitch";

// Settings -> Sign-in & Security -> Phone sign-in. Self-fetching like
// EmailSettings; its route is requireAdminScope("settings").
export default async function PhoneLoginSettings() {
  const read = await loadPhoneLoginControls(createAdminClient());
  return (
    <Fold
      id="access-phone"
      icon="fa-mobile-screen"
      title="Sign in with a phone code"
      now={read.status === "unreadable" ? "Couldn't be checked just now" : read.controls.enabled ? "On" : "Off"}
    >
      <div data-testid="phone-login-settings">
      <p className="text-sm text-slate-600 mb-4">
        Patients, therapists and hospitals can sign in with a code texted to their phone. You always use your email and password. Your
        developer sets up the text messages first (docs/auth/PHONE-SIGN-IN.md).
      </p>
      {read.status === "unreadable" ? (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          We couldn&apos;t check this setting just now, so phone sign-in is not offered. Refresh to try again.
        </p>
      ) : (
        <PhoneLoginSwitch enabled={read.controls.enabled} />
      )}
      </div>
    </Fold>
  );
}
