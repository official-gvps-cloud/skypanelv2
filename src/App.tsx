import {
  BrowserRouter as Router,
  Routes,
  Route,
  Navigate,
  useLocation,
  useParams,
} from "react-router-dom";
import {
  QueryClient,
  QueryClientProvider,
  useQueryClient,
} from "@tanstack/react-query";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { ThemeProvider } from "./contexts/ThemeContext";
import { CurrencyProvider } from "./contexts/CurrencyContext";
import {
  ImpersonationProvider,
  useImpersonation,
} from "./contexts/ImpersonationContext";
import { ImpersonationLoadingOverlay } from "./components/admin/ImpersonationLoadingOverlay";
import { setupAutoLogout, apiClient } from "@/lib/api";
import { lazy, Suspense, useEffect } from "react";
import { AnnouncementBanner } from "./components/AnnouncementBanner";
import { useSiteStatus } from "./hooks/useSiteStatus";
import ScrollToTop from "./components/ScrollToTop";
import SupportChatWidget from "./components/support/SupportChatWidget";
import NotFound from "./pages/NotFound";
import { useHostingStatus, useHostingPlans, useVpsProductStatus, vpsProductKeys, hostingKeys } from "./hooks/useHosting";
import { usePlatformStatus, platformKeys } from "./hooks/usePlatform";
import { useWalletBalance } from "./components/billing/useBillingData";
import AppLayout from "./components/AppLayout";
import PublicLayout from "./components/PublicLayout";
// Create a client for React Query
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: true,
      retry: 1,
      staleTime: 30000,
    },
  },
});

const RouteFallback = () => (
  <div className="min-h-screen flex items-center justify-center">
    <div className="w-8 h-8 border-2 border-foreground border-t-transparent rounded-full animate-spin" />
  </div>
);

const Home = lazy(() => import("./pages/Homepage"));
const Login = lazy(() => import("./pages/Login"));
const Register = lazy(() => import("./pages/Register"));
const ForgotPassword = lazy(() => import("./pages/ForgotPassword"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const VerifyEmail = lazy(() => import("./pages/VerifyEmail"));
const Blocked = lazy(() => import("./pages/Blocked"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const VPS = lazy(() => import("./pages/VPS"));
const Billing = lazy(() => import("./pages/Billing"));
const EgressCredits = lazy(() => import("./pages/EgressCredits"));
const InvoiceDetail = lazy(() => import("./pages/InvoiceDetail"));
const TransactionDetail = lazy(() => import("./pages/TransactionDetail"));
const BillingPaymentSuccess = lazy(() => import("./pages/BillingPaymentSuccess"));
const BillingPaymentCancel = lazy(() => import("./pages/BillingPaymentCancel"));
const Support = lazy(() => import("./pages/Support"));
const SupportWorkspace = lazy(() => import("./pages/support/SupportWorkspace"));
const SupportTableView = lazy(() => import("./pages/support/SupportTableView"));
const SupportTicketDetail = lazy(() => import("./pages/support/SupportTicketDetail"));
const GuestTicketPage = lazy(() => import("./pages/support/GuestTicketPage"));
const Settings = lazy(() => import("./pages/Settings"));
const VPSDetail = lazy(() => import("./pages/VPSDetail"));
const ActivityPage = lazy(() => import("./pages/Activity"));
const FAQ = lazy(() => import("./pages/FAQ"));
const Changelog = lazy(() => import("./pages/Changelog"));
const Contact = lazy(() => import("./pages/Contact"));
const Status = lazy(() => import("./pages/Status"));
const Regions = lazy(() => import("./pages/Regions"));
const TermsOfService = lazy(() => import("./pages/TermsOfService"));
const PrivacyPolicy = lazy(() => import("./pages/PrivacyPolicy"));
const Pricing = lazy(() => import("./pages/Pricing"));
const HostingMarketing = lazy(() => import("./pages/HostingMarketing"));
const VpsMarketing = lazy(() => import("./pages/VpsMarketing"));
const PlatformMarketing = lazy(() => import("./pages/PlatformMarketing"));
const SSHKeys = lazy(() => import("./pages/SSHKeys"));
const Volumes = lazy(() => import("./pages/Volumes"));
const ReservedIps = lazy(() => import("./pages/ReservedIps"));
const Firewalls = lazy(() => import("./pages/Firewalls"));
const FirewallDetail = lazy(() => import("./pages/FirewallDetail"));
const Documentation = lazy(() => import("./pages/Documentation"));
const ApiDocs = lazy(() => import("./pages/ApiDocs"));
const Notes = lazy(() => import("./pages/Notes"));
const Organizations = lazy(() => import("./pages/Organizations"));
const AdminLayout = lazy(() => import("./pages/admin/AdminLayout"));
const AdminLegacyUserRedirect = lazy(() =>
  import("./pages/admin/AdminLayout").then((m) => ({ default: m.AdminLegacyUserRedirect })),
);
const AdminDashboardOpsConsole = lazy(() =>
  import("./pages/admin/AdminDashboardOpsConsole").then((m) => ({
    default: m.default ?? m.AdminDashboardOpsConsole,
  })),
);
const AdminSupportSection = lazy(() =>
  import("./pages/admin/AdminSupportSection").then((m) => ({
    default: m.default ?? m.AdminSupportSection,
  })),
);
const AdminContactManagementSection = lazy(() =>
  import("./pages/admin/AdminContactManagementSection").then((m) => ({
    default: m.default ?? m.AdminContactManagementSection,
  })),
);
const AdminTicketDepartmentsSection = lazy(() =>
  import("./pages/admin/AdminTicketDepartmentsSection").then((m) => ({
    default: m.default ?? m.AdminTicketDepartmentsSection,
  })),
);
const AdminUsersSection = lazy(() =>
  import("./pages/admin/AdminUsersSection").then((m) => ({
    default: m.default ?? m.AdminUsersSection,
  })),
);
const AdminUserDetail = lazy(() => import("./pages/admin/AdminUserDetail"));
const AdminTransactionDetail = lazy(
  () => import("./pages/admin/AdminTransactionDetail"),
);
const AdminOrganizationsSection = lazy(() =>
  import("./pages/admin/AdminOrganizationsSection").then((m) => ({
    default: m.default ?? m.AdminOrganizationsSection,
  })),
);
const AdminSshKeysSection = lazy(() =>
  import("./pages/admin/AdminSshKeysSection").then((m) => ({
    default: m.default ?? m.AdminSshKeysSection,
  })),
);
const AdminServersSection = lazy(() =>
  import("./pages/admin/AdminServersSection").then((m) => ({
    default: m.default ?? m.AdminServersSection,
  })),
);
const AdminNetworkingSection = lazy(() =>
  import("./pages/admin/AdminNetworkingSection").then((m) => ({
    default: m.default ?? m.AdminNetworkingSection,
  })),
);
const AdminStackScriptsSection = lazy(() =>
  import("./pages/admin/AdminStackScriptsSection").then((m) => ({
    default: m.default ?? m.AdminStackScriptsSection,
  })),
);
const AdminRegionsSection = lazy(() =>
  import("./pages/admin/AdminRegionsSection").then((m) => ({
    default: m.default ?? m.AdminRegionsSection,
  })),
);
const AdminCategoryMappingsSection = lazy(() =>
  import("./pages/admin/AdminCategoryMappingsSection").then((m) => ({
    default: m.default ?? m.AdminCategoryMappingsSection,
  })),
);
const AdminProvidersSection = lazy(() =>
  import("./pages/admin/AdminProvidersSection").then((m) => ({
    default: m.default ?? m.AdminProvidersSection,
  })),
);
const AdminLinodeAccountSection = lazy(() =>
  import("./pages/admin/AdminLinodeAccountSection").then((m) => ({
    default: m.default ?? m.AdminLinodeAccountSection,
  })),
);
const AdminAppPlatformSection = lazy(() =>
  import("./pages/admin/AdminAppPlatformSection").then((m) => ({
    default: m.default ?? m.AdminAppPlatformSection,
  })),
);
const AdminServiceRequestsSection = lazy(() =>
  import("./pages/admin/AdminServiceRequestsSection").then((m) => ({
    default: m.default ?? m.AdminServiceRequestsSection,
  })),
);
const AdminProvisioningSection = lazy(() =>
  import("./pages/admin/AdminProvisioningSection").then((m) => ({
    default: m.default ?? m.AdminProvisioningSection,
  })),
);
const AdminVpsPlansSection = lazy(() =>
  import("./pages/admin/AdminVpsPlansSection").then((m) => ({
    default: m.default ?? m.AdminVpsPlansSection,
  })),
);
const AdminVolumePricingSection = lazy(() =>
  import("./pages/admin/AdminVolumePricingSection").then((m) => ({
    default: m.default ?? m.AdminVolumePricingSection,
  })),
);
const AdminReservedIpPricingSection = lazy(() =>
  import("./pages/admin/AdminReservedIpPricingSection").then((m) => ({
    default: m.default ?? m.AdminReservedIpPricingSection,
  })),
);
const AdminEnhanceHostingSection = lazy(() =>
  import("./pages/admin/AdminEnhanceHostingSection").then((m) => ({
    default: m.default ?? m.AdminEnhanceHostingSection,
  })),
);
const EnhanceFleetSection = lazy(() =>
  import("./components/admin/enhance-fleet/EnhanceFleetSection").then((m) => ({
    default: m.default ?? m.EnhanceFleetSection,
  })),
);
const AdminEnhancePlansSection = lazy(() =>
  import("./pages/admin/AdminEnhancePlansSection").then((m) => ({
    default: m.default ?? m.AdminEnhancePlansSection,
  })),
);
const AdminEnhanceSubscriptionsSection = lazy(() =>
  import("./pages/admin/AdminEnhanceSubscriptionsSection").then((m) => ({
    default: m.default ?? m.AdminEnhanceSubscriptionsSection,
  })),
);
const AdminBillingSection = lazy(() =>
  import("./pages/admin/AdminBillingSection").then((m) => ({
    default: m.default ?? m.AdminBillingSection,
  })),
);
const AdminInvoiceDetail = lazy(() =>
  import("./pages/admin/AdminInvoiceDetail").then((m) => ({
    default: m.default ?? m.AdminInvoiceDetail,
  })),
);
const AdminEgressCreditsSection = lazy(() =>
  import("./pages/admin/AdminEgressCreditsSection").then((m) => ({
    default: m.default ?? m.AdminEgressCreditsSection,
  })),
);
const AdminRefundSection = lazy(() =>
  import("./pages/admin/AdminRefundSection").then((m) => ({
    default: m.default ?? m.AdminRefundSection,
  })),
);
const AdminCouponsSection = lazy(() =>
  import("./pages/admin/AdminCouponsSection").then((m) => ({
    default: m.default ?? m.AdminCouponsSection,
  })),
);
const AdminTaxRulesSection = lazy(() =>
  import("./pages/admin/AdminTaxRulesSection").then((m) => ({
    default: m.default ?? m.AdminTaxRulesSection,
  })),
);
const AdminBlogPostsSection = lazy(() =>
  import("./pages/admin/AdminBlogPostsSection").then((m) => ({
    default: m.default ?? m.AdminBlogPostsSection,
  })),
);
const AdminBlogCategoriesSection = lazy(() =>
  import("./pages/admin/AdminBlogCategoriesSection").then((m) => ({
    default: m.default ?? m.AdminBlogCategoriesSection,
  })),
);
const AdminBlogTagsSection = lazy(() =>
  import("./pages/admin/AdminBlogTagsSection").then((m) => ({
    default: m.default ?? m.AdminBlogTagsSection,
  })),
);
const AdminDocumentationSection = lazy(() =>
  import("./pages/admin/AdminDocumentationSection").then((m) => ({
    default: m.default ?? m.AdminDocumentationSection,
  })),
);
const AdminFaqSection = lazy(() =>
  import("./pages/admin/AdminFaqSection").then((m) => ({
    default: m.default ?? m.AdminFaqSection,
  })),
);
const AdminAnnouncementsSection = lazy(() =>
  import("./pages/admin/AdminAnnouncementsSection").then((m) => ({
    default: m.default ?? m.AdminAnnouncementsSection,
  })),
);
const AdminEmailTemplatesSection = lazy(() =>
  import("./pages/admin/AdminEmailTemplatesSection").then((m) => ({
    default: m.default ?? m.AdminEmailTemplatesSection,
  })),
);
const AdminNotificationQueueSection = lazy(() =>
  import("./pages/admin/AdminNotificationQueueSection").then((m) => ({
    default: m.default ?? m.AdminNotificationQueueSection,
  })),
);
const AdminDiscordWebhooksSection = lazy(() =>
  import("./pages/admin/AdminDiscordWebhooksSection").then((m) => ({
    default: m.default ?? m.AdminDiscordWebhooksSection,
  })),
);
const AdminSlackWebhooksSection = lazy(() =>
  import("./pages/admin/AdminSlackWebhooksSection").then((m) => ({
    default: m.default ?? m.AdminSlackWebhooksSection,
  })),
);
const AdminFeatureTogglesSection = lazy(() =>
  import("./pages/admin/AdminFeatureTogglesSection").then((m) => ({
    default: m.default ?? m.AdminFeatureTogglesSection,
  })),
);
const AdminSecuritySection = lazy(() =>
  import("./pages/admin/AdminSecuritySection").then((m) => ({
    default: m.default ?? m.AdminSecuritySection,
  })),
);
const AdminMaintenanceSection = lazy(() =>
  import("./pages/admin/AdminMaintenanceSection").then((m) => ({
    default: m.default ?? m.AdminMaintenanceSection,
  })),
);
const AdminThemeSection = lazy(() =>
  import("./pages/admin/AdminThemeSection").then((m) => ({
    default: m.default ?? m.AdminThemeSection,
  })),
);
const AdminActivityLogSection = lazy(() =>
  import("./pages/admin/AdminActivityLogSection").then((m) => ({
    default: m.default ?? m.AdminActivityLogSection,
  })),
);
const AdminStaffSessionsSection = lazy(() =>
  import("./pages/admin/AdminStaffSessionsSection").then((m) => ({
    default: m.default ?? m.AdminStaffSessionsSection,
  })),
);
const AdminReportsSection = lazy(() =>
  import("./pages/admin/AdminReportsSection").then((m) => ({
    default: m.default ?? m.AdminReportsSection,
  })),
);
const AdminAutomationSection = lazy(() =>
  import("./pages/admin/AdminAutomationSection").then((m) => ({
    default: m.default ?? m.AdminAutomationSection,
  })),
);
const AcceptInvitation = lazy(() => import("./pages/AcceptInvitation"));
const Hosting = lazy(() => import("./pages/Hosting"));
const HostingStore = lazy(() => import("./pages/HostingStore"));
const HostingDetail = lazy(() => import("./pages/HostingDetail"));
const AppServers = lazy(() => import("./pages/app-platform/AppServers"));
const AppServerNew = lazy(() => import("./pages/app-platform/AppServerNew"));
const AppServerStore = lazy(() => import("./pages/app-platform/AppServerStore"));
const AppServerGithubCallback = lazy(() => import("./pages/app-platform/AppServerGithubCallback"));
const AppServerDetail = lazy(() => import("./pages/app-platform/AppServerDetail"));
const AppDetailPage = lazy(() => import("./pages/app-platform/AppDetailPage"));
const Maintenance = lazy(() => import("./pages/Maintenance"));
const Blog = lazy(() => import("./pages/blog/Blog"));
const BlogPost = lazy(() => import("./pages/blog/BlogPost"));

// Component to handle impersonation banner display
function ImpersonationWrapper({ children }: { children: React.ReactNode }) {
  const {
    isStarting,
    startingProgress,
    startingMessage,
    startingTargetUser,
    impersonatedUser,
  } = useImpersonation();

  return (
    <>
      {isStarting && (
        <ImpersonationLoadingOverlay
          targetUser={
            startingTargetUser ||
            impersonatedUser || {
              name: "User",
              email: "Loading...",
              role: "user",
            }
          }
          progress={startingProgress}
          message={startingMessage}
        />
      )}
      {children}
    </>
  );
}

// Legacy /app-servers URLs → /app-platform (bookmarks + the registered GitHub
// App OAuth callback). Preserves the sub-path, query string, and hash. The
// destination routes carry the auth/feature guards.
function LegacyAppServersRedirect() {
  const params = useParams();
  const { search, hash } = useLocation();
  const rest = params["*"] ? `/${params["*"]}` : "";
  return <Navigate to={`/app-platform${rest}${search}${hash}`} replace />;
}

// Protected Route Component
function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-foreground border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (user.adminIpDenied) {
    return (
      <div className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-3 p-6">
        <h1 className="text-xl font-semibold">Admin IP not allowed</h1>
        <p className="text-sm text-muted-foreground">
          This admin session is restricted to the configured IP allowlist. Sign in from an
          allowed network, or clear the allowlist from the database if you are locked out.
        </p>
      </div>
    );
  }

  if (user.twoFactorEnrollmentRequired) {
    const onSettingsSecurity =
      location.pathname === "/settings" &&
      new URLSearchParams(location.search).get("tab") === "security";
    if (!onSettingsSecurity) {
      return <Navigate to="/settings?tab=security" replace />;
    }
    return <div className="min-h-screen bg-background p-4 md:p-8">{children}</div>;
  }

  return (
    <ImpersonationWrapper>
      <AppLayout>{children}</AppLayout>
    </ImpersonationWrapper>
  );
}

// Admin Route Component (requires authenticated admin role)
function AdminRoute({ children }: { children: React.ReactNode }) {
  const { user, loading, isImpersonating } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-foreground border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (user.role !== "admin" || isImpersonating) {
    return <Navigate to="/dashboard" replace />;
  }

  if (user.twoFactorEnrollmentRequired) {
    return <Navigate to="/settings?tab=security" replace />;
  }

  if (user.adminIpDenied) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <ImpersonationWrapper>
      <AppLayout>{children}</AppLayout>
    </ImpersonationWrapper>
  );
}

// Public Route Component (redirect to dashboard if authenticated)
function PublicRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-foreground border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (user) {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
}

function HostingEnabledRoute({ children }: { children: React.ReactNode }) {
  const { data: hostingStatus, isLoading } = useHostingStatus();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-foreground border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!hostingStatus?.enabled) {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
}

function PlatformEnabledRoute({ children }: { children: React.ReactNode }) {
  const { data: platformStatus, isLoading, isError, refetch } = usePlatformStatus();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-foreground border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-md space-y-3 text-center">
          <p className="text-sm text-muted-foreground">
            Could not check whether App Platform is available. This is not the same as the product being off.
          </p>
          <button
            type="button"
            className="border border-border bg-background px-3 py-2 text-sm"
            onClick={() => void refetch()}
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!platformStatus?.enabled) {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
}

function VpsEnabledRoute({ children }: { children: React.ReactNode }) {
  const { data: vpsStatus, isLoading: vpsLoading } = useVpsProductStatus();
  const { data: hostingStatus, isLoading: hostingLoading } = useHostingStatus();

  if (vpsLoading || hostingLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-foreground border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!vpsStatus?.enabled) {
    // VPS compute is disabled. Prefer hosting as the landing surface when it's
    // available; otherwise fall back to the generic dashboard.
    return <Navigate to={hostingStatus?.enabled ? "/hosting" : "/dashboard"} replace />;
  }

  return <>{children}</>;
}

/** Volumes attach to VPS or App Platform Linodes. Do not open `/vps` to platform-only orgs. */
function LinodeProductRoute({ children }: { children: React.ReactNode }) {
  const { data: vpsStatus, isLoading: vpsLoading } = useVpsProductStatus();
  const { data: platformStatus, isLoading: platformLoading } = usePlatformStatus();
  const { data: hostingStatus, isLoading: hostingLoading } = useHostingStatus();

  if (vpsLoading || platformLoading || hostingLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-foreground border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!vpsStatus?.enabled && !platformStatus?.enabled) {
    return <Navigate to={hostingStatus?.enabled ? "/hosting" : "/dashboard"} replace />;
  }

  return <>{children}</>;
}

/** Org egress credits cover VPS and App Platform Linodes. */
function EgressEnabledRoute({ children }: { children: React.ReactNode }) {
  const { data: vpsStatus, isLoading: vpsLoading } = useVpsProductStatus();
  const { data: platformStatus, isLoading: platformLoading } = usePlatformStatus();

  if (vpsLoading || platformLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-foreground border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!vpsStatus?.enabled && !platformStatus?.enabled) {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
}

// Hosting Store Funds Guard: blocks the store until the main wallet can
// cover the cheapest plan's monthly price, unless any plan offers a trial
// (those can start with a $0 wallet). Redirects to /billing with a reason
// param that Billing.tsx surfaces as a critical toast. Only renders inside
// HostingEnabledRoute, so hosting is guaranteed on.
function HostingStoreFundsRoute({ children }: { children: React.ReactNode }) {
  const { data: plansData, isLoading: plansLoading } = useHostingPlans();
  const { data: balance, isLoading: walletLoading } = useWalletBalance();

  if (plansLoading || walletLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-foreground border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const plans = plansData?.plans ?? [];
  const hasTrial = plans.some(
    (p) => p.trial_eligible !== false && Number(p.trial_days ?? 0) > 0,
  );
  const cheapest = plans.length
    ? Math.min(...plans.map((p) => Number(p.price_monthly)))
    : 0;

  // No purchasable plans yet → nothing to gate on.
  if (cheapest <= 0) return <>{children}</>;

  // Let the customer in if they can afford the cheapest plan OR any plan
  // offers a free trial they can start with a $0 wallet.
  if (!hasTrial && (balance ?? 0) < cheapest) {
    const params = new URLSearchParams({
      reason: "insufficient_hosting_funds",
      required: cheapest.toFixed(6),
    });
    return <Navigate to={`/billing?${params.toString()}`} replace />;
  }

  return <>{children}</>;
}

function VpsMarketingGate({ children }: { children: React.ReactNode }) {
  const { data: vpsStatus, isLoading } = useVpsProductStatus();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-foreground border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (vpsStatus?.enabled !== true) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}

function HostingMarketingGate({ children }: { children: React.ReactNode }) {
  const { data: hostingStatus, isLoading } = useHostingStatus();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-foreground border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (hostingStatus?.enabled !== true) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}

function PlatformMarketingGate({ children }: { children: React.ReactNode }) {
  const { data: platformStatus, isLoading } = usePlatformStatus();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-foreground border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (platformStatus?.enabled !== true) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}

// Registration Guard: redirects to login when registrations are disabled
function RegistrationEnabledRoute({ children }: { children: React.ReactNode }) {
  const { data: siteStatus, isLoading } = useSiteStatus();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-foreground border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (siteStatus?.registrationDisabled) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}

// Component to setup auto-logout inside Router context
function AutoLogoutSetup() {
  const { logout } = useAuth();

  useEffect(() => {
    setupAutoLogout(logout);
  }, [logout]);

  return null;
}

// Prefetch VPS + hosting feature-status queries at app shell so the home page
// renders with the production layout on first paint (no CLS from the
// isLoading → enabled transition).
function FeatureStatusPrefetcher() {
  const qc = useQueryClient();
  useEffect(() => {
    void qc.prefetchQuery({
      queryKey: vpsProductKeys.status(),
      queryFn: async () => {
        const res = await apiClient.get("/vps/status");
        return res as { enabled: boolean };
      },
      staleTime: 5 * 60 * 1000,
    });
    void qc.prefetchQuery({
      queryKey: hostingKeys.status(),
      queryFn: async () => {
        const res = await apiClient.get("/hosting/status");
        return res as { enabled: boolean };
      },
      staleTime: 5 * 60 * 1000,
    });
    void qc.prefetchQuery({
      queryKey: platformKeys.status(),
      queryFn: async () => {
        const res = await apiClient.get("/platform/status");
        return res as { enabled: boolean };
      },
      staleTime: 5 * 60 * 1000,
    });
  }, [qc]);
  return null;
}

function AnnouncementBannerWrapper({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AnnouncementBanner />
      <div style={{ paddingTop: 'var(--announcement-banner-height, 0px)' }}>
        {children}
      </div>
    </>
  );
}

// Maintenance Guard: redirects non-admin users to maintenance page when enabled
function MaintenanceGuard({ children }: { children: React.ReactNode }) {
  const { data: siteStatus, isLoading: siteStatusLoading } = useSiteStatus();
  const { user, loading: authLoading } = useAuth();
  const location = useLocation();

  if (siteStatusLoading || authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-foreground border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!siteStatus?.maintenanceMode) {
    return <>{children}</>;
  }

  const isAdmin = user?.role === "admin";
  if (isAdmin) {
    return <>{children}</>;
  }

  const path = location.pathname;
  const search = location.search;
  const hasCode = new URLSearchParams(search).get("code");

  // Always allow maintenance page
  if (path === "/maintenance") {
    return <>{children}</>;
  }

  // Allow the security-blocked page during maintenance (a blocked user should
  // still see why they are blocked, regardless of maintenance state).
  if (path === "/blocked") {
    return <>{children}</>;
  }

  if (path.startsWith("/support/guest")) {
    return <>{children}</>;
  }

  // Allow login page with bypass code
  if (path === "/login" && hasCode) {
    return <>{children}</>;
  }

  // Allow blog pages during maintenance
  if (path === "/blog" || path.startsWith("/blog/")) {
    return <>{children}</>;
  }

  // Redirect everything else to maintenance
  return <Navigate to="/maintenance" replace />;
}

function AppRoutes() {
  return (
    <>
      <ScrollToTop />
      <AutoLogoutSetup />
      <AnnouncementBannerWrapper>
      <MaintenanceGuard>
      <FeatureStatusPrefetcher />
      <Suspense fallback={<RouteFallback />}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/maintenance" element={<Maintenance />} />
        <Route path="/blocked" element={<Blocked />} />
        <Route path="/support/guest/:token" element={<GuestTicketPage />} />
        <Route path="/blog" element={<Blog />} />
        <Route path="/blog/:year/:slug" element={<BlogPost />} />
        <Route
          path="/login"
          element={
            <PublicRoute>
              <Login />
            </PublicRoute>
          }
        />
        <Route
          path="/register"
          element={
            <RegistrationEnabledRoute>
              <PublicRoute>
                <Register />
              </PublicRoute>
            </RegistrationEnabledRoute>
          }
        />
        <Route
          path="/forgot-password"
          element={
            <PublicRoute>
              <ForgotPassword />
            </PublicRoute>
          }
        />
        <Route
          path="/reset-password"
          element={
            <PublicRoute>
              <ResetPassword />
            </PublicRoute>
          }
        />
        <Route
          path="/verify-email"
          element={
            <PublicRoute>
              <VerifyEmail />
            </PublicRoute>
          }
        />
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <Dashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/vps"
          element={
            <VpsEnabledRoute>
              <ProtectedRoute>
                <VPS />
              </ProtectedRoute>
            </VpsEnabledRoute>
          }
        />
        <Route
          path="/vps/:id/:tab"
          element={
            <VpsEnabledRoute>
              <ProtectedRoute>
                <VPSDetail />
              </ProtectedRoute>
            </VpsEnabledRoute>
          }
        />
        <Route
          path="/vps/:id"
          element={
            <VpsEnabledRoute>
              <ProtectedRoute>
                <VPSDetail />
              </ProtectedRoute>
            </VpsEnabledRoute>
          }
        />
        <Route
          path="/hosting"
          element={
            <HostingEnabledRoute>
              <ProtectedRoute>
                <Hosting />
              </ProtectedRoute>
            </HostingEnabledRoute>
          }
        />
        <Route
          path="/hosting/store"
          element={
            <HostingEnabledRoute>
              <ProtectedRoute>
                <HostingStoreFundsRoute>
                  <HostingStore />
                </HostingStoreFundsRoute>
              </ProtectedRoute>
            </HostingEnabledRoute>
          }
        />
        <Route
          path="/hosting/:id/:tab"
          element={
            <HostingEnabledRoute>
              <ProtectedRoute>
                <HostingDetail />
              </ProtectedRoute>
            </HostingEnabledRoute>
          }
        />
        <Route
          path="/hosting/:id"
          element={
            <HostingEnabledRoute>
              <ProtectedRoute>
                <HostingDetail />
              </ProtectedRoute>
            </HostingEnabledRoute>
          }
        />
        <Route
          path="/app-platform"
          element={
            <PlatformEnabledRoute>
              <ProtectedRoute>
                <AppServers />
              </ProtectedRoute>
            </PlatformEnabledRoute>
          }
        />
        <Route
          path="/app-platform/new"
          element={
            <PlatformEnabledRoute>
              <ProtectedRoute>
                <AppServerNew />
              </ProtectedRoute>
            </PlatformEnabledRoute>
          }
        />
        <Route
          path="/app-platform/store"
          element={
            <PlatformEnabledRoute>
              <ProtectedRoute>
                <AppServerStore />
              </ProtectedRoute>
            </PlatformEnabledRoute>
          }
        />
        <Route
          path="/app-platform/github/callback"
          element={
            <PlatformEnabledRoute>
              <ProtectedRoute>
                <AppServerGithubCallback />
              </ProtectedRoute>
            </PlatformEnabledRoute>
          }
        />
        <Route
          path="/app-platform/:id/apps/:appId/:appTab"
          element={
            <PlatformEnabledRoute>
              <ProtectedRoute>
                <AppDetailPage />
              </ProtectedRoute>
            </PlatformEnabledRoute>
          }
        />
        <Route
          path="/app-platform/:id/apps/:appId"
          element={
            <PlatformEnabledRoute>
              <ProtectedRoute>
                <AppDetailPage />
              </ProtectedRoute>
            </PlatformEnabledRoute>
          }
        />
        <Route
          path="/app-platform/:id/:tab"
          element={
            <PlatformEnabledRoute>
              <ProtectedRoute>
                <AppServerDetail />
              </ProtectedRoute>
            </PlatformEnabledRoute>
          }
        />
        <Route
          path="/app-platform/:id"
          element={
            <PlatformEnabledRoute>
              <ProtectedRoute>
                <AppServerDetail />
              </ProtectedRoute>
            </PlatformEnabledRoute>
          }
        />
        {/* Legacy /app-servers URLs — keep indefinitely (bookmarks + the
            GitHub App callback URL registered before the rename). */}
        <Route path="/app-servers" element={<LegacyAppServersRedirect />} />
        <Route path="/app-servers/*" element={<LegacyAppServersRedirect />} />
        <Route
          path="/ssh-keys"
          element={
            <ProtectedRoute>
              <VpsEnabledRoute>
                <SSHKeys />
              </VpsEnabledRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/volumes"
          element={
            <ProtectedRoute>
              <LinodeProductRoute>
                <Volumes />
              </LinodeProductRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/reserved-ips"
          element={
            <ProtectedRoute>
              <VpsEnabledRoute>
                <ReservedIps />
              </VpsEnabledRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/firewalls"
          element={
            <ProtectedRoute>
              <LinodeProductRoute>
                <Firewalls />
              </LinodeProductRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/firewalls/:firewallId"
          element={
            <ProtectedRoute>
              <LinodeProductRoute>
                <FirewallDetail />
              </LinodeProductRoute>
            </ProtectedRoute>
          }
        />
        <Route
          path="/notes"
          element={
            <ProtectedRoute>
              <Notes />
            </ProtectedRoute>
          }
        />
        <Route path="/notes/personal" element={<Navigate to="/notes" replace />} />
        <Route path="/notes/organizations" element={<Navigate to="/notes" replace />} />
        <Route
          path="/organizations"
          element={
            <ProtectedRoute>
              <Organizations />
            </ProtectedRoute>
          }
        />
        <Route
          path="/organizations/:id"
          element={
            <ProtectedRoute>
              <Organizations />
            </ProtectedRoute>
          }
        />
        <Route
          path="/billing"
          element={
            <ProtectedRoute>
              <Billing />
            </ProtectedRoute>
          }
        />
        <Route
          path="/billing/invoice/:id"
          element={
            <ProtectedRoute>
              <InvoiceDetail />
            </ProtectedRoute>
          }
        />
        <Route
          path="/billing/transaction/:id"
          element={
            <ProtectedRoute>
              <TransactionDetail />
            </ProtectedRoute>
          }
        />
        <Route
          path="/billing/payment/success"
          element={
            <ProtectedRoute>
              <BillingPaymentSuccess />
            </ProtectedRoute>
          }
        />
        <Route
          path="/billing/payment/cancel"
          element={
            <ProtectedRoute>
              <BillingPaymentCancel />
            </ProtectedRoute>
          }
        />
        <Route
          path="/egress-credits"
          element={
            <EgressEnabledRoute>
              <ProtectedRoute>
                <EgressCredits />
              </ProtectedRoute>
            </EgressEnabledRoute>
          }
        />
        <Route
          path="/support"
          element={
            <ProtectedRoute>
              <Support />
            </ProtectedRoute>
          }
        >
          <Route index element={<SupportWorkspace />} />
          <Route path="table" element={<SupportTableView />} />
          <Route path=":ticketId" element={<SupportTicketDetail />} />
        </Route>
        <Route
          path="/settings"
          element={
            <ProtectedRoute>
              <Settings />
            </ProtectedRoute>
          }
        />
        <Route
          path="/api-docs"
          element={
            <ProtectedRoute>
              <ApiDocs />
            </ProtectedRoute>
          }
        />
        <Route
          path="/activity"
          element={
            <ProtectedRoute>
              <ActivityPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin"
          element={
            <AdminRoute>
              <AdminLayout />
            </AdminRoute>
          }
        >
          <Route index element={<AdminDashboardOpsConsole />} />
          <Route path="support" element={<AdminSupportSection />} />
          <Route path="support/departments" element={<AdminTicketDepartmentsSection />} />
          <Route path="support/contact" element={<AdminContactManagementSection />} />
          <Route path="support/service-requests" element={<AdminServiceRequestsSection />} />
          <Route path="customers/users" element={<AdminUsersSection />} />
          <Route path="customers/users/:id" element={<AdminUserDetail />} />
          <Route path="customers/organizations" element={<AdminOrganizationsSection />} />
          <Route path="customers/ssh-keys" element={<AdminSshKeysSection />} />
          <Route path="compute/servers" element={<AdminServersSection />} />
          <Route path="compute/networking" element={<AdminNetworkingSection />} />
          <Route path="compute/stackscripts" element={<AdminStackScriptsSection />} />
          <Route path="compute/regions" element={<AdminRegionsSection />} />
          <Route path="compute/providers" element={<AdminProvidersSection />} />
          <Route path="compute/linode-account" element={<AdminLinodeAccountSection />} />
          <Route path="compute/app-platform" element={<AdminAppPlatformSection />} />
          <Route path="catalog/vps-plans" element={<AdminVpsPlansSection />} />
          <Route path="catalog/volume-pricing" element={<AdminVolumePricingSection />} />
          <Route path="catalog/reserved-ip-pricing" element={<AdminReservedIpPricingSection />} />
          <Route path="catalog/category-mappings" element={<AdminCategoryMappingsSection />} />
          <Route path="catalog/product-availability" element={<AdminFeatureTogglesSection />} />
          <Route path="hosting" element={<AdminEnhanceHostingSection />} />
          <Route path="hosting/fleet" element={<EnhanceFleetSection />} />
          <Route path="hosting/plans" element={<AdminEnhancePlansSection />} />
          <Route path="hosting/subscriptions" element={<AdminEnhanceSubscriptionsSection />} />
          <Route path="billing" element={<AdminBillingSection />} />
          <Route path="billing/invoices" element={<Navigate to="/admin/billing?tab=invoices" replace />} />
          <Route path="billing/invoices/:id" element={<AdminInvoiceDetail />} />
          <Route path="billing/transactions/:id" element={<AdminTransactionDetail />} />
          <Route path="billing/egress-credits" element={<AdminEgressCreditsSection />} />
          <Route path="billing/refunds" element={<AdminRefundSection />} />
          <Route path="billing/coupons" element={<AdminCouponsSection />} />
          <Route path="billing/tax-rules" element={<AdminTaxRulesSection />} />
          <Route path="billing/reports" element={<AdminReportsSection />} />
          <Route path="operations/provisioning" element={<AdminProvisioningSection />} />
          <Route path="operations/automation" element={<AdminAutomationSection />} />
          <Route path="content/blog" element={<AdminBlogPostsSection />} />
          <Route path="content/blog/categories" element={<AdminBlogCategoriesSection />} />
          <Route path="content/blog/tags" element={<AdminBlogTagsSection />} />
          <Route path="content/documentation" element={<AdminDocumentationSection />} />
          <Route path="content/faq" element={<AdminFaqSection />} />
          <Route path="comms/announcements" element={<AdminAnnouncementsSection />} />
          <Route path="comms/email-templates" element={<AdminEmailTemplatesSection />} />
          <Route path="comms/notification-queue" element={<AdminNotificationQueueSection />} />
          <Route path="comms/discord" element={<AdminDiscordWebhooksSection />} />
          <Route path="comms/slack" element={<AdminSlackWebhooksSection />} />
          <Route path="system/product-availability" element={<Navigate to="/admin/catalog/product-availability" replace />} />
          <Route path="system/security" element={<AdminSecuritySection />} />
          <Route path="system/staff-sessions" element={<AdminStaffSessionsSection />} />
          <Route path="system/maintenance" element={<AdminMaintenanceSection />} />
          <Route path="system/theme" element={<AdminThemeSection />} />
          <Route path="system/reports" element={<Navigate to="/admin/billing/reports" replace />} />
          <Route path="system/automation" element={<Navigate to="/admin/operations/automation" replace />} />
          <Route path="system/activity" element={<AdminActivityLogSection />} />
          <Route path="compute/service-requests" element={<Navigate to="/admin/support/service-requests" replace />} />
          <Route path="compute/provisioning" element={<Navigate to="/admin/operations/provisioning" replace />} />
          <Route path="compute/category-mappings" element={<Navigate to="/admin/catalog/category-mappings" replace />} />
        </Route>
        <Route
          path="/admin/user/:id"
          element={
            <AdminRoute>
              <AdminLegacyUserRedirect />
            </AdminRoute>
          }
        />
        <Route path="/pricing" element={<Pricing />} />
        <Route path="/cloud" element={<VpsMarketingGate><VpsMarketing /></VpsMarketingGate>} />
        <Route path="/platform" element={<PlatformMarketingGate><PlatformMarketing /></PlatformMarketingGate>} />
        <Route path="/web-hosting" element={<HostingMarketingGate><HostingMarketing /></HostingMarketingGate>} />
        <Route path="/hosting-web" element={<HostingMarketingGate><Navigate to="/web-hosting" replace /></HostingMarketingGate>} />
        <Route path="/faq" element={<FAQ />} />
        <Route path="/changelog" element={<Changelog />} />
        <Route path="/docs" element={<Documentation />} />
        <Route path="/docs/:categorySlug" element={<Documentation />} />
        <Route path="/docs/:categorySlug/:articleSlug" element={<Documentation />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/status" element={<Status />} />
        <Route path="/regions" element={<VpsMarketingGate><Regions /></VpsMarketingGate>} />
        <Route path="/terms" element={<PublicLayout><TermsOfService /></PublicLayout>} />
        <Route path="/privacy" element={<PublicLayout><PrivacyPolicy /></PublicLayout>} />
        <Route path="/organizations/invitations/:token" element={<AcceptInvitation />} />
        <Route path="/organizations/invitations/:token/accept" element={<AcceptInvitation />} />
        <Route path="/organizations/invitations/:token/decline" element={<AcceptInvitation />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      </Suspense>
      </MaintenanceGuard>
      </AnnouncementBannerWrapper>
    </>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <CurrencyProvider>
          <ImpersonationProvider>
            <Router>
              <TooltipProvider>
                <AppRoutes />
                <SupportChatWidget />
                <Toaster position="bottom-right" closeButton />
              </TooltipProvider>
            </Router>
          </ImpersonationProvider>
          </CurrencyProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
