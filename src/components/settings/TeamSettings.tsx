import { useEffect, useMemo, useState } from "react";
import {
  type ColumnDef,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { useAuth } from "@/contexts/AuthContext";
import { apiClient } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  selectItems,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/reui/badge";
import { Label } from "@/components/ui/label";
import { toast } from "@/lib/toast";
import {
  MoreHorizontal,
  Plus,
  Trash2,
  Shield,
  UserPlus,
  X,
  Edit3,
  Clock,
  AlertCircle,
  Users,
  Mail,
  Building2,
  MailPlus,
  KeyRound,
} from "lucide-react";
import CreateRoleWizard from "./CreateRoleWizard";
import {
  Frame,
  FrameDescription,
  FrameHeader,
  FramePanel,
  FrameTitle,
} from "@/components/shared/frame";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { IconStack } from "@/components/shared/icon-stack";
import {
  DataGrid,
  DataGridContainer,
} from "@/components/data-grid/data-grid";
import { DataGridTable } from "@/components/data-grid/data-grid-table";
import { DataGridScrollArea } from "@/components/data-grid/data-grid-scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useHostingStatus, useVpsProductStatus } from "@/hooks/useHosting";

const denseTableLayout = {
  dense: true,
  rowBorder: true,
  headerBackground: true,
  width: "auto" as const,
} as const;

const denseTableClassNames = {
  header: "text-muted-foreground font-mono text-xs uppercase tracking-wide",
  body: "text-sm",
} as const;

interface OrganizationMember {
  id: string;
  email: string;
  name: string;
  role: string;
  role_id: string | null;
  role_name: string | null;
  joined_at: string;
}

interface PendingInvitation {
  id: string;
  organization_id: string;
  invited_email: string;
  role_id: string;
  role_name: string;
  created_at: string;
  expires_at: string;
}

interface OrganizationRole {
  id: string;
  name: string;
  permissions: string[];
  is_custom: boolean;
  created_at: string;
  updated_at: string;
}

interface TeamSettingsProps {
  organizationId?: string;
  organizationName?: string;
  onOrganizationUpdated?: (organization: { id: string; name: string }) => void | Promise<void>;
}

export default function TeamSettings({
  organizationId: propOrganizationId,
  organizationName: propOrganizationName,
  onOrganizationUpdated,
}: TeamSettingsProps = {}) {
  const { user } = useAuth();
  const { data: hostingStatus } = useHostingStatus();
  const { data: vpsProductStatus } = useVpsProductStatus();
  const hostingEnabled = hostingStatus?.enabled === true;
  const vpsEnabled = vpsProductStatus?.enabled === true;
  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [invitations, setInvitations] = useState<PendingInvitation[]>([]);
  const [roles, setRoles] = useState<OrganizationRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("members");
  const [organizationName, setOrganizationName] = useState(propOrganizationName ?? "");
  const [organizationSaving, setOrganizationSaving] = useState(false);

  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRoleId, setInviteRoleId] = useState("");
  const [inviteLoading, setInviteLoading] = useState(false);

  const [isRoleWizardOpen, setIsRoleWizardOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<OrganizationRole | null>(null);
  const [roleLoading, setRoleLoading] = useState(false);

  const [cancelModal, setCancelModal] = useState<{
    isOpen: boolean;
    invitationId: string;
    email: string;
  }>({
    isOpen: false,
    invitationId: "",
    email: "",
  });

  const [deleteRoleModal, setDeleteRoleModal] = useState<{
    isOpen: boolean;
    roleId: string;
    roleName: string;
  }>({
    isOpen: false,
    roleId: "",
    roleName: "",
  });

  const [updateRoleModal, setUpdateRoleModal] = useState<{
    isOpen: boolean;
    memberId: string;
    memberName: string;
    currentRoleId: string;
  }>({
    isOpen: false,
    memberId: "",
    memberName: "",
    currentRoleId: "",
  });

  const [newMemberRoleId, setNewMemberRoleId] = useState("");

  const orgId = propOrganizationId || user?.organizationId || "default-org-id";

  const fetchMembers = async () => {
    if (!orgId || orgId === "default-org-id") {
      setLoading(false);
      return;
    }

    try {
      const data = await apiClient.get<OrganizationMember[]>(`/api/organizations/${orgId}/members`);
      setMembers(data);
    } catch (error) {
      console.error("Error fetching members:", error);
      toast.error("Failed to load team members");
    } finally {
      setLoading(false);
    }
  };

  const fetchInvitations = async () => {
    if (!orgId || orgId === "default-org-id") return;

    try {
      const data = await apiClient.get<PendingInvitation[]>(`/api/organizations/${orgId}/invitations`);
      setInvitations(data);
    } catch (error) {
      console.error("Error fetching invitations:", error);
    }
  };

  const fetchRoles = async () => {
    if (!orgId || orgId === "default-org-id") return;

    try {
      const data = await apiClient.get<OrganizationRole[]>(`/api/organizations/${orgId}/roles`);
      setRoles(data);
    } catch (error) {
      console.error("Error fetching roles:", error);
    }
  };

  useEffect(() => {
    if (orgId) {
      fetchMembers();
      fetchInvitations();
      fetchRoles();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId]);

  useEffect(() => {
    setOrganizationName(propOrganizationName ?? "");
  }, [propOrganizationName]);

  const handleInviteMember = async () => {
    if (orgId === "default-org-id") {
      toast.error("Cannot invite members: No organization found");
      return;
    }

    if (!inviteEmail) {
      toast.error("Please enter an email address");
      return;
    }

    if (!inviteRoleId) {
      toast.error("Please select a role");
      return;
    }

    setInviteLoading(true);
    try {
      const work = apiClient.post<{ emailSent?: boolean; emailError?: string }>(
        `/api/organizations/${orgId}/members/invite`,
        { email: inviteEmail, roleId: inviteRoleId }
      );
      toast.promise(work, {
        loading: "Sending invitation…",
        success: (data) =>
          data.emailSent === false
            ? `Invitation created but email failed: ${data.emailError || "Unknown error"}`
            : "Invitation sent",
        error: (e: any) => e?.message || "Failed to send invitation",
      });
      await work;

      setIsInviteOpen(false);
      setInviteEmail("");
      setInviteRoleId("");
      fetchInvitations();
    } catch (error: any) {
      console.error("Error inviting member:", error);
      // toast.promise already surfaced
    } finally {
      setInviteLoading(false);
    }
  };

  const handleCancelInvitation = async () => {
    if (orgId === "default-org-id") return;

    try {
      const work = apiClient.delete(
        `/api/organizations/invitations/${cancelModal.invitationId}`,
      );
      toast.promise(work, {
        loading: "Cancelling invitation…",
        success: "Invitation cancelled",
        error: (e: any) => e?.message || "Failed to cancel invitation",
      });
      await work;
      setCancelModal({ isOpen: false, invitationId: "", email: "" });
      fetchInvitations();
    } catch (error: any) {
      console.error("Error cancelling invitation:", error);
      // toast.promise already surfaced
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    if (orgId === "default-org-id") return;
    if (!confirm("Are you sure you want to remove this member?")) return;

    try {
      const work = apiClient.delete(`/api/organizations/${orgId}/members/${memberId}`);
      toast.promise(work, {
        loading: "Removing member…",
        success: "Member removed",
        error: (e: any) => e?.message || "Failed to remove member",
      });
      await work;
      setMembers(members.filter((m) => m.id !== memberId));
    } catch (error: any) {
      console.error("Error removing member:", error);
      // toast.promise already surfaced
    }
  };

  const handleUpdateMemberRole = async () => {
    if (orgId === "default-org-id") return;

    if (!newMemberRoleId) {
      toast.error("Please select a role");
      return;
    }

    try {
      const work = apiClient.put(
        `/api/organizations/${orgId}/members/${updateRoleModal.memberId}`,
        { roleId: newMemberRoleId },
      );
      toast.promise(work, {
        loading: "Updating role…",
        success: "Role updated",
        error: (e: any) => e?.message || "Failed to update role",
      });
      await work;
      setUpdateRoleModal({ isOpen: false, memberId: "", memberName: "", currentRoleId: "" });
      setNewMemberRoleId("");
      fetchMembers();
    } catch (error: any) {
      console.error("Error updating role:", error);
      // toast.promise already surfaced
    }
  };

  const handleRoleSave = async (roleData: { name: string; permissions: string[] }) => {
    setRoleLoading(true);
    const isEdit = Boolean(editingRole);
    try {
      const work = editingRole
        ? apiClient.put(
            `/api/organizations/${orgId}/roles/${editingRole.id}`,
            { name: roleData.name, permissions: roleData.permissions },
          )
        : apiClient.post(`/api/organizations/${orgId}/roles`, {
            name: roleData.name,
            permissions: roleData.permissions,
          });
      toast.promise(work, {
        loading: isEdit ? "Updating role…" : "Creating role…",
        success: isEdit ? "Role updated" : "Role created",
        error: (e: any) => e?.message || "Failed to save role",
      });
      await work;

      setIsRoleWizardOpen(false);
      setEditingRole(null);
      fetchRoles();
    } catch (error: any) {
      console.error("Error saving role:", error);
      // toast.promise already surfaced
    } finally {
      setRoleLoading(false);
    }
  };

  const handleDeleteRole = async () => {
    if (orgId === "default-org-id") return;

    try {
      const work = apiClient.delete(
        `/api/organizations/${orgId}/roles/${deleteRoleModal.roleId}`,
      );
      toast.promise(work, {
        loading: "Deleting role…",
        success: "Role deleted",
        error: (e: any) => e?.message || "Failed to delete role",
      });
      await work;
      setDeleteRoleModal({ isOpen: false, roleId: "", roleName: "" });
      fetchRoles();
    } catch (error: any) {
      console.error("Error deleting role:", error);
      // toast.promise already surfaced
    }
  };

  const handleOrganizationRename = async () => {
    if (orgId === "default-org-id") {
      toast.error("Cannot rename organization: No organization found");
      return;
    }

    if (!organizationName.trim()) {
      toast.error("Organization name is required");
      return;
    }

    setOrganizationSaving(true);
    try {
      const work = apiClient.put<{ organization?: { id: string; name: string } }>(
        `/api/organizations/${orgId}`,
        { name: organizationName.trim() },
      );
      toast.promise(work, {
        loading: "Renaming organization…",
        success: "Organization renamed",
        error: (e: any) => e?.message || "Failed to update organization",
      });
      const data = await work;

      const org = "organization" in data ? (data as any).organization : data;
      setOrganizationName(org?.name || organizationName.trim());

      if (onOrganizationUpdated && org) {
        await onOrganizationUpdated({
          id: org.id,
          name: org.name,
        });
      }
    } catch (error: any) {
      console.error("Error updating organization:", error);
      // toast.promise already surfaced
    } finally {
      setOrganizationSaving(false);
    }
  };

  const openCreateRoleModal = () => {
    setEditingRole(null);
    setIsRoleWizardOpen(true);
  };

  const openEditRoleModal = (role: OrganizationRole) => {
    setEditingRole(role);
    setIsRoleWizardOpen(true);
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  };

  const getDaysUntilExpiration = (dateString: string) => {
    const now = new Date();
    const expiration = new Date(dateString);
    const diffTime = expiration.getTime() - now.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return diffDays;
  };

  const getPermissionCount = (permissions: string[]) => {
    return permissions.filter((permission) => {
      if (!hostingEnabled && permission.startsWith("hosting_")) return false;
      if (!vpsEnabled && (
        permission.startsWith("vps_") ||
        permission.startsWith("ssh_keys_") ||
        permission.startsWith("egress_")
      )) return false;
      return true;
    }).length;
  };

  const visibleRoles = roles.filter((role) => {
    if (role.is_custom) return true;
    const roleName = role.name.toLowerCase();
    if (!hostingEnabled && roleName.includes("hosting")) return false;
    if (!vpsEnabled && roleName.includes("vps")) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList variant="raised" size="comfortable" className="h-auto w-full flex-wrap justify-start">
          <TabsTrigger value="organization">
            <Building2 className="mr-1.5 size-4" />
            Organization
          </TabsTrigger>
          <TabsTrigger value="members">
            <Users className="mr-1.5 size-4" />
            Members ({members.length})
          </TabsTrigger>
          <TabsTrigger value="invitations">
            <MailPlus className="mr-1.5 size-4" />
            Invitations ({invitations.length})
          </TabsTrigger>
          <TabsTrigger value="roles">
            <KeyRound className="mr-1.5 size-4" />
            Roles ({visibleRoles.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="organization" className="space-y-4">
          <Frame stacked dense className="w-full border-l-2 border-l-primary/40">
            <FrameHeader className="bg-card">
              <p className="mb-1 font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                Identity
              </p>
              <FrameTitle>Organization Settings</FrameTitle>
              <FrameDescription>
                Rename your organization without affecting its UUID-based identity.
                Duplicate names are allowed.
              </FrameDescription>
            </FrameHeader>
            <FramePanel className="space-y-4 shadow-none">
              <div className="grid gap-2">
                <Label htmlFor="organization-id">Organization ID</Label>
                <Input
                  id="organization-id"
                  value={orgId}
                  disabled
                  className="font-mono text-xs"
                />
              </div>

              <div className="grid gap-2">
                <Label htmlFor="organization-name">Organization Name</Label>
                <Input
                  id="organization-name"
                  value={organizationName}
                  onChange={(e) => setOrganizationName(e.target.value)}
                  placeholder="Enter organization name"
                />
              </div>

              <div className="flex items-start gap-2 rounded-lg border border-dashed border-border/70 p-3 text-sm text-muted-foreground">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <p>
                  Organization names do not need to be unique. Your organization
                  is identified by its UUID.
                </p>
              </div>

              <div className="flex justify-end">
                <Button
                  size="sm"
                  onClick={handleOrganizationRename}
                  disabled={organizationSaving}
                >
                  {organizationSaving ? "Saving..." : "Save Organization Name"}
                </Button>
              </div>
            </FramePanel>
          </Frame>
        </TabsContent>

        <TabsContent value="members" className="space-y-4">
          <Frame stacked dense className="w-full border-l-2 border-l-primary/40">
            <FrameHeader className="bg-card">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <p className="mb-1 font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                    Roster
                  </p>
                  <FrameTitle>Team Members</FrameTitle>
                  <FrameDescription>
                    Manage your team members and their roles.
                  </FrameDescription>
                </div>
                <Dialog open={isInviteOpen} onOpenChange={setIsInviteOpen}>
                  <DialogTrigger asChild>
                    <Button size="sm">
                      <UserPlus className="mr-2 h-4 w-4" />
                      Add Member
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Invite Team Member</DialogTitle>
                      <DialogDescription>
                        Send an invitation to join your organization.
                      </DialogDescription>
                    </DialogHeader>
                    <div className="grid gap-4 py-4">
                      <div className="grid gap-2">
                        <Label htmlFor="email">Email Address</Label>
                        <Input
                          id="email"
                          placeholder="colleague@example.com"
                          value={inviteEmail}
                          onChange={(e) => setInviteEmail(e.target.value)}
                        />
                      </div>
                      <div className="grid gap-2">
                        <Label htmlFor="role">Role</Label>
                        <Select
                          items={selectItems(
                            visibleRoles,
                            (role) => role.id,
                            (role) => role.name,
                          )}
                          value={inviteRoleId}
                          onValueChange={setInviteRoleId}
                        >
                          <SelectTrigger>
                            <SelectValue placeholder="Select a role" />
                          </SelectTrigger>
                          <SelectContent>
                            {visibleRoles.map((role) => (
                              <SelectItem key={role.id} value={role.id}>
                                {role.name}
                                {role.is_custom && (
                                  <Badge
                                    variant="outline"
                                    className="ml-2 text-xs"
                                  >
                                    Custom
                                  </Badge>
                                )}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {inviteRoleId && (
                          <p className="text-xs text-muted-foreground">
                            {getPermissionCount(
                              roles.find((r) => r.id === inviteRoleId)
                                ?.permissions || [],
                            )}{" "}
                            permissions
                          </p>
                        )}
                      </div>
                    </div>
                    <DialogFooter>
                      <Button
                        variant="outline"
                        onClick={() => setIsInviteOpen(false)}
                      >
                        Cancel
                      </Button>
                      <Button
                        onClick={handleInviteMember}
                        disabled={inviteLoading}
                      >
                        {inviteLoading ? "Sending..." : "Send Invitation"}
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
              </div>
            </FrameHeader>
            <FramePanel className="p-0 shadow-none">
              {loading ? (
                <div className="p-6 text-center text-sm text-muted-foreground">
                  Loading members...
                </div>
              ) : members.length === 0 ? (
                <div className="p-4">
                  <Empty className="border-0 border-solid border-l-2 border-l-primary/40 bg-card py-12 ring-1 ring-foreground/10">
                    <EmptyHeader>
                      <EmptyMedia>
                        <IconStack
                          aria-hidden
                          className="h-20 w-18 text-primary"
                        >
                          <Users className="size-5 text-primary" />
                        </IconStack>
                      </EmptyMedia>
                      <EmptyTitle>No members found</EmptyTitle>
                      <EmptyDescription>
                        Invite someone to get started.
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                </div>
              ) : (
                <MembersDataGrid
                  members={members}
                  roles={roles}
                  formatDate={formatDate}
                  getPermissionCount={getPermissionCount}
                  onUpdateRole={(member) =>
                    setUpdateRoleModal({
                      isOpen: true,
                      memberId: member.id,
                      memberName: member.name || member.email,
                      currentRoleId: member.role_id || "",
                    })
                  }
                  onRemove={handleRemoveMember}
                />
              )}
            </FramePanel>
          </Frame>
        </TabsContent>

        <TabsContent value="invitations" className="space-y-4">
          <Frame stacked dense className="w-full border-l-2 border-l-primary/40">
            <FrameHeader className="bg-card">
              <p className="mb-1 font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                Pending
              </p>
              <FrameTitle>Pending Invitations</FrameTitle>
              <FrameDescription>
                Manage invitations sent to join your organization.
              </FrameDescription>
            </FrameHeader>
            <FramePanel className="p-0 shadow-none">
              {invitations.length === 0 ? (
                <div className="p-4">
                  <Empty className="border-0 border-solid border-l-2 border-l-primary/40 bg-card py-12 ring-1 ring-foreground/10">
                    <EmptyHeader>
                      <EmptyMedia>
                        <IconStack
                          aria-hidden
                          className="h-20 w-18 text-primary"
                        >
                          <Mail className="size-5 text-primary" />
                        </IconStack>
                      </EmptyMedia>
                      <EmptyTitle>No pending invitations</EmptyTitle>
                      <EmptyDescription>
                        Invited teammates will appear here until they accept.
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                </div>
              ) : (
                <InvitationsDataGrid
                  invitations={invitations}
                  formatDate={formatDate}
                  getDaysUntilExpiration={getDaysUntilExpiration}
                  onCancel={(invitation) =>
                    setCancelModal({
                      isOpen: true,
                      invitationId: invitation.id,
                      email: invitation.invited_email,
                    })
                  }
                />
              )}
            </FramePanel>
          </Frame>
        </TabsContent>

        <TabsContent value="roles" className="space-y-4">
          <Frame stacked dense className="w-full border-l-2 border-l-primary/40">
            <FrameHeader className="bg-card">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <p className="mb-1 font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                    Access
                  </p>
                  <FrameTitle>Roles & Permissions</FrameTitle>
                  <FrameDescription>
                    Define roles with specific permissions for your team.
                  </FrameDescription>
                </div>
                <Button size="sm" onClick={openCreateRoleModal}>
                  <Plus className="mr-2 h-4 w-4" />
                  Create Role
                </Button>
              </div>
            </FrameHeader>
            <FramePanel className="p-0 shadow-none">
              {visibleRoles.length === 0 ? (
                <div className="p-4">
                  <Empty className="border-0 border-solid border-l-2 border-l-primary/40 bg-card py-12 ring-1 ring-foreground/10">
                    <EmptyHeader>
                      <EmptyMedia>
                        <IconStack
                          aria-hidden
                          className="h-20 w-18 text-primary"
                        >
                          <Shield className="size-5 text-primary" />
                        </IconStack>
                      </EmptyMedia>
                      <EmptyTitle>No roles found</EmptyTitle>
                      <EmptyDescription>
                        Create a role to get started.
                      </EmptyDescription>
                    </EmptyHeader>
                  </Empty>
                </div>
              ) : (
                <RolesDataGrid
                  roles={visibleRoles}
                  getPermissionCount={getPermissionCount}
                  onEdit={openEditRoleModal}
                  onDelete={(role) =>
                    setDeleteRoleModal({
                      isOpen: true,
                      roleId: role.id,
                      roleName: role.name,
                    })
                  }
                />
              )}
            </FramePanel>
          </Frame>
        </TabsContent>
      </Tabs>

      <CreateRoleWizard
        isOpen={isRoleWizardOpen}
        onClose={() => setIsRoleWizardOpen(false)}
        onSave={handleRoleSave}
        editingRole={editingRole || undefined}
        loading={roleLoading}
      />

      <Dialog
        open={cancelModal.isOpen}
        onOpenChange={(open) =>
          !open && setCancelModal({ ...cancelModal, isOpen: false })
        }
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-destructive flex items-center gap-2">
              <AlertCircle className="h-5 w-5" />
              Cancel Invitation
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to cancel the invitation for{" "}
              <strong>{cancelModal.email}</strong>? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() =>
                setCancelModal({ ...cancelModal, isOpen: false })
              }
            >
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleCancelInvitation}>
              Cancel Invitation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteRoleModal.isOpen}
        onOpenChange={(open) =>
          !open && setDeleteRoleModal({ ...deleteRoleModal, isOpen: false })
        }
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-destructive flex items-center gap-2">
              <AlertCircle className="h-5 w-5" />
              Delete Role
            </DialogTitle>
            <DialogDescription>
              Are you sure you want to delete the role{" "}
              <strong>{deleteRoleModal.roleName}</strong>? This action cannot be
              undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() =>
                setDeleteRoleModal({ ...deleteRoleModal, isOpen: false })
              }
            >
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleDeleteRole}>
              Delete Role
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={updateRoleModal.isOpen}
        onOpenChange={(open) =>
          !open && setUpdateRoleModal({ ...updateRoleModal, isOpen: false })
        }
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Update Member Role</DialogTitle>
            <DialogDescription>
              Update the role for {updateRoleModal.memberName}.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="newRole">New Role</Label>
              <Select
                items={selectItems(
                  visibleRoles,
                  (role) => role.id,
                  (role) => role.name,
                )}
                value={newMemberRoleId}
                onValueChange={setNewMemberRoleId}
              >
                <SelectTrigger id="newRole">
                  <SelectValue placeholder="Select a role" />
                </SelectTrigger>
                <SelectContent>
                  {visibleRoles
                    .filter((role) => {
                      const currentUserMember = members.find(
                        (m) => m.email === user?.email,
                      );
                      const currentUserRole =
                        currentUserMember?.role_name ||
                        currentUserMember?.role;

                      if (
                        role.name === "owner" &&
                        currentUserRole !== "owner"
                      ) {
                        return false;
                      }
                      return true;
                    })
                    .map((role) => (
                      <SelectItem key={role.id} value={role.id}>
                        {role.name}
                        {role.is_custom && (
                          <Badge variant="outline" className="ml-2 text-xs">
                            Custom
                          </Badge>
                        )}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
              {newMemberRoleId && (
                <p className="text-xs text-muted-foreground">
                  {getPermissionCount(
                    roles.find((r) => r.id === newMemberRoleId)?.permissions ||
                      [],
                  )}{" "}
                  permissions
                </p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() =>
                setUpdateRoleModal({ ...updateRoleModal, isOpen: false })
              }
            >
              Cancel
            </Button>
            <Button onClick={handleUpdateMemberRole}>Update Role</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function MembersDataGrid({
  members,
  roles,
  formatDate,
  getPermissionCount,
  onUpdateRole,
  onRemove,
}: {
  members: OrganizationMember[];
  roles: OrganizationRole[];
  formatDate: (date: string) => string;
  getPermissionCount: (permissions: string[]) => number;
  onUpdateRole: (member: OrganizationMember) => void;
  onRemove: (memberId: string) => void;
}) {
  const columns = useMemo<ColumnDef<OrganizationMember>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Name",
        cell: ({ row }) => (
          <span className="font-medium">{row.original.name || "N/A"}</span>
        ),
      },
      {
        accessorKey: "email",
        header: "Email",
      },
      {
        id: "role",
        header: "Role",
        cell: ({ row }) => {
          const member = row.original;
          return (
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge
                variant={
                  member.role === "owner"
                    ? "default"
                    : member.role === "admin"
                      ? "secondary"
                      : "outline"
                }
              >
                {member.role_name || member.role}
              </Badge>
              {member.role_name && member.role_name !== member.role && (
                <Badge variant="outline" className="text-xs">
                  {getPermissionCount(
                    roles.find((r) => r.id === member.role_id)?.permissions ||
                      [],
                  )}{" "}
                  perms
                </Badge>
              )}
            </div>
          );
        },
      },
      {
        id: "joined",
        header: "Joined",
        cell: ({ row }) => formatDate(row.original.joined_at),
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const member = row.original;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="h-8 w-8 p-0">
                  <span className="sr-only">Open menu</span>
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onClick={() => onUpdateRole(member)}
                  disabled={member.role === "owner"}
                >
                  <Shield className="mr-2 h-4 w-4" />
                  Update Role
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="text-destructive focus:text-destructive"
                  onClick={() => onRemove(member.id)}
                  disabled={member.role === "owner"}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Remove Member
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
        meta: { cellClassName: "text-right" },
      },
    ],
    [formatDate, getPermissionCount, onRemove, onUpdateRole, roles],
  );

  const table = useReactTable({
    data: members,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  return (
    <div className="p-3 sm:p-4">
      <DataGrid
        table={table}
        recordCount={members.length}
        tableLayout={denseTableLayout}
        tableClassNames={denseTableClassNames}
      >
        <DataGridContainer border={false}>
          <DataGridScrollArea>
            <DataGridTable />
          </DataGridScrollArea>
        </DataGridContainer>
      </DataGrid>
    </div>
  );
}

function InvitationsDataGrid({
  invitations,
  formatDate,
  getDaysUntilExpiration,
  onCancel,
}: {
  invitations: PendingInvitation[];
  formatDate: (date: string) => string;
  getDaysUntilExpiration: (date: string) => number;
  onCancel: (invitation: PendingInvitation) => void;
}) {
  const columns = useMemo<ColumnDef<PendingInvitation>[]>(
    () => [
      {
        accessorKey: "invited_email",
        header: "Email",
        cell: ({ row }) => (
          <span className="font-medium">{row.original.invited_email}</span>
        ),
      },
      {
        id: "role",
        header: "Role",
        cell: ({ row }) => (
          <Badge variant="outline">{row.original.role_name}</Badge>
        ),
      },
      {
        id: "invited",
        header: "Invited",
        cell: ({ row }) => formatDate(row.original.created_at),
      },
      {
        id: "expires",
        header: "Expires",
        cell: ({ row }) => {
          const days = getDaysUntilExpiration(row.original.expires_at);
          return (
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-muted-foreground" />
              <span
                className={
                  days <= 2
                    ? "font-medium text-orange-600"
                    : "text-muted-foreground"
                }
              >
                {days} days
              </span>
            </div>
          );
        },
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => (
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onCancel(row.original)}
            className="text-destructive hover:bg-destructive/10 hover:text-destructive/90"
          >
            <X className="h-4 w-4" />
          </Button>
        ),
        meta: { cellClassName: "text-right" },
      },
    ],
    [formatDate, getDaysUntilExpiration, onCancel],
  );

  const table = useReactTable({
    data: invitations,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  return (
    <div className="p-3 sm:p-4">
      <DataGrid
        table={table}
        recordCount={invitations.length}
        tableLayout={denseTableLayout}
        tableClassNames={denseTableClassNames}
      >
        <DataGridContainer border={false}>
          <DataGridScrollArea>
            <DataGridTable />
          </DataGridScrollArea>
        </DataGridContainer>
      </DataGrid>
    </div>
  );
}

function RolesDataGrid({
  roles,
  getPermissionCount,
  onEdit,
  onDelete,
}: {
  roles: OrganizationRole[];
  getPermissionCount: (permissions: string[]) => number;
  onEdit: (role: OrganizationRole) => void;
  onDelete: (role: OrganizationRole) => void;
}) {
  const columns = useMemo<ColumnDef<OrganizationRole>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Role Name",
        cell: ({ row }) => (
          <span className="font-medium">{row.original.name}</span>
        ),
      },
      {
        id: "type",
        header: "Type",
        cell: ({ row }) =>
          row.original.is_custom ? (
            <Badge variant="secondary">Custom</Badge>
          ) : (
            <Badge variant="outline">Predefined</Badge>
          ),
      },
      {
        id: "permissions",
        header: "Permissions",
        cell: ({ row }) => (
          <Badge variant="outline">
            {getPermissionCount(row.original.permissions)} permissions
          </Badge>
        ),
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const role = row.original;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  className="h-8 w-8 p-0"
                  disabled={!role.is_custom}
                >
                  <span className="sr-only">Open menu</span>
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => onEdit(role)}>
                  <Edit3 className="mr-2 h-4 w-4" />
                  Edit Role
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="text-destructive focus:text-destructive"
                  onClick={() => onDelete(role)}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Delete Role
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
        meta: { cellClassName: "text-right" },
      },
    ],
    [getPermissionCount, onDelete, onEdit],
  );

  const table = useReactTable({
    data: roles,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  return (
    <div className="p-3 sm:p-4">
      <DataGrid
        table={table}
        recordCount={roles.length}
        tableLayout={denseTableLayout}
        tableClassNames={denseTableClassNames}
      >
        <DataGridContainer border={false}>
          <DataGridScrollArea>
            <DataGridTable />
          </DataGridScrollArea>
        </DataGridContainer>
      </DataGrid>
    </div>
  );
}
