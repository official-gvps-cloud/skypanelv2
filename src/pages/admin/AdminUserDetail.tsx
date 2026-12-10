import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Edit,
  Trash2,
  UserCheck,
  AlertTriangle,
  Loader2,
  RefreshCw,
  WifiOff,
  DollarSign,
  LayoutDashboard,
  Server,
  Globe,
  CreditCard,
  ShieldCheck,
  Box
} from 'lucide-react';
import { toast } from "@/lib/toast";
import { useAuth } from '@/contexts/AuthContext';
import { useImpersonation } from '@/contexts/ImpersonationContext';
import { PageHeader } from '@/components/layouts';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { fullWidthTabsListClass } from '@/lib/portalTabs';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  UserProfileCard,
  UserVPSList,
  UserHostingSubscriptions,
  UserPlatformServices,
  UserTrustScore,
  UserBillingInfo,
  UserEditModal
} from '@/components/admin';
import type { PlatformServerRow } from '@/components/admin/UserPlatformServices';
import type { TrustScorePayload } from '@/components/admin/UserTrustScore';
import { getTimezoneLabel } from '@/lib/timezones';
import { apiClient } from '@/lib/api';

interface AdminUserDetailResponse {
  user: {
    id: string;
    email: string;
    name: string;
    role: string;
    status?: 'active' | 'inactive' | 'suspended';
    phone?: string;
    timezone?: string;
    preferences?: Record<string, any>;
    signup_ip?: string | null;
    signup_user_agent?: string | null;
    created_at: string;
    updated_at: string;
  };
  vpsInstances: Array<{
    id: string;
    label: string;
    status: string;
    ip_address: string | null;
    plan_name: string | null;
    provider_name: string | null;
    region_label: string | null;
    created_at: string;
  }>;
  hostingSubscriptions: Array<{
    id: string;
    domain: string | null;
    status: string;
    primary_ip: string | null;
    plan_name: string | null;
    price_monthly: number | null;
    service_type: string | null;
    plan_service_type: string | null;
    next_billing_at: string | null;
    cancelled_at: string | null;
    created_at: string;
  }>;
  platformServers: PlatformServerRow[];
  billing: {
    wallet_balance: number;
    monthly_spend: number;
    total_spend: number;
    total_payments: number;
    last_payment_date: string | null;
    last_payment_amount: number | null;
    payment_history: Array<{
      id: string;
      amount: number;
      status: string;
      created_at: string;
    }>;
  };
  activity: Array<{
    id: string;
    event_type: string;
    message: string;
    created_at: string;
  }>;
  supportTickets: Array<{
    id: string;
    subject: string;
    status: string;
    priority: string;
    category: string;
    created_at: string;
    updated_at: string;
  }>;
  statistics: {
    totalVPS: number;
    activeVPS: number;
    totalHosting: number;
    activeHosting: number;
    totalPlatform: number;
    activePlatform: number;
    totalSpend: number;
    monthlySpend: number;
    totalSupportTickets: number;
    openSupportTickets: number;
  };
}

const EMPTY_VPS: AdminUserDetailResponse['vpsInstances'] = [];
const EMPTY_HOSTING: AdminUserDetailResponse['hostingSubscriptions'] = [];
const EMPTY_PLATFORM: PlatformServerRow[] = [];
const EMPTY_TICKETS: AdminUserDetailResponse['supportTickets'] = [];
const EMPTY_ACTIVITY: AdminUserDetailResponse['activity'] = [];

const AdminUserDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { startImpersonation, isStarting } = useImpersonation();
  const { user: currentAdmin } = useAuth();
  const queryClient = useQueryClient();
  const adminHas2FA = Boolean(currentAdmin?.twoFactorEnabled);

  const [activeTab, setActiveTab] = useState('overview');
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [deleteConfirmEmail, setDeleteConfirmEmail] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [showImpersonationDialog, setShowImpersonationDialog] = useState(false);
  const [impersonationTarget, setImpersonationTarget] = useState<{
    id: string;
    name: string;
    email: string;
    role: string;
  } | null>(null);
  const [impersonationPassword, setImpersonationPassword] = useState('');
  const [impersonationTotpCode, setImpersonationTotpCode] = useState('');
  const [impersonationSubmitting, setImpersonationSubmitting] = useState(false);

  // Billing Adjustment State
  const [showAdjustBalanceModal, setShowAdjustBalanceModal] = useState(false);
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustType, setAdjustType] = useState<'credit' | 'debit'>('credit');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjustSubmitting, setAdjustSubmitting] = useState(false);

  // Fetch user detail data with retry mechanism
  const { data, isLoading, error, refetch, isRefetching } = useQuery({
    queryKey: ['admin', 'user-detail', id],
    queryFn: async (): Promise<AdminUserDetailResponse> => {
      if (!id) {
        throw new Error('User ID is required');
      }

      // Validate UUID format
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (!uuidRegex.test(id)) {
        throw new Error('Invalid user ID format');
      }

      try {
        const result = await apiClient.get<AdminUserDetailResponse>(`/admin/users/${id}/detail`);

        if (!result.user || !result.user.id) {
          throw new Error('Invalid response format');
        }

        return result;
      } catch (error: any) {
        if (error?.status === 404) {
          throw new Error('User not found');
        } else if (error?.status === 403) {
          throw new Error('Access denied');
        } else if ((error?.status ?? 0) >= 500) {
          throw new Error('Server error - please try again');
        }

        throw error;
      }
    },
    enabled: !!id,
    retry: (failureCount, error: any) => {
      // Don't retry on 404 or 403 errors
      if (error?.message?.includes('not found') || error?.message?.includes('Access denied')) {
        return false;
      }
      // Retry up to 2 times for other errors
      return failureCount < 2;
    },
    retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 30000),
    staleTime: 30000, // Consider data stale after 30 seconds
    gcTime: 5 * 60 * 1000, // Keep in cache for 5 minutes
  });

  const {
    data: trustScore,
    isLoading: trustScoreLoading,
    error: trustScoreError,
  } = useQuery({
    queryKey: ['admin', 'user-trust-score', id],
    queryFn: async (): Promise<TrustScorePayload> => {
      if (!id) {
        throw new Error('User ID is required');
      }
      return apiClient.get<TrustScorePayload>(`/admin/users/${id}/trust-score`);
    },
    enabled: !!id && !!data?.user?.id,
    staleTime: 30000,
    gcTime: 5 * 60 * 1000,
  });

  // Delete user mutation
  const deleteUserMutation = useMutation({
    mutationFn: async () => {
      try {
        return await apiClient.delete(`/admin/users/${id}`);
      } catch (error: any) {
        if (error?.status === 403) {
          throw new Error('You do not have permission to delete this user');
        } else if (error?.status === 404) {
          throw new Error('User not found');
        }

        throw error;
      }
    },
    onSuccess: (_deletedUser) => {
      const userName = user?.name || 'User';
      toast.successDescribed('User deleted', `${userName} has been removed`);
      queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });

      // Navigate back to user management with a slight delay to show the success message
      setTimeout(() => {
        navigate('/admin/customers/users');
      }, 1000);
    },
    onError: (error: any) => {
      console.error('User deletion error:', error);
      toast.critical(error.message || 'Failed to delete user');
    },
  });

  const resetImpersonationDialog = () => {
    setShowImpersonationDialog(false);
    setImpersonationTarget(null);
    setImpersonationPassword('');
    setImpersonationTotpCode('');
    setImpersonationSubmitting(false);
  };

  const handleImpersonate = () => {
    if (!data?.user) return;
    setImpersonationPassword('');
    setImpersonationTotpCode('');
    setImpersonationTarget({
      id: data.user.id,
      name: data.user.name,
      email: data.user.email,
      role: data.user.role,
    });
    setShowImpersonationDialog(true);
  };

  const handleConfirmImpersonation = async () => {
    if (!impersonationTarget) return;

    if (!impersonationPassword.trim()) {
      toast.error('Please enter your password');
      return;
    }
    if (adminHas2FA && !impersonationTotpCode.trim()) {
      toast.error('Please enter an authenticator or backup code');
      return;
    }

    setImpersonationSubmitting(true);
    try {
      await startImpersonation(impersonationTarget.id, {
        password: impersonationPassword.trim(),
        totpCode: impersonationTotpCode.trim() || undefined,
      });
      resetImpersonationDialog();
    } catch (error: any) {
      toast.critical(error.message || 'Failed to start impersonation');
      setImpersonationSubmitting(false);
    }
  };

  const handleDeleteUser = async () => {
    if (!data?.user || deleteConfirmEmail !== (data.user.email || '')) {
      toast.error('Please type the user email exactly as shown to confirm deletion');
      return;
    }

    setIsDeleting(true);
    try {
      await deleteUserMutation.mutateAsync();
      setShowDeleteDialog(false);
      setDeleteConfirmEmail('');
    } catch {
      // Error is handled by the mutation
    } finally {
      setIsDeleting(false);
    }
  };

  const handleEditSuccess = () => {
    queryClient.invalidateQueries({ queryKey: ['admin', 'user-detail', id] });
    queryClient.invalidateQueries({ queryKey: ['admin', 'user-trust-score', id] });
    queryClient.invalidateQueries({ queryKey: ['admin', 'users'] });
    setShowEditModal(false);
  };

  const handleRetry = () => {
    refetch();
  };

  const handleAdjustBalance = async () => {
    if (!id || !adjustAmount || !adjustReason) {
      toast.error('Please fill in all fields');
      return;
    }

    setAdjustSubmitting(true);
    try {
      const amount = parseFloat(adjustAmount);
      const work = apiClient.post('/admin/billing/transactions', {
        userId: id,
        amount,
        type: adjustType,
        description: adjustReason,
        sendEmail: false
      });
      toast.promise(work, {
        loading: 'Adjusting balance…',
        success: 'Balance adjusted successfully',
        description: `${adjustType === 'credit' ? '+' : '-'}$${amount.toFixed(2)} — ${adjustReason}`,
        error: (e: any) => e?.message || 'Failed to adjust balance',
      });
      await work;
      setShowAdjustBalanceModal(false);
      refetch(); // Refresh user details to show new balance/history
      queryClient.invalidateQueries({ queryKey: ['admin', 'user-trust-score', id] });

      // Reset form
      setAdjustAmount('');
      setAdjustReason('');
      setAdjustType('credit');
    } catch (e: any) {
      // toast.promise already surfaced the error
      console.error('Balance adjust failed:', e);
    } finally {
      setAdjustSubmitting(false);
    }
  };

  const getErrorMessage = (error: any): string => {
    if (!error) return 'An unknown error occurred';

    const message = error.message || error.toString();

    if (message.includes('not found')) {
      return 'User not found';
    } else if (message.includes('Access denied')) {
      return 'You do not have permission to view this user';
    } else if (message.includes('Invalid user ID format')) {
      return 'Invalid user ID format';
    } else if (message.includes('Server error')) {
      return 'Server error - please try again later';
    } else if (message.includes('Failed to fetch') || message.includes('NetworkError')) {
      return 'Network error - please check your connection';
    }

    return message;
  };

  if (isLoading || isRefetching) {
    return (
      <div className="space-y-6">
        {/* Breadcrumb skeleton */}
        <div className="flex items-center gap-2 text-sm">
          <div className="h-4 w-12 bg-muted animate-pulse rounded" />
          <span>/</span>
          <div className="h-4 w-12 bg-muted animate-pulse rounded" />
          <span>/</span>
          <div className="h-4 w-20 bg-muted animate-pulse rounded" />
        </div>

        {/* Header skeleton */}
        <div className="space-y-4">
          <div className="h-8 w-48 bg-muted animate-pulse rounded" />
          <div className="h-4 w-96 bg-muted animate-pulse rounded" />
        </div>

        {/* Loading indicator */}
        <div className="flex items-center justify-center min-h-[400px]">
          <div className="text-center space-y-4">
            <Loader2 className="h-8 w-8 animate-spin mx-auto" />
            <p className="text-muted-foreground">
              {isRefetching ? 'Refreshing user data...' : 'Loading user details...'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (error || !data) {
    const errorMessage = getErrorMessage(error);
    const isNetworkError = errorMessage.includes('Network error') || errorMessage.includes('Server error');
    const isNotFound = errorMessage.includes('not found');
    const isAccessDenied = errorMessage.includes('permission');

    return (
      <div className="space-y-6">
        {/* Breadcrumb */}
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Link to="/admin" className="hover:text-foreground">
            Admin
          </Link>
          <span>/</span>
          <Link to="/admin/customers/users" className="hover:text-foreground">
            Users
          </Link>
          <span>/</span>
          <span className="text-foreground">Error</span>
        </div>

        <div className="flex flex-col items-center justify-center min-h-[400px] space-y-6">
          {isNetworkError ? (
            <WifiOff className="h-12 w-12 text-muted-foreground" />
          ) : (
            <AlertTriangle className="h-12 w-12 text-muted-foreground" />
          )}

          <div className="text-center space-y-2">
            <h3 className="text-lg font-semibold">
              {isNotFound ? 'User Not Found' :
                isAccessDenied ? 'Access Denied' :
                  isNetworkError ? 'Connection Error' : 'Error Loading User'}
            </h3>
            <p className="text-muted-foreground max-w-md">
              {errorMessage}
            </p>
          </div>

          {/* Error-specific alerts */}
          {isNetworkError && (
            <Alert className="max-w-md">
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>
                Please check your internet connection and try again.
              </AlertDescription>
            </Alert>
          )}

          <div className="flex gap-2">
            <Button asChild variant="outline">
              <Link to="/admin/customers/users">
                <ArrowLeft className="mr-2 h-4 w-4" />
                Back to Users
              </Link>
            </Button>

            {isNetworkError && (
              <Button onClick={handleRetry} variant="default">
                <RefreshCw className="mr-2 h-4 w-4" />
                Try Again
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const { user, vpsInstances, hostingSubscriptions, platformServers, billing, activity, supportTickets, statistics } = data;
  const vpsList = vpsInstances ?? EMPTY_VPS;
  const hostingList = hostingSubscriptions ?? EMPTY_HOSTING;
  const platformList = platformServers ?? EMPTY_PLATFORM;
  const ticketList = supportTickets ?? EMPTY_TICKETS;
  const activityList = activity ?? EMPTY_ACTIVITY;

  return (
    <div className="space-y-6">
      {/* Breadcrumb and Header */}
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Link to="/admin" className="hover:text-foreground">
          Admin
        </Link>
        <span>/</span>
        <Link to="/admin/customers/users" className="hover:text-foreground">
          Users
        </Link>
        <span>/</span>
        <span className="text-foreground">{user?.name || 'Unknown User'}</span>
      </div>

      <PageHeader
        title={user?.name || 'Unknown User'}
        description={`User account details and management for ${user?.email || 'unknown email'}`}
        badge={{
          text: user?.role === 'admin' ? 'Administrator' : 'User',
          variant: user?.role === 'admin' ? 'default' : 'secondary',
        }}
        actions={
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => setShowAdjustBalanceModal(true)}
            >
              <DollarSign className="mr-2 h-4 w-4" />
              Adjust Balance
            </Button>
            <Button
              variant="outline"
              onClick={() => setShowEditModal(true)}
            >
              <Edit className="mr-2 h-4 w-4" />
              Edit
            </Button>
            <Button
              variant="outline"
              onClick={handleImpersonate}
            >
              <UserCheck className="mr-2 h-4 w-4" />
              Impersonate
            </Button>
            <Button
              variant="destructive"
              onClick={() => setShowDeleteDialog(true)}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Delete
            </Button>
          </div>
        }
      />

      {/* User Profile Card */}
      <UserProfileCard user={user || {
        id: '',
        email: 'Unknown',
        name: 'Unknown User',
        role: 'user',
        created_at: '',
        updated_at: ''
      }} />

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList variant="raised" size="comfortable" className={fullWidthTabsListClass(6)}>
          <TabsTrigger value="overview">
            <LayoutDashboard className="mr-1.5 size-4" />
            Overview
          </TabsTrigger>
          <TabsTrigger value="vps">
            <Server className="mr-1.5 size-4" />
            VPS ({vpsList.length})
          </TabsTrigger>
          <TabsTrigger value="hosting">
            <Globe className="mr-1.5 size-4" />
            Hosting ({hostingList.length})
          </TabsTrigger>
          <TabsTrigger value="platform">
            <Box className="mr-1.5 size-4" />
            App Platform ({platformList.length})
          </TabsTrigger>
          <TabsTrigger value="billing">
            <CreditCard className="mr-1.5 size-4" />
            Billing
          </TabsTrigger>
          <TabsTrigger value="sessions">
            <ShieldCheck className="mr-1.5 size-4" />
            Sessions
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-6">
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {/* VPS Stats */}
            <div className="border bg-card p-6">
              <h3 className="font-semibold mb-2">VPS Instances</h3>
              <p className="text-3xl font-bold">{statistics?.totalVPS || vpsList.length}</p>
              <p className="text-sm text-muted-foreground">
                {statistics?.activeVPS || vpsList.filter(v => v.status === 'running').length} running
              </p>
            </div>

            {/* Hosting Stats */}
            <div className="border bg-card p-6">
              <h3 className="font-semibold mb-2">Hosting Subscriptions</h3>
              <p className="text-3xl font-bold">{statistics?.totalHosting || hostingList.length}</p>
              <p className="text-sm text-muted-foreground">
                {statistics?.activeHosting || hostingList.filter(h => h.status === 'active').length} active
              </p>
            </div>

            {/* App Platform Stats */}
            <div className="border bg-card p-6">
              <h3 className="font-semibold mb-2">App Platform</h3>
              <p className="text-3xl font-bold">{statistics?.totalPlatform || platformList.length}</p>
              <p className="text-sm text-muted-foreground">
                {statistics?.activePlatform ?? platformList.filter(s => s.status !== 'destroyed').length} live
              </p>
            </div>

            {/* Wallet Balance */}
            <div className="border bg-card p-6">
              <h3 className="font-semibold mb-2">Wallet Balance</h3>
              <p className="text-3xl font-bold">
                ${(billing?.wallet_balance || 0).toFixed(6)}
              </p>
              <p className="text-sm text-muted-foreground">
                ${(billing?.monthly_spend || 0).toFixed(6)} this month
              </p>
            </div>

            {/* Support Tickets */}
            <div className="border bg-card p-6">
              <h3 className="font-semibold mb-2">Support Tickets</h3>
              <p className="text-3xl font-bold">
                {statistics?.totalSupportTickets || ticketList.length}
              </p>
              <p className="text-sm text-muted-foreground">
                {statistics?.openSupportTickets || ticketList.filter(t => t.status === 'open').length} open
              </p>
            </div>
          </div>

          <UserTrustScore
            data={trustScore}
            isLoading={trustScoreLoading}
            error={trustScoreError}
          />

          {/* User Information */}
          <div className="rounded-lg border border-l-2 border-l-primary/40 bg-card p-6">
            <h3 className="font-semibold mb-4">User Information</h3>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="md:col-span-2">
                <Label className="text-sm font-medium text-muted-foreground">User ID (UUID)</Label>
                <div className="flex items-center gap-2 mt-1">
                  <p className="text-sm font-mono bg-muted px-2 py-1 rounded">{user?.id || 'Not provided'}</p>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2"
                    onClick={() => {
                      navigator.clipboard.writeText(user?.id || '');
                      toast.short('UUID copied to clipboard');
                    }}
                  >
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                    </svg>
                  </Button>
                </div>
              </div>
              <div>
                <Label className="text-sm font-medium text-muted-foreground">Email</Label>
                <p className="text-sm">{user?.email || 'Not provided'}</p>
              </div>
              <div>
                <Label className="text-sm font-medium text-muted-foreground">Name</Label>
                <p className="text-sm">{user?.name || 'Not provided'}</p>
              </div>
              <div>
                <Label className="text-sm font-medium text-muted-foreground">Role</Label>
                <div className="mt-1">
                  <Badge variant={user?.role === 'admin' ? 'default' : 'secondary'}>
                    {user?.role === 'admin' ? 'Administrator' : 'User'}
                  </Badge>
                </div>
              </div>
              <div>
                <Label className="text-sm font-medium text-muted-foreground">Phone</Label>
                <p className="text-sm">{user?.phone || 'Not provided'}</p>
              </div>
              <div>
                <Label className="text-sm font-medium text-muted-foreground">Timezone</Label>
                <p className="text-sm">{user?.timezone ? getTimezoneLabel(user.timezone) : 'Not set'}</p>
              </div>
              <div>
                <Label className="text-sm font-medium text-muted-foreground">Member Since</Label>
                <p className="text-sm">
                  {user?.created_at ? new Date(user.created_at).toLocaleDateString() : 'Unknown'}
                </p>
              </div>
              <div>
                <Label className="text-sm font-medium text-muted-foreground">Signup IP</Label>
                <p className="text-sm font-mono">{user?.signup_ip || 'Not recorded'}</p>
              </div>
            </div>
          </div>

          {/* Recent Activity */}
          {activityList.length > 0 ? (
            <div className="rounded-lg border border-l-2 border-l-primary/40 bg-card p-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-semibold">Recent Activity</h3>
                <Button
                  variant="ghost"
                  size="sm"
                  className="gap-1 text-xs"
                  onClick={() => navigate(`/admin?section=activity-log&userId=${id}`)}
                >
                  View full activity
                </Button>
              </div>
              <div className="space-y-3">
                {activityList.slice(0, 5).map((item, index) => (
                  <div key={item.id || index} className="flex justify-between items-start">
                    <div className="flex-1">
                      <p className="text-sm font-medium">{item.message || 'No message'}</p>
                      <p className="text-xs text-muted-foreground">
                        {item.created_at ? new Date(item.created_at).toLocaleString() : 'Unknown time'}
                      </p>
                    </div>
                    <Badge variant="outline" className="text-xs ml-2">
                      {item.event_type || 'unknown'}
                    </Badge>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-l-2 border-l-primary/40 bg-card p-6">
              <h3 className="font-semibold mb-4">Recent Activity</h3>
              <p className="text-sm text-muted-foreground">No recent activity found.</p>
            </div>
          )}

          {/* Support Tickets */}
          {ticketList.length > 0 && (
            <div className="rounded-lg border border-l-2 border-l-primary/40 bg-card p-6">
              <h3 className="font-semibold mb-4">Recent Support Tickets</h3>
              <div className="space-y-3">
                {ticketList.slice(0, 5).map((ticket, index) => (
                  <div key={ticket.id || index} className="flex justify-between items-start">
                    <div className="flex-1">
                      <p className="text-sm font-medium">{ticket.subject || 'No subject'}</p>
                      <p className="text-xs text-muted-foreground">
                        {ticket.created_at ? new Date(ticket.created_at).toLocaleDateString() : 'Unknown date'}
                      </p>
                    </div>
                    <div className="flex gap-2 ml-2">
                      <Badge
                        variant={ticket.status === 'open' ? 'destructive' :
                          ticket.status === 'resolved' ? 'default' : 'secondary'}
                        className="text-xs"
                      >
                        {ticket.status || 'unknown'}
                      </Badge>
                      {ticket.priority && (
                        <Badge variant="outline" className="text-xs">
                          {ticket.priority}
                        </Badge>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="vps">
          <UserVPSList vpsInstances={vpsList} />
        </TabsContent>

        <TabsContent value="hosting">
          <UserHostingSubscriptions hostingSubscriptions={hostingList} />
        </TabsContent>

        <TabsContent value="platform">
          <UserPlatformServices platformServers={platformList} />
        </TabsContent>

        <TabsContent value="billing">
          <UserBillingInfo 
            userId={user.id}
            billing={billing || {
              wallet_balance: 0,
              monthly_spend: 0,
              total_spend: 0,
              total_payments: 0,
              last_payment_date: null,
              last_payment_amount: null,
              payment_history: []
            }} 
          />
        </TabsContent>

        <TabsContent value="sessions" className="space-y-6">
          <UserSessionsTab userId={id} />
          <UserIpHistory userId={id} />
        </TabsContent>
      </Tabs>

      {/* User Edit Modal */}
      <UserEditModal
        user={user}
        isOpen={showEditModal}
        onClose={() => setShowEditModal(false)}
        onSuccess={handleEditSuccess}
      />

      {/* Impersonation step-up authentication dialog */}
      <Dialog
        open={showImpersonationDialog}
        onOpenChange={(open) => {
          if (!open && !impersonationSubmitting && !isStarting) {
            resetImpersonationDialog();
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Confirm Impersonation</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-2">
                <p>
                  You are about to impersonate <strong>{impersonationTarget?.name}</strong>.
                  Re-enter your password to continue.
                </p>
                <div className="rounded-lg bg-muted p-3 space-y-1 text-foreground">
                  <p className="text-sm font-medium">Target User</p>
                  <p className="text-sm">Name: {impersonationTarget?.name}</p>
                  <p className="text-sm">Email: {impersonationTarget?.email}</p>
                  <p className="text-sm">Role: {impersonationTarget?.role}</p>
                </div>
                <p className="text-sm text-muted-foreground">
                  This action is logged for security audit. You will have full access to their account.
                </p>
              </div>
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="user-detail-impersonate-password">Your password</Label>
              <Input
                id="user-detail-impersonate-password"
                type="password"
                autoComplete="current-password"
                value={impersonationPassword}
                onChange={(e) => setImpersonationPassword(e.target.value)}
                placeholder="Enter your password"
                disabled={impersonationSubmitting || isStarting}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleConfirmImpersonation();
                  }
                }}
              />
            </div>
            {currentAdmin?.twoFactorEnabled !== false && (
              <div className="space-y-2">
                <Label htmlFor="user-detail-impersonate-totp">Authenticator or backup code</Label>
                <Input
                  id="user-detail-impersonate-totp"
                  type="text"
                  autoComplete="one-time-code"
                  value={impersonationTotpCode}
                  onChange={(e) => setImpersonationTotpCode(e.target.value)}
                  placeholder="6-digit or xxxx-xxxx"
                  disabled={impersonationSubmitting || isStarting}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleConfirmImpersonation();
                    }
                  }}
                />
                <p className="text-xs text-muted-foreground">
                  {adminHas2FA
                    ? 'Required because two-factor authentication is enabled on your account. Use your authenticator app or an unused backup code.'
                    : 'Required if 2FA is enabled on your account.'}
                </p>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={resetImpersonationDialog}
              disabled={impersonationSubmitting || isStarting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void handleConfirmImpersonation()}
              disabled={impersonationSubmitting || isStarting}
              className="bg-amber-600 text-white hover:bg-amber-700"
            >
              {impersonationSubmitting || isStarting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Starting…
                </>
              ) : (
                'Start Impersonation'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Delete User Account</DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-4">
                <p>
                  This will permanently delete <strong>{user?.name || 'this user'}</strong> and all associated data.
                </p>

                <div className="rounded-lg bg-destructive/10 border border-destructive/20 p-4 space-y-3">
                  <h4 className="font-semibold text-destructive">Resources to be deleted:</h4>
                  <div className="grid grid-cols-2 gap-4 text-sm">
                    <div>
                      <p className="font-medium">VPS Instances</p>
                      <p className="text-muted-foreground">{vpsList.length} instances</p>
                      {vpsList.length > 0 && (
                        <p className="text-xs text-destructive">
                          {vpsList.filter(v => v.status === 'running').length} currently running
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="font-medium">Hosting Subscriptions</p>
                      <p className="text-muted-foreground">{hostingList.length} subscriptions</p>
                      {hostingList.filter(h => h.status === 'active').length > 0 && (
                        <p className="text-xs text-destructive">
                          {hostingList.filter(h => h.status === 'active').length} active
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="font-medium">App Platform</p>
                      <p className="text-muted-foreground">{platformList.length} servers</p>
                      {platformList.filter(s => s.status !== 'destroyed').length > 0 && (
                        <p className="text-xs text-destructive">
                          {platformList.filter(s => s.status !== 'destroyed').length} live
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="font-medium">Wallet Balance</p>
                      <p className="text-muted-foreground">${(billing?.wallet_balance || 0).toFixed(6)}</p>
                      {billing && billing.wallet_balance > 0 && (
                        <p className="text-xs text-destructive">Funds will be lost</p>
                      )}
                    </div>
                    <div>
                      <p className="font-medium">Support Tickets</p>
                      <p className="text-muted-foreground">{ticketList.length} tickets</p>
                      {ticketList.filter(t => t.status === 'open').length > 0 && (
                        <p className="text-xs text-destructive">
                          {ticketList.filter(t => t.status === 'open').length} open tickets
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {user?.role === 'admin' && (
                  <Alert variant="destructive">
                    <AlertTriangle className="h-4 w-4" />
                    <AlertDescription>
                      <strong>Warning:</strong> This user is an administrator. Deleting this account will remove their admin privileges and access to the admin panel.
                    </AlertDescription>
                  </Alert>
                )}

                {vpsList.filter(v => v.status === 'running').length > 0 && (
                  <Alert variant="destructive">
                    <AlertTriangle className="h-4 w-4" />
                    <AlertDescription>
                      <strong>Warning:</strong> This user has {vpsList.filter(v => v.status === 'running').length} running VPS instance(s) that will be permanently destroyed.
                    </AlertDescription>
                  </Alert>
                )}

                <p className="font-semibold text-destructive">
                  This action cannot be undone. All data will be permanently lost.
                </p>
              </div>
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="confirm-email" className="text-sm font-medium">
                To confirm deletion, type the user's email address:
              </Label>
              <p className="text-sm font-mono bg-muted px-2 py-1 rounded">
                {user?.email || 'user email'}
              </p>
              <Input
                id="confirm-email"
                value={deleteConfirmEmail}
                onChange={(e) => setDeleteConfirmEmail(e.target.value)}
                placeholder="Type the email address above"
                className="font-mono"
                disabled={isDeleting || deleteUserMutation.isPending}
              />
            </div>

            {deleteConfirmEmail && deleteConfirmEmail !== (user?.email || '') && (
              <p className="text-sm text-destructive">
                Email address does not match. Please type the exact email address.
              </p>
            )}
          </div>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowDeleteDialog(false)}
              disabled={isDeleting || deleteUserMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleDeleteUser}
              disabled={deleteConfirmEmail !== (user?.email || '') || isDeleting || deleteUserMutation.isPending}
            >
              {isDeleting || deleteUserMutation.isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Deleting User...
                </>
              ) : (
                'Delete User Permanently'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Adjust Balance Modal */}
      <Dialog open={showAdjustBalanceModal} onOpenChange={setShowAdjustBalanceModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Adjust Balance</DialogTitle>
            <DialogDescription>
              Manually add or remove funds for {user?.name}.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="type" className="text-right">
                Type
              </Label>
              <Select value={adjustType} onValueChange={(v: 'credit' | 'debit') => setAdjustType(v)}>
                <SelectTrigger className="col-span-3">
                  <SelectValue placeholder="Select type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="credit">Credit (Add Funds)</SelectItem>
                  <SelectItem value="debit">Debit (Remove Funds)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="amount" className="text-right">
                Amount
              </Label>
              <Input
                id="amount"
                type="number"
                step="0.01"
                value={adjustAmount}
                onChange={(e) => setAdjustAmount(e.target.value)}
                className="col-span-3"
                placeholder="0.00"
              />
            </div>
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="reason" className="text-right">
                Reason
              </Label>
              <Input
                id="reason"
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                className="col-span-3"
                placeholder="Reason for adjustment"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAdjustBalanceModal(false)}>Cancel</Button>
            <Button onClick={handleAdjustBalance} disabled={adjustSubmitting}>
              {adjustSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirm Adjustment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminUserDetail;

// ── User Sessions Tab ────────────────────────────────────────────────────

interface UserSession {
  id: string;
  browser: string;
  os: string;
  ipAddress: string;
  userAgent: string;
  lastActiveAt: string;
  createdAt: string;
}

function UserSessionsTab({ userId }: { userId: string }) {
  const [sessions, setSessions] = useState<UserSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const fetchSessions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.get<{ sessions: UserSession[] }>(`/admin/sessions/${userId}`);
      setSessions(res.sessions || []);
    } catch {
      // non-critical
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    fetchSessions();
  }, [fetchSessions]);

  const handleRevoke = async (sessionId: string) => {
    setRevokingId(sessionId);
    try {
      await apiClient.delete(`/admin/sessions/${userId}/${sessionId}`);
      toast.short('Session revoked');
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    } catch {
      toast.error('Failed to revoke session');
    } finally {
      setRevokingId(null);
    }
  };

  const handleRevokeAll = async () => {
    if (!sessions.length) return;
    if (!window.confirm(`Revoke all ${sessions.length} session(s) for this user?`)) return;
    setRevokingId('__all__');
    try {
      await apiClient.delete(`/admin/sessions/${userId}`);
      toast.short('All sessions revoked');
      setSessions([]);
    } catch {
      toast.error('Failed to revoke all sessions');
    } finally {
      setRevokingId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (sessions.length === 0) {
    return (
      <div className="rounded-lg border border-l-2 border-l-primary/40 bg-card p-6">
        <p className="text-sm text-muted-foreground">No active sessions found.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button
          type="button"
          variant="destructive"
          size="sm"
          onClick={() => void handleRevokeAll()}
          disabled={revokingId === '__all__'}
        >
          {revokingId === '__all__' ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : null}
          Revoke all sessions
        </Button>
      </div>
      {sessions.map((session) => (
        <div
          key={session.id}
          className="flex items-center justify-between rounded-lg border border-border bg-card p-4"
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium">
                {session.browser || 'Unknown browser'}
              </span>
              {session.os && (
                <Badge variant="outline" className="text-xs">
                  {session.os}
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {session.ipAddress || 'Unknown IP'} · Last active{' '}
              {session.lastActiveAt
                ? new Date(session.lastActiveAt).toLocaleString()
                : 'unknown'}
            </p>
            <p className="text-xs text-muted-foreground">
              Created {session.createdAt ? new Date(session.createdAt).toLocaleString() : 'unknown'}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="gap-2 text-destructive hover:text-destructive"
            onClick={() => handleRevoke(session.id)}
            disabled={revokingId === session.id}
          >
            {revokingId === session.id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <WifiOff className="h-3.5 w-3.5" />
            Revoke
          </Button>
        </div>
      ))}
    </div>
  );
}

// ── IP History (user_ip_events ledger) ──────────────────────────────────

interface IpLedgerEvent {
  id: string;
  eventType: string;
  ipAddress: string | null;
  browser: string | null;
  os: string | null;
  source: string;
  createdAt: string;
}

const IP_LEDGER_EVENT_LABELS: Record<string, string> = {
  register: 'Register',
  verify_email: 'Verify Email',
  login: 'Login',
  payment: 'Payment',
  session: 'Session',
};

function UserIpHistory({ userId }: { userId: string }) {
  const [events, setEvents] = useState<IpLedgerEvent[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await apiClient.get<{ events: IpLedgerEvent[] }>(
          `/admin/security/ip-ledger?userId=${userId}`,
        );
        if (!cancelled) setEvents(res.events || []);
      } catch {
        // non-critical
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  return (
    <div className="rounded-lg border border-l-2 border-l-primary/40 bg-card p-6">
      <h3 className="font-semibold mb-4">IP History</h3>
      {loading ? (
        <div className="flex items-center justify-center py-8">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : events.length === 0 ? (
        <p className="text-sm text-muted-foreground">No IP events recorded for this user.</p>
      ) : (
        <div className="space-y-2">
          {events.map((event) => (
            <div
              key={event.id}
              className="flex flex-wrap items-center justify-between gap-2 border bg-muted/20 p-3"
            >
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="text-[11px]">
                  {IP_LEDGER_EVENT_LABELS[event.eventType] ?? event.eventType}
                </Badge>
                <span className="font-mono text-xs">{event.ipAddress || '—'}</span>
                {(event.browser || event.os) && (
                  <span className="text-xs text-muted-foreground">
                    {[event.browser, event.os].filter(Boolean).join(' / ')}
                  </span>
                )}
              </div>
              <span className="text-xs text-muted-foreground">
                {event.createdAt ? new Date(event.createdAt).toLocaleString() : 'unknown'}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
