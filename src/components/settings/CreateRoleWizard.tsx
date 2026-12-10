import { useState, useEffect, useRef } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/reui/badge";
import {
  Shield,
  XCircle,
  Server,
  FileText,
  Key,
  Ticket,
  CreditCard,
  Users,
  Settings,
  Loader2,
  Check,
  Globe,
  Container,
  Wifi,
} from "lucide-react";
import { useHostingStatus, useVpsProductStatus } from "@/hooks/useHosting";
import { usePlatformStatus } from "@/hooks/usePlatform";

interface OrganizationRole {
  id: string;
  name: string;
  permissions: string[];
  is_custom: boolean;
  created_at: string;
  updated_at: string;
}

interface Permission {
  id: string;
  label: string;
  description: string;
  category: string;
}

interface CreateRoleWizardProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (roleData: { name: string; permissions: string[] }) => void;
  editingRole?: OrganizationRole;
  loading?: boolean;
}

const PERMISSION_CATEGORIES = [
  { id: "vps", name: "VPS Management", icon: Server },
  { id: "ssh", name: "SSH Keys", icon: Key },
  { id: "support", name: "Support Tickets", icon: Ticket },
  { id: "billing", name: "Billing & Payments", icon: CreditCard },
  { id: "notes", name: "Notes", icon: FileText },
  { id: "members", name: "Team Management", icon: Users },
  { id: "settings", name: "Settings", icon: Settings },
  { id: "hosting", name: "Web Hosting", icon: Globe },
  { id: "platform", name: "App Platform", icon: Container },
  { id: "egress", name: "Egress", icon: Wifi },
];

const PERMISSIONS: Permission[] = [
  { id: "vps_view", label: "View Instances", description: "View all VPS instances", category: "vps" },
  { id: "vps_create", label: "Create Instances", description: "Provision new VPS instances", category: "vps" },
  { id: "vps_delete", label: "Delete Instances", description: "Remove VPS instances", category: "vps" },
  { id: "vps_manage", label: "Manage Instances", description: "Start, stop, restart, and configure", category: "vps" },
  { id: "notes_view", label: "View Notes", description: "Read organization notes", category: "notes" },
  { id: "notes_manage", label: "Manage Notes", description: "Create, edit, and delete organization notes", category: "notes" },
  { id: "ssh_keys_view", label: "View Keys", description: "View organization SSH keys", category: "ssh" },
  { id: "ssh_keys_manage", label: "Manage Keys", description: "Create and delete SSH keys", category: "ssh" },
  { id: "tickets_view", label: "View Tickets", description: "View support tickets", category: "support" },
  { id: "tickets_create", label: "Create Tickets", description: "Submit new support tickets", category: "support" },
  { id: "tickets_manage", label: "Manage Tickets", description: "Update and resolve tickets", category: "support" },
  { id: "billing_view", label: "View Billing", description: "View invoices and billing info", category: "billing" },
  { id: "billing_manage", label: "Manage Billing", description: "Manage payment methods", category: "billing" },
  { id: "members_manage", label: "Manage Members", description: "Add, remove, and manage team members", category: "members" },
  { id: "settings_manage", label: "Manage Settings", description: "Configure organization settings", category: "settings" },
  { id: "hosting_view", label: "View Hosting", description: "View hosting subscriptions and details", category: "hosting" },
  { id: "hosting_manage", label: "Manage Hosting", description: "Purchase, cancel, and manage hosting subscriptions", category: "hosting" },
  { id: "platform_view", label: "View App Platform", description: "View App Platform servers, apps, and deployments", category: "platform" },
  { id: "platform_manage", label: "Manage App Platform", description: "Purchase, cancel, and manage App Platform servers and deploys", category: "platform" },
  { id: "egress_view", label: "View Egress", description: "View egress credit balance and usage", category: "egress" },
  { id: "egress_manage", label: "Manage Egress", description: "Purchase and manage egress credits", category: "egress" },
];

export default function CreateRoleWizard({ isOpen, onClose, onSave, editingRole, loading }: CreateRoleWizardProps) {
  const { data: hostingStatus } = useHostingStatus();
  const hostingEnabled = hostingStatus?.enabled === true;
  const { data: vpsProductStatus } = useVpsProductStatus();
  const vpsEnabled = vpsProductStatus?.enabled === true;
  const { data: platformStatus } = usePlatformStatus();
  const platformEnabled = platformStatus?.enabled === true;

  const VPS_CATEGORIES = new Set(["vps", "ssh", "egress"]);

  const visibleCategories = PERMISSION_CATEGORIES.filter((cat) => {
    if (!hostingEnabled && cat.id === "hosting") return false;
    if (!platformEnabled && cat.id === "platform") return false;
    if (!vpsEnabled && VPS_CATEGORIES.has(cat.id)) return false;
    return true;
  });

  const visiblePermissions = PERMISSIONS.filter((perm) => {
    if (!hostingEnabled && perm.category === "hosting") return false;
    if (!platformEnabled && perm.category === "platform") return false;
    if (!vpsEnabled && VPS_CATEGORIES.has(perm.category)) return false;
    return true;
  });

  const [roleName, setRoleName] = useState("");
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const roleNameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingRole) {
      setRoleName(editingRole.name);
      setSelectedPermissions(Array.isArray(editingRole.permissions) ? editingRole.permissions : []);
    }
  }, [editingRole]);

  useEffect(() => {
    if (!isOpen) {
      setRoleName("");
      setSelectedPermissions([]);
      setErrors({});
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        roleNameInputRef.current?.focus();
      }, 150);
    }
  }, [isOpen]);

  const validate = (): boolean => {
    const newErrors: Record<string, string> = {};
    if (!roleName.trim()) {
      newErrors.name = "Role name is required";
    } else if (roleName.trim().length < 3) {
      newErrors.name = "Must be at least 3 characters";
    } else if (roleName.trim().length > 50) {
      newErrors.name = "Must be under 50 characters";
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = () => {
    if (validate()) {
      onSave({
        name: roleName.trim(),
        permissions: selectedPermissions,
      });
    }
  };

  const togglePermission = (permissionId: string) => {
    setSelectedPermissions((prev) =>
      prev.includes(permissionId)
        ? prev.filter((p) => p !== permissionId)
        : [...prev, permissionId]
    );
  };

  const toggleCategory = (categoryId: string) => {
    const categoryPerms = PERMISSIONS.filter((p) => p.category === categoryId);
    const categoryPermIds = categoryPerms.map((p) => p.id);
    const allSelected = categoryPermIds.every((id) => selectedPermissions.includes(id));

    if (allSelected) {
      setSelectedPermissions((prev) => prev.filter((id) => !categoryPermIds.includes(id)));
    } else {
      setSelectedPermissions((prev) => [
        ...prev,
        ...categoryPermIds.filter((id) => !prev.includes(id)),
      ]);
    }
  };

  const getCategorySelectedCount = (categoryId: string) => {
    const categoryPerms = PERMISSIONS.filter((p) => p.category === categoryId);
    return categoryPerms.filter((p) => selectedPermissions.includes(p.id)).length;
  };

  const isEditing = !!editingRole;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="flex max-h-[85vh] min-h-0 w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        {/* Header */}
        <DialogHeader className="shrink-0 px-6 pt-6 pb-4 border-b border-border/50">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex items-center justify-center w-10 h-10 rounded-md bg-primary/10 border border-primary/20">
                <Shield className="h-5 w-5 text-primary" />
              </div>
              <div>
                <DialogTitle className="text-lg">
                  {isEditing ? "Edit Role" : "Create Role"}
                </DialogTitle>
                <p className="text-sm text-muted-foreground mt-0.5">
                  {isEditing
                    ? "Update role name and permissions"
                    : "Define a custom role for your team"}
                </p>
              </div>
            </div>
            {selectedPermissions.length > 0 && (
              <Badge
                variant="secondary"
                className="tabular-nums text-xs h-6 gap-1"
              >
                <Check className="h-3 w-3" />
                {selectedPermissions.length} / {visiblePermissions.length}
              </Badge>
            )}
          </div>
        </DialogHeader>

        {/* Scrollable Content */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-4">
          <div className="space-y-4">
          {/* Role Name */}
          <div className="space-y-2">
            <Label htmlFor="createRoleName" className="text-sm font-medium">
              Role Name
            </Label>
            <Input
              ref={roleNameInputRef}
              id="createRoleName"
              placeholder="e.g., Billing Manager, Support Agent"
              value={roleName}
              onChange={(e) => {
                setRoleName(e.target.value);
                if (errors.name) setErrors({});
              }}
              className={errors.name ? "border-destructive focus-visible:ring-destructive/30" : ""}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
            />
            {errors.name && (
              <p className="text-xs text-destructive flex items-center gap-1">
                <XCircle className="h-3 w-3 flex-shrink-0" />
                {errors.name}
              </p>
            )}
          </div>

          {/* Permissions */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label className="text-sm font-medium">Permissions</Label>
              <button
                type="button"
                onClick={() => {
                  const visibleSelected = selectedPermissions.filter((id) =>
                    visiblePermissions.some((p) => p.id === id)
                  );
                  if (visibleSelected.length === visiblePermissions.length) {
                    setSelectedPermissions((prev) =>
                      prev.filter((id) => !visiblePermissions.some((p) => p.id === id))
                    );
                  } else {
                    setSelectedPermissions((prev) => [
                      ...prev,
                      ...visiblePermissions
                        .map((p) => p.id)
                        .filter((id) => !prev.includes(id)),
                    ]);
                  }
                }}
                className="text-xs text-muted-foreground hover:text-foreground transition-colors"
              >
                {selectedPermissions.filter((id) =>
                  visiblePermissions.some((p) => p.id === id)
                ).length === visiblePermissions.length
                  ? "Deselect all"
                  : "Select all"}
              </button>
            </div>

            <div className="space-y-2">
              {visibleCategories.map((category) => {
                const Icon = category.icon;
                const categoryPerms = visiblePermissions.filter(
                  (p) => p.category === category.id
                );
                const selectedCount = getCategorySelectedCount(category.id);
                const allSelected = selectedCount === categoryPerms.length;

                return (
                  <div
                    key={category.id}
                    className={`rounded-lg border overflow-hidden transition-colors ${
                      selectedCount > 0 ? "border-primary/30 bg-primary/5" : "border-border"
                    }`}
                  >
                    {/* Category Header */}
                    <button
                      type="button"
                      onClick={() => toggleCategory(category.id)}
                      className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-foreground/5 transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <Icon
                          className={`h-4 w-4 ${
                            selectedCount > 0 ? "text-primary" : "text-muted-foreground"
                          }`}
                        />
                        <span className="text-sm font-medium">{category.name}</span>
                        {selectedCount > 0 && (
                          <Badge
                            variant="outline"
                            className="text-[10px] h-5 px-1.5 tabular-nums border-border/50"
                          >
                            {selectedCount}/{categoryPerms.length}
                          </Badge>
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {allSelected ? "Deselect all" : "Select all"}
                      </span>
                    </button>

                    {/* Permission Items */}
                    <div className="border-t border-border/30">
                      {categoryPerms.map((permission, idx) => {
                        const isActive = selectedPermissions.includes(permission.id);
                        return (
                          <div
                            key={permission.id}
                            className={`flex items-center justify-between px-4 py-2 ${
                              idx < categoryPerms.length - 1 ? "border-b border-border/20" : ""
                            } hover:bg-foreground/5 transition-colors`}
                          >
                            <div className="flex-1 min-w-0 pr-3">
                              <label
                                htmlFor={`perm-${permission.id}`}
                                className="text-sm cursor-pointer block"
                              >
                                {permission.label}
                              </label>
                              <p className="text-xs text-muted-foreground truncate">
                                {permission.description}
                              </p>
                            </div>
                            <Switch
                              id={`perm-${permission.id}`}
                              checked={isActive}
                              onCheckedChange={() => togglePermission(permission.id)}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          </div>
        </div>

        {/* Footer */}
        <DialogFooter className="shrink-0 px-6 py-4 border-t border-border/50 bg-muted/30">
          <div className="flex items-center justify-between w-full gap-3">
            <p className="text-xs text-muted-foreground hidden sm:block">
              {selectedPermissions.length === 0
                ? "No permissions selected"
                : `${selectedPermissions.length} permission${selectedPermissions.length !== 1 ? "s" : ""} selected`}
            </p>
            <div className="flex items-center gap-2 ml-auto">
              <Button variant="ghost" onClick={onClose} disabled={loading}>
                Cancel
              </Button>
              <Button onClick={handleSubmit} disabled={loading}>
                {loading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    {isEditing ? "Updating..." : "Creating..."}
                  </>
                ) : isEditing ? (
                  "Update Role"
                ) : (
                  "Create Role"
                )}
              </Button>
            </div>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
