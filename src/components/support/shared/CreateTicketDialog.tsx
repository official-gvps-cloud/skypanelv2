import React, { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import Pagination from "@/components/ui/Pagination";
import { cn } from "@/lib/utils";
import { TicketCategory, TicketPriority, type TicketDepartment } from "@/types/support";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Container,
  Globe,
  Loader2,
  Server,
  Shield,
  Sparkles,
} from "lucide-react";
import { useTicketDepartments } from "@/hooks/useSupportTickets";

/** A hosting subscription the customer can attach, as returned by GET /hosting/services. */
export interface HostingServiceOption {
  id: string;
  domain: string;
  plan_name?: string | null;
  status?: string | null;
}

/** An App Platform server the customer can attach. */
export interface PlatformServerOption {
  id: string;
  label: string;
  hostname?: string | null;
}

type ServiceKind = "none" | "vps" | "hosting" | "platform";

interface CreateTicketDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (data: CreateTicketData) => Promise<void>;
  vpsInstances?: Array<{ id: string; label: string }>;
  vpsEnabled?: boolean;
  hostingServices?: HostingServiceOption[];
  hostingEnabled?: boolean;
  platformServers?: PlatformServerOption[];
  platformEnabled?: boolean;
  isLoading?: boolean;
  prefilled?: {
    subject?: string;
    description?: string;
    category?: string;
  };
}

export interface CreateTicketData {
  subject: string;
  description: string;
  priority: TicketPriority;
  category: TicketCategory;
  vpsId?: string;
  /** Enhance hosting subscription. Mutually exclusive with VPS / App Platform. */
  hostingSubscriptionId?: string;
  /** App Platform server. Mutually exclusive with VPS / hosting. */
  platformServerId?: string;
  departmentId?: string;
}

const BASE_STEPS = [
  { id: "details", label: "Issue Details", description: "Define the request" },
  { id: "service", label: "Service Context", description: "Attach a service" },
  { id: "review", label: "Review & Send", description: "Add final detail" },
] as const;

/**
 * The Service Context step appears when any product is enabled.
 */
function buildSteps(showVps: boolean, showHosting: boolean, showPlatform: boolean) {
  if (!showVps && !showHosting && !showPlatform) {
    return [BASE_STEPS[0], { ...BASE_STEPS[2], id: "review" as const }];
  }
  return [BASE_STEPS[0], { ...BASE_STEPS[1], description: "Attach one service" }, BASE_STEPS[2]];
}

export const CATEGORY_OPTIONS: Array<{ value: TicketCategory; label: string; description: string }> = [
  { value: "general", label: "General Inquiry", description: "Questions, guidance, or account help." },
  { value: "technical", label: "Technical Issue", description: "Problems with services, networking, or access." },
  { value: "billing", label: "Billing & Payments", description: "Invoices, balances, or payment concerns." },
  { value: "feature_request", label: "Feature Request", description: "Ideas that would improve your workflow." },
];

export const PRIORITY_OPTIONS: Array<{ value: TicketPriority; label: string; description: string }> = [
  { value: "low", label: "Low", description: "A general question or non-urgent request." },
  { value: "medium", label: "Medium", description: "A normal issue that needs support attention." },
  { value: "high", label: "High", description: "Important functionality is degraded or blocked." },
  { value: "urgent", label: "Urgent", description: "A major outage or service-down scenario." },
];

const SERVICES_PER_PAGE = 8;

/** Must match `api/routes/support.ts` POST /tickets validators */
const MIN_SUBJECT_LENGTH = 3;
const MIN_DESCRIPTION_LENGTH = 10;

/** Popover / Select content is portaled under `body`, so Dialog treats it as "outside" unless we opt out. */
function isRadixPortaledPickerTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest("[data-radix-popper-content-wrapper]") ||
      target.closest("[data-radix-select-content]"),
  );
}

export const CreateTicketDialog: React.FC<CreateTicketDialogProps> = ({
  open,
  onOpenChange,
  onSubmit,
  vpsInstances = [],
  vpsEnabled = true,
  hostingServices = [],
  hostingEnabled = false,
  platformServers = [],
  platformEnabled = false,
  isLoading = false,
  prefilled,
}) => {
  const [data, setData] = useState<CreateTicketData>({
    subject: "",
    description: "",
    priority: "medium",
    category: "general",
    vpsId: undefined,
    hostingSubscriptionId: undefined,
    platformServerId: undefined,
    departmentId: undefined,
  });
  const [serviceKind, setServiceKind] = useState<ServiceKind>("none");
  const [currentStep, setCurrentStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [resourcePickerOpen, setResourcePickerOpen] = useState(false);
  const [resourceSearch, setResourceSearch] = useState("");
  const [resourcePage, setResourcePage] = useState(1);
  const { data: departmentData } = useTicketDepartments(false);
  const departments = useMemo(
    () => departmentData ?? ([] as TicketDepartment[]),
    [departmentData],
  );

  const busy = isLoading || submitting;
  const subjectReady = data.subject.trim().length >= MIN_SUBJECT_LENGTH;
  const descriptionReady = data.description.trim().length >= MIN_DESCRIPTION_LENGTH;

  const showVps = vpsEnabled;
  const showHosting = hostingEnabled;
  const showPlatform = platformEnabled;
  const steps = useMemo(
    () => buildSteps(showVps, showHosting, showPlatform),
    [showVps, showHosting, showPlatform],
  );
  const hasServiceStep = steps.length === 3;

  const filteredVps = useMemo(() => {
    const query = resourceSearch.trim().toLowerCase();
    if (!query) return vpsInstances;
    return vpsInstances.filter((instance) => instance.label.toLowerCase().includes(query));
  }, [resourceSearch, vpsInstances]);

  const filteredHosting = useMemo(() => {
    const query = resourceSearch.trim().toLowerCase();
    if (!query) return hostingServices;
    return hostingServices.filter(
      (service) =>
        service.domain.toLowerCase().includes(query) ||
        (service.plan_name || "").toLowerCase().includes(query),
    );
  }, [resourceSearch, hostingServices]);

  const filteredPlatform = useMemo(() => {
    const query = resourceSearch.trim().toLowerCase();
    if (!query) return platformServers;
    return platformServers.filter(
      (server) =>
        server.label.toLowerCase().includes(query) ||
        (server.hostname || "").toLowerCase().includes(query),
    );
  }, [resourceSearch, platformServers]);

  const selectedVps = useMemo(
    () => vpsInstances.find((instance) => instance.id === data.vpsId),
    [data.vpsId, vpsInstances],
  );
  const selectedHosting = useMemo(
    () => hostingServices.find((s) => s.id === data.hostingSubscriptionId),
    [data.hostingSubscriptionId, hostingServices],
  );
  const selectedPlatform = useMemo(
    () => platformServers.find((s) => s.id === data.platformServerId),
    [data.platformServerId, platformServers],
  );

  const resourceItems = useMemo(() => {
    if (serviceKind === "vps") {
      return filteredVps.map((item) => ({
        id: item.id,
        label: item.label,
        detail: undefined as string | undefined,
      }));
    }
    if (serviceKind === "hosting") {
      return filteredHosting.map((item) => ({
        id: item.id,
        label: item.domain,
        detail: item.plan_name || undefined,
      }));
    }
    if (serviceKind === "platform") {
      return filteredPlatform.map((item) => ({
        id: item.id,
        label: item.label,
        detail: item.hostname || undefined,
      }));
    }
    return [];
  }, [filteredHosting, filteredPlatform, filteredVps, serviceKind]);

  const paginatedResources = useMemo(() => {
    const start = (resourcePage - 1) * SERVICES_PER_PAGE;
    return resourceItems.slice(start, start + SERVICES_PER_PAGE);
  }, [resourceItems, resourcePage]);

  const selectedResourceId =
    serviceKind === "vps"
      ? data.vpsId
      : serviceKind === "hosting"
        ? data.hostingSubscriptionId
        : serviceKind === "platform"
          ? data.platformServerId
          : undefined;

  const selectedResourceLabel =
    serviceKind === "vps"
      ? selectedVps?.label
      : serviceKind === "hosting"
        ? selectedHosting
          ? `${selectedHosting.domain}${
              selectedHosting.plan_name ? ` (${selectedHosting.plan_name})` : ""
            }`
          : undefined
        : serviceKind === "platform"
          ? selectedPlatform?.label
          : undefined;

  const resourceListEmpty =
    serviceKind === "vps"
      ? vpsInstances.length === 0
      : serviceKind === "hosting"
        ? hostingServices.length === 0
        : serviceKind === "platform"
          ? platformServers.length === 0
          : true;

  useEffect(() => {
    if (open) {
      setData({
        subject: prefilled?.subject || "",
        description: prefilled?.description || "",
        priority: "medium",
        category: (prefilled?.category as TicketCategory) || "general",
        vpsId: undefined,
        hostingSubscriptionId: undefined,
        platformServerId: undefined,
        departmentId: undefined,
      });
      setServiceKind("none");
      setCurrentStep(0);
      setResourcePickerOpen(false);
      setResourceSearch("");
      setResourcePage(1);
    }
  }, [open, prefilled]);

  useEffect(() => {
    setResourcePage(1);
  }, [resourceSearch, serviceKind]);

  useEffect(() => {
    const totalPages = Math.max(1, Math.ceil(resourceItems.length / SERVICES_PER_PAGE));
    if (resourcePage > totalPages) {
      setResourcePage(totalPages);
    }
  }, [resourceItems.length, resourcePage]);

  const selectServiceKind = (kind: ServiceKind) => {
    setServiceKind(kind);
    setData((current) => ({
      ...current,
      vpsId: undefined,
      hostingSubscriptionId: undefined,
      platformServerId: undefined,
    }));
    setResourcePickerOpen(false);
    setResourceSearch("");
    setResourcePage(1);
  };

  const selectResource = (id: string | undefined) => {
    setData((current) => ({
      ...current,
      vpsId: serviceKind === "vps" ? id : undefined,
      hostingSubscriptionId: serviceKind === "hosting" ? id : undefined,
      platformServerId: serviceKind === "platform" ? id : undefined,
    }));
    setResourcePickerOpen(false);
  };

  const handleDialogChange = (nextOpen: boolean) => {
    if (busy) return;
    onOpenChange(nextOpen);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subjectReady || !descriptionReady || busy) return;

    setSubmitting(true);
    try {
      await onSubmit(data);
    } finally {
      setSubmitting(false);
    }
  };

  const nextStep = () => {
    if (currentStep === 0 && !subjectReady) return;
    setCurrentStep((step) => Math.min(step + 1, steps.length - 1));
  };

  const previousStep = () => {
    setCurrentStep((step) => Math.max(step - 1, 0));
  };

  const selectedCategory = CATEGORY_OPTIONS.find((option) => option.value === data.category);
  const selectedPriority = PRIORITY_OPTIONS.find((option) => option.value === data.priority);
  const selectedDepartment = departments.find((department) => department.id === data.departmentId);

  return (
    <Dialog open={open} onOpenChange={handleDialogChange}>
      <DialogContent
        className="overflow-hidden bg-background p-0 sm:max-w-3xl"
        onPointerDownOutside={(event) => {
          if (isRadixPortaledPickerTarget(event.target)) {
            event.preventDefault();
          }
        }}
        onInteractOutside={(event) => {
          if (isRadixPortaledPickerTarget(event.target)) {
            event.preventDefault();
          }
        }}
        onFocusOutside={(event) => {
          if (isRadixPortaledPickerTarget(event.target)) {
            event.preventDefault();
          }
        }}
      >
        <div className="relative">
          <div className="absolute inset-x-0 top-0 h-36 bg-transparent" />

          <DialogHeader className="relative gap-5 border-b border-border/60 px-6 py-6 sm:px-8">
            <div className="inline-flex w-fit items-center gap-2 rounded-full border border-primary/15 bg-background px-3 py-1 text-xs font-medium text-muted-foreground shadow-sm">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              Guided ticket workflow
            </div>

            <div className="space-y-2">
              <DialogTitle className="text-2xl font-semibold tracking-tight">
                New Support Ticket
              </DialogTitle>
              <DialogDescription className="max-w-2xl text-sm leading-relaxed">
                Create a ticket for your currently active organization. Add issue details,
                optionally link a service, then send a complete request to the support team.
              </DialogDescription>
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              {steps.map((step, index) => {
                const isActive = index === currentStep;
                const isComplete = index < currentStep;

                return (
                  <div
                    key={step.id}
                    className={cn(
                      "rounded-lg border px-4 py-3 text-left transition-colors",
                      isActive && "border-primary/30 bg-primary/10",
                      isComplete && "border-primary/20 bg-primary/5",
                      !isActive && !isComplete && "border-border bg-card"
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={cn(
                          "flex h-8 w-8 items-center justify-center rounded-full border text-xs font-semibold",
                          isActive && "border-primary/30 bg-primary text-primary-foreground",
                          isComplete && "border-primary/20 bg-primary/15 text-primary",
                          !isActive && !isComplete && "border-border bg-background text-muted-foreground"
                        )}
                      >
                        {isComplete ? <Check className="h-4 w-4" /> : index + 1}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground">{step.label}</p>
                        <p className="text-xs text-muted-foreground">{step.description}</p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
        </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-0">
            <div className="space-y-6 px-6 py-6 sm:px-8">
              {currentStep === 0 && (
                <div className="grid gap-5 lg:grid-cols-[1.35fr_0.95fr]">
                  <div className="space-y-5 rounded-lg border border-border bg-card p-5">
                    <div className="space-y-2">
                      <Label htmlFor="subject" className="text-sm font-medium">
                        Subject <span className="text-destructive">*</span>
                      </Label>
                      <Input
                        id="subject"
                        value={data.subject}
                        onChange={(e) => setData((current) => ({ ...current, subject: e.target.value }))}
                        placeholder="Brief summary of the issue"
                        className="h-11"
                        disabled={busy}
                        minLength={MIN_SUBJECT_LENGTH}
                      />
                      <p className="text-xs text-muted-foreground">
                        At least {MIN_SUBJECT_LENGTH} characters (required by support).
                      </p>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="category" className="text-sm font-medium">
                          Category
                        </Label>
                        <Select
                          value={data.category}
                          onValueChange={(value) =>
                            setData((current) => ({ ...current, category: value as TicketCategory }))
                          }
                          disabled={busy}
                        >
                          <SelectTrigger id="category" className="h-11">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {CATEGORY_OPTIONS.map((option) => (
                              <SelectItem key={option.value} value={option.value}>
                                {option.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="priority" className="text-sm font-medium">
                          Priority
                        </Label>
                        <Select
                          value={data.priority}
                          onValueChange={(value) =>
                            setData((current) => ({ ...current, priority: value as TicketPriority }))
                          }
                          disabled={busy}
                        >
                          <SelectTrigger id="priority" className="h-11">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {PRIORITY_OPTIONS.map((option) => (
                              <SelectItem key={option.value} value={option.value}>
                                {option.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    {departments.length > 0 && (
                      <div className="space-y-2">
                        <Label htmlFor="department" className="text-sm font-medium">
                          Department
                        </Label>
                        <Select
                          value={data.departmentId || "__none__"}
                          onValueChange={(value) =>
                            setData((current) => ({
                              ...current,
                              departmentId: value === "__none__" ? undefined : value,
                            }))
                          }
                          disabled={busy}
                        >
                          <SelectTrigger id="department" className="h-11">
                            <SelectValue placeholder="Optional queue" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__none__">No specific department</SelectItem>
                            {departments.map((department) => (
                              <SelectItem key={department.id} value={department.id}>
                                {department.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>

                  <div className="space-y-4 rounded-lg border border-primary/15 bg-primary/5 p-5">
                    <div className="flex items-start gap-3">
                      <Shield className="mt-0.5 h-5 w-5 text-primary" />
                      <div className="space-y-1">
                        <p className="text-sm font-semibold text-foreground">
                          Active organization context
                        </p>
                        <p className="text-sm text-muted-foreground">
                          This ticket will automatically be linked to the organization you
                          currently selected from the organizations area.
                        </p>
                      </div>
                    </div>

                    <div className="space-y-3 rounded-lg border border-border bg-background p-4">
                      <div>
                        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                          Selected category
                        </p>
                        <p className="mt-1 text-sm font-medium text-foreground">
                          {selectedCategory?.label}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {selectedCategory?.description}
                        </p>
                      </div>

                      <div>
                        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                          Selected priority
                        </p>
                        <p className="mt-1 text-sm font-medium text-foreground">
                          {selectedPriority?.label}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {selectedPriority?.description}
                        </p>
                      </div>

                      {selectedDepartment && (
                        <div>
                          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            Department
                          </p>
                          <p className="mt-1 text-sm font-medium text-foreground">
                            {selectedDepartment.name}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {hasServiceStep && currentStep === 1 && (
                <div className="space-y-6 rounded-lg border border-border bg-card p-5">
                  <div className="space-y-2">
                    <Label htmlFor="service-kind" className="text-sm font-medium">
                      Product
                    </Label>
                    <p className="text-sm text-muted-foreground">
                      Choose the product this request is about, then pick one resource. Leave
                      as None if it is not tied to a specific service.
                    </p>
                    <Select
                      value={serviceKind}
                      onValueChange={(value) => selectServiceKind(value as ServiceKind)}
                      disabled={busy}
                    >
                      <SelectTrigger id="service-kind" className="h-11 w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent position="popper">
                        <SelectItem value="none">None</SelectItem>
                        {showVps ? <SelectItem value="vps">VPS</SelectItem> : null}
                        {showHosting ? <SelectItem value="hosting">Web Hosting</SelectItem> : null}
                        {showPlatform ? (
                          <SelectItem value="platform">App Platform</SelectItem>
                        ) : null}
                      </SelectContent>
                    </Select>
                  </div>

                  {serviceKind !== "none" && (
                    <>
                      <div className="flex items-center gap-2 text-sm font-medium text-foreground">
                        {serviceKind === "vps" ? (
                          <Server className="h-4 w-4 text-primary" />
                        ) : serviceKind === "hosting" ? (
                          <Globe className="h-4 w-4 text-primary" />
                        ) : (
                          <Container className="h-4 w-4 text-primary" />
                        )}
                        {serviceKind === "vps"
                          ? "VPS"
                          : serviceKind === "hosting"
                            ? "Hosting plan"
                            : "App Platform server"}
                      </div>

                      {resourceListEmpty ? (
                        <div className="rounded-lg border border-dashed border-border bg-muted/20 p-6 text-sm text-muted-foreground">
                          {serviceKind === "vps"
                            ? "No VPS instances are currently available to attach."
                            : serviceKind === "hosting"
                              ? "No hosting plans are currently available to attach."
                              : "No App Platform servers are currently available to attach."}
                        </div>
                      ) : (
                        <div className="space-y-4">
                          <Popover
                            modal={false}
                            open={resourcePickerOpen}
                            onOpenChange={setResourcePickerOpen}
                          >
                            <PopoverTrigger asChild>
                              <Button
                                type="button"
                                variant="outline"
                                role="combobox"
                                aria-expanded={resourcePickerOpen}
                                disabled={busy}
                                className="h-12 w-full justify-between rounded-md border-dashed px-4 text-left font-normal"
                              >
                                <span className="truncate text-sm">
                                  {selectedResourceLabel ||
                                    (serviceKind === "vps"
                                      ? "Search and choose a VPS"
                                      : serviceKind === "hosting"
                                        ? "Search and choose a hosting plan"
                                        : "Search and choose an App Platform server")}
                                </span>
                                <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-60" />
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent
                              align="start"
                              className="pointer-events-auto w-[min(36rem,calc(100vw-2rem))] p-0"
                            >
                              <Command shouldFilter={false} className="rounded-lg">
                                <CommandInput
                                  placeholder={
                                    serviceKind === "hosting"
                                      ? "Search by domain or plan..."
                                      : serviceKind === "platform"
                                        ? "Search servers by label or hostname..."
                                        : "Search servers by label..."
                                  }
                                  value={resourceSearch}
                                  onValueChange={setResourceSearch}
                                />
                                <CommandList className="max-h-[340px]">
                                  <CommandGroup heading="Selection">
                                    <CommandItem
                                      value="none"
                                      className="!pointer-events-auto"
                                      onPointerDown={(event) => {
                                        event.preventDefault();
                                      }}
                                      onSelect={() => selectResource(undefined)}
                                    >
                                      <Check
                                        className={cn(
                                          "h-4 w-4",
                                          !selectedResourceId ? "opacity-100" : "opacity-0",
                                        )}
                                      />
                                      None / Not applicable
                                    </CommandItem>
                                  </CommandGroup>

                                  <CommandSeparator />

                                  {resourceItems.length > 0 ? (
                                    <CommandGroup heading={`Options (${resourceItems.length})`}>
                                      {paginatedResources.map((item) => (
                                        <CommandItem
                                          key={item.id}
                                          value={item.id}
                                          className="!pointer-events-auto"
                                          onPointerDown={(event) => {
                                            event.preventDefault();
                                          }}
                                          onSelect={() => selectResource(item.id)}
                                        >
                                          <Check
                                            className={cn(
                                              "h-4 w-4",
                                              selectedResourceId === item.id
                                                ? "opacity-100"
                                                : "opacity-0",
                                            )}
                                          />
                                          <span className="min-w-0 flex-1 truncate">{item.label}</span>
                                          {item.detail ? (
                                            <span className="ml-2 shrink-0 text-xs text-muted-foreground">
                                              {item.detail}
                                            </span>
                                          ) : null}
                                        </CommandItem>
                                      ))}
                                    </CommandGroup>
                                  ) : (
                                    <div className="px-4 py-8 text-center text-sm text-muted-foreground">
                                      No matches for your search.
                                    </div>
                                  )}
                                </CommandList>
                              </Command>

                              {resourceItems.length > 0 && (
                                <Pagination
                                  currentPage={resourcePage}
                                  totalItems={resourceItems.length}
                                  itemsPerPage={SERVICES_PER_PAGE}
                                  onPageChange={setResourcePage}
                                  showItemsPerPage={false}
                                  className="rounded-b-lg border-t bg-muted/10 px-4 py-3"
                                />
                              )}
                            </PopoverContent>
                          </Popover>

                          <div className="rounded-lg border border-border bg-muted/20 p-4 text-sm">
                            <p className="font-medium text-foreground">Current selection</p>
                            <p className="mt-1 text-muted-foreground">
                              {selectedResourceLabel
                                ? `This ticket will be linked to ${selectedResourceLabel}.`
                                : "No resource is linked yet."}
                            </p>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {(hasServiceStep ? currentStep === 2 : currentStep === 1) && (
                <div className="grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
                  <div className="space-y-3 rounded-lg border border-border bg-card p-5">
                    <Label htmlFor="description" className="text-sm font-medium">
                      Description <span className="text-destructive">*</span>
                    </Label>
                    <Textarea
                      id="description"
                      rows={9}
                      value={data.description}
                      onChange={(e) =>
                        setData((current) => ({ ...current, description: e.target.value }))
                      }
                      placeholder="Share the issue, the impact, any troubleshooting already tried, and what outcome you expect."
                      className="min-h-[220px] resize-none rounded-md leading-relaxed"
                      disabled={busy}
                    />
                    <p className="text-xs text-muted-foreground">
                      Include steps to reproduce, relevant errors, or timing details to help the
                      support team respond faster. Paste logs as text — file uploads are not available.
                      Minimum {MIN_DESCRIPTION_LENGTH} characters.
                    </p>
                  </div>

                  <div className="space-y-4 rounded-lg border border-primary/15 bg-primary/5 p-5">
                    <div>
                      <p className="text-sm font-semibold text-foreground">Ticket review</p>
                      <p className="text-sm text-muted-foreground">
                        Double-check the summary before sending it.
                      </p>
                    </div>

                    <div className="space-y-3 rounded-lg border border-border bg-background p-4 text-sm">
                      <div>
                        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                          Subject
                        </p>
                        <p className="mt-1 font-medium text-foreground">
                          {data.subject || "Add a subject in step 1"}
                        </p>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
                        <div>
                          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            Category
                          </p>
                          <p className="mt-1 text-foreground">{selectedCategory?.label}</p>
                        </div>
                        <div>
                          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            Priority
                          </p>
                          <p className="mt-1 text-foreground">{selectedPriority?.label}</p>
                        </div>
                      </div>

                      {hasServiceStep && (
                        <div>
                          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                            Related service
                          </p>
                          <p className="mt-1 text-foreground">
                            {serviceKind === "none"
                              ? "None"
                              : selectedResourceLabel ||
                                (serviceKind === "vps"
                                  ? "VPS (none selected)"
                                  : serviceKind === "hosting"
                                    ? "Web Hosting (none selected)"
                                    : "App Platform (none selected)")}
                          </p>
                        </div>
                      )}

                      <div>
                        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                          Organization context
                        </p>
                        <p className="mt-1 text-foreground">Uses your active organization selection</p>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <DialogFooter>
              <div className="text-xs text-muted-foreground">
                Step {currentStep + 1} of {steps.length}
              </div>

              <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
                {currentStep === 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => onOpenChange(false)}
                    disabled={busy}
                  >
                    Cancel
                  </Button>
                ) : (
                  <Button type="button" variant="outline" onClick={previousStep} disabled={busy}>
                    <ChevronLeft className="mr-2 h-4 w-4" />
                    Back
                  </Button>
                )}

                {currentStep < steps.length - 1 ? (
                  <Button
                    type="button"
                    onClick={nextStep}
                    disabled={busy || (currentStep === 0 && !subjectReady)}
                  >
                    Next
                    <ChevronRight className="ml-2 h-4 w-4" />
                  </Button>
                ) : (
                  <Button
                    type="submit"
                    disabled={busy || !subjectReady || !descriptionReady}
                    className="min-w-[140px]"
                  >
                    {busy ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Creating...
                      </>
                    ) : (
                      "Create Ticket"
                    )}
                  </Button>
                )}
              </div>
            </DialogFooter>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
};
