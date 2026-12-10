import React, { useState, useCallback, useEffect, useMemo } from 'react';
import type { ColumnDef, RowSelectionState } from '@tanstack/react-table';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from "@/lib/toast";
import {
    Users,
    RefreshCw,
    Edit,
    Trash2,
    Eye,
    UserCheck,
    Calendar,
    AlertTriangle,
    Shield,
    Mail,
    MoreHorizontal,
    Loader2,
    CheckCircle2,
    Ban,
    KeyRound,
    Download,
    LogOut,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { apiClient, buildApiUrl } from '@/lib/api';
import { useImpersonation } from '@/contexts/ImpersonationContext';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
    DataTable,
    DataTableColumnHeader,
    createSelectColumn,
    BulkActionBar,
    type FilterSidebarValues,
} from '@/components/data-table';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { UserEditModal } from './UserEditModal';
import { ScrollArea } from '@/components/ui/scroll-area';

interface AdminUser {
    id: string;
    email: string;
    name: string;
    role: string;
    phone?: string;
    timezone?: string;
    status?: 'active' | 'inactive' | 'suspended';
    created_at: string;
    updated_at: string;
}

interface BulkDeleteResult {
    deleted: { id: string; name: string; email: string }[];
    skipped: { id: string; name: string; email: string; reason: string }[];
}

interface BulkActionResult {
    updated: { id: string; name: string; email: string }[];
    skipped: { id: string; name: string; email: string; reason: string }[];
}

interface UserListPagination {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
}

interface UserStats {
    total: number;
    admins: number;
    users: number;
}

interface ActiveImpersonationSession {
    activity_id: string;
    admin_id: string;
    target_user_id: string;
    started_at: string;
    admin_name: string | null;
    admin_email: string | null;
    target_name: string | null;
    target_email: string | null;
}

const ITEMS_PER_PAGE_OPTIONS = [10, 25, 50, 100];

const USER_STATUS_FILTERS = [
    {
        id: 'status',
        label: 'Status',
        options: [
            { value: 'active', label: 'Active' },
            { value: 'suspended', label: 'Suspended' },
            { value: 'inactive', label: 'Inactive' },
        ],
    },
];

const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
    });
};

interface UserActionsMenuProps {
    user: AdminUser;
    onView: (user: AdminUser) => void;
    onEdit: (user: AdminUser) => void;
    onImpersonate: (user: AdminUser) => void;
    onDelete: (user: AdminUser) => void;
    onSuspend: (user: AdminUser) => void;
    onActivate: (user: AdminUser) => void;
    onUnlock: (user: AdminUser) => void;
    isImpersonating: boolean;
}

const UserActionsMenu: React.FC<UserActionsMenuProps> = ({
    user, onView, onEdit, onImpersonate, onDelete, onSuspend, onActivate, onUnlock, isImpersonating,
}) => (
    <DropdownMenu>
        <DropdownMenuTrigger asChild>
            <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0"
                onClick={(e) => e.stopPropagation()}
            >
                <MoreHorizontal className="h-4 w-4" />
                <span className="sr-only">Open menu</span>
            </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onClick={() => onView(user)}>
                <Eye className="h-4 w-4 mr-2" />
                View Details
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onEdit(user)}>
                <Edit className="h-4 w-4 mr-2" />
                Edit User
            </DropdownMenuItem>
            <DropdownMenuItem
                onClick={() => onImpersonate(user)}
                disabled={isImpersonating}
            >
                <UserCheck className="h-4 w-4 mr-2" />
                Impersonate
            </DropdownMenuItem>
            {user.role !== 'admin' && (
                <>
                    <DropdownMenuSeparator />
                    {user.status === 'suspended' ? (
                        <DropdownMenuItem onClick={(e) => { e.stopPropagation(); onActivate(user); }}>
                            <CheckCircle2 className="h-4 w-4 mr-2" />
                            Reactivate
                        </DropdownMenuItem>
                    ) : (
                        <DropdownMenuItem onClick={(e) => { e.stopPropagation(); onSuspend(user); }}>
                            <Ban className="h-4 w-4 mr-2" />
                            Suspend
                        </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={(e) => { e.stopPropagation(); onUnlock(user); }}>
                        <KeyRound className="h-4 w-4 mr-2" />
                        Unlock Login
                    </DropdownMenuItem>
                </>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem
                onClick={(e) => { e.stopPropagation(); onDelete(user); }}
                className="text-red-600 dark:text-red-400 focus:text-red-600 dark:focus:text-red-400"
            >
                <Trash2 className="h-4 w-4 mr-2" />
                Delete User
            </DropdownMenuItem>
        </DropdownMenuContent>
    </DropdownMenu>
);

export const UserManagement: React.FC = () => {
    const { user: currentUser } = useAuth();
    const { startImpersonation, isStarting } = useImpersonation();
    const adminHas2FA = Boolean(currentUser?.twoFactorEnabled);
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    // Admins: fetched unbounded (server-filtered by role=admin) since the
    // admin count is always small — no pagination needed for that section.
    const [adminUsers, setAdminUsers] = useState<AdminUser[]>([]);
    const [adminsLoading, setAdminsLoading] = useState(false);
    // Regular users: server-paginated/searched/filtered — this is the list
    // that can grow large, so it's the one that needs LIMIT/OFFSET.
    const [regularUsers, setRegularUsers] = useState<AdminUser[]>([]);
    const [loading, setLoading] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [debouncedSearchTerm, setDebouncedSearchTerm] = useState('');
    const [filterValues, setFilterValues] = useState<FilterSidebarValues>({});
    const statusFilter = filterValues.status?.[0] ?? 'all';
    const [error, setError] = useState<string>('');
    const [stats, setStats] = useState<UserStats>({ total: 0, admins: 0, users: 0 });

    const [currentPage, setCurrentPage] = useState(1);
    const [itemsPerPage, setItemsPerPage] = useState(10);
    const [pagination, setPagination] = useState<UserListPagination>({
        page: 1,
        limit: 10,
        total: 0,
        totalPages: 1,
    });

    const [editModalOpen, setEditModalOpen] = useState(false);
    const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
    const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);
    const [deleteConfirmEmail, setDeleteConfirmEmail] = useState('');
    const [isDeleting, setIsDeleting] = useState(false);

    const [selectedAdminIds, setSelectedAdminIds] = useState<Set<string>>(new Set());
    const [selectedRegularUserIds, setSelectedRegularUserIds] = useState<Set<string>>(new Set());

    const [bulkDeleteDialogOpen, setBulkDeleteDialogOpen] = useState(false);
    const [bulkDeleteConfirmText, setBulkDeleteConfirmText] = useState('');
    const [isBulkDeleting, setIsBulkDeleting] = useState(false);
    const [bulkDeleteResults, setBulkDeleteResults] = useState<BulkDeleteResult | null>(null);
    const [bulkDeleteResultsOpen, setBulkDeleteResultsOpen] = useState(false);

    const [suspendDialogOpen, setSuspendDialogOpen] = useState(false);
    const [suspendTargetUser, setSuspendTargetUser] = useState<AdminUser | null>(null);
    const [suspendReason, setSuspendReason] = useState('');
    const [isSuspending, setIsSuspending] = useState(false);

    const [bulkSuspendDialogOpen, setBulkSuspendDialogOpen] = useState(false);
    const [bulkSuspendReason, setBulkSuspendReason] = useState('');
    const [isBulkSuspending, setIsBulkSuspending] = useState(false);

    const [bulkRoleDialogOpen, setBulkRoleDialogOpen] = useState(false);
    const [bulkRoleTarget, setBulkRoleTarget] = useState<'admin' | 'user'>('user');
    const [isBulkRoleChanging, setIsBulkRoleChanging] = useState(false);

    const [bulkActionResults, setBulkActionResults] = useState<BulkActionResult | null>(null);
    const [bulkActionResultsOpen, setBulkActionResultsOpen] = useState(false);

    const [impersonationSessions, setImpersonationSessions] = useState<ActiveImpersonationSession[]>([]);
    const [impersonationSessionsLoading, setImpersonationSessionsLoading] = useState(false);
    const [endingImpersonationKey, setEndingImpersonationKey] = useState<string | null>(null);

    const [impersonationConfirmDialog, setImpersonationConfirmDialog] = useState<{
        isOpen: boolean;
        targetUser: AdminUser | null;
    }>({ isOpen: false, targetUser: null });
    const [impersonationPassword, setImpersonationPassword] = useState('');
    const [impersonationTotpCode, setImpersonationTotpCode] = useState('');
    const [impersonationSubmitting, setImpersonationSubmitting] = useState(false);

    // Debounce the search box before it hits the server, same pattern as
    // AdminActivityLog's user-search debounce.
    useEffect(() => {
        const timer = setTimeout(() => setDebouncedSearchTerm(searchTerm.trim()), 300);
        return () => clearTimeout(timer);
    }, [searchTerm]);

    const fetchAdmins = useCallback(async () => {
        if (!currentUser) return;
        setAdminsLoading(true);
        try {
            const data = await apiClient.get<{ users: AdminUser[]; stats?: UserStats }>(
                '/admin/users?role=admin&limit=100'
            );
            setAdminUsers(data.users || []);
            if (data.stats) setStats(data.stats);
        } catch (error: any) {
            toast.errorDescribed("Failed to load administrators", error.message || "Unknown error");
        } finally {
            setAdminsLoading(false);
        }
    }, [currentUser]);

    const fetchRegularUsers = useCallback(async (page: number = currentPage) => {
        if (!currentUser) return;
        setLoading(true);
        setError('');
        try {
            const params = new URLSearchParams();
            params.set('role', 'user');
            params.set('page', String(page));
            params.set('limit', String(itemsPerPage));
            if (debouncedSearchTerm) params.set('search', debouncedSearchTerm);
            if (statusFilter !== 'all') params.set('status', statusFilter);

            const data = await apiClient.get<{ users: AdminUser[]; pagination?: UserListPagination; stats?: UserStats }>(
                `/admin/users?${params.toString()}`
            );
            setRegularUsers(data.users || []);
            if (data.pagination) {
                setPagination(data.pagination);
                setCurrentPage(data.pagination.page);
            }
            if (data.stats) setStats(data.stats);
        } catch (error: any) {
            const errorMessage = error.message || 'Failed to load users';
            setError(errorMessage);
            toast.errorDescribed("Operation failed", errorMessage || "Unknown error");
        } finally {
            setLoading(false);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentUser, itemsPerPage, debouncedSearchTerm, statusFilter]);

    const fetchImpersonationSessions = useCallback(async () => {
        if (!currentUser) return;
        setImpersonationSessionsLoading(true);
        try {
            const data = await apiClient.get<{ sessions: ActiveImpersonationSession[] }>(
                '/admin/sessions/impersonations/active'
            );
            setImpersonationSessions(data.sessions || []);
        } catch {
            // Non-fatal — this route may not be mounted yet; leave list empty.
            setImpersonationSessions([]);
        } finally {
            setImpersonationSessionsLoading(false);
        }
    }, [currentUser]);

    const fetchUsers = useCallback(async () => {
        await Promise.all([fetchAdmins(), fetchRegularUsers()]);
    }, [fetchAdmins, fetchRegularUsers]);

    useEffect(() => {
        fetchAdmins();
    }, [fetchAdmins]);

    useEffect(() => {
        setCurrentPage(1);
        fetchRegularUsers(1);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [debouncedSearchTerm, statusFilter, itemsPerPage]);

    useEffect(() => {
        fetchImpersonationSessions();
    }, [fetchImpersonationSessions]);

    const visibleAdmins = useMemo(() => {
        const needle = searchTerm.trim().toLowerCase();
        return adminUsers.filter((user) => {
            const status = user.status || 'active';
            if (statusFilter !== 'all' && status !== statusFilter) return false;
            if (!needle) return true;
            return [user.name, user.email, user.id].some((value) =>
                value.toLowerCase().includes(needle),
            );
        });
    }, [adminUsers, searchTerm, statusFilter]);

    const adminRowSelection = useMemo<RowSelectionState>(() => {
        const next: RowSelectionState = {};
        selectedAdminIds.forEach((id) => {
            next[id] = true;
        });
        return next;
    }, [selectedAdminIds]);

    const regularRowSelection = useMemo<RowSelectionState>(() => {
        const next: RowSelectionState = {};
        selectedRegularUserIds.forEach((id) => {
            next[id] = true;
        });
        return next;
    }, [selectedRegularUserIds]);

    const handleAdminRowSelectionChange = useCallback(
        (updater: RowSelectionState | ((prev: RowSelectionState) => RowSelectionState)) => {
            const previous: RowSelectionState = {};
            selectedAdminIds.forEach((id) => {
                previous[id] = true;
            });
            const next = typeof updater === 'function' ? updater(previous) : updater;
            setSelectedAdminIds(new Set(Object.keys(next).filter((id) => next[id])));
        },
        [selectedAdminIds],
    );

    const handleRegularRowSelectionChange = useCallback(
        (updater: RowSelectionState | ((prev: RowSelectionState) => RowSelectionState)) => {
            const previous: RowSelectionState = {};
            selectedRegularUserIds.forEach((id) => {
                previous[id] = true;
            });
            const next = typeof updater === 'function' ? updater(previous) : updater;
            setSelectedRegularUserIds(new Set(Object.keys(next).filter((id) => next[id])));
        },
        [selectedRegularUserIds],
    );

    const handleExportCsv = () => {
        const params = new URLSearchParams();
        if (debouncedSearchTerm) params.set('search', debouncedSearchTerm);
        if (statusFilter !== 'all') params.set('status', statusFilter);

        const url = buildApiUrl(`/api/admin/users/export?${params.toString()}`);
        fetch(url, { credentials: 'include' })
            .then(async (res) => {
                if (!res.ok) {
                    const errorText = await res.text().catch(() => '');
                    throw new Error(errorText || `Export failed with status ${res.status}`);
                }
                const blob = await res.blob();
                const dlUrl = window.URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = dlUrl;
                a.download = 'admin_users_export.csv';
                document.body.appendChild(a);
                a.click();
                a.remove();
                window.URL.revokeObjectURL(dlUrl);
            })
            .catch((err) => toast.errorDescribed('Export failed', err.message || 'Unknown error'));
    };

    const handleClearSelection = useCallback(() => {
        setSelectedAdminIds(new Set());
        setSelectedRegularUserIds(new Set());
    }, []);

    const selectedUserCount = selectedAdminIds.size + selectedRegularUserIds.size;

    const handleViewUser = (user: AdminUser) => {
        navigate(`/admin/customers/users/${user.id}`);
    };

    const handleEditUser = (user: AdminUser) => {
        setSelectedUser(user);
        setEditModalOpen(true);
    };

    const handleDeleteClick = (user: AdminUser) => {
        setSelectedUser(user);
        setDeleteConfirmEmail('');
        setDeleteDialogOpen(true);
    };

    const handleDeleteDialogClose = useCallback((open: boolean) => {
        if (!open) {
            setDeleteDialogOpen(false);
            setSelectedUser(null);
            setDeleteConfirmEmail('');
        }
    }, []);

    const handleDeleteUser = async () => {
        if (!selectedUser || deleteConfirmEmail !== selectedUser.email) {
            toast.error('Please type the user email exactly to confirm deletion');
            return;
        }

        setIsDeleting(true);
        const userName = selectedUser.name;
        const userId = selectedUser.id;
        try {
            const work = (async () => {
                await apiClient.delete(`/admin/users/${userId}`);
                setSelectedAdminIds(prev => {
                    const next = new Set(prev);
                    next.delete(userId);
                    return next;
                });
                setSelectedRegularUserIds(prev => {
                    const next = new Set(prev);
                    next.delete(userId);
                    return next;
                });
                await fetchUsers();
            })();
            toast.promise(work, {
                loading: `Deleting ${userName}…`,
                success: () => {
                    setDeleteDialogOpen(false);
                    setSelectedUser(null);
                    setDeleteConfirmEmail('');
                    return `User "${userName}" has been deleted`;
                },
                error: (e: any) => e?.message || "Failed to delete user",
            });
            await work;
        } catch {
            // toast.promise already surfaced the error
        } finally {
            setIsDeleting(false);
        }
    };

    const handleSuspendClick = (user: AdminUser) => {
        setSuspendTargetUser(user);
        setSuspendReason('');
        setSuspendDialogOpen(true);
    };

    const handleSuspendDialogClose = useCallback((open: boolean) => {
        if (!open) {
            setSuspendDialogOpen(false);
            setSuspendTargetUser(null);
            setSuspendReason('');
        }
    }, []);

    const handleSuspendConfirm = async () => {
        if (!suspendTargetUser) return;
        setIsSuspending(true);
        try {
            const work = apiClient.put(`/admin/users/${suspendTargetUser.id}/status`, {
                status: 'suspended',
                reason: suspendReason || undefined,
            }).then(() => {
                queryClient.invalidateQueries({ queryKey: ['admin', 'user-detail'] });
                return fetchUsers();
            });
            toast.promise(work, {
                loading: `Suspending ${suspendTargetUser.name}…`,
                success: () => {
                    setSuspendDialogOpen(false);
                    setSuspendTargetUser(null);
                    setSuspendReason('');
                    return `${suspendTargetUser.name} has been suspended`;
                },
                error: (e: any) => e?.message || 'Failed to suspend user',
            });
            await work;
        } catch {
            // toast.promise already surfaced the error
        } finally {
            setIsSuspending(false);
        }
    };

    const handleActivate = async (user: AdminUser) => {
        const work = apiClient.put(`/admin/users/${user.id}/status`, { status: 'active' })
            .then(() => {
                queryClient.invalidateQueries({ queryKey: ['admin', 'user-detail'] });
                return fetchUsers();
            });
        toast.promise(work, {
            loading: `Reactivating ${user.name}…`,
            success: `${user.name} has been reactivated`,
            error: (e: any) => e?.message || 'Failed to reactivate user',
        });
        await work.catch(() => {});
    };

    const handleUnlock = async (user: AdminUser) => {
        const work = apiClient.post(`/admin/users/${user.id}/unlock`);
        toast.promise(work, {
            loading: `Clearing lockout for ${user.name}…`,
            success: `Lockout cleared for ${user.name}`,
            error: (e: any) => e?.message || 'Failed to unlock user',
        });
        await work.catch(() => {});
    };

    const handleBulkDeleteClick = () => {
        if (selectedUserCount === 0) return;
        const ids = [...selectedAdminIds, ...selectedRegularUserIds];
        if (ids.includes(currentUser?.id || '') && ids.length === 1) {
            toast.error('You cannot delete your own account');
            return;
        }
        setBulkDeleteConfirmText('');
        setBulkDeleteResults(null);
        setBulkDeleteDialogOpen(true);
    };

    const handleBulkDeleteDialogClose = useCallback((open: boolean) => {
        if (!open) {
            setBulkDeleteDialogOpen(false);
            setBulkDeleteConfirmText('');
        }
    }, []);

    const handleBulkDeleteConfirm = async () => {
        if (bulkDeleteConfirmText !== 'DELETE') {
            toast.error('Please type DELETE to confirm bulk deletion');
            return;
        }

        setIsBulkDeleting(true);
        const userIds = [...selectedAdminIds, ...selectedRegularUserIds].filter(id => id !== currentUser?.id);

        if (userIds.length === 0) {
            toast.error('Cannot delete your own account');
            setIsBulkDeleting(false);
            return;
        }

        try {
            const work = (async () => {
                const result = await apiClient.post<BulkDeleteResult>('/admin/users/bulk-delete', {
                    userIds,
                });
                setSelectedAdminIds(new Set());
                setSelectedRegularUserIds(new Set());
                setBulkDeleteResults(result);
                await fetchUsers();
                return result;
            })();
            toast.promise(work, {
                loading: `Deleting ${userIds.length} user${userIds.length !== 1 ? 's' : ''}…`,
                success: (result) => {
                    setBulkDeleteDialogOpen(false);
                    setBulkDeleteConfirmText('');
                    const { deleted, skipped } = result;
                    if (skipped.length > 0) {
                        setBulkDeleteResultsOpen(true);
                        return `Deleted ${deleted.length}, skipped ${skipped.length}`;
                    }
                    return `Deleted ${deleted.length} user${deleted.length !== 1 ? 's' : ''}`;
                },
                error: (e: any) => e?.message || "Failed to bulk delete users",
            });
            await work;
        } catch {
            // toast.promise already surfaced the error
        } finally {
            setIsBulkDeleting(false);
        }
    };

    const handleBulkSuspendClick = () => {
        if (selectedUserCount === 0) return;
        setBulkSuspendReason('');
        setBulkSuspendDialogOpen(true);
    };

    const handleBulkSuspendDialogClose = useCallback((open: boolean) => {
        if (!open) {
            setBulkSuspendDialogOpen(false);
            setBulkSuspendReason('');
        }
    }, []);

    const handleBulkSuspendConfirm = async () => {
        const userIds = [...selectedAdminIds, ...selectedRegularUserIds];
        if (userIds.length === 0) return;

        setIsBulkSuspending(true);
        try {
            const work = (async () => {
                const result = await apiClient.post<BulkActionResult>('/admin/users/bulk-status', {
                    userIds,
                    status: 'suspended',
                    reason: bulkSuspendReason || undefined,
                });
                setSelectedAdminIds(new Set());
                setSelectedRegularUserIds(new Set());
                setBulkActionResults(result);
                queryClient.invalidateQueries({ queryKey: ['admin', 'user-detail'] });
                await fetchUsers();
                return result;
            })();
            toast.promise(work, {
                loading: `Suspending ${userIds.length} user${userIds.length !== 1 ? 's' : ''}…`,
                success: (result) => {
                    setBulkSuspendDialogOpen(false);
                    setBulkSuspendReason('');
                    if (result.skipped.length > 0) {
                        setBulkActionResultsOpen(true);
                        return `Suspended ${result.updated.length}, skipped ${result.skipped.length}`;
                    }
                    return `Suspended ${result.updated.length} user${result.updated.length !== 1 ? 's' : ''}`;
                },
                error: (e: any) => e?.message || 'Failed to bulk suspend users',
            });
            await work;
        } catch {
            // toast.promise already surfaced the error
        } finally {
            setIsBulkSuspending(false);
        }
    };

    const handleBulkRoleClick = () => {
        if (selectedUserCount === 0) return;
        setBulkRoleTarget('user');
        setBulkRoleDialogOpen(true);
    };

    const handleBulkRoleDialogClose = useCallback((open: boolean) => {
        if (!open) {
            setBulkRoleDialogOpen(false);
        }
    }, []);

    const handleBulkRoleConfirm = async () => {
        const userIds = [...selectedAdminIds, ...selectedRegularUserIds];
        if (userIds.length === 0) return;

        setIsBulkRoleChanging(true);
        try {
            const work = (async () => {
                const result = await apiClient.post<BulkActionResult>('/admin/users/bulk-role', {
                    userIds,
                    role: bulkRoleTarget,
                });
                setSelectedAdminIds(new Set());
                setSelectedRegularUserIds(new Set());
                setBulkActionResults(result);
                await fetchUsers();
                return result;
            })();
            toast.promise(work, {
                loading: `Changing role for ${userIds.length} user${userIds.length !== 1 ? 's' : ''}…`,
                success: (result) => {
                    setBulkRoleDialogOpen(false);
                    if (result.skipped.length > 0) {
                        setBulkActionResultsOpen(true);
                        return `Updated ${result.updated.length}, skipped ${result.skipped.length}`;
                    }
                    return `Updated ${result.updated.length} user${result.updated.length !== 1 ? 's' : ''}`;
                },
                error: (e: any) => e?.message || 'Failed to bulk change role',
            });
            await work;
        } catch {
            // toast.promise already surfaced the error
        } finally {
            setIsBulkRoleChanging(false);
        }
    };

    const handleForceEndImpersonation = async (session: ActiveImpersonationSession) => {
        const key = `${session.admin_id}:${session.target_user_id}`;
        setEndingImpersonationKey(key);
        try {
            const work = apiClient.post(
                `/admin/sessions/impersonations/${session.admin_id}/${session.target_user_id}/end`
            ).then(() => fetchImpersonationSessions());
            toast.promise(work, {
                loading: 'Ending impersonation session…',
                success: 'Impersonation session ended',
                error: (e: any) => e?.message || 'Failed to end impersonation session',
            });
            await work;
        } catch {
            // toast.promise already surfaced the error
        } finally {
            setEndingImpersonationKey(null);
        }
    };

    const resetImpersonationDialog = () => {
        setImpersonationConfirmDialog({ isOpen: false, targetUser: null });
        setImpersonationPassword('');
        setImpersonationTotpCode('');
        setImpersonationSubmitting(false);
    };

    const handleImpersonate = (user: AdminUser) => {
        setImpersonationPassword('');
        setImpersonationTotpCode('');
        setImpersonationConfirmDialog({
            isOpen: true,
            targetUser: user,
        });
    };

    const handleConfirmImpersonation = async () => {
        if (!impersonationConfirmDialog.targetUser) return;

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
            await startImpersonation(impersonationConfirmDialog.targetUser.id, {
                password: impersonationPassword.trim(),
                totpCode: impersonationTotpCode.trim() || undefined,
            });
            resetImpersonationDialog();
        } catch (error: any) {
            toast.errorDescribed('Failed to start impersonation', error.message || "Unknown error");
            setImpersonationSubmitting(false);
        }
    };

    const handleModalSuccess = () => {
        setError('');
        fetchUsers();
        setSelectedUser(null);
    };

    const handleRefresh = async () => {
        setError('');
        await fetchUsers();
    };

    const userColumns = useMemo<ColumnDef<AdminUser>[]>(
        () => [
            createSelectColumn<AdminUser>(),
            {
                accessorKey: 'email',
                header: ({ column }) => <DataTableColumnHeader column={column} title="User" />,
                cell: ({ row }) => {
                    const user = row.original;
                    return (
                        <div className="flex items-center gap-3">
                            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary font-semibold">
                                {user.name.charAt(0).toUpperCase()}
                            </div>
                            <div>
                                <p className="font-medium">{user.name}</p>
                                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                                    <Mail className="h-3 w-3" />
                                    {user.email}
                                </p>
                            </div>
                        </div>
                    );
                },
            },
            {
                accessorKey: 'role',
                header: ({ column }) => <DataTableColumnHeader column={column} title="Role" />,
                cell: ({ row }) => {
                    const user = row.original;
                    return (
                        <div className="flex flex-wrap items-center gap-1">
                            <Badge
                                variant="outline"
                                className={cn(
                                    user.role === 'admin' &&
                                    'border-red-400/30 bg-red-400/10 text-red-600 dark:text-red-400',
                                )}
                            >
                                {user.role === 'admin' && <Shield className="mr-1 h-3 w-3" />}
                                {user.role.charAt(0).toUpperCase() + user.role.slice(1)}
                            </Badge>
                            {user.status === 'suspended' && (
                                <Badge variant="outline" className="border-red-400/30 bg-red-400/10 text-red-600 dark:text-red-400">
                                    <Ban className="mr-1 h-3 w-3" />
                                    Suspended
                                </Badge>
                            )}
                            {user.status === 'inactive' && (
                                <Badge variant="outline" className="text-muted-foreground">
                                    Inactive
                                </Badge>
                            )}
                        </div>
                    );
                },
            },
            {
                accessorKey: 'created_at',
                header: ({ column }) => <DataTableColumnHeader column={column} title="Created" />,
                meta: { className: 'hidden md:table-cell' },
                cell: ({ row }) => (
                    <div className="flex items-center gap-1 text-sm text-muted-foreground">
                        <Calendar className="h-3 w-3" />
                        {formatDate(row.original.created_at)}
                    </div>
                ),
            },
            {
                id: 'actions',
                enableSorting: false,
                header: () => <span className="sr-only">Actions</span>,
                meta: { className: 'w-16 text-right' },
                cell: ({ row }) => (
                    <UserActionsMenu
                        user={row.original}
                        onView={handleViewUser}
                        onEdit={handleEditUser}
                        onImpersonate={handleImpersonate}
                        onDelete={handleDeleteClick}
                        onSuspend={handleSuspendClick}
                        onActivate={handleActivate}
                        onUnlock={handleUnlock}
                        isImpersonating={isStarting}
                    />
                ),
            },
        ],
        [isStarting],
    );

    const totalUsers = stats.total;
    const adminCount = stats.admins;
    const userCount = stats.users;

    return (
        <>
            <div className="mb-4 grid max-w-md grid-cols-3 gap-4">
                <div className="border bg-background/50 p-3 text-center">
                    <p className="text-2xl font-bold">{totalUsers}</p>
                    <p className="text-xs text-muted-foreground">Total Users</p>
                </div>
                <div className="border bg-background/50 p-3 text-center">
                    <p className="text-2xl font-bold text-primary">{adminCount}</p>
                    <p className="text-xs text-muted-foreground">Admins</p>
                </div>
                <div className="border bg-background/50 p-3 text-center">
                    <p className="text-2xl font-bold">{userCount}</p>
                    <p className="text-xs text-muted-foreground">Users</p>
                </div>
            </div>

            <BulkActionBar
                className="mb-4"
                count={selectedUserCount}
                rows={[]}
                onClear={handleClearSelection}
                actions={[
                    { id: 'suspend', label: 'Suspend Selected', onClick: () => handleBulkSuspendClick() },
                    { id: 'role', label: 'Change Role', onClick: () => handleBulkRoleClick() },
                    { id: 'delete', label: 'Delete Selected', variant: 'destructive', onClick: () => handleBulkDeleteClick() },
                ]}
            />

            {(impersonationSessions.length > 0 || impersonationSessionsLoading) && (
                <Card className="border-amber-400/30 bg-amber-400/5">
                    <CardHeader>
                        <CardTitle className="flex items-center gap-2 text-base font-semibold">
                            <UserCheck className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                            Active Impersonation Sessions
                        </CardTitle>
                        <CardDescription>
                            Admins currently viewing the platform as another user. Ending a session here immediately signs the admin back out of the impersonated account.
                        </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-2">
                        {impersonationSessionsLoading ? (
                            <p className="text-sm text-muted-foreground">Checking for active sessions…</p>
                        ) : impersonationSessions.map((session) => {
                            const key = `${session.admin_id}:${session.target_user_id}`;
                            return (
                                <div
                                    key={key}
                                    className="flex flex-col gap-2 rounded-lg border bg-background/60 p-3 sm:flex-row sm:items-center sm:justify-between"
                                >
                                    <div className="text-sm">
                                        <span className="font-medium">{session.admin_name || session.admin_email || session.admin_id}</span>
                                        <span className="text-muted-foreground"> is impersonating </span>
                                        <span className="font-medium">{session.target_name || session.target_email || session.target_user_id}</span>
                                        <p className="text-xs text-muted-foreground">
                                            Started {new Date(session.started_at).toLocaleString()}
                                        </p>
                                    </div>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => handleForceEndImpersonation(session)}
                                        disabled={endingImpersonationKey === key}
                                    >
                                        {endingImpersonationKey === key ? (
                                            <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                                        ) : (
                                            <LogOut className="h-4 w-4 mr-1" />
                                        )}
                                        Force End
                                    </Button>
                                </div>
                            );
                        })}
                    </CardContent>
                </Card>
            )}

            <Card className="border-l-2 border-l-primary/40">
                <CardHeader className="flex flex-col gap-4 border-b border-border pb-4 lg:flex-row lg:items-center lg:justify-between">
                    <div>
                        <CardTitle className="flex items-center gap-2 text-lg font-semibold text-foreground">
                            <Users className="h-5 w-5 text-muted-foreground" />
                            All Users
                        </CardTitle>
                        <CardDescription>
                            View and manage all registered users
                        </CardDescription>
                    </div>
                    <div className="flex gap-2">
                        <Button
                            variant="outline"
                            size="sm"
                            className="gap-2"
                            onClick={handleExportCsv}
                        >
                            <Download className="h-4 w-4" />
                            Export CSV
                        </Button>
                        <Button
                            variant="outline"
                            size="sm"
                            className="gap-2"
                            onClick={handleRefresh}
                            disabled={loading}
                        >
                            <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
                            {loading ? 'Refreshing…' : 'Refresh'}
                        </Button>
                    </div>
                </CardHeader>

                <CardContent className="space-y-6 pt-6">
                    {error && (
                        <div className="rounded-lg border border-red-200 bg-red-50 p-4 dark:border-red-800 dark:bg-red-900/20">
                            <div className="flex items-center gap-2 text-red-800 dark:text-red-200">
                                <AlertTriangle className="h-4 w-4" />
                                <span className="font-medium">Error</span>
                            </div>
                            <p className="mt-1 text-sm text-red-700 dark:text-red-300">{error}</p>
                            <Button
                                variant="outline"
                                size="sm"
                                className="mt-2"
                                onClick={handleRefresh}
                            >
                                Try Again
                            </Button>
                        </div>
                    )}

                    {visibleAdmins.length > 0 || adminsLoading ? (
                        <div className="space-y-3">
                            <div className="flex items-center gap-2">
                                <Shield className="h-4 w-4 text-primary" />
                                <h3 className="text-lg font-semibold">Administrators</h3>
                                <Badge variant="secondary">{visibleAdmins.length}</Badge>
                            </div>
                            <DataTable
                                columns={userColumns}
                                data={visibleAdmins}
                                isLoading={adminsLoading}
                                getRowId={(row) => row.id}
                                rowSelection={adminRowSelection}
                                onRowSelectionChange={handleAdminRowSelectionChange}
                                enableSearch={false}
                                hidePagination={visibleAdmins.length <= 10}
                                emptyState={<span className="text-sm text-muted-foreground">No administrators match the current filters.</span>}
                            />
                        </div>
                    ) : null}

                    <div className="space-y-3">
                        <div className="flex items-center gap-2">
                            <Users className="h-4 w-4 text-muted-foreground" />
                            <h3 className="text-lg font-semibold">Users</h3>
                            <Badge variant="secondary">{pagination.total}</Badge>
                        </div>
                        <DataTable
                            columns={userColumns}
                            data={regularUsers}
                            isLoading={loading}
                            getRowId={(row) => row.id}
                            rowSelection={regularRowSelection}
                            onRowSelectionChange={handleRegularRowSelectionChange}
                            searchPlaceholder="Search by name, email, or UUID…"
                            searchValue={searchTerm}
                            onSearchChange={setSearchTerm}
                            filters={USER_STATUS_FILTERS}
                            filterValues={filterValues}
                            onFilterValuesChange={setFilterValues}
                            manualFiltering
                            manualPagination
                            pageCount={Math.max(1, pagination.totalPages)}
                            pagination={{ pageIndex: Math.max(0, pagination.page - 1), pageSize: itemsPerPage }}
                            onPaginationChange={(updater) => {
                                const current = { pageIndex: Math.max(0, pagination.page - 1), pageSize: itemsPerPage };
                                const next = typeof updater === 'function' ? updater(current) : updater;
                                if (next.pageSize !== itemsPerPage) {
                                    setItemsPerPage(next.pageSize);
                                    setCurrentPage(1);
                                    return;
                                }
                                const page = next.pageIndex + 1;
                                setCurrentPage(page);
                                fetchRegularUsers(page);
                            }}
                            pageSizeOptions={ITEMS_PER_PAGE_OPTIONS}
                            emptyState={
                                <div className="text-sm text-muted-foreground">
                                    No users found
                                    {searchTerm ? <p className="mt-1 text-xs">Try adjusting your search</p> : null}
                                </div>
                            }
                        />
                    </div>
                </CardContent>
            </Card>

            <UserEditModal
                user={selectedUser}
                isOpen={editModalOpen}
                onClose={() => {
                    setEditModalOpen(false);
                    setSelectedUser(null);
                }}
                onSuccess={handleModalSuccess}
            />

            {/* Single Delete Confirmation Dialog */}
            <Dialog open={deleteDialogOpen} onOpenChange={handleDeleteDialogClose}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Delete User Account</DialogTitle>
                        <DialogDescription asChild>
                            <div className="space-y-4">
                                <p>
                                    This will permanently delete <strong>{selectedUser?.name}</strong> and all associated data.
                                </p>

                                <div className="rounded-lg bg-destructive/10 border border-destructive/20 p-4">
                                    <p className="text-sm font-medium text-destructive">
                                        This action cannot be undone. All user data will be permanently lost.
                                    </p>
                                </div>

                                <div className="space-y-2">
                                    <Label htmlFor="confirm-delete-email" className="text-sm font-medium">
                                        To confirm deletion, type the user's email address:
                                    </Label>
                                    <p className="text-sm font-mono bg-muted px-2 py-1 rounded">
                                        {selectedUser?.email}
                                    </p>
                                    <Input
                                        id="confirm-delete-email"
                                        value={deleteConfirmEmail}
                                        onChange={(e) => setDeleteConfirmEmail(e.target.value)}
                                        placeholder="Type the email address above"
                                        className="font-mono"
                                        disabled={isDeleting}
                                    />
                                </div>

                                {deleteConfirmEmail && deleteConfirmEmail !== selectedUser?.email && (
                                    <p className="text-sm text-destructive">
                                        Email address does not match. Please type the exact email address.
                                    </p>
                                )}
                            </div>
                        </DialogDescription>
                    </DialogHeader>

                    <DialogFooter className="gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => handleDeleteDialogClose(false)}
                            disabled={isDeleting}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="button"
                            variant="destructive"
                            onClick={handleDeleteUser}
                            disabled={deleteConfirmEmail !== selectedUser?.email || isDeleting}
                        >
                            {isDeleting ? (
                                <>
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                    Deleting...
                                </>
                            ) : (
                                'Delete User Permanently'
                            )}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Suspend Confirmation Dialog */}
            <Dialog open={suspendDialogOpen} onOpenChange={handleSuspendDialogClose}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Suspend User</DialogTitle>
                        <DialogDescription>
                            <strong>{suspendTargetUser?.name}</strong> will be immediately signed out and unable to log back in until reactivated. This is reversible.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-2">
                        <Label htmlFor="suspend-reason" className="text-sm font-medium">
                            Reason (optional, visible in the activity log)
                        </Label>
                        <Input
                            id="suspend-reason"
                            value={suspendReason}
                            onChange={(e) => setSuspendReason(e.target.value)}
                            placeholder="e.g. Suspicious billing activity under review"
                            disabled={isSuspending}
                        />
                    </div>
                    <DialogFooter className="gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => handleSuspendDialogClose(false)}
                            disabled={isSuspending}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="button"
                            variant="destructive"
                            onClick={handleSuspendConfirm}
                            disabled={isSuspending}
                        >
                            {isSuspending ? (
                                <>
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                    Suspending...
                                </>
                            ) : (
                                'Suspend User'
                            )}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Bulk Delete Confirmation Dialog */}
            <Dialog open={bulkDeleteDialogOpen} onOpenChange={handleBulkDeleteDialogClose}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <AlertTriangle className="h-5 w-5 text-destructive" />
                            Delete {selectedUserCount} User{selectedUserCount !== 1 ? 's' : ''}
                        </DialogTitle>
                        <DialogDescription>
                            This action cannot be undone. The following users will be permanently deleted:
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-4">
                        <ScrollArea className="max-h-40 rounded-md border">
                            <div className="p-3">
                            <ul className="space-y-1">
                                {[...selectedAdminIds, ...selectedRegularUserIds].filter(id => id !== currentUser?.id).map(userId => {
                                    const user = [...adminUsers, ...regularUsers].find(u => u.id === userId);
                                    return (
                                        <li key={userId} className="text-sm flex items-center gap-2">
                                            <CheckCircle2 className="h-3 w-3 text-muted-foreground" />
                                            <span className="font-medium">{user?.name || 'Unknown'}</span>
                                            <span className="text-muted-foreground">{user?.email || userId}</span>
                                        </li>
                                    );
                                })}
                            </ul>
                            </div>
                        </ScrollArea>

                        {(selectedAdminIds.has(currentUser?.id || '') || selectedRegularUserIds.has(currentUser?.id || '')) && (
                            <div className="rounded-lg bg-[var(--warning)]/10 border border-[var(--warning)]/20 p-3">
                                <p className="text-sm font-medium text-[var(--warning)]">
                                    Your own account is selected and will be skipped — you cannot delete yourself.
                                </p>
                            </div>
                        )}

                        <div className="rounded-lg bg-destructive/10 border border-destructive/20 p-4">
                            <p className="text-sm font-medium text-destructive">
                                Users with active VPS instances, negative wallet balances, or open support tickets cannot be deleted and will be skipped.
                            </p>
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="bulk-confirm-delete" className="text-sm font-medium">
                                Type <span className="font-mono font-bold">DELETE</span> to confirm:
                            </Label>
                            <Input
                                id="bulk-confirm-delete"
                                value={bulkDeleteConfirmText}
                                onChange={(e) => setBulkDeleteConfirmText(e.target.value)}
                                placeholder="Type DELETE to confirm"
                                className="font-mono"
                                disabled={isBulkDeleting}
                            />
                        </div>
                    </div>

                    <DialogFooter className="gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => handleBulkDeleteDialogClose(false)}
                            disabled={isBulkDeleting}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="button"
                            variant="destructive"
                            onClick={handleBulkDeleteConfirm}
                            disabled={bulkDeleteConfirmText !== 'DELETE' || isBulkDeleting}
                        >
                            {isBulkDeleting ? (
                                <>
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                    Deleting...
                                </>
                            ) : (
                                `Delete ${selectedUserCount} User${selectedUserCount !== 1 ? 's' : ''}`
                            )}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Bulk Delete Results Dialog */}
            <Dialog open={bulkDeleteResultsOpen} onOpenChange={setBulkDeleteResultsOpen}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Bulk Delete Results</DialogTitle>
                        <DialogDescription>
                            {bulkDeleteResults && bulkDeleteResults.skipped.length > 0
                                ? `${bulkDeleteResults.deleted.length} user(s) deleted, ${bulkDeleteResults.skipped.length} could not be deleted.`
                                : 'All selected users have been deleted successfully.'}
                        </DialogDescription>
                    </DialogHeader>

                    {bulkDeleteResults && (
                        <div className="space-y-4">
                            {bulkDeleteResults.deleted.length > 0 && (
                                <div>
                                    <h4 className="text-sm font-medium text-green-600 dark:text-green-400 mb-2">
                                        Deleted ({bulkDeleteResults.deleted.length})
                                    </h4>
                                    <ScrollArea className="max-h-32 rounded-md border border-green-200 dark:border-green-800">
                                        <div className="p-2">
                                        <ul className="space-y-1">
                                            {bulkDeleteResults.deleted.map((u) => (
                                                <li key={u.id} className="text-sm flex items-center gap-2">
                                                    <CheckCircle2 className="h-3 w-3 text-green-600 dark:text-green-400" />
                                                    <span className="font-medium">{u.name}</span>
                                                    <span className="text-muted-foreground">{u.email}</span>
                                                </li>
                                            ))}
                                        </ul>
                                        </div>
                                    </ScrollArea>
                                </div>
                            )}

                            {bulkDeleteResults.skipped.length > 0 && (
                                <div>
                                    <h4 className="text-sm font-medium text-amber-600 dark:text-amber-400 mb-2">
                                        Skipped ({bulkDeleteResults.skipped.length})
                                    </h4>
                                    <ScrollArea className="max-h-32 rounded-md border border-border">
                                        <div className="p-2">
                                        <ul className="space-y-1">
                                            {bulkDeleteResults.skipped.map((u) => (
                                                <li key={u.id} className="text-sm flex items-start gap-2">
                                                    <AlertTriangle className="h-3 w-3 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                                                    <div>
                                                        <span className="font-medium">{u.name}</span>
                                                        <span className="text-muted-foreground ml-1">{u.email}</span>
                                                        <p className="text-xs text-muted-foreground">{u.reason}</p>
                                                    </div>
                                                </li>
                                            ))}
                                        </ul>
                                        </div>
                                    </ScrollArea>
                                </div>
                            )}
                        </div>
                    )}

                    <DialogFooter>
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => setBulkDeleteResultsOpen(false)}
                        >
                            Close
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Bulk Suspend Dialog */}
            <Dialog open={bulkSuspendDialogOpen} onOpenChange={handleBulkSuspendDialogClose}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Suspend {selectedUserCount} User{selectedUserCount !== 1 ? 's' : ''}</DialogTitle>
                        <DialogDescription>
                            Selected users will be immediately signed out and unable to log back in until reactivated. Admin accounts among the selection are skipped automatically.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-2">
                        <Label htmlFor="bulk-suspend-reason" className="text-sm font-medium">
                            Reason (optional, visible in the activity log)
                        </Label>
                        <Input
                            id="bulk-suspend-reason"
                            value={bulkSuspendReason}
                            onChange={(e) => setBulkSuspendReason(e.target.value)}
                            placeholder="e.g. Suspicious billing activity under review"
                            disabled={isBulkSuspending}
                        />
                    </div>
                    <DialogFooter className="gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => handleBulkSuspendDialogClose(false)}
                            disabled={isBulkSuspending}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="button"
                            variant="destructive"
                            onClick={handleBulkSuspendConfirm}
                            disabled={isBulkSuspending}
                        >
                            {isBulkSuspending ? (
                                <>
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                    Suspending...
                                </>
                            ) : (
                                `Suspend ${selectedUserCount} User${selectedUserCount !== 1 ? 's' : ''}`
                            )}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Bulk Role Change Dialog */}
            <Dialog open={bulkRoleDialogOpen} onOpenChange={handleBulkRoleDialogClose}>
                <DialogContent className="sm:max-w-md">
                    <DialogHeader>
                        <DialogTitle>Change Role for {selectedUserCount} User{selectedUserCount !== 1 ? 's' : ''}</DialogTitle>
                        <DialogDescription>
                            Your own account is skipped automatically if selected.
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-2">
                        <Label htmlFor="bulk-role-target" className="text-sm font-medium">New role</Label>
                        <Select value={bulkRoleTarget} onValueChange={(v) => setBulkRoleTarget(v as 'admin' | 'user')}>
                            <SelectTrigger id="bulk-role-target">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="user">User</SelectItem>
                                <SelectItem value="admin">Admin</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    <DialogFooter className="gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => handleBulkRoleDialogClose(false)}
                            disabled={isBulkRoleChanging}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="button"
                            onClick={handleBulkRoleConfirm}
                            disabled={isBulkRoleChanging}
                        >
                            {isBulkRoleChanging ? (
                                <>
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                    Updating...
                                </>
                            ) : (
                                `Set ${selectedUserCount} User${selectedUserCount !== 1 ? 's' : ''} to ${bulkRoleTarget === 'admin' ? 'Admin' : 'User'}`
                            )}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Bulk Action Results Dialog (shared by bulk-suspend and bulk-role) */}
            <Dialog open={bulkActionResultsOpen} onOpenChange={setBulkActionResultsOpen}>
                <DialogContent className="sm:max-w-lg">
                    <DialogHeader>
                        <DialogTitle>Bulk Action Results</DialogTitle>
                        <DialogDescription>
                            {bulkActionResults && bulkActionResults.skipped.length > 0
                                ? `${bulkActionResults.updated.length} user(s) updated, ${bulkActionResults.skipped.length} skipped.`
                                : 'All selected users were updated successfully.'}
                        </DialogDescription>
                    </DialogHeader>

                    {bulkActionResults && (
                        <div className="space-y-4">
                            {bulkActionResults.updated.length > 0 && (
                                <div>
                                    <h4 className="text-sm font-medium text-green-600 dark:text-green-400 mb-2">
                                        Updated ({bulkActionResults.updated.length})
                                    </h4>
                                    <ScrollArea className="max-h-32 rounded-md border border-green-200 dark:border-green-800">
                                        <div className="p-2">
                                        <ul className="space-y-1">
                                            {bulkActionResults.updated.map((u) => (
                                                <li key={u.id} className="text-sm flex items-center gap-2">
                                                    <CheckCircle2 className="h-3 w-3 text-green-600 dark:text-green-400" />
                                                    <span className="font-medium">{u.name}</span>
                                                    <span className="text-muted-foreground">{u.email}</span>
                                                </li>
                                            ))}
                                        </ul>
                                        </div>
                                    </ScrollArea>
                                </div>
                            )}

                            {bulkActionResults.skipped.length > 0 && (
                                <div>
                                    <h4 className="text-sm font-medium text-amber-600 dark:text-amber-400 mb-2">
                                        Skipped ({bulkActionResults.skipped.length})
                                    </h4>
                                    <ScrollArea className="max-h-32 rounded-md border border-border">
                                        <div className="p-2">
                                        <ul className="space-y-1">
                                            {bulkActionResults.skipped.map((u) => (
                                                <li key={u.id} className="text-sm flex items-start gap-2">
                                                    <AlertTriangle className="h-3 w-3 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                                                    <div>
                                                        <span className="font-medium">{u.name}</span>
                                                        <span className="text-muted-foreground ml-1">{u.email}</span>
                                                        <p className="text-xs text-muted-foreground">{u.reason}</p>
                                                    </div>
                                                </li>
                                            ))}
                                        </ul>
                                        </div>
                                    </ScrollArea>
                                </div>
                            )}
                        </div>
                    )}

                    <DialogFooter>
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => setBulkActionResultsOpen(false)}
                        >
                            Close
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* Impersonation step-up authentication dialog */}
            <Dialog
                open={impersonationConfirmDialog.isOpen}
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
                                    You are about to impersonate{' '}
                                    <strong>{impersonationConfirmDialog.targetUser?.name}</strong>.
                                    Re-enter your password to continue.
                                </p>
                                <div className="rounded-lg bg-muted p-3 space-y-1 text-foreground">
                                    <p className="text-sm font-medium">Target User</p>
                                    <p className="text-sm">Name: {impersonationConfirmDialog.targetUser?.name}</p>
                                    <p className="text-sm">Email: {impersonationConfirmDialog.targetUser?.email}</p>
                                    <p className="text-sm">Role: {impersonationConfirmDialog.targetUser?.role}</p>
                                </div>
                                <p className="text-sm text-muted-foreground">
                                    This action is logged for security audit. You will have full access to their account.
                                </p>
                            </div>
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="impersonate-password">Your password</Label>
                            <Input
                                id="impersonate-password"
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
                        {currentUser?.twoFactorEnabled !== false && (
                            <div className="space-y-2">
                                <Label htmlFor="impersonate-totp">Authenticator or backup code</Label>
                                <Input
                                    id="impersonate-totp"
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
        </>
    );
};