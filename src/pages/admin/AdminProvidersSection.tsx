import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  CheckCircle,
  Clock,
  Edit,
  GripVertical,
  HelpCircle,
  KeyRound,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { AdminPage } from "@/components/admin/AdminPage";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { apiClient } from "@/lib/api";
import { toast } from "@/lib/toast";

type ProviderValidationStatus = "valid" | "invalid" | "pending" | "unknown";

interface AdminProvider {
  id: string;
  name: string;
  type: "linode";
  active: boolean;
  configuration: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
  validation_status?: ProviderValidationStatus;
  validation_message?: string | null;
  last_api_call?: string | null;
}

interface ProviderFormState {
  name: string;
  type: string;
  apiKey: string;
  active: boolean;
}

const EMPTY_PROVIDER_FORM: ProviderFormState = {
  name: "",
  type: "linode",
  apiKey: "",
  active: true,
};

interface SortableProviderRowProps {
  provider: AdminProvider;
  validatingProviderId: string | null;
  onValidate: (id: string) => void;
  onEdit: (provider: AdminProvider) => void;
  onDelete: (id: string) => void;
  onRotateKey: (provider: AdminProvider) => void;
}

const SortableProviderRow: React.FC<SortableProviderRowProps> = ({
  provider,
  validatingProviderId,
  onValidate,
  onEdit,
  onDelete,
  onRotateKey,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: provider.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <TableRow ref={setNodeRef} style={style} className={isDragging ? "relative z-50" : ""}>
      <TableCell className="w-8">
        <div
          {...attributes}
          {...listeners}
          className="cursor-grab text-muted-foreground hover:text-foreground active:cursor-grabbing"
        >
          <GripVertical className="h-4 w-4" />
        </div>
      </TableCell>
      <TableCell className="font-medium text-foreground">{provider.name}</TableCell>
      <TableCell className="capitalize text-muted-foreground">{provider.type}</TableCell>
      <TableCell>
        <Badge variant={provider.active ? "default" : "secondary"}>
          {provider.active ? "Active" : "Inactive"}
        </Badge>
      </TableCell>
      <TableCell>
        {provider.validation_status === "valid" && (
          <Badge
            variant="default"
            className="gap-1 border-emerald-500/20 bg-emerald-500/10 text-emerald-600"
          >
            <CheckCircle className="h-3 w-3" /> Valid
          </Badge>
        )}
        {provider.validation_status === "invalid" && (
          <Badge variant="destructive" className="gap-1">
            <AlertCircle className="h-3 w-3" /> Invalid
          </Badge>
        )}
        {provider.validation_status === "pending" && (
          <Badge variant="secondary" className="gap-1">
            <Clock className="h-3 w-3" /> Pending
          </Badge>
        )}
        {(!provider.validation_status || provider.validation_status === "unknown") && (
          <Badge variant="secondary" className="gap-1">
            <HelpCircle className="h-3 w-3" /> Unknown
          </Badge>
        )}
      </TableCell>
      <TableCell className="text-sm text-muted-foreground">
        {provider.last_api_call ? (
          <span title={new Date(provider.last_api_call).toLocaleString()}>
            {new Date(provider.last_api_call).toLocaleDateString()}
          </span>
        ) : (
          <span className="text-muted-foreground/60">Never</span>
        )}
      </TableCell>
      <TableCell className="text-right">
        <div className="flex justify-end gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => onValidate(provider.id)}
            disabled={validatingProviderId === provider.id}
            className="gap-1"
          >
            {validatingProviderId === provider.id ? (
              <>
                <RefreshCw className="h-4 w-4 animate-spin" /> Validating...
              </>
            ) : (
              <>
                <CheckCircle className="h-4 w-4" /> Validate
              </>
            )}
          </Button>
          <Button size="sm" variant="outline" onClick={() => onEdit(provider)} className="gap-1">
            <Edit className="h-4 w-4" /> Edit
          </Button>
          <Button size="sm" variant="outline" onClick={() => onRotateKey(provider)} className="gap-1">
            <KeyRound className="h-4 w-4" /> Rotate Key
          </Button>
          <Button size="sm" variant="destructive" onClick={() => onDelete(provider.id)} className="gap-1">
            <Trash2 className="h-4 w-4" /> Delete
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
};

/** `/admin#providers` — self-contained providers CRUD, validate, reorder. */
export const AdminProvidersSection: React.FC = () => {
  const [providers, setProviders] = useState<AdminProvider[]>([]);
  const [validatingProviderId, setValidatingProviderId] = useState<string | null>(null);
  const [showAddProvider, setShowAddProvider] = useState(false);
  const [newProvider, setNewProvider] = useState<ProviderFormState>(EMPTY_PROVIDER_FORM);
  const [editProviderId, setEditProviderId] = useState<string | null>(null);
  const [editProvider, setEditProvider] = useState<Partial<AdminProvider>>({});
  const [deleteProviderId, setDeleteProviderId] = useState<string | null>(null);
  const [rotateTarget, setRotateTarget] = useState<AdminProvider | null>(null);
  const [rotateKeyValue, setRotateKeyValue] = useState("");
  const [rotating, setRotating] = useState(false);

  const fetchProviders = useCallback(async () => {
    try {
      const data = await apiClient.get<{ providers: AdminProvider[] }>("/admin/providers");
      setProviders(data.providers || []);
    } catch (e: any) {
      toast.errorDescribed("Request failed", e.message || "Unknown error");
    }
  }, []);

  useEffect(() => {
    void fetchProviders();
  }, [fetchProviders]);

  const createProvider = async () => {
    if (!newProvider.name || !newProvider.type || !newProvider.apiKey) {
      toast.error("Please fill in all fields");
      return;
    }

    try {
      const data = await apiClient.post<{ provider: AdminProvider }>("/admin/providers", {
        name: newProvider.name,
        type: newProvider.type,
        apiKey: newProvider.apiKey,
        active: newProvider.active,
      });
      setProviders((prev) => [data.provider, ...prev]);
      setNewProvider(EMPTY_PROVIDER_FORM);
      setShowAddProvider(false);
      toast.short("Provider added successfully");
    } catch (e: any) {
      toast.errorDescribed("Request failed", e.message || "Unknown error");
    }
  };

  const updateProvider = async () => {
    if (!editProviderId) return;
    try {
      const data = await apiClient.put<{ provider: AdminProvider }>(
        `/admin/providers/${editProviderId}`,
        editProvider,
      );
      setProviders((prev) =>
        prev.map((p) => (p.id === editProviderId ? data.provider : p)),
      );
      setEditProviderId(null);
      setEditProvider({});
      toast.short("Provider updated");
    } catch (e: any) {
      toast.errorDescribed("Request failed", e.message || "Unknown error");
    }
  };

  const deleteProvider = async (providerId: string) => {
    try {
      await apiClient.delete(`/admin/providers/${providerId}`);
      setProviders((prev) => prev.filter((p) => p.id !== providerId));
      setDeleteProviderId(null);
      toast.short("Provider deleted");
    } catch (e: any) {
      toast.errorDescribed("Request failed", e.message || "Unknown error");
    }
  };

  const validateProvider = async (providerId: string) => {
    try {
      setValidatingProviderId(providerId);
      const data = await apiClient.post<{
        validation_status?: ProviderValidationStatus;
        validation_message?: string;
        last_api_call?: string;
      }>(`/admin/providers/${providerId}/validate`);
      setProviders((prev) =>
        prev.map((p) =>
          p.id === providerId
            ? {
                ...p,
                validation_status: data.validation_status,
                validation_message: data.validation_message,
                last_api_call: data.last_api_call,
              }
            : p,
        ),
      );

      if (data.validation_status === "valid") {
        toast.short("Provider credentials validated successfully");
      } else {
        toast.critical(
          `Validation failed: ${data.validation_message || "Unknown error"}`,
        );
      }
    } catch (e: any) {
      toast.errorDescribed("Request failed", e.message || "Unknown error");
    } finally {
      setValidatingProviderId(null);
    }
  };

  const reorderProviders = async (providerIds: string[]) => {
    try {
      await apiClient.put("/admin/providers/reorder", { providerIds });
      toast.short("Provider order updated successfully");
    } catch (e: any) {
      console.error("Reorder exception:", e);
      toast.errorDescribed("Request failed", e.message || "Unknown error");
      void fetchProviders();
    }
  };

  const closeRotateDialog = () => {
    setRotateTarget(null);
    setRotateKeyValue("");
  };

  const submitRotateKey = async () => {
    if (!rotateTarget || !rotateKeyValue.trim()) return;
    setRotating(true);
    try {
      await apiClient.put(`/admin/providers/${rotateTarget.id}`, {
        apiKey: rotateKeyValue.trim(),
      });
      toast.short(`API key rotated for "${rotateTarget.name}"`);
      closeRotateDialog();
    } catch (err: any) {
      toast.errorDescribed("Failed to rotate API key", err?.message || "Unknown error");
    } finally {
      setRotating(false);
    }
  };

  const providerSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const handleProviderDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;

    if (over && active.id !== over.id) {
      const oldIndex = providers.findIndex((provider) => provider.id === active.id);
      const newIndex = providers.findIndex((provider) => provider.id === over.id);
      const nextProviders = arrayMove(providers, oldIndex, newIndex);
      setProviders(nextProviders);
      void reorderProviders(nextProviders.map((provider) => provider.id));
    }
  };

  return (
    <AdminPage
      description="Manage infrastructure provider credentials and access control"
      cta={{
        label: "Add Provider",
        icon: Plus,
        onClick: () => setShowAddProvider(true),
      }}
    >
      {!providers.some((provider) => provider.active) && (
        <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          <span className="inline-flex items-center gap-2 font-medium">
            <AlertTriangle className="h-4 w-4" />
            No active Linode provider — VPS and App Platform API calls will fail until one is
            added and validated here. The provider credential stored on this page is the only
            Linode API key the panel uses.
          </span>
        </div>
      )}
      <Card className="border-l-2 border-l-primary/40">
        <CardHeader>
          <CardTitle>Provider List</CardTitle>
        </CardHeader>
        <CardContent className="px-0">
          <div className="w-full overflow-x-auto border">
            <DndContext
              sensors={providerSensors}
              collisionDetection={closestCenter}
              onDragEnd={handleProviderDragEnd}
            >
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-8"></TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Validation</TableHead>
                    <TableHead>Last API Call</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {providers.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="py-10 text-center text-muted-foreground">
                        No providers configured yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    <SortableContext
                      items={providers.map((provider) => provider.id)}
                      strategy={verticalListSortingStrategy}
                    >
                      {providers.map((provider) => (
                        <SortableProviderRow
                          key={provider.id}
                          provider={provider}
                          validatingProviderId={validatingProviderId}
                          onValidate={validateProvider}
                          onEdit={(currentProvider) => {
                            setEditProviderId(currentProvider.id);
                            setEditProvider(currentProvider);
                          }}
                          onDelete={(id) => setDeleteProviderId(id)}
                          onRotateKey={(currentProvider) => setRotateTarget(currentProvider)}
                        />
                      ))}
                    </SortableContext>
                  )}
                </TableBody>
              </Table>
            </DndContext>
          </div>
        </CardContent>
      </Card>

      <Dialog
        open={showAddProvider}
        onOpenChange={(open) => {
          setShowAddProvider(open);
          if (!open) {
            setNewProvider(EMPTY_PROVIDER_FORM);
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Add Service Provider</DialogTitle>
            <DialogDescription>
              Save provider credentials securely. Only active providers can be used for new workloads.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="provider-name">Name</Label>
              <Input
                id="provider-name"
                placeholder="e.g. Linode Production"
                value={newProvider.name}
                onChange={(e) =>
                  setNewProvider((prev) => ({
                    ...prev,
                    name: e.target.value,
                  }))
                }
              />
              <p className="text-xs text-muted-foreground">
                A friendly name to identify this provider configuration
              </p>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="provider-type">Provider Type</Label>
              <Select
                value={newProvider.type}
                onValueChange={(value) =>
                  setNewProvider((prev) => ({ ...prev, type: value }))
                }
              >
                <SelectTrigger id="provider-type">
                  <SelectValue placeholder="Select provider" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="linode">Linode</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="provider-key">API Token</Label>
              <Input
                id="provider-key"
                type="password"
                placeholder="Enter upstream API token"
                value={newProvider.apiKey}
                onChange={(e) =>
                  setNewProvider((prev) => ({
                    ...prev,
                    apiKey: e.target.value,
                  }))
                }
              />
              <p className="text-xs text-muted-foreground">
                Create an API token from your upstream provider dashboard with full access permissions
              </p>
            </div>
            <div className="flex items-center justify-between border border-border bg-muted/40 px-3 py-2">
              <div>
                <p className="text-sm font-medium text-foreground">Enable Provider</p>
                <p className="text-xs text-muted-foreground">
                  Inactive providers stay stored but hidden from provisioning.
                </p>
              </div>
              <Switch
                checked={newProvider.active}
                onCheckedChange={(checked) =>
                  setNewProvider((prev) => ({ ...prev, active: checked }))
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setShowAddProvider(false);
                setNewProvider(EMPTY_PROVIDER_FORM);
              }}
            >
              Cancel
            </Button>
            <Button
              onClick={createProvider}
              disabled={!newProvider.name || !newProvider.type || !newProvider.apiKey}
            >
              Add Provider
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(rotateTarget)}
        onOpenChange={(open) => {
          if (!open) closeRotateDialog();
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Rotate API Key</DialogTitle>
            <DialogDescription>
              Replace the stored credential for "{rotateTarget?.name}" without deleting and
              re-adding the provider. Existing provider id, order, and history are preserved.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="provider-rotate-key">New API Token</Label>
              <Input
                id="provider-rotate-key"
                type="password"
                placeholder="Enter new upstream API token"
                value={rotateKeyValue}
                onChange={(e) => setRotateKeyValue(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Run "Validate" on this provider after rotating to confirm the new token works.
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={closeRotateDialog} disabled={rotating}>
              Cancel
            </Button>
            <Button onClick={submitRotateKey} disabled={!rotateKeyValue.trim() || rotating}>
              {rotating ? "Rotating..." : "Rotate Key"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(editProviderId)}
        onOpenChange={(open) => {
          if (!open) {
            setEditProviderId(null);
            setEditProvider({});
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit Provider</DialogTitle>
            <DialogDescription>
              Update metadata or disable this provider without removing credentials.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="edit-provider-name">Name</Label>
              <Input
                id="edit-provider-name"
                value={(editProvider.name as string) || ""}
                onChange={(e) =>
                  setEditProvider((prev) => ({ ...prev, name: e.target.value }))
                }
              />
            </div>

            <div className="grid gap-2">
              <Label>Provider Type</Label>
              <div className="flex items-center gap-2 border border-border bg-muted/40 px-3 py-2">
                <span className="text-sm font-medium capitalize">
                  {editProvider.type}
                </span>
              </div>
            </div>

            {editProvider.validation_status && (
              <div className="grid gap-2">
                <Label>Validation Status</Label>
                <div className="flex items-center gap-2 border border-border bg-muted/40 px-3 py-2">
                  {editProvider.validation_status === "valid" && (
                    <Badge
                      variant="default"
                      className="gap-1 border-emerald-500/20 bg-emerald-500/10 text-emerald-600"
                    >
                      <CheckCircle className="h-3 w-3" /> Valid
                    </Badge>
                  )}
                  {editProvider.validation_status === "invalid" && (
                    <Badge variant="destructive" className="gap-1">
                      <AlertCircle className="h-3 w-3" /> Invalid
                    </Badge>
                  )}
                  {editProvider.validation_status === "pending" && (
                    <Badge variant="secondary" className="gap-1">
                      <Clock className="h-3 w-3" /> Pending
                    </Badge>
                  )}
                  {editProvider.validation_message && (
                    <span className="ml-2 text-xs text-muted-foreground">
                      {editProvider.validation_message}
                    </span>
                  )}
                </div>
              </div>
            )}

            {editProvider.last_api_call && (
              <div className="grid gap-2">
                <Label>Last API Call</Label>
                <div className="flex items-center gap-2 border border-border bg-muted/40 px-3 py-2">
                  <Calendar className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm">
                    {new Date(editProvider.last_api_call).toLocaleString()}
                  </span>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between border border-border bg-muted/40 px-3 py-2">
              <div>
                <p className="text-sm font-medium text-foreground">Enable Provider</p>
                <p className="text-xs text-muted-foreground">
                  Only active providers are available during provisioning.
                </p>
              </div>
              <Switch
                checked={Boolean(editProvider.active ?? false)}
                onCheckedChange={(checked) =>
                  setEditProvider((prev) => ({ ...prev, active: checked }))
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setEditProviderId(null);
                setEditProvider({});
              }}
            >
              Cancel
            </Button>
            <Button onClick={updateProvider}>Save Changes</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(deleteProviderId)}
        onOpenChange={(open) => {
          if (!open) setDeleteProviderId(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove provider?</AlertDialogTitle>
            <AlertDialogDescription>
              Deleting a provider wipes stored credentials. Running workloads remain active but
              new deployments cannot target this provider.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setDeleteProviderId(null)}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleteProviderId) void deleteProvider(deleteProviderId);
              }}
              className={buttonVariants({ variant: "destructive" })}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminPage>
  );
};

export default AdminProvidersSection;
