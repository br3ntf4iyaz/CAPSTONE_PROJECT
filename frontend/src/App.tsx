import { Routes, Route, Navigate } from 'react-router-dom'
import { lazy, Suspense, useEffect } from 'react'
import { PageSpinner } from '@/components/ui/Spinner'
import { RouteErrorBoundary } from '@/components/RouteErrorBoundary'
import { authStore, useAuthStore } from '@/store/authStore'
import ForcePasswordChange from '@/components/account/ForcePasswordChange'
import { SuspendedScreen } from '@/components/account/AccountRestrictions'

// ─── Youth Portal layouts ──────────────────────────────────────────────────────
import YouthLayout from '@/portals/youth/layout/YouthLayout'
import YouthPublicLayout from '@/portals/youth/layout/YouthPublicLayout'

// ─── Youth Portal pages (eager) ───────────────────────────────────────────────
import YouthHomePage from '@/portals/youth/pages/YouthHomePage'
import NewsDetailPage from '@/portals/youth/pages/NewsDetailPage'
import NewsPage from '@/portals/youth/pages/NewsPage'
import ProgramNewsDetailPage from '@/portals/youth/pages/ProgramNewsDetailPage'
import VerifiedCheckPage from '@/portals/youth/pages/VerifiedCheckPage'
import YouthLoginPage from '@/portals/youth/pages/YouthLoginPage'
import YouthRegisterPage from '@/portals/youth/pages/YouthRegisterPage'
import VerifyEmailPendingPage from '@/portals/youth/pages/VerifyEmailPendingPage'
import VerifyEmailPage from '@/portals/youth/pages/VerifyEmailPage'
import ForgotPasswordPage from '@/portals/youth/pages/ForgotPasswordPage'
import ResetPasswordPage from '@/portals/youth/pages/ResetPasswordPage'
import OnboardingPage from '@/portals/youth/pages/OnboardingPage'
import TermsPage from '@/portals/youth/pages/TermsPage'
import PrivacyPage from '@/portals/youth/pages/PrivacyPage'
import CookiePolicyPage from '@/portals/youth/pages/CookiePolicyPage'
import CookieConsent from '@/components/CookieConsent'

// Every page is its own file that is fetched the first time it is opened (the spinner). Once someone is signed in the rest are fetched
// quietly in the background, so a click shows the page at once instead of waiting for its file.
type Loader = () => Promise<{ default: React.ComponentType<any> }>
const pageLoaders: Loader[] = []
const adminLoaders: Loader[] = []
const lazyPage = (load: Loader) => { pageLoaders.push(load); return lazy(load) }
const lazyAdmin = (load: Loader) => { adminLoaders.push(load); return lazy(load) }

function preloadPages(isAdmin: boolean) {
  const queue = isAdmin ? [...adminLoaders, ...pageLoaders] : [...pageLoaders]
  const next = () => {
    const load = queue.shift()
    if (!load) return
    load().catch(() => undefined).finally(() => setTimeout(next, 150))   // one at a time, so it never competes with what the person is opening
  }
  const idle = (window as any).requestIdleCallback as ((cb: () => void) => void) | undefined
  idle ? idle(next) : setTimeout(next, 1500)
}

// ─── Youth Portal pages (lazy) ────────────────────────────────────────────────
const YouthDashboardPage  = lazyPage(() => import('@/portals/youth/pages/YouthDashboardPage'))
const ProgramsPage         = lazyPage(() => import('@/portals/youth/pages/ProgramsPage'))
const YouthCalendarPage    = lazyPage(() => import('@/portals/youth/pages/YouthCalendarPage'))
const YouthLMSPage         = lazyPage(() => import('@/portals/youth/pages/YouthLMSPage'))
const ChatbotPage          = lazyPage(() => import('@/portals/youth/pages/ChatbotPage'))
const JobsPage             = lazyPage(() => import('@/portals/youth/pages/JobsPage'))
const ScholarshipsPage     = lazyPage(() => import('@/portals/youth/pages/ScholarshipsPage'))
const YouthSchoolsPage     = lazyPage(() => import('@/portals/youth/pages/YouthSchoolsPage'))
const OrgDirectoryPage     = lazyPage(() => import('@/portals/youth/pages/OrgDirectoryPage'))
const SKDirectoryPage      = lazyPage(() => import('@/portals/youth/pages/SKDirectoryPage'))
const FeedbackInboxPage    = lazyPage(() => import('@/portals/youth/pages/FeedbackInboxPage'))
const SKRequirementsPage   = lazyPage(() => import('@/portals/youth/pages/SKRequirementsPage'))
const LibraryPage          = lazyPage(() => import('@/portals/youth/pages/LibraryPage'))
const SubmissionsPage      = lazyPage(() => import('@/portals/youth/pages/SubmissionsPage'))
const SubmissionWizardPage = lazyPage(() => import('@/portals/youth/pages/SubmissionWizardPage'))
const ProposalFormPage = lazyPage(() => import('@/portals/youth/pages/ProposalFormPage'))
const SubmissionDetailPage = lazyPage(() => import('@/portals/youth/pages/SubmissionDetailPage'))
const YouthSurveysPage     = lazyPage(() => import('@/portals/youth/pages/YouthSurveysPage'))
const PollsPage            = lazyPage(() => import('@/portals/youth/pages/PollsPage'))
const MyParticipationPage  = lazyPage(() => import('@/portals/youth/pages/MyParticipationPage'))
const FeedbackPage         = lazyPage(() => import('@/portals/youth/pages/FeedbackPage'))
const YouthProfilePage     = lazyPage(() => import('@/portals/youth/pages/YouthProfilePage'))
const PublicProfilePage    = lazyPage(() => import('@/portals/youth/pages/PublicProfilePage'))
const VerifyIdentityPage   = lazyPage(() => import('@/portals/youth/pages/VerifyIdentityPage'))

// ─── Hub pages (Rick's 9-section nav) ─────────────────────────────────────────
const LearnHubPage         = lazyPage(() => import('@/portals/youth/pages/hubs/LearnHubPage'))
const CommunityHubPage     = lazyPage(() => import('@/portals/youth/pages/hubs/CommunityHubPage'))
const OpportunitiesHubPage = lazyPage(() => import('@/portals/youth/pages/hubs/OpportunitiesHubPage'))
const ParticipateHubPage   = lazyPage(() => import('@/portals/youth/pages/hubs/ParticipateHubPage'))
const NeedHelpHubPage      = lazyPage(() => import('@/portals/youth/pages/hubs/NeedHelpHubPage'))
const YORPRegistrationPage = lazyPage(() => import('@/portals/youth/pages/YORPRegistrationPage'))
const PublicSurveyDetailPage    = lazyPage(() => import('@/portals/youth/pages/PublicSurveyDetailPage'))

// ─── Learn deep pages ─────────────────────────────────────────────────────────
const YouthBadgesPage       = lazyPage(() => import('@/portals/youth/pages/YouthBadgesPage'))
const YouthCertificatesPage = lazyPage(() => import('@/portals/youth/pages/YouthCertificatesPage'))
const CoursePage            = lazyPage(() => import('@/portals/youth/pages/CoursePage'))
const LessonPlayerPage      = lazyPage(() => import('@/portals/youth/pages/LessonPlayerPage'))
const ReviewCoursePage      = lazyPage(() => import('@/portals/youth/pages/ReviewCoursePage'))
const CertificateViewPage   = lazyPage(() => import('@/portals/youth/pages/CertificateViewPage'))
const YouthIDCardPage       = lazyPage(() => import('@/portals/youth/pages/YouthIDCardPage'))

// ─── Admin Portal ──────────────────────────────────────────────────────────────
import AdminLayout from '@/portals/admin/layout/AdminLayout'
import AdminLoginPage from '@/portals/admin/pages/AdminLoginPage'

const AdminDashPage        = lazyAdmin(() => import('@/portals/admin/pages/AdminDashPage'))
const AdminProjectsPage    = lazyAdmin(() => import('@/portals/admin/pages/AdminProjectsPage'))
const AdminOrgRegistryPage        = lazyAdmin(() => import('@/portals/admin/pages/AdminOrgRegistryPage'))
const AdminSKTrackerPage   = lazyAdmin(() => import('@/portals/admin/pages/AdminSKTrackerPage'))
const AdminAnalyticsPage   = lazyAdmin(() => import('@/portals/admin/pages/AdminAnalyticsPage'))
const AdminCalendarPage    = lazyAdmin(() => import('@/portals/admin/pages/AdminCalendarPage'))
const AdminLMSPage             = lazyAdmin(() => import('@/portals/admin/pages/AdminLMSPage'))
const AdminCourseBuilderPage   = lazyAdmin(() => import('@/portals/admin/pages/AdminCourseBuilderPage'))
const AdminSurveysPage     = lazyAdmin(() => import('@/portals/admin/pages/AdminSurveysPage'))
const AdminUsersPage       = lazyAdmin(() => import('@/portals/admin/pages/AdminUsersPage'))
const AdminLibraryPage     = lazyAdmin(() => import('@/portals/admin/pages/AdminLibraryPage'))
const AdminJobsSchoolsPage = lazyAdmin(() => import('@/portals/admin/pages/AdminJobsSchoolsPage'))
const AdminNotifPage       = lazyAdmin(() => import('@/portals/admin/pages/AdminNotifPage'))
const AdminFeaturedPage    = lazyAdmin(() => import('@/portals/admin/pages/AdminFeaturedPage'))
const AdminReportsPage        = lazyAdmin(() => import('@/portals/admin/pages/AdminReportsPage'))
const HelpCenterPage = lazyPage(() => import('@/portals/youth/pages/HelpCenterPage'))
const AdminSupportPage = lazyAdmin(() => import('@/portals/admin/pages/AdminSupportPage'))
const AdminSKOfficialsPage = lazyAdmin(() => import('@/portals/admin/pages/AdminSKOfficialsPage'))
const MyApplicationsPage = lazyPage(() => import('@/portals/youth/pages/MyApplicationsPage'))
const AdminApplicationsHubPage = lazyAdmin(() => import('@/portals/admin/pages/AdminApplicationsHubPage'))
const AdminVerificationPage   = lazyAdmin(() => import('@/portals/admin/pages/AdminVerificationPage'))
const AdminAuditLogPage       = lazyAdmin(() => import('@/portals/admin/pages/AdminAuditLogPage'))
const AdminCommunityReportsPage = lazyAdmin(() => import('@/portals/admin/pages/AdminCommunityReportsPage'))
const AdminFeedbackPage    = lazyAdmin(() => import('@/portals/admin/pages/AdminFeedbackPage'))
const AdminUserFeedbackPage = lazyAdmin(() => import('@/portals/admin/pages/AdminUserFeedbackPage'))
const AdminPollsPage       = lazyAdmin(() => import('@/portals/admin/pages/AdminPollsPage'))
const AdminCommunityPage = lazyAdmin(() => import('@/portals/admin/pages/AdminCommunityPage'))
const AdminMySpacePage = lazyAdmin(() => import('@/portals/admin/pages/AdminMySpacePage'))
const AdminParticipationPage  = lazyAdmin(() => import('@/portals/admin/pages/AdminParticipationPage'))
const AdminProgramsPage       = lazyAdmin(() => import('@/portals/admin/pages/AdminProgramsPage'))
const TransparencyPage        = lazyPage(() => import('@/portals/youth/pages/TransparencyPage'))
const SKCompliancePage        = lazyPage(() => import('@/portals/youth/pages/SKCompliancePage'))
const MyOrganizationsPage  = lazyPage(() => import('@/portals/youth/pages/MyOrganizationsPage'))
const AdminSKCompliancePage   = lazyAdmin(() => import('@/portals/admin/pages/AdminSKCompliancePage'))
const AdminDisclosurePage     = lazyAdmin(() => import('@/portals/admin/pages/AdminDisclosurePage'))
const AdminPoliciesPage       = lazyAdmin(() => import('@/portals/admin/pages/AdminPoliciesPage'))

// ─── Helpers ──────────────────────────────────────────────────────────────────
/**
 * Wrap every lazy route in BOTH a Suspense (for the chunk load) AND a
 * RouteErrorBoundary (so a single page render error doesn't blank the
 * whole app &mdash; see RouteErrorBoundary.tsx for the rationale).
 */
function Wrap({ children }: { children: React.ReactNode }) {
  return (
    <RouteErrorBoundary>
      <Suspense fallback={<PageSpinner />}>{children}</Suspense>
    </RouteErrorBoundary>
  )
}

/** Redirect to dashboard if user is already authenticated (for /login, /register).
 *  MUST match YouthLayout's guard: require BOTH token AND user object.
 *  If we redirect on token-only, and YouthLayout redirects back on missing user,
 *  we get an infinite ping-pong (observed: "Maximum update depth exceeded"
 *  when a stale access token exists but the /me profile fetch has not completed
 *  or has failed). Treat "authenticated" as "has token and has user" everywhere. */
function GuestOnlyRoute({ children }: { children: React.ReactNode }) {
  if (authStore.isAuthenticated && authStore.user) {
    return <Navigate to="/dashboard" replace />
  }
  return <>{children}</>
}

/** Only SK officials can manage their council's requirements */
function SKGuard({ children }: { children: React.ReactNode }) {
  const youthType = (authStore.user as any)?.youth_type
  if (youthType === 'sk') return <Wrap>{children}</Wrap>
  return <Navigate to="/dashboard" replace />
}

/** Only SK + Youth Org leaders can access submissions */
function SubmissionsGuard({ children }: { children: React.ReactNode }) {
  const youthType = (authStore.user as any)?.youth_type
  if (youthType === 'sk' || youthType === 'youth_org_leader') {
    return <Wrap>{children}</Wrap>
  }
  return <Navigate to="/dashboard" replace />
}

/** Only Youth Org leaders can access YORP Registration */
/** Only a youth organization leader decides on members. */
function MyOrganizationsGuard() {
  // for whoever registered an organization, whatever their account type
  return (authStore.user as any)?.role === 'youth' ? <Wrap><MyOrganizationsPage /></Wrap> : <Navigate to="/dashboard" replace />
}

function YORPGuard() {
  // every youth account may register an organization (the server asks for a verified ID); it is not only for leaders
  if ((authStore.user as any)?.role === 'youth') {
    return <Wrap><YORPRegistrationPage /></Wrap>
  }
  return <Navigate to="/dashboard" replace />
}

/** An old address: go to the new one, keeping what came after the "?" (old notifications point there). */
function MovedTo({ to }: { to: string }) {
  return <Navigate to={to + window.location.search} replace />
}

export default function App() {
  // a temporary password from an administrator opens only the screen that replaces it
  const auth = useAuthStore()
  const signedInRole = auth.user?.role
  useEffect(() => { if (signedInRole) preloadPages(signedInRole === 'lgu_admin' || signedInRole === 'super_admin') }, [signedInRole])
  if (auth.user?.must_change_password) return <ForcePasswordChange />
  if (auth.user?.account_notice?.suspended) return <SuspendedScreen />

  return (
    <>
    <Routes>
      {/* ── Youth Portal &mdash; public pages (no auth) ─────────────────────── */}
      <Route element={<YouthPublicLayout />}>
        <Route path="/"           element={<YouthHomePage />} />
        {/* What LYDO staff see when they scan a person's verification QR: no sign-in */}
        <Route path="/verified/:token"   element={<VerifiedCheckPage />} />
        {/* Survey detail — publicly viewable, submit requires login */}
        <Route path="/surveys/:id"       element={<Wrap><PublicSurveyDetailPage /></Wrap>} />
        {/* Public disclosure: verified documents anyone may read, no sign-in */}
        <Route path="/fpdpb"             element={<Wrap><TransparencyPage /></Wrap>} />
        <Route path="/transparency"      element={<Navigate to="/fpdpb" replace />} />
      </Route>

      {/* ── Auth pages &mdash; standalone (have their own header) ──────────── */}
      <Route path="/login"                element={<GuestOnlyRoute><YouthLoginPage /></GuestOnlyRoute>} />
      <Route path="/register"             element={<GuestOnlyRoute><YouthRegisterPage /></GuestOnlyRoute>} />
      <Route path="/verify-email/pending" element={<VerifyEmailPendingPage />} />
      <Route path="/verify-email"         element={<VerifyEmailPage />} />
      <Route path="/forgot-password"      element={<ForgotPasswordPage />} />
      <Route path="/reset-password"       element={<ResetPasswordPage />} />
      <Route path="/onboarding"           element={<OnboardingPage />} />
      <Route path="/terms"                element={<TermsPage />} />
      <Route path="/privacy"              element={<PrivacyPage />} />
      <Route path="/cookies"              element={<CookiePolicyPage />} />

      {/* ── Youth Portal &mdash; authenticated (all show tab nav) ───────────── */}
      <Route element={<YouthLayout />}>
        <Route path="/dashboard"        element={<Wrap><YouthDashboardPage /></Wrap>} />
        {/* News is read by anyone: a visitor gets the public header, a signed-in person keeps their own (see DISCOVERY_PATHS) */}
        <Route path="/news"             element={<Wrap><NewsPage /></Wrap>} />
        <Route path="/news/:id"         element={<Wrap><NewsDetailPage /></Wrap>} />
        <Route path="/news-feed"        element={<Wrap><NewsPage /></Wrap>} />
        <Route path="/news-feed/:id"    element={<Wrap><ProgramNewsDetailPage /></Wrap>} />

        {/* Hub pages (Rick's 9-section nav) */}
        <Route path="/learn"            element={<Wrap><LearnHubPage /></Wrap>} />
        <Route path="/community"        element={<Wrap><CommunityHubPage /></Wrap>} />
        <Route path="/opportunities"    element={<Wrap><OpportunitiesHubPage /></Wrap>} />
        <Route path="/events"           element={<Wrap><YouthCalendarPage /></Wrap>} />
        <Route path="/participate"      element={<Wrap><ParticipateHubPage /></Wrap>} />
        <Route path="/help"             element={<Wrap><NeedHelpHubPage /></Wrap>} />
        {/* These were previously also in the public layout — auth layout wins now */}
        <Route path="/resources"        element={<Wrap><LibraryPage /></Wrap>} />
        <Route path="/programs"         element={<Wrap><ProgramsPage /></Wrap>} />

        {/* Detail destinations linked from hubs */}
        <Route path="/programs"         element={<Wrap><ProgramsPage /></Wrap>} />
        <Route path="/calendar"         element={<Wrap><YouthCalendarPage /></Wrap>} />
        <Route path="/lms"              element={<Wrap><YouthLMSPage /></Wrap>} />
        <Route path="/lms/:courseId"                   element={<Wrap><CoursePage /></Wrap>} />
        <Route path="/lms/:courseId/lesson/:lessonId"  element={<Wrap><LessonPlayerPage /></Wrap>} />
        <Route path="/lms/:courseId/review"            element={<Wrap><ReviewCoursePage /></Wrap>} />
        <Route path="/badges"           element={<Wrap><YouthBadgesPage /></Wrap>} />
        <Route path="/my-participation" element={<Wrap><MyParticipationPage /></Wrap>} />
        <Route path="/certificates"     element={<Wrap><YouthCertificatesPage /></Wrap>} />
        <Route path="/certificates/:certId" element={<Wrap><CertificateViewPage /></Wrap>} />
        <Route path="/help-center"      element={<Wrap><HelpCenterPage /></Wrap>} />
        <Route path="/my-applications"  element={<Wrap><MyApplicationsPage /></Wrap>} />
        <Route path="/chatbot"          element={<Wrap><ChatbotPage /></Wrap>} />
        <Route path="/jobs"             element={<Wrap><JobsPage /></Wrap>} />
        <Route path="/scholarships"     element={<Wrap><ScholarshipsPage /></Wrap>} />
        <Route path="/schools"          element={<Wrap><YouthSchoolsPage /></Wrap>} />
        <Route path="/organizations"    element={<Wrap><OrgDirectoryPage /></Wrap>} />
        <Route path="/sk-directory"     element={<Wrap><SKDirectoryPage /></Wrap>} />
        <Route path="/sk-feedback"      element={<Wrap><FeedbackInboxPage /></Wrap>} />
        <Route path="/sk-inbox"         element={<Navigate to="/sk-feedback?tab=received" replace />} />
        <Route path="/library"          element={<Wrap><LibraryPage /></Wrap>} />
        <Route path="/surveys"          element={<Wrap><YouthSurveysPage /></Wrap>} />
        <Route path="/polls"            element={<Wrap><PollsPage /></Wrap>} />
        <Route path="/feedback"         element={<Wrap><FeedbackPage /></Wrap>} />
        <Route path="/profile"          element={<Wrap><YouthProfilePage /></Wrap>} />
        <Route path="/people/:id"       element={<Wrap><PublicProfilePage /></Wrap>} />
        <Route path="/my-id-card"       element={<Wrap><YouthIDCardPage /></Wrap>} />
        <Route path="/verify-identity"  element={<Wrap><VerifyIdentityPage /></Wrap>} />

        {/* Role-gated */}
        <Route path="/submissions"        element={<SubmissionsGuard><SubmissionsPage /></SubmissionsGuard>} />
        <Route path="/submissions/new"    element={<SubmissionsGuard><SubmissionWizardPage /></SubmissionsGuard>} />
        <Route path="/submissions/proposal/new" element={<SubmissionsGuard><ProposalFormPage /></SubmissionsGuard>} />
        <Route path="/submissions/:id"    element={<SubmissionsGuard><SubmissionDetailPage /></SubmissionsGuard>} />
        <Route path="/sk-requirements"    element={<SKGuard><SKRequirementsPage /></SKGuard>} />
        <Route path="/sk-compliance"      element={<SKGuard><SKCompliancePage /></SKGuard>} />
        <Route path="/yorp-registration"  element={<YORPGuard />} />
        <Route path="/member-applications" element={<Navigate to="/my-organizations" replace />} />
        <Route path="/notifications"      element={<Navigate to="/dashboard" replace />} />
        <Route path="/my-organizations"   element={<MyOrganizationsGuard />} />
      </Route>

      {/* ── Admin Portal &mdash; completely separate ────────────────────────── */}
      <Route path="/admin/login" element={<AdminLoginPage />} />
      <Route element={<AdminLayout />}>
        <Route path="/admin"                 element={<Wrap><AdminDashPage /></Wrap>} />
        <Route path="/admin/projects"        element={<Wrap><AdminProjectsPage /></Wrap>} />
        <Route path="/admin/yorp"            element={<Wrap><AdminOrgRegistryPage /></Wrap>} />
        <Route path="/admin/membership"      element={<Navigate to="/admin/yorp" replace />} />
        <Route path="/admin/sk-tracker"      element={<Navigate to="/admin/sk-compliance?tab=other" replace />} />
        <Route path="/admin/sk-officials"    element={<Wrap><AdminSKOfficialsPage /></Wrap>} />
        <Route path="/admin/analytics"       element={<Wrap><AdminAnalyticsPage /></Wrap>} />
        <Route path="/admin/calendar"        element={<Wrap><AdminCalendarPage /></Wrap>} />
        <Route path="/admin/lms"                          element={<Wrap><AdminLMSPage /></Wrap>} />
        <Route path="/admin/lms/courses/:courseId/builder" element={<Wrap><AdminCourseBuilderPage /></Wrap>} />
        <Route path="/admin/surveys"         element={<Wrap><AdminSurveysPage /></Wrap>} />
        <Route path="/admin/polls"           element={<Wrap><AdminPollsPage /></Wrap>} />
        <Route path="/admin/users"           element={<Wrap><AdminUsersPage /></Wrap>} />
        <Route path="/admin/library"         element={<Wrap><AdminLibraryPage /></Wrap>} />
        <Route path="/admin/jobs-schools"    element={<Wrap><AdminJobsSchoolsPage /></Wrap>} />
        <Route path="/admin/notifications"   element={<Wrap><AdminNotifPage /></Wrap>} />
        <Route path="/admin/featured"        element={<Wrap><AdminFeaturedPage /></Wrap>} />
        <Route path="/admin/programs"         element={<Wrap><AdminProgramsPage /></Wrap>} />
        <Route path="/admin/reports"         element={<Wrap><AdminReportsPage /></Wrap>} />
        <Route path="/admin/support"         element={<Wrap><AdminSupportPage /></Wrap>} />
        <Route path="/admin/assistant-data"  element={<Navigate to="/admin" replace />} />   {/* the page was removed; an old bookmark goes to the Dashboard */}
        <Route path="/admin/applications"    element={<Wrap><AdminApplicationsHubPage /></Wrap>} />
        <Route path="/admin/scholarship-applications" element={<Navigate to="/admin/applications?tab=scholarships" replace />} />
        <Route path="/admin/verification"    element={<Wrap><AdminVerificationPage /></Wrap>} />
        <Route path="/admin/audit-log"       element={<Wrap><AdminAuditLogPage /></Wrap>} />
        <Route path="/admin/community-reports" element={<Wrap><AdminCommunityReportsPage /></Wrap>} />
        <Route path="/admin/feedback"        element={<Wrap><AdminFeedbackPage /></Wrap>} />
        <Route path="/admin/user-feedback"   element={<Wrap><AdminUserFeedbackPage /></Wrap>} />
        <Route path="/admin/sk-feedback"     element={<MovedTo to="/admin/user-feedback" />} />
        <Route path="/admin/community"       element={<Wrap><AdminCommunityPage /></Wrap>} />
        <Route path="/admin/my-space"        element={<Wrap><AdminMySpacePage /></Wrap>} />
        <Route path="/admin/people/:id"      element={<Wrap><PublicProfilePage /></Wrap>} />
        <Route path="/admin/participation"   element={<Wrap><AdminParticipationPage /></Wrap>} />
        <Route path="/admin/sk-compliance"   element={<Wrap><AdminSKCompliancePage /></Wrap>} />
        <Route path="/admin/disclosure"      element={<Navigate to="/admin/sk-compliance?tab=office" replace />} />
        <Route path="/admin/policies"        element={<Wrap><AdminPoliciesPage /></Wrap>} />
      </Route>

      {/* ── Catch-all ─────────────────────────────────────────────────── */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    <CookieConsent />
    </>
  )
}
