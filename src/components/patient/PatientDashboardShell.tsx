import type { ReactNode } from "react";
import DashboardShell from "@/components/dashboard/DashboardShell";
import { JoinWindowProvider } from "@/lib/joinWindowContext";
import type { PatientDashboardData } from "@/lib/patientDashboardData";
import { isDebugNavVisible } from "@/lib/debugNavVisible";
import AdminDataLoadBanner from "@/components/admin/AdminDataLoadBanner";
import GuidedCheckBar from "@/components/patient/GuidedCheckBar";
import SuggestedTeaserBar from "@/components/patient/SuggestedTeaserBar";

/**
 * The chrome every patient dashboard screen shares: sidebar, header,
 * realtime subscriptions, idle timeout.
 *
 * Each screen is its own route now (/book, /sessions, /calendar, ...)
 * rather than an anchor on one long scroll, so this exists to stop seven
 * routes each assembling their own shell props and drifting apart.
 */
export default function PatientDashboardShell({
  data,
  title,
  subtitle,
  children,
  extraRealtimeTables = [],
  leadSuggestion = false,
}: {
  data: PatientDashboardData;
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  /** A screen's own live tables on top of the shared list (the Health
   *  Profile's measurements, diary, layout choices). */
  extraRealtimeTables?: readonly string[];
  /** Home: a waiting recommendation is a full card, not a strip. */
  leadSuggestion?: boolean;
}) {
  const showDebugNav = isDebugNavVisible();

  return (
    // Every JoinSessionButton under this shell reads its window from here
    // rather than being prop-drilled through the session cards, the
    // calendar and the packages widget.
    <JoinWindowProvider
      beforeMinutes={data.adminSettings.joinWindowMinutes}
      afterMinutes={data.adminSettings.joinWindowAfterMinutes}
      completedAfterMinutes={data.adminSettings.sessionCompletedAfterMinutes}
    >
    <DashboardShell
      brandLabel={data.adminSettings.siteName}
      basePath="/patient/dashboard"
      navItems={data.navItems}
      userName={data.profile?.full_name ?? "Patient"}
      userEmail={data.profile?.email ?? data.user.email ?? ""}
      userAvatarUrl={data.profile?.avatar_url ?? null}
      userCode={data.patientCodeRow?.patient_code ?? null}
      offsetTop={showDebugNav}
      sessionTimeoutMinutes={data.adminSettings.sessionTimeoutMinutes}
      realtimeTables={[
        "appointments",
        "site_settings",
        "patient_package_purchases",
        "payment_failure_log",
        "treatment_categories",
        "treatment_category_packages",
        "patient_condition_profiles",
        "session_suggestions",
        // A recommendation should appear without the patient reloading --
        // a therapist often writes one while they are still on the call.
        "care_plans",
        "care_plan_versions",
        // A session summary lands as the therapist finishes the session.
        "session_summaries",
        // The physiotherapist starting a guided check offers the
        // companion screen without the patient reloading.
        "assessment_live_display",
        // A plan published in the session shows its Overview row without a reload.
        "exercise_plans",
        ...extraRealtimeTables,
      ]}
      headerTitle={title}
      headerSubtitle={subtitle}
    >
      <div className="dash-readable">
      {data.liveCheck && <GuidedCheckBar banner={data.liveCheck} serverNow={data.liveCheckServerNow} offsetTop={showDebugNav} />}
      {data.loadIssues.missing.length > 0 && (
        <div className="mb-6">
          <AdminDataLoadBanner missing={data.loadIssues.missing} />
        </div>
      )}
      {data.suggestedTeaser && <SuggestedTeaserBar teaser={data.suggestedTeaser} lead={leadSuggestion} />}
      {children}
      </div>
    </DashboardShell>
    </JoinWindowProvider>
  );
}
