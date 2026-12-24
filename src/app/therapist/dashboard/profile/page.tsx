import type { Metadata } from "next";
import ProfileLoadFailed from "@/components/profile/ProfileLoadFailed";
import { createClient } from "@/lib/supabase/server";
import AvatarUpload from "@/components/profile/AvatarUpload";
import AccountCreatedNote from "@/components/profile/AccountCreatedNote";
import InstantProfileFields from "@/components/profile/InstantProfileFields";
import GatedProfileFields from "@/components/profile/GatedProfileFields";
import RichTextField from "@/components/RichTextField";
import AccountSecuritySection from "@/components/profile/AccountSecuritySection";
import PhoneSignInSetupSection from "@/components/profile/PhoneSignInSetupSection";
import DashboardShell from "@/components/dashboard/DashboardShell";
import { computeFieldStatus } from "@/lib/computeFieldStatus";
import { buildTherapistNavItems } from "@/lib/dashboardNavItems";
import { parseAdminSettings, SITE_SETTINGS_SELECT } from "@/lib/adminSettings";
import { isDebugNavVisible } from "@/lib/debugNavVisible";
import ProfileDetails, { ProfileDetailsList } from "@/components/profile/ProfileDetails";
import { credentialsSummary, publicProfileSummary } from "@/lib/profileSummaries";
import YourDataSection from "@/components/profile/YourDataSection";
import { THERAPIST_SPECIALTY_LABELS } from "@/lib/therapistSpecialties";

export const metadata: Metadata = {
  title: "Edit Profile",
};

export default async function TherapistProfilePage() {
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
    { data: changeRequests, error: changeRequestsError },
    { data: therapistCodeRow },
    { data: settingsRow },
  ] = await Promise.all([
    supabase
      .from("profiles")
      .select(
        "full_name, email, avatar_url, phone, credentials, specialization, years_experience, bio, languages, created_at"
      )
      .eq("id", user.id)
      .single(),

    supabase
      .from("profile_change_requests")
      .select("id, status, admin_notes, changes, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),

    // therapist_code is new/migration-dependent -- kept isolated (same
    // convention used throughout this codebase) so an unknown-column error
    // here only degrades this one badge.
    supabase.from("profiles").select("therapist_code").eq("id", user.id).maybeSingle(),

    // These site_settings columns are new/migration-dependent -- isolated
    // so a missing migration only disables Feature Control's effects, not
    // the whole page.
    supabase
      .from("site_settings")
      .select(SITE_SETTINGS_SELECT)
      .maybeSingle()
  ]);
  const fieldStatus = computeFieldStatus(changeRequests ?? []);
  // A failed read is not a blank profile. Rendered anyway, the form showed
  // empty fields as what is on file and hid any change already waiting for
  // approval -- inviting a therapist to retype credentials that exist, or to
  // send the same change twice. See ProfileLoadFailed.
  const profileUnreadable = !!profileError || !!changeRequestsError;

  // The bio waits for the clinic (update-bio files a change request): the
  // newest request that touched it says whether one is pending or was
  // turned down. An approved one is simply the live bio.
  const bioRequest = (changeRequests ?? []).find((r) =>
    Object.prototype.hasOwnProperty.call((r.changes ?? {}) as object, "bio")
  );

  // The eight the clinic recognises, plus whatever this therapist already
  // has if it is not one of them. Without that second half a legacy
  // free-text value would have no matching <option>, the browser would show
  // the first one instead, and the screen would quietly misreport what is
  // stored -- on a field that goes to patients and through admin review.
  const currentSpecialization = profile?.specialization ?? "";
  const specializationOptions =
    currentSpecialization && !THERAPIST_SPECIALTY_LABELS.includes(currentSpecialization)
      ? [...THERAPIST_SPECIALTY_LABELS, currentSpecialization]
      : THERAPIST_SPECIALTY_LABELS;
  const email = profile?.email ?? user.email ?? "";
  const adminSettings = parseAdminSettings(settingsRow);

  // This page hides the shared Navbar entirely, so it needs the debug
  // bar's own top offset for its fixed sidebar. See DashboardShell's offsetTop prop.
  const showDebugNav = isDebugNavVisible();

  return (
    <DashboardShell
      brandLabel="Therapist Panel"
      brandIcon="fa-user-doctor"
      basePath="/therapist/dashboard"
      navItems={buildTherapistNavItems()}
      userName={profile?.full_name ?? "Therapist"}
      userEmail={email}
      userAvatarUrl={profile?.avatar_url ?? null}
      userCode={therapistCodeRow?.therapist_code ?? null}
      offsetTop={showDebugNav}
      sessionTimeoutMinutes={adminSettings.sessionTimeoutMinutes}
      realtimeTables={["appointments", "therapist_payout_requests", "profile_change_requests"]}
      headerTitle="Edit Profile"
      headerSubtitle="Tap a row to see or change it."
    >
      {/* The patient's profile page, for a therapist: the photo, then a list of
          closed rows that each say what is on file. Most visits end without
          opening one. The ids are the sidebar's (scrollToSection opens the row). */}
      <div className="dash-readable mx-auto max-w-2xl space-y-5">
        {profileUnreadable ? (
          <ProfileLoadFailed
            title="We couldn't load your profile"
            anchorIds={["profile-photo", "public-details", "credentials"]}
            body="Your details, credentials and any change waiting for approval are all safe - they just didn't load this time. Nothing can be edited or sent from here until they do."
          />
        ) : (
          <div id="profile-photo" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <AvatarUpload
              userId={user.id}
              currentUrl={profile?.avatar_url ?? null}
              name={profile?.full_name ?? "Your name"}
              showName
            />
          </div>
        )}

        <ProfileDetailsList title="Your details">
          {!profileUnreadable && (
            <>
              <ProfileDetails
                id="public-details"
                title="What patients see"
                icon="fa-address-card"
                summary={publicProfileSummary(
                  { bio: profile?.bio ?? null, languages: profile?.languages ?? null },
                  bioRequest?.status === "pending" || bioRequest?.status === "declined" ? bioRequest.status : null
                )}
              >
                <div>
                  <h3 className="mb-1 text-sm font-semibold text-slate-800">Your bio</h3>
                  <p className="text-sm text-slate-500 mb-2">
                    Write it yourself: a few lines on your experience, what you treat and how you work.
                    Once the clinic approves it, it appears on your profile on the public Our Team page.
                  </p>
                  {bioRequest?.status === "pending" && (
                    <p
                      data-testid="therapist-bio-pending"
                      className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
                    >
                      <i className="fa-solid fa-hourglass-half mr-1.5" aria-hidden="true" />
                      Waiting for the clinic&apos;s approval. Until then the Our Team page shows{" "}
                      {profile?.bio ? "your previous bio" : "no bio"}.
                    </p>
                  )}
                  {bioRequest?.status === "declined" && (
                    <p className="mb-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                      Your last bio wasn&apos;t approved
                      {bioRequest.admin_notes ? `: ${bioRequest.admin_notes}` : "."} Edit it and save to send it again.
                    </p>
                  )}
                  <RichTextField
                    label="Bio"
                    storedValue={
                      bioRequest?.status === "pending"
                        ? ((bioRequest.changes as Record<string, string | null>).bio ?? null)
                        : profile?.bio ?? null
                    }
                    endpoint="/api/therapist/update-bio"
                    body={{}}
                    emptyText="No bio yet. Tell patients about your experience and how you work."
                    placeholder="Your experience, what you treat, and how you like to work..."
                    viewHref="/team"
                    testId="therapist-bio"
                  />
                </div>
                <InstantProfileFields
                  userId={user.id}
                  fields={[
                    { name: "languages", label: "Languages spoken", type: "text" },
                  ]}
                  currentValues={{
                    languages: profile?.languages ?? "",
                  }}
                />
              </ProfileDetails>

              <ProfileDetails
                id="credentials"
                title="Qualifications and contact"
                icon="fa-graduation-cap"
                summary={credentialsSummary(
                  {
                    credentials: profile?.credentials ?? null,
                    years_experience: profile?.years_experience ?? null,
                    phone: profile?.phone ?? null,
                  },
                  fieldStatus
                )}
              >
                <GatedProfileFields
                  readFirst
                  userId={user.id}
                  fields={[
                    { name: "full_name", label: "Full name", type: "text" },
                    {
                      name: "credentials",
                      label: "Qualifications and registration number",
                      type: "text",
                    },
                    {
                      name: "specialization",
                      label: "Specialist in",
                      type: "select",
                      options: specializationOptions,
                    },
                    {
                      name: "years_experience",
                      label: "Years of experience",
                      type: "number",
                      min: 0,
                    },
                    { name: "phone", label: "Phone number", type: "phone" },
                  ]}
                  currentValues={{
                    full_name: profile?.full_name ?? "",
                    credentials: profile?.credentials ?? "",
                    specialization: currentSpecialization,
                    years_experience:
                      profile?.years_experience !== null && profile?.years_experience !== undefined
                        ? String(profile.years_experience)
                        : "",
                    phone: profile?.phone ?? "",
                  }}
                  fieldStatus={fieldStatus}
                />
              </ProfileDetails>
            </>
          )}

          <ProfileDetails id="account-security" title="Sign-in and password" icon="fa-lock" summary={email}>
            {/* Only while phone sign-in is switched on (phoneLogin.ts). */}
            <PhoneSignInSetupSection suggestedPhone={profile?.phone ?? null} bare />
            <AccountSecuritySection email={email} />
          </ProfileDetails>

          <ProfileDetails id="your-data" title="Your data" icon="fa-file-shield" summary="Download it, or close your account">
            <YourDataSection userId={user.id} role="therapist" bare />
          </ProfileDetails>
        </ProfileDetailsList>

        <AccountCreatedNote createdAt={profile?.created_at} className="px-1 text-sm text-slate-600" />
      </div>
    </DashboardShell>
  );
}
