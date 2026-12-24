import type { Metadata } from "next";
import ProfileLoadFailed from "@/components/profile/ProfileLoadFailed";
import { createClient } from "@/lib/supabase/server";
import AccountSecuritySection from "@/components/profile/AccountSecuritySection";
import PhoneSignInSetupSection from "@/components/profile/PhoneSignInSetupSection";
import AvatarUpload from "@/components/profile/AvatarUpload";
import AccountCreatedNote from "@/components/profile/AccountCreatedNote";
import GatedProfileFields from "@/components/profile/GatedProfileFields";
import InstantProfileFields from "@/components/profile/InstantProfileFields";
import DashboardShell from "@/components/dashboard/DashboardShell";
import { HOSPITAL_NAV_ITEMS } from "@/lib/dashboardNavItems";
import { computeFieldStatus } from "@/lib/computeFieldStatus";
import { parseAdminSettings, SITE_SETTINGS_SELECT } from "@/lib/adminSettings";
import ProfileDetails, { ProfileDetailsList } from "@/components/profile/ProfileDetails";
import { organisationSummary } from "@/lib/profileSummaries";
import YourDataSection from "@/components/profile/YourDataSection";
import { isDebugNavVisible } from "@/lib/debugNavVisible";

export const metadata: Metadata = {
  title: "Edit Profile",
};

export default async function HospitalProfilePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return null;
  }

  // Independent of each other -- run in parallel instead of one at a time.
  // See admin/dashboard/page.tsx's identical Promise.all for the reasoning.
  const [
    { data: profile, error: profileError },
    { data: hospitalCodeRow },
    { data: settingsRow },
    { data: changeRequests, error: changeRequestsError },
  ] = await Promise.all([
      supabase
        .from("profiles")
        .select(
          "full_name, organization_name, email, phone, avatar_url, preferred_language, created_at"
        )
        .eq("id", user.id)
        .single(),

      // hospital_code is new/migration-dependent -- kept isolated, same
      // convention as the main hospital dashboard page.
      supabase.from("profiles").select("hospital_code").eq("id", user.id).maybeSingle(),

      // These site_settings columns are new/migration-dependent -- isolated
      // so a missing migration only disables Feature Control's effects, not
      // the whole page.
      supabase.from("site_settings").select(SITE_SETTINGS_SELECT).maybeSingle(),

      supabase
        .from("profile_change_requests")
        .select("id, status, admin_notes, changes, created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false }),
    ]);
  const adminSettings = parseAdminSettings(settingsRow);
  const email = profile?.email ?? user.email ?? "";
  const fieldStatus = computeFieldStatus(changeRequests ?? []);
  // A failed read is not a blank organisation. Rendered anyway, the form
  // showed empty fields as the current values and hid any change already
  // waiting for approval -- inviting a partner to "fill in" details that
  // exist, or to submit the same change twice.
  const profileUnreadable = !!profileError || !!changeRequestsError;

  // This page hides the shared Navbar entirely, so it needs the debug
  // bar's own top offset for its fixed sidebar. See DashboardShell's offsetTop prop.
  const showDebugNav = isDebugNavVisible();

  return (
    <DashboardShell
      brandLabel="Partner Panel"
      brandIcon="fa-hospital"
      basePath="/hospital/dashboard"
      navItems={HOSPITAL_NAV_ITEMS}
      userName={profile?.organization_name ?? profile?.full_name ?? "Partner"}
      userEmail={email}
      userAvatarUrl={profile?.avatar_url ?? null}
      userCode={hospitalCodeRow?.hospital_code ?? null}
      offsetTop={showDebugNav}
      sessionTimeoutMinutes={adminSettings.sessionTimeoutMinutes}
      realtimeTables={["patient_referrals", "profile_change_requests"]}
      headerTitle="Edit Profile"
      headerSubtitle="Tap a row to see or change it."
    >
      {/* The patient's and physiotherapist's profile page, for a partner: the
          logo, then closed rows that each say what is on file. The ids are the
          sidebar's (scrollToSection opens the row). */}
      <div className="dash-readable mx-auto max-w-2xl space-y-5">
        {profileUnreadable ? (
          <ProfileLoadFailed
            title="We couldn't load your organisation's details"
            anchorIds={["profile-photo", "organisation-details", "contact-details"]}
            body="Your organisation's details and any change waiting for approval are safe - they just didn't load this time. Nothing can be edited or sent from here until they do."
          />
        ) : (
          <div id="profile-photo" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <AvatarUpload
              userId={user.id}
              currentUrl={profile?.avatar_url ?? null}
              name={profile?.organization_name ?? profile?.full_name ?? "Your organisation"}
              showName
              noun="logo"
            />
          </div>
        )}

        <ProfileDetailsList title="Your details">
          {!profileUnreadable && (
            <>
              <ProfileDetails
                id="organisation-details"
                title="Organisation details"
                icon="fa-hospital"
                summary={organisationSummary({ full_name: profile?.full_name ?? null, phone: profile?.phone ?? null }, fieldStatus)}
              >
                {/* Gated rather than instant-save, for the same reason a
                    therapist's credentials are: patients are told which hospital
                    referred them, so the organisation's name is a trust claim a
                    partner should not be able to rewrite unilaterally. */}
                <p className="text-sm text-slate-600">
                  Patients see your organisation&apos;s name on their referral, so the clinic checks a change before it shows.
                </p>
                <GatedProfileFields
                  readFirst
                  userId={user.id}
                  fields={[
                    { name: "organization_name", label: "Organisation name", type: "text" },
                    { name: "full_name", label: "Main contact", type: "text" },
                    { name: "phone", label: "Contact phone", type: "phone" },
                    // Also the address this account signs in with: once approved,
                    // the login moves with it.
                    { name: "email", label: "Email (also your sign-in)", type: "email" },
                  ]}
                  currentValues={{
                    organization_name: profile?.organization_name ?? "",
                    full_name: profile?.full_name ?? "",
                    phone: profile?.phone ?? "",
                    email,
                  }}
                  fieldStatus={fieldStatus}
                />
              </ProfileDetails>

              <ProfileDetails
                id="contact-details"
                title="Preferred language"
                icon="fa-language"
                summary={profile?.preferred_language || "Not set"}
              >
                <InstantProfileFields
                  userId={user.id}
                  fields={[
                    {
                      name: "preferred_language",
                      label: "Preferred language",
                      type: "select",
                      options: adminSettings.bookingLanguages,
                    },
                  ]}
                  currentValues={{ preferred_language: profile?.preferred_language ?? "" }}
                />
              </ProfileDetails>
            </>
          )}

          <ProfileDetails id="account-security" title="Sign-in and password" icon="fa-lock" summary={email}>
            {/* Only while phone sign-in is switched on (phoneLogin.ts). */}
            <PhoneSignInSetupSection suggestedPhone={profile?.phone ?? null} bare />
            <AccountSecuritySection email={email} emailNote="To change it, edit your organisation details above. The clinic checks it first." />
          </ProfileDetails>

          <ProfileDetails id="your-data" title="Your data" icon="fa-file-shield" summary="Download it, or close your account">
            <YourDataSection userId={user.id} role="hospital" bare />
          </ProfileDetails>
        </ProfileDetailsList>

        <AccountCreatedNote createdAt={profile?.created_at} className="px-1 text-sm text-slate-600" />
      </div>
    </DashboardShell>
  );
}
