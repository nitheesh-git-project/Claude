import type { Metadata } from "next";
import ProfileLoadFailed from "@/components/profile/ProfileLoadFailed";
import { createClient } from "@/lib/supabase/server";
import AvatarUpload from "@/components/profile/AvatarUpload";
import AccountCreatedNote from "@/components/profile/AccountCreatedNote";
import InstantProfileFields from "@/components/profile/InstantProfileFields";
import GatedProfileFields from "@/components/profile/GatedProfileFields";
import AccountSecuritySection from "@/components/profile/AccountSecuritySection";
import PhoneSignInSetupSection from "@/components/profile/PhoneSignInSetupSection";
import PatientDashboardShell from "@/components/patient/PatientDashboardShell";
import { loadPatientDashboard } from "@/lib/patientDashboardData";
import { computeFieldStatus } from "@/lib/computeFieldStatus";
import { LANGUAGE_OPTIONS } from "@/lib/languageOptions";
import YourDataSection from "@/components/profile/YourDataSection";
import WhatsAppConsentSection from "@/components/profile/WhatsAppConsentSection";
import MyAddresses from "@/components/profile/MyAddresses";
import ProfileDetails, { ProfileDetailsList } from "@/components/profile/ProfileDetails";
import { addressesSummary, emergencySummary, personalSummary } from "@/lib/profileSummaries";

export const metadata: Metadata = {
  title: "Edit Profile",
};

export default async function PatientProfilePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return null;
  }
  // The shared patient shell (A9): the same sidebar, load banner, guided-check
  // bar and "Suggested for you" bar as every sibling screen. The core only.
  const d = await loadPatientDashboard("profile");

  // Independent of each other -- run in parallel instead of one at a time.
  // See admin/dashboard/page.tsx's identical Promise.all for the reasoning.
  const [
    { data: profile, error: profileError },
    { data: changeRequests, error: changeRequestsError },
    { data: savedAddresses, error: savedAddressesError },
  ] = await Promise.all([
    supabase
      .from("profiles")
      .select(
        "full_name, email, avatar_url, phone, date_of_birth, gender, emergency_contact_name, emergency_contact_phone, preferred_language, created_at"
      )
      .eq("id", user.id)
      .single(),

    supabase
      .from("profile_change_requests")
      .select("id, status, admin_notes, changes, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false }),


    // The My Addresses sub-tab. RLS scopes this to the caller's own rows,
    // so no ownership filter beyond patient_id is needed.
    supabase
      .from("patient_addresses")
      .select(
        "id, label, line1, line2, landmark, city, state, pincode, contact_phone, access_notes, is_default"
      )
      .eq("patient_id", user.id)
      .eq("active", true)
      .order("is_default", { ascending: false })
      .order("created_at", { ascending: false }),
  ]);
  const fieldStatus = computeFieldStatus(changeRequests ?? []);
  // A failed read is not a blank profile -- see ProfileLoadFailed. Each
  // section withholds only what it could not read: the addresses card can
  // fail on its own and leave the details editable, and Account Security
  // depends on neither.
  const profileUnreadable = !!profileError || !!changeRequestsError;
  const email = profile?.email ?? user.email ?? "";

  return (
    <PatientDashboardShell
      data={d}
      title="Edit Profile"
      subtitle="Tap a row to see it or change it."
      extraRealtimeTables={["profile_change_requests"]}
    >
      {/* Who you are, then five rows that each say what they hold. The page
          used to be about four phone screens of open form, with three empty
          password boxes, for a visit that is nearly always "is my number
          right?". A link to a section (the sidebar's sub-entries, an address
          from booking) opens its row: DashboardShell's scrollToSection. */}
      <div className="mx-auto max-w-2xl space-y-5">
        {profileUnreadable ? (
          <ProfileLoadFailed
            title="We couldn't load your details"
            anchorIds={["profile-photo", "personal-details", "contact-details"]}
            body="Your details and any change you've asked for are safe - they just didn't load this time. Nothing can be edited or sent from here until they do."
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
                id="personal-details"
                title="Personal details"
                icon="fa-id-card"
                summary={personalSummary(
                  { date_of_birth: profile?.date_of_birth ?? null, gender: profile?.gender ?? null, phone: profile?.phone ?? null },
                  fieldStatus
                )}
              >
                <GatedProfileFields
                  readFirst
                  userId={user.id}
                  fields={[
                    { name: "full_name", label: "Full name", type: "text" },
                    {
                      name: "date_of_birth",
                      label: "Date of birth",
                      type: "date",
                      max: new Date().toISOString().slice(0, 10),
                    },
                    {
                      name: "gender",
                      label: "Gender",
                      type: "select",
                      options: ["Female", "Male", "Other", "Prefer not to say"],
                    },
                    { name: "phone", label: "Phone number", type: "phone" },
                  ]}
                  currentValues={{
                    full_name: profile?.full_name ?? "",
                    date_of_birth: profile?.date_of_birth ?? "",
                    gender: profile?.gender ?? "",
                    phone: profile?.phone ?? "",
                  }}
                  fieldStatus={fieldStatus}
                />
              </ProfileDetails>

              <ProfileDetails
                id="contact-details"
                title="Emergency contact and language"
                icon="fa-address-book"
                summary={emergencySummary({
                  emergency_contact_name: profile?.emergency_contact_name ?? null,
                  emergency_contact_phone: profile?.emergency_contact_phone ?? null,
                  preferred_language: profile?.preferred_language ?? null,
                })}
              >
                <InstantProfileFields
                  userId={user.id}
                  fields={[
                    { name: "emergency_contact_name", label: "Emergency contact name", type: "text" },
                    { name: "emergency_contact_phone", label: "Emergency contact phone", type: "phone" },
                    {
                      name: "preferred_language",
                      label: "Preferred language",
                      type: "select",
                      options: LANGUAGE_OPTIONS,
                    },
                  ]}
                  currentValues={{
                    preferred_language: profile?.preferred_language ?? "",
                    emergency_contact_name: profile?.emergency_contact_name ?? "",
                    emergency_contact_phone: profile?.emergency_contact_phone ?? "",
                  }}
                />
              </ProfileDetails>
            </>
          )}

          <ProfileDetails
            id="my-addresses"
            title="My addresses"
            icon="fa-map-pin"
            summary={addressesSummary(savedAddressesError ? null : savedAddresses ?? [])}
          >
            {/* An empty list here offers "Add address" -- which, after a failed
                read, is an invitation to save one the patient already has. */}
            {savedAddressesError ? (
              <ProfileLoadFailed
                compact
                title="We couldn't load your saved addresses"
                body="Your addresses are safe - they just didn't load this time. Adding one now could save it twice, so this waits until they do."
              />
            ) : (
              <MyAddresses addresses={savedAddresses ?? []} />
            )}
          </ProfileDetails>

          <ProfileDetails id="account-security" title="Sign-in and password" icon="fa-lock" summary={email}>
            {/* Only while phone sign-in is switched on (phoneLogin.ts). */}
            <PhoneSignInSetupSection suggestedPhone={profile?.phone ?? null} bare />
            <AccountSecuritySection email={email} />
          </ProfileDetails>

          <ProfileDetails id="your-data" title="Your data" icon="fa-file-shield" summary="Download it, or close your account">
            <YourDataSection userId={user.id} role="patient" bare />
          </ProfileDetails>
        </ProfileDetailsList>

        {/* Only once WhatsApp is set up on the server (whatsappServer.ts). */}
        <WhatsAppConsentSection userId={user.id} phone={profile?.phone ?? null} />

        <AccountCreatedNote createdAt={profile?.created_at} className="px-1 text-sm text-slate-600" />
      </div>
    </PatientDashboardShell>
  );
}
