import { useCallback, useEffect, useMemo, useState } from "react";
import { Code2, Copy, KeyRound, Search } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "@/lib/toast";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ApiKeyInput } from "@/components/api-docs/ApiKeyInput";
import { RequestBuilder } from "@/components/api-docs/RequestBuilder";
import { PageHero } from "@/components/layouts/PageHero";
import { apiClient } from "@/lib/api";
import {
  absoluteDocPath,
  buildCurlCommand,
  formatJson,
  methodStyles,
  syncSectionsWithActiveRoutes,
  buildBaseSections,
  type EndpointDefinition,
  type SectionDefinition,
} from "@/lib/apiDocsShared";
import { executeRequest, validateApiKey } from "@/lib/apiDocsTryIt";
import { useHostingStatus, useVpsProductStatus } from "@/hooks/useHosting";
import { usePlatformStatus } from "@/hooks/usePlatform";
import { cn } from "@/lib/utils";
import { BRAND_NAME } from "@/lib/brand";

interface ResponseState {
  status: number | null;
  statusText: string | null;
  duration: number | null;
  data: unknown;
  error: string | null;
  headers?: Record<string, string>;
}

interface OrgOption {
  id: string;
  name: string;
}

const VPS_SECTIONS = new Set([
  "VPS Provisioning & Lifecycle",
  "VPS Catalog & Integrations",
  "VPS Networking",
  "Organization SSH Keys",
  "Reserved Ips",
]);

const PLATFORM_SECTIONS = new Set(["Platform"]);

const LINODE_SHARED_SECTIONS = new Set(["Egress & Network Billing", "Firewalls"]);

const PRODUCT_GROUP_ORDER = [
  "compute",
  "hosting",
  "billing",
  "ssh",
  "support",
  "orgs",
  "keys",
  "other",
] as const;

const PRODUCT_GROUP_LABELS: Record<(typeof PRODUCT_GROUP_ORDER)[number], string> = {
  compute: "Compute reads",
  hosting: "Hosting",
  billing: "Billing",
  ssh: "SSH Keys",
  support: "Support",
  orgs: "Organizations",
  keys: "API Keys",
  other: "More",
};

function productGroupId(
  section: SectionDefinition,
): (typeof PRODUCT_GROUP_ORDER)[number] {
  const title = section.title;
  const base = section.base;
  if (
    title.startsWith("Hosting") ||
    title.includes("Enhance") ||
    base.includes("/hosting")
  ) {
    return "hosting";
  }
  if (
    title.startsWith("VPS") ||
    title === "Platform" ||
    title === "Firewalls" ||
    title === "Reserved Ips" ||
    /\/(vps|platform|firewalls|reserved-ips)(\/|$)/.test(base)
  ) {
    return "compute";
  }
  if (
    title.includes("Billing") ||
    title.includes("Invoice") ||
    title.includes("Egress") ||
    title.includes("Payment") ||
    /\/(payments|invoices|egress)(\/|$)/.test(base)
  ) {
    return "billing";
  }
  if (title.includes("SSH") || base.includes("/ssh-keys")) return "ssh";
  if (title.includes("Support") || base.includes("/support")) return "support";
  if (title.includes("Organization") || base.includes("/organizations")) {
    return "orgs";
  }
  if (
    title.includes("Api Key") ||
    title === "API Keys" ||
    base.includes("/api-keys")
  ) {
    return "keys";
  }
  return "other";
}

function endpointKey(sectionTitle: string, endpoint: EndpointDefinition, index: number) {
  return `${sectionTitle}::${endpoint.method}::${endpoint.path}::${index}`;
}

/**
 * Authenticated customer API explorer. Same catalog for every role —
 * admins are customers too. Admin and internal routes are omitted upstream.
 */
export default function ApiDocs() {
  const [searchQuery, setSearchQuery] = useState("");
  const [activeSectionTitle, setActiveSectionTitle] = useState<string>("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [organizationId, setOrganizationId] = useState("");
  const [userOrganizations, setUserOrganizations] = useState<OrgOption[]>([]);
  const [responses, setResponses] = useState<Map<string, ResponseState>>(new Map());
  const [executingEndpoint, setExecutingEndpoint] = useState<string | null>(null);

  const apiBase = (
    typeof window !== "undefined"
      ? `${window.location.protocol}//${window.location.host}/api`
      : "/api"
  ).replace(/\/$/, "");

  const { data: hostingStatus } = useHostingStatus();
  const { data: vpsStatus } = useVpsProductStatus();
  const { data: platformStatus } = usePlatformStatus();
  const hostingEnabled = hostingStatus?.enabled === true;
  const vpsEnabled = vpsStatus?.enabled === true;
  const platformEnabled = platformStatus?.enabled === true;

  const sections = useMemo(() => {
    const base = buildBaseSections(apiBase);
    const synced = syncSectionsWithActiveRoutes(base, apiBase);
    return synced.filter((s) => {
      if (VPS_SECTIONS.has(s.title) && !vpsEnabled) return false;
      if (PLATFORM_SECTIONS.has(s.title) && !platformEnabled) return false;
      if (LINODE_SHARED_SECTIONS.has(s.title) && !vpsEnabled && !platformEnabled) {
        return false;
      }
      if (
        (s.title === "Enhance Web Hosting" || s.title.startsWith("Hosting — ")) &&
        !hostingEnabled
      ) {
        return false;
      }
      return true;
    });
  }, [apiBase, vpsEnabled, platformEnabled, hostingEnabled]);

  useEffect(() => {
    if (!activeSectionTitle && sections[0]) {
      setActiveSectionTitle(sections[0].title);
    }
  }, [sections, activeSectionTitle]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await apiClient.get<{
          organizations?: Array<{ id: string; name: string }>;
        }>("/organizations");
        if (cancelled) return;
        const orgs = (data.organizations || []).map((o) => ({
          id: o.id,
          name: o.name,
        }));
        setUserOrganizations(orgs);
        setOrganizationId((current) => current || orgs[0]?.id || "");
      } catch {
        // Organizations list is optional for Try It
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleValidateKey = useCallback(async (key: string) => {
    const result = await validateApiKey(key);
    if (result.valid && result.organizationId) {
      setOrganizationId(result.organizationId);
    }
    return result;
  }, []);

  const filteredSections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sections;
    return sections
      .map((section) => ({
        ...section,
        endpoints: section.endpoints.filter((ep) =>
          `${section.title} ${ep.method} ${absoluteDocPath(section.base, ep.path)} ${ep.description}`
            .toLowerCase()
            .includes(q),
        ),
      }))
      .filter((s) => s.endpoints.length > 0);
  }, [sections, searchQuery]);

  const groupedNav = useMemo(() => {
    const groups = new Map<
      (typeof PRODUCT_GROUP_ORDER)[number],
      SectionDefinition[]
    >();
    for (const section of filteredSections) {
      const id = productGroupId(section);
      const list = groups.get(id) || [];
      list.push(section);
      groups.set(id, list);
    }
    return PRODUCT_GROUP_ORDER.filter((id) => (groups.get(id) || []).length > 0).map(
      (id) => ({
        id,
        label: PRODUCT_GROUP_LABELS[id],
        sections: groups.get(id) || [],
      }),
    );
  }, [filteredSections]);

  const activeSection: SectionDefinition | undefined = useMemo(() => {
    if (searchQuery.trim()) return undefined;
    return (
      filteredSections.find((s) => s.title === activeSectionTitle) ||
      filteredSections[0]
    );
  }, [filteredSections, activeSectionTitle, searchQuery]);

  const selected = useMemo(() => {
    for (const section of filteredSections) {
      for (let i = 0; i < section.endpoints.length; i++) {
        const key = endpointKey(section.title, section.endpoints[i], i);
        if (key === selectedKey) {
          return { section, endpoint: section.endpoints[i], index: i, key };
        }
      }
    }
    const section = activeSection || filteredSections[0];
    if (!section?.endpoints[0]) return null;
    return {
      section,
      endpoint: section.endpoints[0],
      index: 0,
      key: endpointKey(section.title, section.endpoints[0], 0),
    };
  }, [filteredSections, selectedKey, activeSection]);

  useEffect(() => {
    if (selected && selectedKey !== selected.key) {
      setSelectedKey(selected.key);
    }
  }, [selected, selectedKey]);

  const handleCopy = useCallback(async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.short(`${label} copied`);
    } catch {
      toast.errorDescribed("Copy failed", "Could not write to the clipboard");
    }
  }, []);

  const handleExecute = useCallback(
    async (
      key: string,
      request: { method: string; url: string; body?: unknown; params?: Record<string, string> },
    ) => {
      setExecutingEndpoint(key);
      try {
        const result = await executeRequest({
          method: request.method,
          url: request.url,
          body: request.body,
          params: request.params,
          apiKey,
          organizationId: organizationId || undefined,
        });
        setResponses((prev) => {
          const next = new Map(prev);
          next.set(key, {
            status: result.status,
            statusText: result.statusText,
            duration: result.duration,
            data: result.data,
            error: result.error ?? null,
            headers: result.headers,
          });
          return next;
        });
      } finally {
        setExecutingEndpoint(null);
      }
    },
    [apiKey, organizationId],
  );

  const selectedAbsolutePath = selected
    ? absoluteDocPath(selected.section.base, selected.endpoint.path)
    : "";
  const selectedFullUrl = selected
    ? `${selected.section.base}${selected.endpoint.path === "/" ? "" : selected.endpoint.path}`
    : "";
  const endpointCount = sections.reduce((n, s) => n + s.endpoints.length, 0);

  return (
    <div className="space-y-6">
      <PageHero
        description={
          <>
            Scriptable {BRAND_NAME} REST routes for API keys — hosting, billing,
            compute reads, SSH keys, support, and organizations. Create a key in{" "}
            <Link
              to="/settings?tab=api"
              className="text-foreground underline-offset-4 hover:underline"
            >
              Settings
            </Link>
            . Product docs stay on{" "}
            <Link to="/docs" className="text-foreground underline-offset-4 hover:underline">
              /docs
            </Link>
            .
          </>
        }
        decoration={
          <div className="absolute right-0 top-0 h-full w-1/3 opacity-5">
            <Code2 className="absolute right-10 top-10 h-32 w-32 rotate-12" />
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
        <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Search className="size-4 text-muted-foreground" />
                Endpoints
              </CardTitle>
              <CardDescription>
                {endpointCount} customer API routes. Same catalog for every role.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search path or description…"
                aria-label="Search endpoints"
              />
              <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
                <ApiKeyInput
                  apiKey={apiKey}
                  onApiKeyChange={setApiKey}
                  onValidate={handleValidateKey}
                />
                <div className="space-y-1.5">
                  <Label htmlFor="api-docs-org" className="text-xs text-muted-foreground">
                    Organization
                  </Label>
                  {userOrganizations.length > 0 ? (
                    <Select
                      value={organizationId || undefined}
                      onValueChange={setOrganizationId}
                    >
                      <SelectTrigger
                        id="api-docs-org"
                        className="w-full"
                        aria-label="Organization"
                      >
                        <SelectValue placeholder="Select organization" />
                      </SelectTrigger>
                      <SelectContent position="popper">
                        {userOrganizations.map((org) => (
                          <SelectItem key={org.id} value={org.id}>
                            {org.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      id="api-docs-org"
                      value={organizationId}
                      onChange={(e) => setOrganizationId(e.target.value)}
                      placeholder="Organization ID"
                      aria-label="Organization ID"
                    />
                  )}
                </div>
              </div>
              <ScrollArea className="h-[min(52vh,520px)] pr-2">
                <div className="space-y-4">
                  {groupedNav.map((group) => (
                    <div key={group.id} className="space-y-2">
                      <p className="px-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        {group.label}
                      </p>
                      {group.sections.map((section) => (
                        <div key={section.title} className="space-y-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSearchQuery("");
                              setActiveSectionTitle(section.title);
                              if (section.endpoints[0]) {
                                setSelectedKey(
                                  endpointKey(section.title, section.endpoints[0], 0),
                                );
                              }
                            }}
                            className={cn(
                              "flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs font-semibold tracking-wide transition-colors",
                              !searchQuery && activeSectionTitle === section.title
                                ? "bg-primary/10 text-primary"
                                : "text-muted-foreground hover:bg-muted hover:text-foreground",
                            )}
                          >
                            <span className="truncate">{section.title}</span>
                            <span className="tabular-nums text-[10px] opacity-70">
                              {section.endpoints.length}
                            </span>
                          </button>
                          {(!searchQuery
                            ? activeSectionTitle === section.title
                            : true) && (
                            <ul className="space-y-0.5 border-l border-border pl-2">
                              {section.endpoints.map((ep, index) => {
                                const key = endpointKey(section.title, ep, index);
                                const isActive = selected?.key === key;
                                const fullPath = absoluteDocPath(section.base, ep.path);
                                return (
                                  <li key={key}>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActiveSectionTitle(section.title);
                                        setSelectedKey(key);
                                      }}
                                      className={cn(
                                        "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors",
                                        isActive
                                          ? "bg-muted text-foreground"
                                          : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                                      )}
                                    >
                                      <Badge
                                        variant="outline"
                                        className={cn(
                                          "shrink-0 px-1.5 py-0 font-mono text-[10px]",
                                          methodStyles[ep.method] ?? methodStyles.DEFAULT,
                                        )}
                                      >
                                        {ep.method}
                                      </Badge>
                                      <span className="truncate font-mono text-xs">
                                        {fullPath}
                                      </span>
                                    </button>
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </div>
                      ))}
                    </div>
                  ))}
                  {groupedNav.length === 0 && (
                    <p className="px-2 text-sm text-muted-foreground">No endpoints match.</p>
                  )}
                </div>
              </ScrollArea>
            </CardContent>
          </Card>
        </aside>

        <main className="min-w-0 space-y-4">
          {!selected ? (
            <Card>
              <CardHeader>
                <CardTitle>Select an endpoint</CardTitle>
                <CardDescription>
                  Choose a section on the left to inspect request and response samples.
                </CardDescription>
              </CardHeader>
            </Card>
          ) : (
            <Card className="overflow-hidden border-l-2 border-l-primary/40">
              <CardHeader className="space-y-3 border-b bg-muted/30">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-2">
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      {selected.section.title}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant="outline"
                        className={cn(
                          "font-mono",
                          methodStyles[selected.endpoint.method] ?? methodStyles.DEFAULT,
                        )}
                      >
                        {selected.endpoint.method}
                      </Badge>
                      <code className="rounded-md bg-background px-2 py-1 font-mono text-sm">
                        {selectedAbsolutePath}
                      </code>
                      <Badge variant="outline" className="gap-1 font-normal">
                        <KeyRound className="size-3.5" />
                        X-API-Key
                      </Badge>
                    </div>
                    <CardDescription>{selected.endpoint.description}</CardDescription>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleCopy(selectedFullUrl, "Endpoint URL")}
                  >
                    <Copy className="mr-2 size-3.5" />
                    Copy URL
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                <Tabs defaultValue="tryit">
                  <TabsList variant="raised" className="h-auto w-full justify-start px-4">
                    <TabsTrigger value="tryit">Try It</TabsTrigger>
                    <TabsTrigger value="request">Request</TabsTrigger>
                    <TabsTrigger value="response">Response</TabsTrigger>
                    <TabsTrigger value="curl">cURL</TabsTrigger>
                  </TabsList>
                  <TabsContent value="tryit" className="m-0 p-4">
                    <RequestBuilder
                      key={selected.key}
                      endpoint={selected.endpoint}
                      apiBase={selected.section.base}
                      apiKey={apiKey}
                      organizationId={organizationId}
                      requiresAuth={selected.endpoint.auth}
                      requiresOrganization={selected.endpoint.requiresOrganization}
                      isAdmin={false}
                      endpointAdmin={false}
                      onExecute={(request) => handleExecute(selected.key, request)}
                      isLoading={executingEndpoint === selected.key}
                      response={responses.get(selected.key)}
                    />
                  </TabsContent>
                  <TabsContent value="request" className="m-0 p-4">
                    <ScrollArea className="max-h-[420px] rounded-lg border bg-muted/30 p-3">
                      <pre className="font-mono text-xs text-foreground">
                        {formatJson(
                          selected.endpoint.body ?? selected.endpoint.params ?? {},
                        )}
                      </pre>
                    </ScrollArea>
                  </TabsContent>
                  <TabsContent value="response" className="m-0 p-4">
                    <ScrollArea className="max-h-[420px] rounded-lg border bg-muted/30 p-3">
                      <pre className="font-mono text-xs text-foreground">
                        {formatJson(selected.endpoint.response ?? {})}
                      </pre>
                    </ScrollArea>
                  </TabsContent>
                  <TabsContent value="curl" className="m-0 space-y-3 p-4">
                    <div className="flex justify-end">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          handleCopy(
                            buildCurlCommand(
                              selected.section.base,
                              selected.endpoint,
                              { organizationId },
                            ),
                            "cURL",
                          )
                        }
                      >
                        <Copy className="mr-2 size-3.5" />
                        Copy
                      </Button>
                    </div>
                    <ScrollArea className="max-h-[420px] rounded-lg border bg-muted/30 p-3">
                      <pre className="font-mono text-xs text-foreground">
                        {buildCurlCommand(selected.section.base, selected.endpoint, {
                          organizationId,
                        })}
                      </pre>
                    </ScrollArea>
                  </TabsContent>
                </Tabs>
              </CardContent>
            </Card>
          )}

          <Separator />
          <p className="text-xs text-muted-foreground">
            Catalog stays in sync with the route audit (`docs:api:sync`). This page
            documents the customer programmable API only — the same list whether
            you are an admin or not. Compute mutations (VPS, App Platform,
            volumes, firewalls, reserved IPs) are dashboard-only and omitted;
            API keys receive 403 API_KEY_COMPUTE_MUTATION_DENIED.
          </p>
        </main>
      </div>
    </div>
  );
}
