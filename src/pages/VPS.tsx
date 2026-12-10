/**
 * VPS Management Page
 * Handles VPS instance creation, management, and monitoring
 */

import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import type { RowSelectionState } from "@tanstack/react-table";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Search,
  Layers3,
  Check,
  Copy,
  Server,
  Plus,
} from "lucide-react";
import { toast } from "@/lib/toast";
import type { ProviderType } from "@/types/provider";
import type { CreateVPSForm, VPSInstance } from "@/types/vps";
import { useAuth } from "@/contexts/AuthContext";
import { apiClient } from "@/lib/api";
import { useEnabledCategoryMappings } from "@/hooks/useCategoryMappings";
import { useFormPersistence } from "@/hooks/use-form-persistence";
import { useMobileNavigation } from "@/hooks/use-mobile-navigation";
import { useMobilePerformance } from "@/hooks/use-mobile-performance";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import {
  MobileLoading,
  useMobileLoading,
} from "@/components/ui/mobile-loading";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PageHero } from "@/components/layouts/PageHero";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { DialogStack } from "@/components/ui/dialog-stack";
import { VpsInstancesTable } from "@/components/VPS/VpsTable";
import { BulkDeleteModal } from "@/components/VPS/BulkDeleteModal";
import { VpsListStats } from "@/components/VPS/VpsListStats";
import {
  DEFAULT_VPS_LIST_FILTERS,
  VpsListToolbar,
  type VpsListFilterState,
} from "@/components/VPS/VpsListToolbar";
import { VpsBulkActionBar } from "@/components/VPS/VpsBulkActionBar";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { IconStack } from "@/components/shared/icon-stack";
import { generateUniqueVPSLabel } from "@/lib/vpsLabelGenerator";
import { ProviderSelector } from "@/components/VPS/ProviderSelector";
import { CreateVPSSteps } from "@/components/VPS/CreateVPSSteps";
import {
  EMPTY_CHECKOUT_ADJUSTMENTS,
  checkoutPayload,
} from "@/components/billing/CheckoutAdjustments";
import { RegionAccordionSelect } from "@/components/VPS/RegionAccordionSelect";
import { PlanAccordionSelect, PlanSummary, type VPSPlan } from "@/components/VPS/PlanAccordionSelect";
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
import {
  getActiveSteps,
  getCurrentStepDisplay,
  getNextStep,
  getPreviousStep,
  type StepConfiguration,
} from "@/lib/vpsStepConfiguration";
import { paymentService } from "@/services/paymentService";
import { VALID_ORIGINAL_CATEGORIES, type OriginalCategory } from "@/types/categoryMappings";

interface ProviderPlan {
  id: string;
  label: string;
  disk: number;
  memory: number;
  vcpus: number;
  transfer: number;
  region?: string;
  provider_id?: string;
  type_class?: string;
  price: {
    hourly: number;
    monthly: number;
  };
}

interface ProviderOption {
  id: string;
  name: string;
  type: ProviderType;
}

interface RegionOption {
  id: string;
  label: string;
  country?: string;
}

interface CreateRegionOption extends RegionOption {
  capabilities?: string[];
  status?: string;
}

const DEFAULT_CATEGORY_LABELS: Record<OriginalCategory, string> = {
  standard: "Standard",
  nanode: "Nanode",
  dedicated: "Dedicated CPU",
  premium: "Premium",
  highmem: "High Memory",
  gpu: "GPU",
  accelerated: "Accelerated",
};

const CATEGORY_VARIANT_LABELS: Record<OriginalCategory, string> = {
  standard: "Shared CPU",
  nanode: "Basic VPS",
  dedicated: "Dedicated CPU",
  premium: "Premium Performance",
  highmem: "High Memory",
  gpu: "GPU",
  accelerated: "Accelerated",
};

const DEFAULT_CATEGORY_DESCRIPTIONS: Record<OriginalCategory, string> = {
  standard:
    "Standard VPS plans offer a good mix of performance, resources, and price for most workloads.",
  nanode:
    "Affordable entry-level plans perfect for testing, development, and lightweight applications.",
  dedicated:
    "Dedicated CPU plans give you full access to CPU cores for consistent performance.",
  premium:
    "Premium plans offer the latest high-performance CPUs with consistent performance for demanding workloads.",
  highmem:
    "High Memory plans favor RAM over other resources, great for caching and in-memory databases.",
  gpu: "GPU plans include dedicated GPUs for machine learning, AI, and video transcoding workloads.",
  accelerated:
    "Accelerated plans provide enhanced performance for I/O-intensive workloads.",
};

const getCategoryAvailabilityNote = (typeClass?: string): string => {
  if (typeClass === "premium" || typeClass === "gpu") {
    return "Available in select regions only.";
  }

  return "";
};

const CATEGORY_DISPLAY_ORDER: OriginalCategory[] = [
  "nanode",
  "standard",
  "dedicated",
  "premium",
  "highmem",
  "gpu",
  "accelerated",
];

/** Skip setState when poll returns same table-visible fields. */
function instancesListEqual(prev: VPSInstance[], next: VPSInstance[]): boolean {
  if (prev.length !== next.length) return false;
  const prevById = new Map(prev.map((i) => [i.id, i]));
  for (const n of next) {
    const p = prevById.get(n.id);
    if (!p) return false;
    if (
      p.label !== n.label ||
      p.status !== n.status ||
      p.type !== n.type ||
      p.region !== n.region ||
      p.regionLabel !== n.regionLabel ||
      p.ipv4[0] !== n.ipv4[0] ||
      p.planName !== n.planName ||
      p.specs.vcpus !== n.specs.vcpus ||
      p.specs.memory !== n.specs.memory ||
      p.specs.disk !== n.specs.disk ||
      p.specs.transfer !== n.specs.transfer ||
      p.pricing.hourly !== n.pricing.hourly ||
      p.pricing.monthly !== n.pricing.monthly ||
      p.progress?.percent !== n.progress?.percent ||
      p.progress?.message !== n.progress?.message ||
      p.progress?.status !== n.progress?.status ||
      p.progress?.action !== n.progress?.action
    ) {
      return false;
    }
  }
  return true;
}

const VPS: React.FC = () => {
  const { formatLedgerHourly } = useMoneyFormat();
  const [instances, setInstances] = useState<VPSInstance[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [listFilters, setListFilters] = useState<VpsListFilterState>(
    DEFAULT_VPS_LIST_FILTERS,
  );
  const {
    searchTerm,
    searchOperator,
    statusFilter,
    statusOperator,
    selectedRegionFilters,
    regionOperator,
  } = listFilters;
  const [selectedInstances, setSelectedInstances] = useState<VPSInstance[]>([]);
  const [selectedRowSelection, setSelectedRowSelection] =
    useState<RowSelectionState>({});
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [bulkDeleteLoading, setBulkDeleteLoading] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [checkoutAdjustments, setCheckoutAdjustments] = useState(
    EMPTY_CHECKOUT_ADJUSTMENTS,
  );
  const [createStep, setCreateStep] = useState<number>(1);
  const [activeSteps, setActiveSteps] = useState<StepConfiguration[]>([]);
  const [deleteModal, setDeleteModal] = useState<{
    open: boolean;
    id: string;
    label: string;
    input: string;
    password: string;
    twoFactorCode: string;
    confirmCheckbox: boolean;
    loading: boolean;
    error: string;
  }>({
    open: false,
    id: "",
    label: "",
    input: "",
    password: "",
    twoFactorCode: "",
    confirmCheckbox: false,
    loading: false,
    error: "",
  });
  // Form persistence for mobile users
  const {
    data: createForm,
    updateData: setCreateForm,
    save: saveForm,
    clear: _clearForm,
    handleSubmit: handleFormSubmit,
    isDirty: isFormDirty,
    lastSaved,
  } = useFormPersistence<CreateVPSForm>(
    {
      provider_id: "",
      provider_type: "linode" as ProviderType,
      label: "",
      type: "",
      type_class: "nanode",
      region: "",
      image: "",
      rootPassword: "",
      sshKeys: [],
      backups: false,
      privateIP: false,
    },
    {
      key: "vps-creation",
      debounceMs: 1000,
      autoSave: true,
      clearOnSubmit: true,
    },
  );
  const { user } = useAuth();
  const { data: enabledCategoryMappings } = useEnabledCategoryMappings();
  const location = useLocation();
  const navigate = useNavigate();
  const hasLoadedInstancesRef = useRef(false);
  const pendingCreateRegionRef = useRef<string | null>(null);
  const providerPlansRef = useRef<ProviderPlan[]>([]);
  const loadInstancesRef = useRef<
    (options?: { background?: boolean }) => Promise<void>
  >(async () => {});
  const instancesRef = useRef<VPSInstance[]>([]);
  instancesRef.current = instances;

  // Mobile navigation handling
  const { setModalOpen, goBack: _goBack } = useMobileNavigation({
    onBackButton: () => {
      if (showCreateModal) {
        requestClose("back");
        return true; // Prevent default back navigation
      }
      return false; // Allow default back navigation
    },
    preventBackOnModal: true,
    confirmBeforeBack: false,
  });

  // Mobile-optimized hooks
  const mobileLoading = useMobileLoading();
  const { measureRenderTime, getOptimizedSettings } = useMobilePerformance();
  const optimizedSettings = getOptimizedSettings;

  // Performance monitoring
  const endRenderMeasurement = measureRenderTime("VPS");

  // Unsaved-changes confirm state. `intent` carries which close path
  // triggered the prompt so copy can vary slightly if we want it to.
  const [closeConfirm, setCloseConfirm] = useState<
    "close" | "cancel" | "back" | null
  >(null);

  const requestClose = useCallback(
    (intent: "close" | "cancel" | "back") => {
      if (mobileLoading.isLoading) return;
      if (!isFormDirty) {
        // Clean close — clear any stale draft, reset, dismiss modal.
        _clearForm();
        setCreateStep(1);
        setCheckoutAdjustments(EMPTY_CHECKOUT_ADJUSTMENTS);
        setShowCreateModal(false);
        return;
      }
      setCloseConfirm(intent);
    },
    [mobileLoading.isLoading, isFormDirty, _clearForm],
  );

  const finalizeClose = useCallback(() => {
    setShowCreateModal(false);
    setCreateStep(1);
    setCheckoutAdjustments(EMPTY_CHECKOUT_ADJUSTMENTS);
  }, []);

  const handleSaveAndClose = useCallback(() => {
    saveForm();
    setCloseConfirm(null);
    finalizeClose();
  }, [saveForm, finalizeClose]);

  const handleDiscardAndClose = useCallback(() => {
    _clearForm();
    setCloseConfirm(null);
    finalizeClose();
  }, [_clearForm, finalizeClose]);

  const handleKeepEditing = useCallback(() => setCloseConfirm(null), []);

  const [providerPlans, setProviderPlans] = useState<ProviderPlan[]>([]);
  const [providerImages, setProviderImages] = useState<any[]>([]);
  const [providerStackScripts, setProviderStackScripts] = useState<any[]>([]);
  const [createRegionOptions, setCreateRegionOptions] = useState<CreateRegionOption[]>([]);
  const [createRegionsLoading, setCreateRegionsLoading] = useState(false);
  const [createRegionsError, setCreateRegionsError] = useState<string | null>(null);
  const [categorySearch, setCategorySearch] = useState("");
  const [selectedStackScript, setSelectedStackScript] = useState<any | null>(
    null,
  );
  const [stackscriptData, setStackscriptData] = useState<Record<string, any>>(
    {},
  );
  const [providerOptions, setProviderOptions] = useState<ProviderOption[]>([]);
  const [regionOptions, setRegionOptions] = useState<RegionOption[]>([]);
  // OS selection redesign: grouping and per-OS version selection
  const [selectedOSGroup, setSelectedOSGroup] = useState<string | null>(null);
  const [selectedOSVersion, setSelectedOSVersion] = useState<
    Record<string, string>
  >({});

  const deploymentConfigRequired = useMemo(() => {
    if (!selectedStackScript) return false;
    const fields = Array.isArray(selectedStackScript.user_defined_fields)
      ? selectedStackScript.user_defined_fields
      : [];
    return fields.length > 0;
  }, [selectedStackScript]);

  const hasValidProviderSelection = useMemo(() => {
    if (!createForm.provider_id) return false;
    return providerOptions.some(
      (provider) => provider.id === createForm.provider_id,
    );
  }, [createForm.provider_id, providerOptions]);

  // Group provider images into distributions with versions for cleaner selection cards
  const osGroups = useMemo(() => {
    const groups: Record<
      string,
      {
        name: string;
        key: string;
        versions: Array<{ id: string; label: string }>;
      }
    > = {};
    const add = (key: string, name: string, id: string, label: string) => {
      if (!groups[key]) groups[key] = { key, name, versions: [] };
      groups[key].versions.push({ id, label });
    };
    (providerImages || []).forEach((img: any) => {
      const id: string = img.id || "";
      const label: string = img.label || id;
      const lower = `${id} ${label}`.toLowerCase();
      // Exclude non-OS entries like Kubernetes/LKE from OS selection
      if (/(^|\s)(kubernetes|lke|k8s)(\s|$)/i.test(lower)) {
        return;
      }
      if (lower.includes("ubuntu")) add("ubuntu", "Ubuntu", id, label);
      else if (lower.includes("centos")) add("centos", "CentOS", id, label);
      else if (lower.includes("alma")) add("almalinux", "AlmaLinux", id, label);
      else if (lower.includes("rocky"))
        add("rockylinux", "Rocky Linux", id, label);
      else if (lower.includes("debian")) add("debian", "Debian", id, label);
      else if (lower.includes("fedora")) add("fedora", "Fedora", id, label);
      else if (lower.includes("alpine")) add("alpine", "Alpine", id, label);
      else if (lower.includes("arch")) add("arch", "Arch Linux", id, label);
      else if (lower.includes("opensuse"))
        add("opensuse", "openSUSE", id, label);
      else if (lower.includes("gentoo")) add("gentoo", "Gentoo", id, label);
      else if (lower.includes("slackware"))
        add("slackware", "Slackware", id, label);
    });
    // Sort versions descending by numeric parts in label to prefer latest first
    Object.values(groups).forEach((g) => {
      g.versions.sort((a, b) =>
        b.label.localeCompare(a.label, undefined, { numeric: true }),
      );
    });
    return groups;
  }, [providerImages]);

  // Strip vendor/brand prefix from image IDs to get the base ID for comparison
  // e.g. "linode/ubuntu22.04" → "ubuntu22.04", "SkyPanelV2/ubuntu22.04" → "ubuntu22.04"
  const baseImageId = (id: string) => id.includes("/") ? id.slice(id.indexOf("/") + 1) : id;

  // Constrain visible OS versions when a StackScript specifies allowed base images
  const effectiveOsGroups = useMemo(() => {
    const allowed = Array.isArray(selectedStackScript?.images)
      ? (selectedStackScript!.images as string[])
      : [];
    if (!selectedStackScript) return osGroups;
    // Normalize both sides: StackScript images use "linode/..." prefix, provider images use branded prefix
    const knownBaseIds = new Map(
      (providerImages || []).map((i: any) => [baseImageId(i.id), i.id]),
    );
    const allowedKnown = allowed
      .map((id: string) => knownBaseIds.get(baseImageId(id)))
      .filter((id): id is string => id !== undefined);
    // If the StackScript allows any/all (no specific known image IDs), show all OS groups
    if (allowed.length === 0 || allowedKnown.length === 0) return osGroups;
    const allowedSet = new Set(allowedKnown);
    const filtered: typeof osGroups = {} as any;
    Object.entries(osGroups).forEach(([key, group]) => {
      const versions = group.versions.filter((v) => allowedSet.has(v.id));
      if (versions.length > 0) filtered[key] = { ...group, versions };
    });
    return filtered;
  }, [osGroups, selectedStackScript, providerImages]);

  // Display helper for StackScript allowed images (falls back to Any Linux distribution)
  const allowedImagesDisplay = useMemo(() => {
    if (!selectedStackScript) return "";
    const allowed = Array.isArray(selectedStackScript.images)
      ? (selectedStackScript.images as string[])
      : [];
    const byBaseId = new Map(
      (providerImages || []).map((img: any) => [baseImageId(img.id), img.label || img.id]),
    );
    const knownLabels = allowed
      .map((id) => byBaseId.get(baseImageId(id)))
      .filter((label): label is string => label !== undefined);
    if (allowed.length === 0 || knownLabels.length === 0)
      return "Any Linux distribution";
    return knownLabels.join(", ");
  }, [selectedStackScript, providerImages]);

  const normalizeProviderType = useCallback((value: unknown): ProviderType => {
    const raw = typeof value === "string" ? value.toLowerCase() : "";
    if (raw === "linode") {
      return raw as ProviderType;
    }
    return "linode";
  }, []);

  const ensureCreateLabel = useCallback(() => {
    if (createForm.label.trim().length > 0) {
      return;
    }

    const existingLabels = instances.map((instance) => instance.label);
    const uniqueLabel = generateUniqueVPSLabel("vps", existingLabels);
    setCreateForm({ label: uniqueLabel });
  }, [createForm.label, instances, setCreateForm]);

  const openCreateModal = useCallback(() => {
    setCreateStep(1);
    ensureCreateLabel();
    setShowCreateModal(true);
  }, [ensureCreateLabel]);

  const loadProviderOptions = useCallback(async () => {
    try {
      const data = await apiClient.get<{ providers: any[]; error?: string }>("/vps/providers");

      const providersRaw = Array.isArray(data.providers) ? data.providers : [];

      const normalized: ProviderOption[] = providersRaw.map((provider: any) => {
        const type = normalizeProviderType(provider?.type);
        const configuredName =
          typeof provider?.name === "string" && provider.name.trim().length > 0
            ? provider.name.trim()
            : "Configured Provider";
        return {
          id: String(provider?.id ?? ""),
          name: configuredName,
          type,
        };
      });

      setProviderOptions(normalized);
    } catch (error: any) {
      console.error("Failed to load providers:", error);
      toast.errorDescribed("Failed to load providers", error?.message || "Unknown error");
      setProviderOptions([]);
    }
  }, [normalizeProviderType]);

  const loadPlatformRegions = useCallback(async () => {
    try {
      const data = await apiClient.get<{ regions: any[]; error?: string; success?: boolean }>("/pricing/public-regions");

      if (!data.success) {
        throw new Error(data.error || "Failed to load regions");
      }

      const regions: RegionOption[] = (Array.isArray(data.regions)
        ? data.regions
        : []
      )
        .map((region: any): RegionOption | null => {
          if (!region || typeof region.id !== "string") return null;
          const id = region.id.trim();
          if (!id) return null;
          return {
            id,
            label:
              typeof region.label === "string" && region.label.trim()
                ? region.label.trim()
                : id,
            country:
              typeof region.country === "string" ? region.country : undefined,
          };
        })
        .filter((r): r is RegionOption => r !== null);

      regions.sort((a, b) => a.label.localeCompare(b.label));
      setRegionOptions(regions);
    } catch (error) {
      console.error("Failed to load platform regions:", error);
      setRegionOptions([]);
    }
  }, []);

  useEffect(() => {
    loadProviderOptions();
  }, [loadProviderOptions]);

  useEffect(() => {
    loadPlatformRegions();
  }, [loadPlatformRegions]);

  useEffect(() => {
    if (providerOptions.length === 0) {
      return;
    }

    if (hasValidProviderSelection) {
      return;
    }

    const normalizedType = normalizeProviderType(createForm.provider_type);
    const fallback =
      providerOptions.find((provider) => provider.type === normalizedType) ??
      providerOptions.find((provider) => provider.type === "linode") ??
      providerOptions[0];

    if (!fallback) {
      return;
    }

    setCreateForm({
      provider_id: fallback.id,
      provider_type: fallback.type,
      type: "",
      region: "",
    });
  }, [
    providerOptions,
    hasValidProviderSelection,
    normalizeProviderType,
    createForm.provider_type,
    setCreateForm,
  ]);

  useEffect(() => {
    if (selectedRegionFilters.length === 0) {
      return;
    }
    // Remove any selected regions that no longer exist in regionOptions
    const validRegionIds = new Set(regionOptions.map((r) => r.id));
    const invalidIds = selectedRegionFilters.filter((id) => !validRegionIds.has(id));
    if (invalidIds.length > 0) {
      setListFilters((prev) => ({
        ...prev,
        selectedRegionFilters: prev.selectedRegionFilters.filter((id) =>
          validRegionIds.has(id),
        ),
      }));
    }
  }, [regionOptions, selectedRegionFilters]);

  useEffect(() => {
    const fetchCreateRegions = async () => {
      if (!createForm.provider_id) {
        setCreateRegionOptions([]);
        setCreateRegionsError(null);
        setCreateRegionsLoading(false);
        return;
      }

      setCreateRegionsLoading(true);
      setCreateRegionsError(null);

      try {
        const baseUrl = `/vps/providers/${createForm.provider_id}/regions`;
        const typeClass = typeof createForm.type_class === "string"
          ? createForm.type_class.trim()
          : "";
        const filteredUrl = typeClass
          ? `${baseUrl}?type_class=${encodeURIComponent(typeClass)}`
          : baseUrl;

        let data = await apiClient.get<{ regions: any[]; error?: string }>(filteredUrl);
        let regions = Array.isArray(data.regions) ? data.regions : [];

        if (regions.length === 0 && typeClass) {
          data = await apiClient.get<{ regions: any[]; error?: string }>(baseUrl);
          regions = Array.isArray(data.regions) ? data.regions : [];
        }

        const normalizedRegions: CreateRegionOption[] = regions
          .map((region: any) => ({
            id: String(region?.id ?? ""),
            label:
              typeof region?.label === "string" && region.label.trim().length > 0
                ? region.label.trim()
                : String(region?.id ?? ""),
            country:
              typeof region?.country === "string" && region.country.trim().length > 0
                ? region.country.trim()
                : undefined,
            capabilities: Array.isArray(region?.capabilities)
              ? region.capabilities.filter((capability: unknown) => typeof capability === "string")
              : undefined,
            status:
              typeof region?.status === "string" && region.status.trim().length > 0
                ? region.status.trim()
                : undefined,
          }))
          .filter((region) => region.id);

        setCreateRegionOptions(normalizedRegions);
      } catch (error: any) {
        console.error("Failed to load create-step regions:", error);
        setCreateRegionOptions([]);
        setCreateRegionsError(error?.message || "Failed to load regions");
      } finally {
        setCreateRegionsLoading(false);
      }
    };

    fetchCreateRegions();
  }, [createForm.provider_id, createForm.type_class]);

  // Sync default selection to current form image when images load
  useEffect(() => {
    if (!providerImages || providerImages.length === 0) return;
    const current = providerImages.find((i: any) => i.id === createForm.image);
    const src = `${createForm.image} ${current?.label || ""}`.toLowerCase();
    const key = src.includes("ubuntu")
      ? "ubuntu"
      : src.includes("centos")
        ? "centos"
        : src.includes("alma")
          ? "almalinux"
          : src.includes("rocky")
            ? "rockylinux"
            : src.includes("debian")
              ? "debian"
              : src.includes("fedora")
                ? "fedora"
                : src.includes("alpine")
                  ? "alpine"
                  : src.includes("arch")
                    ? "arch"
                    : null;
    if (key) {
      setSelectedOSGroup((prev) => prev || key);
      setSelectedOSVersion((prev) => ({ ...prev, [key]: createForm.image }));
    }
  }, [providerImages, createForm.image]);

  const allowedRegions = useMemo(
    () =>
      regionOptions.map((region) => ({
        id: region.id,
        label: region.label,
      })),
    [regionOptions],
  );

  // Initialize StackScript data defaults when a script is selected
  useEffect(() => {
    if (
      selectedStackScript &&
      Array.isArray(selectedStackScript.user_defined_fields)
    ) {
      const initial: Record<string, any> = {};
      selectedStackScript.user_defined_fields.forEach((f: any) => {
        if (
          f &&
          typeof f.default !== "undefined" &&
          f.default !== null &&
          String(f.default).length > 0
        ) {
          initial[f.name] = f.default;
        }
      });
      setStackscriptData(initial);
    } else {
      setStackscriptData({});
    }
  }, [selectedStackScript]);

  // Auto-select a compatible image when choosing a StackScript
  useEffect(() => {
    if (!selectedStackScript) return;
    const allowed = Array.isArray(selectedStackScript.images)
      ? (selectedStackScript.images as string[])
      : [];
    // Normalize: map base IDs to branded provider image IDs
    const knownByBase = new Map(
      (providerImages || []).map((i: any) => [baseImageId(i.id), i.id]),
    );
    const allowedKnown = allowed
      .map((id) => knownByBase.get(baseImageId(id)))
      .filter((id): id is string => id !== undefined);
    // If unrestricted (any/all), don't force-change the current image
    if (allowed.length === 0 || allowedKnown.length === 0) return;
    const current = createForm.image;
    const isAllowed = current && allowedKnown.includes(current);
    const pick = isAllowed ? current : allowedKnown[0];
    if (pick && pick !== current) {
      setCreateForm({ image: pick });
      const src = pick.toLowerCase();
      const key = src.includes("ubuntu")
        ? "ubuntu"
        : src.includes("centos")
          ? "centos"
          : src.includes("alma")
            ? "almalinux"
            : src.includes("rocky")
              ? "rockylinux"
              : src.includes("debian")
                ? "debian"
                : src.includes("fedora")
                  ? "fedora"
                  : src.includes("alpine")
                    ? "alpine"
                    : src.includes("arch")
                      ? "arch"
                      : src.includes("opensuse")
                        ? "opensuse"
                        : src.includes("gentoo")
                          ? "gentoo"
                          : src.includes("slackware")
                            ? "slackware"
                            : null;
      if (key) {
        setSelectedOSGroup(key);
        setSelectedOSVersion((prev) => ({ ...prev, [key]: pick }));
      }
    }
  }, [selectedStackScript, providerImages, createForm.image, setCreateForm]);

  const loadVPSPlans = useCallback(async () => {
    try {
      let plansUrl = "/vps/plans";

      // If provider, region, and type_class are selected, use the new region-filtered endpoint
      if (createForm.provider_id && createForm.region && createForm.type_class) {
        plansUrl = `/vps/providers/${createForm.provider_id}/plans/${createForm.region}?type_class=${createForm.type_class}`;
      }

      const plansPayload = await apiClient.get<{ plans: any[]; error?: string }>(plansUrl);

      // Map admin plans to ProviderPlan format
      const mappedPlans: ProviderPlan[] = (plansPayload.plans || []).map(
        (plan: any) => {
          const specs = plan.specifications || {};
          const basePrice = Number(plan.base_price || 0);
          const markupPrice = Number(plan.markup_price || 0);
          const totalPrice = basePrice + markupPrice;

          // Normalize spec fields from various sources
          const disk =
            (typeof specs.disk === "number" ? specs.disk : undefined) ??
            (typeof specs.storage_gb === "number"
              ? specs.storage_gb
              : undefined) ??
            0;

          const memoryMb =
            (typeof specs.memory === "number" ? specs.memory : undefined) ??
            (typeof specs.memory_gb === "number"
              ? specs.memory_gb * 1024
              : undefined) ??
            0;

          const vcpus =
            (typeof specs.vcpus === "number" ? specs.vcpus : undefined) ??
            (typeof specs.cpu_cores === "number"
              ? specs.cpu_cores
              : undefined) ??
            0;

          const transferGb =
            (typeof specs.transfer === "number" ? specs.transfer : undefined) ??
            (typeof specs.transfer_gb === "number"
              ? specs.transfer_gb
              : undefined) ??
            (typeof specs.bandwidth_gb === "number"
              ? specs.bandwidth_gb
              : undefined) ??
            0;

          const region = plan.region_id || specs.region || "";
          const typeClass =
            (typeof plan.type_class === "string" && plan.type_class.trim().length > 0
              ? plan.type_class
              : typeof specs.type_class === "string" && specs.type_class.trim().length > 0
                ? specs.type_class
                : "standard");

          return {
            id: String(plan.id),
            label: plan.name,
            disk: disk,
            memory: memoryMb,
            vcpus: vcpus,
            transfer: transferGb,
            region,
            provider_id: plan.provider_id,
            type_class: typeClass,
            price: {
              hourly: totalPrice / 730,
              monthly: totalPrice,
            },
          };
        },
      );

      setProviderPlans(mappedPlans);
    } catch (error: any) {
      console.error("Failed to load VPS plans:", error);
      toast.errorDescribed("Failed to load VPS plans", error.message || "Unknown error");
    }
  }, [createForm.provider_id, createForm.region, createForm.type_class]);

  const loadProviderImages = useCallback(async () => {
    if (!createForm.provider_id) {
      setProviderImages([]);
      return;
    }
    try {
      const payload = await apiClient.get<{ images: any[]; error?: string }>(
        `/vps/images?provider_id=${encodeURIComponent(createForm.provider_id)}`,
      );
      setProviderImages(payload.images || []);
    } catch (error: any) {
      console.error("Failed to load provider images:", error);
      toast.errorDescribed("Failed to load images", error.message || "Unknown error");
    }
  }, [createForm.provider_id]);

  const loadProviderStackScripts = useCallback(async () => {
    try {
      // Load admin-configured StackScripts for 1-Click deployments
      const payload = await apiClient.get<{ stackscripts: any[]; error?: string }>("/vps/stackscripts?configured=true");

      const scripts = Array.isArray(payload.stackscripts)
        ? payload.stackscripts
        : [];
      const uniqueScripts = Array.from(
        new Map(
          scripts.map((script: any) => [
            String(script?.id ?? script?.label ?? Math.random()),
            script,
          ]),
        ).values(),
      );
      setProviderStackScripts(uniqueScripts);

      // Auto-select ssh-key script as default (but display as "None")
      const sshKeyScript = scripts.find(
        (script) =>
          script.label === "ssh-key" ||
          script.id === "ssh-key" ||
          (script.label && script.label.toLowerCase().includes("ssh")),
      );

      if (sshKeyScript) {
        setSelectedStackScript(sshKeyScript);
      }
    } catch (error: any) {
      console.error("Failed to load 1-Click deployments:", error);
      toast.errorDescribed("Failed to load deployments", error.message || "Unknown error");
    }
  }, []);

  const loadInstances = useCallback(async (options?: { background?: boolean }) => {
    const background = options?.background ?? hasLoadedInstancesRef.current;

    // Never drive DataGrid skeleton from background poll — only first paint.
    if (!background) {
      setInitialLoading(true);
    }

    try {
      const payload = await apiClient.get<{ instances: any[]; error?: string }>("/vps");

      const clampPercent = (value: unknown): number | null => {
        if (value === null || typeof value === "undefined") return null;
        const numeric = typeof value === "number" ? value : Number(value);
        if (!Number.isFinite(numeric)) return null;
        if (numeric < 0) return 0;
        if (numeric > 100) return 100;
        return numeric;
      };

      const mapped: VPSInstance[] = (payload.instances || []).map((i: any) => {
        // Prefer API-provided plan specs/pricing; fallback to loaded plans; else zeros
        const apiSpecs = i.plan_specs || null;
        const apiPricing = i.plan_pricing || null;
        const providerType =
          (i.provider_type as ProviderType | undefined) ?? "linode";
        const providerName =
          typeof i.provider_name === "string" &&
          i.provider_name.trim().length > 0
            ? i.provider_name
            : typeof i.providerName === "string" &&
                i.providerName.trim().length > 0
              ? i.providerName
              : null;
        const providerId =
          typeof i.provider_id === "string" ? i.provider_id : null;
        const planForType = providerPlansRef.current.find(
          (t) => t.id === (i.configuration?.type || ""),
        );
        const specs = apiSpecs
          ? {
              vcpus: Number(apiSpecs.vcpus || 0),
              memory: Number(apiSpecs.memory || 0),
              disk: Number(apiSpecs.disk || 0),
              transfer: Number(apiSpecs.transfer || 0),
            }
          : planForType
            ? {
                vcpus: planForType.vcpus,
                memory: planForType.memory,
                disk: planForType.disk,
                transfer: planForType.transfer,
              }
            : { vcpus: 0, memory: 0, disk: 0, transfer: 0 };
        const pricing = apiPricing
          ? {
              hourly: Number(apiPricing.hourly || 0),
              monthly: Number(apiPricing.monthly || 0),
            }
          : planForType
            ? {
                hourly: planForType.price.hourly,
                monthly: planForType.price.monthly,
              }
            : { hourly: 0, monthly: 0 };
        const rawProgress =
          i &&
          typeof i.provider_progress === "object" &&
          i.provider_progress !== null
            ? i.provider_progress
            : null;
        const percentFromEvent = rawProgress
          ? clampPercent(rawProgress.percent)
          : null;
        const percentFromRow = clampPercent(i?.progress_percent);
        const progress =
          rawProgress || percentFromRow !== null
            ? {
                percent: percentFromEvent ?? percentFromRow,
                action: rawProgress?.action ?? null,
                status: rawProgress?.status ?? null,
                message: rawProgress?.message ?? null,
                created: rawProgress?.created ?? null,
              }
            : undefined;
        // Normalize status: treat provider 'offline' as 'stopped' for UI/actions
        const normalizedStatus =
          ((i.status as any) || "provisioning") === "offline"
            ? "stopped"
            : (i.status as any) || "provisioning";
        const instance: VPSInstance = {
          id: String(i.id),
          label: i.label,
          status: normalizedStatus,
          type: i.configuration?.type || "",
          region: i.configuration?.region || "",
          regionLabel: i.region_label || undefined,
          image: i.configuration?.image || "",
          ipv4: i.ip_address ? [i.ip_address] : [],
          ipv6:
            typeof i.ipv6_address === "string" && i.ipv6_address.length > 0
              ? i.ipv6_address
              : "",
          created: i.created_at,
          provider_id: providerId,
          provider_type: providerType,
          providerName,
          specs,
          stats: {
            cpu: 0,
            memory: 0,
            disk: 0,
            network: { in: 0, out: 0 },
            uptime: "",
          },
          pricing,
          progress: progress ?? undefined,
          planName: i.plan_name || null,
        };
        return instance;
      });

      setInstances((prev) => (instancesListEqual(prev, mapped) ? prev : mapped));
      hasLoadedInstancesRef.current = true;
    } catch (error: any) {
      console.error("Failed to load VPS instances:", error);
      toast.errorDescribed("Failed to load VPS instances", error.message || "Unknown error");
    } finally {
      if (!background) {
        setInitialLoading(false);
      }
    }
  }, []);

  // Keep refs current for stable poll + plan fallback without identity thrash.
  providerPlansRef.current = providerPlans;
  loadInstancesRef.current = loadInstances;

  useEffect(() => {
    loadVPSPlans();
  }, [loadVPSPlans]);

  useEffect(() => {
    hasLoadedInstancesRef.current = false;
  }, []);

  useEffect(() => {
    if (hasLoadedInstancesRef.current) {
      return;
    }

    void loadInstances({ background: false });
  }, [loadInstances]);

  useEffect(() => {
    const searchParams = new URLSearchParams(location.search);
    if (searchParams.get("create") !== "1") {
      return;
    }

    const region = (searchParams.get("region") || "").trim();
    if (region) {
      pendingCreateRegionRef.current = region;
    }

    openCreateModal();

    searchParams.delete("create");
    searchParams.delete("region");
    const nextSearch = searchParams.toString();
    navigate(
      {
        pathname: "/vps",
        search: nextSearch ? `?${nextSearch}` : "",
      },
      { replace: true },
    );
  }, [location.search, navigate, openCreateModal]);

  useEffect(() => {
    const pending = pendingCreateRegionRef.current;
    if (!pending || !showCreateModal) return;
    const match = createRegionOptions.find(
      (region) => region.id.toLowerCase() === pending.toLowerCase(),
    );
    if (!match) return;
    setCreateForm({ region: match.id });
    pendingCreateRegionRef.current = null;
  }, [createRegionOptions, setCreateForm, showCreateModal]);

  // Adaptive polling: live status without restarting the timer on every data tick.
  const hasTransitioning = useMemo(
    () =>
      instances.some((i) =>
        ["provisioning", "rebooting", "restoring", "backing_up"].includes(
          i.status,
        ),
      ),
    [instances],
  );
  const pollingInterval = hasTransitioning ? 10_000 : 30_000;

  useEffect(() => {
    const interval = setInterval(() => {
      void loadInstancesRef.current({ background: true });
    }, pollingInterval);

    return () => clearInterval(interval);
  }, [pollingInterval]);

  // Calculate active steps for the provider workflow
  useEffect(() => {
    const steps = getActiveSteps({
      providerType: createForm.provider_type,
      formData: createForm,
      hasDeploymentConfig: deploymentConfigRequired,
    });

    setActiveSteps(steps);
  }, [createForm.provider_type, createForm, deploymentConfigRequired]);

  useEffect(() => {
    if (activeSteps.length === 0) return;
    const isActive = activeSteps.some(
      (step) => step.originalStepNumber === createStep,
    );
    if (!isActive) {
      const fallback = activeSteps[0]?.originalStepNumber ?? 1;
      setCreateStep(fallback);
    }
  }, [activeSteps, createStep]);

  // Load images and stack scripts when create modal opens
  useEffect(() => {
    if (showCreateModal) {
      loadProviderImages();
      loadProviderStackScripts();
      setModalOpen(true);

      // Preload critical assets for better UX
      // Protected API endpoints require auth headers, so skip preload hints here to avoid 401s.
    } else {
      setModalOpen(false);
    }
  }, [
    showCreateModal,
    loadProviderImages,
    loadProviderStackScripts,
    setModalOpen,
  ]);

  // Marketplace installs are removed — only account-owned StackScripts are supported

  // Performance measurement cleanup - run once on mount
  useEffect(() => {
    const cleanup = endRenderMeasurement;
    return () => {
      cleanup();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleInstanceAction = useCallback(
    async (
      instanceId: string,
      action: "boot" | "shutdown" | "reboot" | "delete",
    ) => {
      try {
        if (action === "delete") {
          const inst = instancesRef.current.find((i) => i.id === instanceId);
          setDeleteModal({
            open: true,
            id: instanceId,
            label: inst?.label || "",
            input: "",
            password: "",
            twoFactorCode: "",
            confirmCheckbox: false,
            loading: false,
            error: "",
          });
          return;
        }
        let url = `/vps/${instanceId}`;
        if (action === "boot") url += "/boot";
        else if (action === "shutdown") url += "/shutdown";
        else if (action === "reboot") url += "/reboot";

        const inst = instancesRef.current.find((i) => i.id === instanceId);
        const label = inst?.label || "instance";

        // Promise toast: loading → success/error with instance context (ReUI pattern 14).
        // sonner.promise returns a toast id — await the work promise separately.
        const work = apiClient
          .post<{ error?: string }>(url)
          .then(() => loadInstances({ background: true }));
        toast.promise(work, {
          loading: `${action === "boot" ? "Starting" : action === "shutdown" ? "Stopping" : "Rebooting"} ${label}…`,
          success: `${label} ${action} initiated`,
          error: (e: any) => e?.message || `Failed to ${action} instance`,
        });
        await work;
      } catch (error: any) {
        // toast.promise already surfaced the error; keep console for diagnostics.
        console.error(`Failed to ${action} instance:`, error);
      }
    },
    [loadInstances],
  );

  const handleBulkAction = async (
    action: "boot" | "shutdown" | "reboot" | "delete",
  ) => {
    if (selectedInstances.length === 0) return;

    // For delete action, show modal instead of window.confirm
    if (action === "delete") {
      setShowBulkDeleteModal(true);
      return;
    }

    // For restart action, show confirmation dialog
    if (action === "reboot") {
      const confirmed = window.confirm(
        `Are you sure you want to restart ${selectedInstances.length} instance${
          selectedInstances.length > 1 ? "s" : ""
        }?\n\n` +
          `The following instances will be restarted:\n` +
          selectedInstances.map((instance) => `• ${instance.label}`).join("\n"),
      );
      if (!confirmed) return;
    }

    const results = {
      success: 0,
      failed: 0,
      errors: [] as string[],
    };

    // Process each instance
    for (const instance of selectedInstances) {
      try {
        // Skip if action doesn't make sense for current status
        if (action === "boot" && instance.status === "running") continue;
        if (action === "shutdown" && instance.status === "stopped") continue;
        if (action === "reboot" && instance.status !== "running") continue;

        let url = `/vps/${instance.id}`;

        if (action === "boot") url += "/boot";
        else if (action === "shutdown") url += "/shutdown";
        else if (action === "reboot") url += "/reboot";
        else if (action === "delete") {
          await apiClient.delete(url);
          results.success++;
          continue;
        }

        await apiClient.post(url);
        results.success++;
      } catch (error: any) {
        results.failed++;
        results.errors.push(`${instance.label}: ${error.message}`);
        console.error(`Failed to ${action} instance ${instance.label}:`, error);
      }
    }

    // Clear selection
    setSelectedInstances([]);
    setSelectedRowSelection({});

    // Refresh instances (silent — no table skeleton)
    await loadInstances({ background: true });

    // Show results
    if (results.success > 0 && results.failed === 0) {
      toast.successDescribed(
        `${results.success} instance${results.success > 1 ? "s" : ""} ${
          action === "boot"
            ? "started"
            : action === "shutdown"
              ? "stopped"
              : action === "reboot"
                ? "restarted"
                : "deleted"
        }`,
        `Bulk ${action} completed successfully.`,
      );
    } else if (results.success > 0 && results.failed > 0) {
      toast.warningDescribed(
        `${results.success} ${action}, ${results.failed} failed`,
        `${
          action === "boot"
            ? "Started"
            : action === "shutdown"
              ? "Stopped"
              : action === "reboot"
                ? "Restarted"
                : "Deleted"
        } ${results.success} instance${results.success > 1 ? "s" : ""}; ${results.failed} failed.`,
      );
    } else if (results.failed > 0) {
      toast.errorDescribed(
        `Bulk ${action} failed — ${results.failed} instance${
          results.failed > 1 ? "s" : ""
        }`,
        results.errors.length > 0 ? results.errors.join("\n") : "No details available.",
      );
    }
  };

  const handleBulkDelete = async (
    password: string,
    twoFactorCode?: string,
  ) => {
    if (selectedInstances.length === 0) return;

    setBulkDeleteLoading(true);

    try {
      const results = {
        success: 0,
        failed: 0,
        errors: [] as string[],
      };

      // Process each instance
      for (const instance of selectedInstances) {
        try {
          await apiClient.delete(`/api/vps/${instance.id}`, { password, twoFactorCode });

          results.success++;
        } catch (error: any) {
          results.failed++;
          results.errors.push(`${instance.label}: ${error.message}`);
          console.error(`Failed to delete instance ${instance.label}:`, error);
        }
      }

      // Clear selection and close modal
      setSelectedInstances([]);
      setSelectedRowSelection({});
      setShowBulkDeleteModal(false);

      // Refresh instances (silent — no table skeleton)
      await loadInstances({ background: true });

      // Show results
      if (results.success > 0 && results.failed === 0) {
        toast.successDescribed(
          `${results.success} instance${results.success > 1 ? "s" : ""} deleted`,
          "Bulk delete completed successfully.",
        );
      } else if (results.success > 0 && results.failed > 0) {
        toast.warningDescribed(
          `${results.success} deleted, ${results.failed} failed`,
          `Deleted ${results.success} instance${results.success > 1 ? "s" : ""}; ${results.failed} failed.`,
        );
      } else if (results.failed > 0) {
        toast.errorDescribed(
          `Bulk delete failed — ${results.failed} instance${
            results.failed > 1 ? "s" : ""
          }`,
          results.errors.length > 0 ? results.errors.join("\n") : "No details available.",
        );
      }
    } catch (error: any) {
      console.error("Bulk delete failed:", error);
      throw error; // Re-throw to let modal handle the error
    } finally {
      setBulkDeleteLoading(false);
    }
  };

  const copyToClipboard = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.short("Copied to clipboard");
    } catch (err) {
      console.error("Failed to copy:", err);
      toast.error("Failed to copy to clipboard");
    }
  }, []);

  const confirmDeleteInstance = async () => {
    try {
      if (deleteModal.input.trim() !== deleteModal.label.trim()) {
        setDeleteModal((m) => ({
          ...m,
          error: "Name does not match. Type the exact server name.",
        }));
        return;
      }

      if (!deleteModal.password.trim()) {
        setDeleteModal((m) => ({
          ...m,
          error: "Please enter your account password.",
        }));
        return;
      }

      if (user?.twoFactorEnabled && !deleteModal.twoFactorCode.trim()) {
        setDeleteModal((m) => ({
          ...m,
          error: "Please enter an authenticator or backup code.",
        }));
        return;
      }

      if (!deleteModal.confirmCheckbox) {
        setDeleteModal((m) => ({
          ...m,
          error: "Please confirm deletion by checking the checkbox.",
        }));
        return;
      }

      setDeleteModal((m) => ({ ...m, loading: true, error: "" }));

      await apiClient.delete(`/api/vps/${deleteModal.id}`, {
        password: deleteModal.password,
        twoFactorCode: deleteModal.twoFactorCode,
      });
      setDeleteModal({
        open: false,
        id: "",
        label: "",
        input: "",
        password: "",
        twoFactorCode: "",
        confirmCheckbox: false,
        loading: false,
        error: "",
      });
      await loadInstances({ background: true });
      toast.short("Instance deleted");
    } catch (err: any) {
      setDeleteModal((m) => ({
        ...m,
        loading: false,
        error: err.message || "Failed to delete instance",
      }));
      console.error("Delete instance error:", err);
    }
  };

  const handleCreateInstance = async () => {
    if (!createForm.provider_id || !createForm.provider_type) {
      toast.error("Please select a provider");
      return;
    }

    if (!createForm.label || !createForm.rootPassword) {
      toast.critical("Label and root password are required");
      return;
    }

    if (!createForm.type) {
      toast.error("Please select a plan");
      return;
    }

    if (!createForm.region) {
      toast.error(
        "Region is required. Please select a plan with a configured region.",
      );
      return;
    }

    // Calculate total cost including backups
    const selectedType = providerPlans.find((t) => t.id === createForm.type);
    if (!selectedType) {
      toast.error("Selected plan not found");
      return;
    }

    // Fetch plan details for backup pricing (flat rate - Linode does daily backups at one price)
    let backupCostHourly = 0;
    if (
      createForm.backups &&
      createForm.backup_frequency &&
      createForm.backup_frequency !== "none"
    ) {
      try {
        const planData = await apiClient.get<{ plans: any[] }>("/vps/plans");
        const plan = (planData.plans || []).find(
          (p: any) => p.id === createForm.type,
        );

        if (plan) {
          const baseBackupHourly = plan.backup_price_hourly || 0;
          const backupUpchargeHourly = plan.backup_upcharge_hourly || 0;
          backupCostHourly = baseBackupHourly + backupUpchargeHourly;
        }
      } catch (err) {
        console.error("Failed to fetch backup pricing:", err);
        // Continue with 0 backup cost if fetch fails
      }
    }

    const totalHourlyCost = selectedType.price.hourly + backupCostHourly;

    // Show loading overlay with clear steps
    mobileLoading.showLoading(
      "Checking wallet balance",
      "Step 1 of 3: Verifying your account has sufficient funds",
    );

    // Check wallet balance
    try {
      const walletBalance = await paymentService.getWalletBalance();
      if (!walletBalance || walletBalance.balance < totalHourlyCost) {
        mobileLoading.hideLoading();
        toast.critical(
          `Insufficient wallet balance — need ${formatLedgerHourly(totalHourlyCost)}/hour`,
        );
        return;
      }
    } catch (error) {
      console.error("Failed to check wallet balance:", error);
      mobileLoading.hideLoading();
      toast.critical("Failed to verify wallet balance. Please try again.");
      return;
    }

    try {
      // Enforce image compatibility and validate fields for StackScripts
      if (selectedStackScript && Array.isArray(selectedStackScript.images)) {
        const allowed = selectedStackScript.images as string[];
        const knownByBase = new Map(
          (providerImages || []).map((i: any) => [baseImageId(i.id), i.id]),
        );
        const allowedKnown = allowed
          .map((id) => knownByBase.get(baseImageId(id)))
          .filter((id): id is string => id !== undefined);
        // If the script is unrestricted (any/all), skip strict enforcement
        if (allowedKnown.length > 0) {
          if (!createForm.image || !allowedKnown.includes(createForm.image)) {
            mobileLoading.hideLoading();
            toast.error(
              "Selected OS image is not compatible with the selected application. Choose an allowed image.",
            );
            return;
          }
        }
      }
      if (
        selectedStackScript &&
        Array.isArray(selectedStackScript.user_defined_fields)
      ) {
        const missing = (selectedStackScript.user_defined_fields || []).filter(
          (f: any) => {
            const val = stackscriptData[f.name];
            return val === undefined || val === null || String(val).trim() === "";
          },
        );
        if (missing.length > 0) {
          const first = missing[0];
          mobileLoading.hideLoading();
          toast.critical(`Please fill required field: ${first.label || first.name}`);
          return;
        }
      }

      const imageToUse = createForm.image;

      const body: any = {
        provider_id: createForm.provider_id,
        provider_type: createForm.provider_type,
        label: createForm.label,
        type: createForm.type,
        region: createForm.region,
        image: imageToUse,
        rootPassword: createForm.rootPassword,
        sshKeys: createForm.sshKeys,
        backups: createForm.backups,
        backup_frequency:
          createForm.backup_frequency ||
          (createForm.backups ? "weekly" : "none"),
        privateIP: createForm.privateIP,
        reservedIpId: createForm.reservedIpId || undefined,
        ...checkoutPayload(checkoutAdjustments),
      };

      body.stackscriptId = selectedStackScript?.id || undefined;
      body.stackscriptData = selectedStackScript ? stackscriptData : undefined;

      // Update loading state for VPS creation
      mobileLoading.updateProgress(33, "Step 2 of 3: Provisioning your server");

      let payload: any;
      try {
        payload = await apiClient.post("/vps", body);
      } catch (err: any) {
        payload = err.data || {};
        mobileLoading.hideLoading();

        // Helper to check if error is password-related
        const isPasswordError = (code: string, message: string): boolean => {
          return (
            code === "PASSWORD_TOO_WEAK" ||
            (message &&
              (message.toLowerCase().includes("password") &&
                (message.toLowerCase().includes("strength") ||
                  message.toLowerCase().includes("complexity") ||
                  message.includes("did not meet") ||
                  message.includes("root_pass"))))
          );
        };

        const errorMessage = payload.error || err.message || "";
        const errorCode = payload.code || "";

        // Handle password strength errors with special UX - keep modal open and show helpful message
        if (isPasswordError(errorCode, errorMessage)) {
          toast.critical(
            "Password does not meet strength requirements. Use at least 8 characters with uppercase, lowercase, numbers, and special characters.",
          );
          // Keep modal open - user stays on finalize step to update password
          return;
        }

        // Handle specific error codes with better user feedback
        if (payload.code === "INSUFFICIENT_BALANCE") {
          toast.critical(
            `Insufficient wallet balance — need ${
              payload.required != null
                ? formatLedgerHourly(payload.required)
                : "unknown"
            }, have ${
              payload.available != null
                ? formatLedgerHourly(payload.available)
                : "unknown"
            }`,
          );
        } else if (payload.code === "WALLET_NOT_FOUND") {
          toast.critical(
            "No wallet found for your organization. Please contact support.",
          );
        } else if (payload.code === "WALLET_CHECK_FAILED") {
          toast.critical(
            "Failed to verify wallet balance. Please try again.",
          );
        } else if (
          payload.code === "RESERVED_IP_GONE" ||
          payload.code === "RESERVED_IP_NOT_APPLIED"
        ) {
          // The selected reserved IP no longer exists / wasn't applied at the
          // provider. Reset the selection so the user isn't stuck on a dead IP.
          setCreateForm({ reservedIpId: undefined });
          toast.errorDescribed(
            "Reserved IP unavailable",
            payload.error ||
              (payload.code === "RESERVED_IP_GONE"
                ? "This reserved IP is no longer available and has been released. Choose another or use automatic assignment."
                : "The provider did not assign the selected reserved IP. No VPS was created. Try again or use automatic assignment."),
          );
        } else {
          toast.errorDescribed(
            "Failed to create VPS",
            errorMessage || "Unknown error",
          );
        }
        return;
      }

      mobileLoading.updateProgress(100, "✓ VPS created successfully!");

      // Brief delay to show completion before hiding loading
      setTimeout(() => {
        mobileLoading.hideLoading();
      }, 1500);

      // VPS creation successful - show appropriate message based on billing status
      if (payload.billing?.success) {
        toast.successDescribed(
          `VPS "${createForm.label}" created`,
          payload.billing.message || "Initial billing applied.",
        );
      } else {
        toast.warningDescribed(
          `VPS "${createForm.label}" created`,
          `${
            payload.billing?.message || "initial billing failed"
          }. You will be billed hourly as normal.`,
        );
      }

      // Refresh list from server to reflect new instance (silent)
      await loadInstances({ background: true });

      // Handle form submission (clears saved data)
      handleFormSubmit();

      setShowCreateModal(false);
      setCreateStep(1);
      setSelectedStackScript(null);
      setStackscriptData({});
      setCheckoutAdjustments(EMPTY_CHECKOUT_ADJUSTMENTS);
    } catch (error) {
      console.error("Failed to create VPS instance:", error);
      mobileLoading.hideLoading();
      toast.error("Failed to create VPS instance");
    }
  };

  const totalMonthlySpend = useMemo(
    () =>
      instances
        .reduce((sum, instance) => sum + (instance.pricing?.monthly ?? 0), 0),
    [instances],
  );

  const filteredInstances = useMemo(() => {
    return instances.filter((instance) => {
      const needle = searchTerm.trim().toLowerCase();
      const regionLabel = (
        instance.regionLabel ||
        regionOptions.find((region) => region.id === instance.region)?.label ||
        instance.region
      ).toLowerCase();
      const haystacks = [
        instance.label.toLowerCase(),
        (instance.ipv4[0] ?? "").toLowerCase(),
        regionLabel,
      ];

      let matchesSearch = true;
      if (needle.length > 0) {
        switch (searchOperator) {
          case "not_contains":
            matchesSearch = haystacks.every((h) => !h.includes(needle));
            break;
          case "starts_with":
            matchesSearch = haystacks.some((h) => h.startsWith(needle));
            break;
          case "ends_with":
            matchesSearch = haystacks.some((h) => h.endsWith(needle));
            break;
          case "is":
            matchesSearch = haystacks.some((h) => h === needle);
            break;
          case "contains":
          default:
            matchesSearch = haystacks.some((h) => h.includes(needle));
            break;
        }
      }

      let matchesStatus = true;
      if (statusFilter !== "all") {
        matchesStatus =
          statusOperator === "is_not"
            ? instance.status !== statusFilter
            : instance.status === statusFilter;
      }

      let matchesRegion = true;
      if (selectedRegionFilters.length > 0) {
        const inSet = selectedRegionFilters.includes(instance.region);
        matchesRegion =
          regionOperator === "is_not_any_of" ? !inSet : inSet;
      }

      return matchesSearch && matchesStatus && matchesRegion;
    });
  }, [
    instances,
    searchTerm,
    searchOperator,
    statusFilter,
    statusOperator,
    selectedRegionFilters,
    regionOperator,
    regionOptions,
  ]);

  // Filter plans based on selected provider
  const filteredProviderPlans = useMemo(() => {
    if (!createForm.provider_id) {
      return providerPlans;
    }
    return providerPlans.filter(
      (plan) =>
        !plan.provider_id || plan.provider_id === createForm.provider_id,
    );
  }, [providerPlans, createForm.provider_id]);

  const availableCategories = useMemo(() => {
    const categories = new Set<OriginalCategory>();
    filteredProviderPlans.forEach((plan: any) => {
      const typeClass = plan?.type_class as OriginalCategory | undefined;
      if (typeClass && VALID_ORIGINAL_CATEGORIES.includes(typeClass)) {
        categories.add(typeClass);
      }
    });
    return categories;
  }, [filteredProviderPlans]);

  const categoryOptions = useMemo(
    () =>
      CATEGORY_DISPLAY_ORDER.filter(
        (category) =>
          VALID_ORIGINAL_CATEGORIES.includes(category) &&
          availableCategories.has(category),
      ).map((category) => {
        const mapping = enabledCategoryMappings?.find(
          (item) => item.original_category === category,
        );
        const label = mapping?.custom_name || DEFAULT_CATEGORY_LABELS[category];
        const description =
          mapping?.custom_description || DEFAULT_CATEGORY_DESCRIPTIONS[category];

        return {
          value: category,
          label,
          description,
          meta: CATEGORY_VARIANT_LABELS[category],
          keywords: [category, CATEGORY_VARIANT_LABELS[category], label],
          icon: <Layers3 className="h-4 w-4 text-muted-foreground" />,
        };
      }),
    [availableCategories, enabledCategoryMappings],
  );

  const selectedCategoryOption = categoryOptions.find(
    (option) => option.value === createForm.type_class,
  );
  const categoryAvailabilityNote = getCategoryAvailabilityNote(createForm.type_class);
  const categoryHelperText = selectedCategoryOption
    ? `${selectedCategoryOption.description}${categoryAvailabilityNote ? ` ${categoryAvailabilityNote}` : ""}`
    : undefined;
  const normalizedCategorySearch = categorySearch.trim().toLowerCase();
  const filteredCategoryOptions = useMemo(
    () =>
      categoryOptions.filter((option) => {
        if (!normalizedCategorySearch) {
          return true;
        }

        const haystack = [
          option.label,
          option.description,
          option.meta,
          ...(option.keywords ?? []),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();

        return haystack.includes(normalizedCategorySearch);
      }),
    [categoryOptions, normalizedCategorySearch],
  );

  const selectedType = providerPlans.find((type) => type.id === createForm.type);
  const selectedCreateRegion = createRegionOptions.find(
    (region) => region.id === createForm.region,
  );


  // Multi-step modal helpers
  const { currentDisplayStep, totalDisplaySteps } = useMemo(() => {
    const display = getCurrentStepDisplay(createStep, activeSteps);
    if (display) {
      return {
        currentDisplayStep: display.stepNumber,
        totalDisplaySteps: display.totalSteps,
      };
    }

    const fallbackTotal = activeSteps.length > 0 ? activeSteps.length : 4;
    const fallbackIndex = activeSteps.findIndex(
      (step) => step.originalStepNumber === createStep,
    );
    const fallbackStep =
      fallbackIndex >= 0
        ? fallbackIndex + 1
        : Math.min(createStep, fallbackTotal);

    return {
      currentDisplayStep: fallbackStep,
      totalDisplaySteps: fallbackTotal,
    };
  }, [createStep, activeSteps]);
  const canProceed = useMemo(() => {
    if (createStep === 1)
      return Boolean(
        createForm.provider_id &&
        createForm.label &&
        createForm.type_class,
      );
    if (createStep === 2) return Boolean(createForm.region);
    if (createStep === 3) return Boolean(createForm.type);
    if (createStep === 6) return Boolean(createForm.image);
    return true;
  }, [
    createStep,
    createForm.provider_id,
    createForm.label,
    createForm.type_class,
    createForm.type,
    createForm.region,
    createForm.image,
  ]);

  const canNavigateToStep = useCallback(
    (targetStep: number) => {
      const hasLabelAndCategory = Boolean(
        createForm.provider_id && createForm.label && createForm.type_class,
      );
      const hasRegion = Boolean(createForm.region);
      const hasPlan = Boolean(createForm.type);
      const hasImage = Boolean(createForm.image);

      if (targetStep <= 1) return true;
      if (targetStep === 2) return hasLabelAndCategory;
      if (targetStep === 3) return hasLabelAndCategory && hasRegion;
      if (targetStep >= 4 && targetStep <= 6) {
        return hasLabelAndCategory && hasRegion && hasPlan;
      }
      return hasLabelAndCategory && hasRegion && hasPlan && hasImage;
    },
    [
      createForm.provider_id,
      createForm.label,
      createForm.type_class,
      createForm.region,
      createForm.type,
      createForm.image,
    ],
  );

  const handleNext = () => {
    const nextStep = getNextStep(createStep, activeSteps);
    if (nextStep !== null) {
      setCreateStep(nextStep);
    }
  };

  const handleBack = () => {
    const prevStep = getPreviousStep(createStep, activeSteps);
    if (prevStep !== null) {
      setCreateStep(prevStep);
    }
  };

  // Get dynamic step information from active steps configuration
  const getStepInfo = (originalStepNumber: number) => {
    const stepConfig = activeSteps.find(
      (s) => s.originalStepNumber === originalStepNumber,
    );
    return stepConfig || null;
  };

  const creationSteps = [
    {
      id: "plan-label",
      title: getStepInfo(1)?.title || "Label & Category",
      description:
        getStepInfo(1)?.description ||
        "Configure the server label and server category before provisioning.",
      content: (
        <div className="space-y-4">
          <div className="space-y-4">
            {providerOptions.length > 1 && (
              <ProviderSelector
                value={createForm.provider_id}
                onChange={(providerId: string, providerType: ProviderType) => {
                  setCreateForm({
                    provider_id: providerId,
                    provider_type: providerType,
                    type: "",
                    region: "",
                    type_class: "nanode",
                  });
                  setCreateStep(1);
                }}
                disabled={false}
              />
            )}
            <div>
              <label className="block text-sm font-medium text-muted-foreground mb-2">
                Label *{" "}
                <span className="text-xs text-muted-foreground/70">
                  (auto-generated)
                </span>
              </label>
              <input
                type="text"
                value={createForm.label}
                readOnly
                disabled
                className="w-full px-4 py-3 min-h-[48px] border bg-muted text-muted-foreground placeholder:text-muted-foreground cursor-not-allowed text-base"
                placeholder="Generating unique label..."
              />
              <p className="mt-1 text-xs text-muted-foreground">
                A unique server name is automatically generated for you.
              </p>
            </div>
            {createForm.provider_id && (
              <div>
                <label className="block text-sm font-medium text-muted-foreground mb-2">
                  Category *
                </label>
                <p className="text-sm text-muted-foreground mb-3">
                  Choose the type of server that best fits your workload
                </p>
                <div className="relative mb-3">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={categorySearch}
                    onChange={(event) => setCategorySearch(event.target.value)}
                    placeholder="Search categories by name or workload..."
                    className="pl-10"
                    aria-label="Search VPS categories"
                  />
                </div>
                <div className="space-y-3">
                  {filteredCategoryOptions.map((option) => {
                    const isSelected = option.value === createForm.type_class;

                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => {
                          setCreateForm({
                            type_class: option.value,
                            type: "",
                            region: "",
                          });
                        }}
                        className={`w-full rounded-lg border border-border p-4 text-left transition-colors ${
                          isSelected
                            ? "border-primary bg-primary/10"
                            : "border-border bg-card hover:border-primary/40 hover:bg-muted/40"
                        }`}
                        aria-pressed={isSelected}
                      >
                        <div className="flex items-start gap-3">
                          <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted/70">
                            {option.icon ?? <Layers3 className="h-4 w-4 text-muted-foreground" />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block">
                              <span className="truncate font-medium text-foreground">
                                {option.label}
                              </span>
                            </span>
                            {option.description && (
                              <span className="mt-1 block text-sm text-muted-foreground">
                                {option.description}
                              </span>
                            )}
                          </span>
                          <Check
                            className={`mt-1 h-4 w-4 shrink-0 ${
                              isSelected ? "opacity-100 text-primary" : "opacity-0"
                            }`}
                          />
                        </div>
                      </button>
                    );
                  })}
                  {filteredCategoryOptions.length === 0 && (
                    <div className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
                      No categories match your search.
                    </div>
                  )}
                </div>
                {categoryHelperText && (
                  <p className="mt-3 text-xs text-muted-foreground">
                    {categoryHelperText}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      ),
    },
    {
      id: "region",
      title: getStepInfo(2)?.title || "Choose Region",
      description:
        getStepInfo(2)?.description ||
        "Select the datacenter location for your VPS.",
      content: (
        <div className="space-y-4">
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              Select the datacenter location for your VPS
              {createForm.type_class === "premium" && " • Premium plans only available in regions with Premium capability"}
              {createForm.type_class === "gpu" && " • GPU plans only available in regions with GPU capability"}
            </p>
            {selectedCategoryOption && (
              <div className="inline-flex items-center rounded-full border border-border/70 bg-muted/40 px-3 py-1 text-xs text-muted-foreground">
                Category: <span className="ml-1 font-medium text-foreground">{selectedCategoryOption.label}</span>
              </div>
            )}
          </div>
          <RegionAccordionSelect
            regions={createRegionOptions}
            selectedRegion={createForm.region}
            onSelect={(regionId) =>
              setCreateForm({
                region: regionId,
                type: createForm.region === regionId ? createForm.type : "",
                reservedIpId:
                  createForm.region === regionId
                    ? createForm.reservedIpId
                    : undefined,
              })
            }
            loading={createRegionsLoading}
            error={createRegionsError}
          />
          {selectedCreateRegion && (
            <p className="text-xs text-muted-foreground">
              Selected region: {selectedCreateRegion.label}
            </p>
          )}
        </div>
      ),
    },
    {
      id: "plan",
      title: getStepInfo(3)?.title || "Choose Plan",
      description:
        getStepInfo(3)?.description ||
        "Pick the plan size for the selected category and region.",
      content: (
        <div className="space-y-4">
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              Available plans for your selected category and region
            </p>
            <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
              {selectedCategoryOption && (
                <span className="rounded-full border border-border/70 bg-muted/40 px-3 py-1">
                  Category: <span className="font-medium text-foreground">{selectedCategoryOption.label}</span>
                </span>
              )}
              {selectedCreateRegion && (
                <span className="rounded-full border border-border/70 bg-muted/40 px-3 py-1">
                  Region: <span className="font-medium text-foreground">{selectedCreateRegion.label}</span>
                </span>
              )}
            </div>
          </div>
          <PlanAccordionSelect
            plans={filteredProviderPlans as VPSPlan[]}
            selectedPlanId={createForm.type}
            onSelect={(planId) => setCreateForm({ type: planId })}
          />
          <PlanSummary plan={selectedType as VPSPlan | null} />
        </div>
      ),
    },
    {
      id: "deployments",
      title: getStepInfo(4)?.title || "1-Click Deployments",
      description:
        getStepInfo(4)?.description ||
        "Optionally provision with a StackScript or continue without one.",
      content: (
        <CreateVPSSteps
          step={2}
          providerType={createForm.provider_type}
          formData={createForm}
          onFormChange={setCreateForm}
          linodeStackScripts={providerStackScripts}
          selectedStackScript={selectedStackScript}
          onStackScriptSelect={setSelectedStackScript}
          stackscriptData={stackscriptData}
          onStackScriptDataChange={setStackscriptData}
          allowedImagesDisplay={allowedImagesDisplay}
        />
      ),
    },
  ];

  if (deploymentConfigRequired) {
    creationSteps.push({
      id: "deployment-config",
      title: getStepInfo(5)?.title || "App Configuration",
      description:
        getStepInfo(5)?.description ||
        "Provide required credentials for the selected StackScript.",
      content: (
        <CreateVPSSteps
          step={3}
          providerType={createForm.provider_type}
          formData={createForm}
          onFormChange={setCreateForm}
          linodeStackScripts={providerStackScripts}
          selectedStackScript={selectedStackScript}
          onStackScriptSelect={setSelectedStackScript}
          stackscriptData={stackscriptData}
          onStackScriptDataChange={setStackscriptData}
          allowedImagesDisplay={allowedImagesDisplay}
        />
      ),
    });
  }

  creationSteps.push(
    {
      id: "os",
      title: getStepInfo(6)?.title || "Operating System",
      description:
        getStepInfo(6)?.description ||
        "Pick the base operating system for this VPS.",
      content: (
        <CreateVPSSteps
          step={4}
          providerType={createForm.provider_type}
          formData={createForm}
          onFormChange={setCreateForm}
          effectiveOsGroups={effectiveOsGroups}
          selectedOSGroup={selectedOSGroup}
          onOSGroupSelect={setSelectedOSGroup}
          selectedOSVersion={selectedOSVersion}
          onOSVersionSelect={(key, version) =>
            setSelectedOSVersion((prev) => ({ ...prev, [key]: version }))
          }
        />
      ),
    },
    {
      id: "finalize",
      title: getStepInfo(7)?.title || "Finalize & Review",
      description:
        getStepInfo(7)?.description ||
        "Set credentials and optional add-ons before provisioning.",
      content: (
        <CreateVPSSteps
          step={5}
          providerType={createForm.provider_type}
          formData={createForm}
          onFormChange={setCreateForm}
          checkoutAdjustments={checkoutAdjustments}
          onCheckoutChange={setCheckoutAdjustments}
        />
      ),
    },
  );

  const stackFooter = (
    <div className="flex items-center justify-between">
      <Button
        type="button"
        variant="outline"
        size="lg"
        className="touch-manipulation"
        onClick={() => requestClose("cancel")}
        aria-label="Cancel VPS creation"
      >
        Cancel
      </Button>
      <div className="flex items-center space-x-3">
        {currentDisplayStep > 1 && (
          <Button
            onClick={handleBack}
            variant="secondary"
            size="lg"
            className="touch-manipulation"
          >
            Back
          </Button>
        )}
        {currentDisplayStep < totalDisplaySteps && (
          <Button
            onClick={handleNext}
            disabled={!canProceed}
            variant={canProceed ? "default" : "secondary"}
            size="lg"
            className="touch-manipulation"
          >
            Next
          </Button>
        )}
        {currentDisplayStep === totalDisplaySteps && (
          <Button
            onClick={handleCreateInstance}
            variant="default"
            size="lg"
            className="touch-manipulation"
          >
            Create VPS
          </Button>
        )}
      </div>
    </div>
  );
  const isCreateWizardVisible =
    showCreateModal && !mobileLoading.isLoading;

  if (initialLoading) {
    return (
      <div className="space-y-6">
        {/* Skeleton header */}
        <div className="space-y-3">
          <Skeleton className="h-5 w-20 rounded-md" />
          <Skeleton className="h-9 w-48" />
          <Skeleton className="h-4 w-72" />
          <Skeleton className="h-4 w-32" />
        </div>
        {/* Skeleton stats row — mirrors VpsListStats card structure */}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="rounded-lg border border-border border-l-2 border-l-primary/40 bg-card p-4 space-y-4"
            >
              <Skeleton className="h-4 w-24 rounded-md" />
              <div className="space-y-2.5">
                <Skeleton className="h-7 w-20 rounded-md" />
                <Skeleton className="h-px w-full" />
                <Skeleton className="h-3 w-32 rounded-md" />
              </div>
            </div>
          ))}
        </div>
        {/* Skeleton toolbar — filter trigger + Launch */}
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-8 w-24 rounded-lg" />
          <Skeleton className="h-8 w-32 rounded-lg" />
        </div>
        {/* Skeleton table */}
        <Card className="border-l-2 border-l-primary/40">
          <CardContent className="p-0">
            <div className="divide-y divide-border">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="flex items-center justify-between p-4">
                  <div className="flex items-center gap-3">
                    <Skeleton className="h-4 w-4" />
                    <Skeleton className="h-4 w-32" />
                  </div>
                  <div className="flex items-center gap-4">
                    <Skeleton className="h-5 w-16 rounded-md" />
                    <Skeleton className="h-4 w-20" />
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-4 w-20" />
                    <Skeleton className="h-8 w-8" />
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <>
      {/* Mobile loading overlay */}
      <MobileLoading
        isLoading={mobileLoading.isLoading}
        title={mobileLoading.title}
        description={mobileLoading.description}
        progress={mobileLoading.progress}
      />

      <div className="space-y-6">
      {/* Page Header */}
      <PageHero
        description="Provision, search, and manage your virtual servers from one place."
        decoration={
          <div className="absolute right-0 top-0 h-full w-1/3 opacity-5">
            <Server className="absolute right-10 top-10 h-32 w-32 rotate-12" />
          </div>
        }
      />

      {/* Stats row — ReUI Frame + FramePanel, density from @reui c-card-15 */}
      <VpsListStats
        instances={instances}
        filteredCount={filteredInstances.length}
        totalMonthlySpend={totalMonthlySpend}
      />

      {/* Bulk Actions Toolbar — @reui button-group composition */}
      <VpsBulkActionBar
        selectedInstances={selectedInstances}
        onAction={handleBulkAction}
        onClear={() => {
          setSelectedInstances([]);
          setSelectedRowSelection({});
        }}
      />

      {/* Unified toolbar — @reui Filters (c-filters-7) + Launch */}
      <VpsListToolbar
        regionOptions={regionOptions}
        filters={listFilters}
        onFiltersChange={setListFilters}
        onLaunch={openCreateModal}
      />

      {/* VPS Instances — empty state or table */}
      {instances.length === 0 ? (
        <Empty className="border-0 border-solid border-l-2 border-l-primary/40 ring-1 ring-foreground/10 bg-card py-14">
          <EmptyHeader>
            <EmptyMedia>
              <IconStack aria-hidden="true" className="text-primary h-24 w-22">
                <Server className="text-primary size-5" />
              </IconStack>
            </EmptyMedia>
            <EmptyTitle>No VPS instances found</EmptyTitle>
            <EmptyDescription>
              Provision your first virtual server to see it appear here.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={openCreateModal} size="sm">
              <Plus className="mr-2 h-4 w-4" />
              Launch VPS
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <VpsInstancesTable
          instances={filteredInstances}
          allowedRegions={allowedRegions}
          onAction={handleInstanceAction}
          onCopy={copyToClipboard}
          onSelectionChange={setSelectedInstances}
          rowSelection={selectedRowSelection}
          onRowSelectionChange={setSelectedRowSelection}
          isLoading={false}
        />
      )}

      <DialogStack
        open={isCreateWizardVisible}
        onOpenChange={(isOpen) => {
          if (isOpen) {
            ensureCreateLabel();
            setShowCreateModal(true);
            return;
          }
          // Closing (X / Esc / outside click). Intercept so the
          // unsaved-changes prompt can take over before the modal
          // actually closes.
          requestClose("close");
        }}
        steps={creationSteps.filter((step) =>
          activeSteps.some((activeStep) => activeStep.id === step.id),
        )}
        activeStep={activeSteps.findIndex(
          (s) => s.originalStepNumber === createStep,
        )}
        onStepChange={(index) => {
          const step = activeSteps[index];
          if (step) {
            if (!canNavigateToStep(step.originalStepNumber)) {
              toast.error("Complete the earlier VPS setup steps first.");
              return;
            }
            setCreateStep(step.originalStepNumber);
          }
        }}
        title="Create New VPS Instance"
        description={
          lastSaved
            ? `Provision a VPS using our guided setup. Auto-saved ${new Date(
                lastSaved,
              ).toLocaleTimeString()}`
            : "Provision a VPS using our guided setup."
        }
        footer={stackFooter}
        mobileLayout={
          optimizedSettings.enableAnimations ? "adaptive" : "fullscreen"
        }
        touchOptimized={true}
      />

      <AlertDialog
        open={closeConfirm !== null}
        onOpenChange={(open) => {
          if (!open) handleKeepEditing();
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Save your VPS setup?</AlertDialogTitle>
            <AlertDialogDescription>
              You've made changes to this VPS setup. Save the draft to pick
              up where you left off, discard the changes, or keep editing.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="sm:justify-center">
            <AlertDialogCancel onClick={handleKeepEditing}>
              Keep editing
            </AlertDialogCancel>
            <Button
              variant="outline"
              onClick={handleDiscardAndClose}
            >
              Discard
            </Button>
            <AlertDialogAction onClick={handleSaveAndClose}>
              Save & close
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {deleteModal.open && (
        <div className="fixed inset-0 bg-black/50 dark:bg-black/75 overflow-y-auto h-full w-full z-50">
          <div className="relative top-20 mx-auto p-5 border w-full max-w-lg rounded-lg bg-card">
            <div className="mt-3">
              <h3 className="text-lg font-medium text-foreground mb-4">
                Confirm Delete
              </h3>
              <p className="text-sm text-muted-foreground">
                To confirm deletion, type the server name exactly:
              </p>
              <div className="mt-2 flex items-center space-x-2">
                <p className="text-sm font-mono px-2 py-1 bg-secondary text-foreground rounded">
                  {deleteModal.label}
                </p>
                <button
                  onClick={() => copyToClipboard(deleteModal.label)}
                  className="p-3 min-h-[44px] min-w-[44px] text-muted-foreground hover:text-foreground active:text-foreground focus:outline-none focus:ring-2 focus:ring-primary rounded-md touch-manipulation transition-colors duration-200"
                  title="Copy server name"
                  aria-label="Copy server name to clipboard"
                >
                  <Copy className="h-4 w-4" />
                </button>
              </div>
              <form onSubmit={(e) => e.preventDefault()}>
                <div className="mt-4">
                  <label className="block text-sm font-medium text-muted-foreground mb-1">
                    Server name
                  </label>
                  <input
                    type="text"
                    value={deleteModal.input}
                    onChange={(e) =>
                      setDeleteModal((m) => ({
                        ...m,
                        input: e.target.value,
                        error: "",
                      }))
                    }
                    placeholder="Type the server name to confirm"
                    className="w-full px-4 py-3 min-h-[48px] border border-rounded-md bg-secondary text-foreground focus:outline-none focus:ring-2 focus:ring-red-500 text-base touch-manipulation"
                    autoComplete="off"
                    aria-label="Confirm server name for deletion"
                  />
                </div>

                <div className="mt-4">
                  <label className="block text-sm font-medium text-muted-foreground mb-1">
                    Account Password
                  </label>
                  <input
                    type="password"
                    value={deleteModal.password}
                    onChange={(e) =>
                      setDeleteModal((m) => ({
                        ...m,
                        password: e.target.value,
                        error: "",
                      }))
                    }
                    placeholder="Enter your account password"
                    className="w-full px-4 py-3 min-h-[48px] border border-rounded-md bg-secondary text-foreground focus:outline-none focus:ring-2 focus:ring-red-500 text-base touch-manipulation"
                    autoComplete="current-password"
                    aria-label="Enter account password to confirm deletion"
                  />
                </div>

                {user?.twoFactorEnabled && (
                  <div className="mt-4">
                    <label className="block text-sm font-medium text-muted-foreground mb-1">
                      Authenticator or backup code
                    </label>
                    <input
                      type="text"
                      value={deleteModal.twoFactorCode}
                      onChange={(e) =>
                        setDeleteModal((m) => ({
                          ...m,
                          twoFactorCode: e.target.value,
                          error: "",
                        }))
                      }
                      placeholder="6-digit or xxxx-xxxx"
                      className="w-full px-4 py-3 min-h-[48px] border border-rounded-md bg-secondary text-foreground focus:outline-none focus:ring-2 focus:ring-red-500 text-base touch-manipulation"
                      autoComplete="one-time-code"
                      aria-label="Enter authenticator or backup code to confirm deletion"
                    />
                  </div>
                )}
              </form>

              <div className="mt-4">
                <label className="flex items-center">
                  <input
                    type="checkbox"
                    checked={deleteModal.confirmCheckbox}
                    onChange={(e) =>
                      setDeleteModal((m) => ({
                        ...m,
                        confirmCheckbox: e.target.checked,
                        error: "",
                      }))
                    }
                    className="h-4 w-4 text-red-600 focus:ring-red-500 border rounded"
                  />
                  <span className="ml-2 text-sm text-muted-foreground">
                    I understand that this action cannot be undone and will
                    permanently delete the VPS and all its data.
                  </span>
                </label>
                {deleteModal.error && (
                  <p className="mt-2 text-sm text-red-600 dark:text-red-400">
                    {deleteModal.error}
                  </p>
                )}
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end space-y-3 sm:space-y-0 sm:space-x-3 mt-6">
                <button
                  onClick={() =>
                    setDeleteModal({
                      open: false,
                      id: "",
                      label: "",
                      input: "",
                      password: "",
                      twoFactorCode: "",
                      confirmCheckbox: false,
                      loading: false,
                      error: "",
                    })
                  }
                  className="px-6 py-3 min-h-[48px] border border-rounded-md text-sm font-medium text-muted-foreground bg-secondary hover:bg-secondary/80 active:bg-secondary/90 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary touch-manipulation transition-colors duration-200"
                  disabled={deleteModal.loading}
                  aria-label="Cancel deletion"
                >
                  Cancel
                </button>
                <button
                  onClick={confirmDeleteInstance}
                  disabled={
                    deleteModal.loading ||
                    deleteModal.input.trim() !== deleteModal.label.trim() ||
                    !deleteModal.password.trim() ||
                    (Boolean(user?.twoFactorEnabled) &&
                      !deleteModal.twoFactorCode.trim()) ||
                    !deleteModal.confirmCheckbox
                  }
                  className={`px-6 py-3 min-h-[48px] border border-transparent rounded-md shadow-sm text-sm font-medium text-white touch-manipulation transition-colors duration-200 ${
                    deleteModal.input.trim() === deleteModal.label.trim() &&
                    deleteModal.password.trim() &&
                    (!user?.twoFactorEnabled ||
                      Boolean(deleteModal.twoFactorCode.trim())) &&
                    deleteModal.confirmCheckbox
                      ? "bg-red-600 hover:bg-red-700 active:bg-red-800"
                      : "bg-red-400 cursor-not-allowed"
                  }`}
                  aria-label="Confirm server deletion"
                >
                  {deleteModal.loading ? "Deleting..." : "Delete Server"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Delete Modal */}
      <BulkDeleteModal
        isOpen={showBulkDeleteModal}
        onClose={() => setShowBulkDeleteModal(false)}
        onConfirm={handleBulkDelete}
        selectedInstances={selectedInstances}
        isLoading={bulkDeleteLoading}
        requiresTwoFactor={Boolean(user?.twoFactorEnabled)}
      />
</div>
    </>
  );
};

export default VPS;
