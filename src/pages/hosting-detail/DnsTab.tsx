import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "@/lib/toast";
import {
  Loader2,
  AlertTriangle,
  RefreshCw,
  Globe,
  Eye,
  Plus,
  X,
  Trash2,
  Star,
  Pencil,
  Search,
  Cloud,
  Copy,
  Link2,
  Unlink,
  Server,
} from "lucide-react";
import { apiClient } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { IconStack } from "@/components/shared/icon-stack";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import Pagination from "@/components/ui/Pagination";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";

type CloudflareStatus = "Connected" | "Disconnected" | "Error" | null;

interface Domain {
  id: string;
  domain: string;
  is_primary: boolean;
  cloudflareStatus?: CloudflareStatus;
  cloudflareFriendlyName?: string | null;
  cloudflareTokenId?: string | null;
}

interface CloudflareToken {
  id: string;
  token: string;
  friendlyName: string;
  updatedAt?: string | null;
  lastSync?: string | null;
  lastMessage?: string | null;
}

interface DnsRecord {
  id?: string;
  type: string;
  name: string;
  value: string;
  ttl: number;
  proxy?: boolean;
}

interface DnsZone {
  domain: string;
  records: DnsRecord[];
}

interface DnsTabProps {
  subscriptionId: string;
}

const DNS_TYPES = ["A", "AAAA", "CNAME", "MX", "TXT", "SPF", "SRV", "NS", "PTR", "DS", "CAA"];

function cloudflareBadgeVariant(status: CloudflareStatus): "default" | "secondary" | "destructive" | "outline" {
  if (status === "Connected") return "default";
  if (status === "Error") return "destructive";
  return "secondary";
}

export default function DnsTab({ subscriptionId }: DnsTabProps) {
  const [domains, setDomains] = useState<Domain[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedDomain, setSelectedDomain] = useState<Domain | null>(null);
  const [zone, setZone] = useState<DnsZone | null>(null);
  const [zoneLoading, setZoneLoading] = useState(false);
  const [zoneOpen, setZoneOpen] = useState(false);

  // Client-side DNS record pagination + filtering
  const [zonePage, setZonePage] = useState(1);
  const [zonePageSize, setZonePageSize] = useState(25);
  const [zoneSearch, setZoneSearch] = useState("");
  const [zoneTypeFilter, setZoneTypeFilter] = useState<string>("ALL");

  const [addRecordOpen, setAddRecordOpen] = useState(false);
  const [newRecord, setNewRecord] = useState<Partial<DnsRecord>>({
    type: "A",
    name: "",
    value: "",
    ttl: 3600,
    proxy: false,
  });
  const [addingRecord, setAddingRecord] = useState(false);

  const [editRecord, setEditRecord] = useState<DnsRecord | null>(null);
  const [editRecordOpen, setEditRecordOpen] = useState(false);
  const [savingRecord, setSavingRecord] = useState(false);

  const [deletingRecordId, setDeletingRecordId] = useState<string | null>(null);
  const [deletingDomainId, setDeletingDomainId] = useState<string | null>(null);
  const [settingPrimaryId, setSettingPrimaryId] = useState<string | null>(null);
  const [addDomainOpen, setAddDomainOpen] = useState(false);
  const [newDomain, setNewDomain] = useState("");
  const [addingDomain, setAddingDomain] = useState(false);

  const [cfTokens, setCfTokens] = useState<CloudflareToken[]>([]);
  const [cfLoading, setCfLoading] = useState(false);
  const [addTokenOpen, setAddTokenOpen] = useState(false);
  const [newTokenName, setNewTokenName] = useState("");
  const [newTokenValue, setNewTokenValue] = useState("");
  const [addingToken, setAddingToken] = useState(false);
  const [deletingTokenId, setDeletingTokenId] = useState<string | null>(null);

  const [attachDomain, setAttachDomain] = useState<Domain | null>(null);
  const [attachKeyId, setAttachKeyId] = useState("");
  const [attaching, setAttaching] = useState(false);
  const [detachingDomainId, setDetachingDomainId] = useState<string | null>(null);

  const [nsDomain, setNsDomain] = useState<Domain | null>(null);
  const [nsLoading, setNsLoading] = useState(false);
  const [nameServers, setNameServers] = useState<string[]>([]);
  const [nsStatus, setNsStatus] = useState<string | null>(null);

  const loadCloudflareTokens = useCallback(async () => {
    if (!subscriptionId) return;
    setCfLoading(true);
    try {
      const data = await apiClient.get<{ keys: CloudflareToken[] }>(
        `/hosting/dns/${subscriptionId}/cloudflare`,
      );
      setCfTokens(data.keys ?? []);
    } catch {
      setCfTokens([]);
    } finally {
      setCfLoading(false);
    }
  }, [subscriptionId]);

  const loadDomains = useCallback(async () => {
    if (!subscriptionId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiClient.get<{ domains: Domain[] }>(`/hosting/dns/${subscriptionId}/domains`);
      setDomains(data.domains ?? []);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to load domains";
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [subscriptionId]);

  useEffect(() => {
    loadDomains();
    loadCloudflareTokens();
  }, [loadDomains, loadCloudflareTokens]);

  const refreshDns = useCallback(async () => {
    await Promise.all([loadDomains(), loadCloudflareTokens()]);
  }, [loadDomains, loadCloudflareTokens]);

  const refreshZone = useCallback(async () => {
    if (!subscriptionId || !selectedDomain) return;
    try {
      const data = await apiClient.get<DnsZone>(`/hosting/dns/${subscriptionId}/domains/${selectedDomain.id}/dns`);
      setZone(data);
    } catch {
      // silent refresh
    }
  }, [subscriptionId, selectedDomain]);

  // Client-side filtering + pagination of zone records
  const filteredRecords = useMemo(() => {
    if (!zone?.records) return [];
    const search = zoneSearch.trim().toLowerCase();
    return zone.records.filter((r) => {
      if (zoneTypeFilter !== "ALL" && r.type !== zoneTypeFilter) return false;
      if (!search) return true;
      return (
        r.type.toLowerCase().includes(search) ||
        r.name.toLowerCase().includes(search) ||
        r.value.toLowerCase().includes(search)
      );
    });
  }, [zone, zoneSearch, zoneTypeFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / zonePageSize));
  const safePage = Math.min(zonePage, totalPages);
  const pagedRecords = useMemo(
    () => filteredRecords.slice((safePage - 1) * zonePageSize, safePage * zonePageSize),
    [filteredRecords, safePage, zonePageSize],
  );

  // Reset to page 1 whenever search/filter changes
  useEffect(() => { setZonePage(1); }, [zoneSearch, zoneTypeFilter]);

  const handleViewZone = async (domain: Domain) => {
    if (!subscriptionId) return;
    setSelectedDomain(domain);
    setZoneOpen(true);
    setZoneLoading(true);
    setZoneSearch("");
    setZoneTypeFilter("ALL");
    setZonePage(1);
    try {
      const data = await apiClient.get<DnsZone>(`/hosting/dns/${subscriptionId}/domains/${domain.id}/dns`);
      setZone(data);
    } catch (err) {
      toast.errorDescribed("Failed to load DNS zone", err instanceof Error ? err.message : "Unknown error");
      setZone(null);
    } finally {
      setZoneLoading(false);
    }
  };

  const handleAddRecord = async () => {
    if (!subscriptionId || !selectedDomain) return;
    if (!newRecord.type || !newRecord.name || !newRecord.value) {
      toast.error("Please fill in all required fields");
      return;
    }
    setAddingRecord(true);
    try {
      const work = apiClient.post(`/hosting/dns/${subscriptionId}/domains/${selectedDomain.id}/dns/records`, {
        type: newRecord.type,
        name: newRecord.name,
        value: newRecord.value,
        ttl: newRecord.ttl ?? 3600,
        proxy: selectedDomain.cloudflareStatus === "Connected" ? (newRecord.proxy ?? false) : false,
      });
      toast.promise(work, {
        loading: "Adding DNS record…",
        success: "DNS record added",
        error: (e: any) => e?.message || "Failed to add DNS record",
      });
      await work;
      setAddRecordOpen(false);
      setNewRecord({ type: "A", name: "", value: "", ttl: 3600, proxy: false });
      await refreshZone();
    } catch {
      // error already toasted by promise helper
    } finally {
      setAddingRecord(false);
    }
  };

  const handleEditRecord = (record: DnsRecord) => {
    setEditRecord({ ...record });
    setEditRecordOpen(true);
  };

  const handleSaveRecord = async () => {
    if (!subscriptionId || !selectedDomain || !editRecord?.id) return;
    setSavingRecord(true);
    try {
      await apiClient.patch(
        `/hosting/dns/${subscriptionId}/domains/${selectedDomain.id}/dns/records/${editRecord.id}`,
        { type: editRecord.type, name: editRecord.name, value: editRecord.value, ttl: editRecord.ttl, proxy: editRecord.proxy ?? false },
      );
      toast.short("DNS record updated");
      setEditRecordOpen(false);
      setEditRecord(null);
      await refreshZone();
    } catch (err) {
      toast.errorDescribed("Failed to update DNS record", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setSavingRecord(false);
    }
  };

  const handleDeleteRecord = async (recordId: string) => {
    if (!subscriptionId || !selectedDomain) return;
    if (!confirm("Are you sure you want to delete this DNS record?")) return;
    setDeletingRecordId(recordId);
    try {
      await apiClient.delete(`/hosting/dns/${subscriptionId}/domains/${selectedDomain.id}/dns/records/${recordId}`);
      toast.short("DNS record deleted");
      await refreshZone();
    } catch (err) {
      toast.errorDescribed("Failed to delete DNS record", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setDeletingRecordId(null);
    }
  };

  const handleDeleteDomain = async (domain: Domain) => {
    if (!subscriptionId) return;
    if (domain.is_primary) {
      toast.error("Cannot delete the primary domain");
      return;
    }
    if (!confirm(`Are you sure you want to delete "${domain.domain}"? This will remove all associated DNS records.`)) return;
    setDeletingDomainId(domain.id);
    try {
      await apiClient.delete(`/hosting/dns/${subscriptionId}/domains/${domain.id}`);
      toast.short(`Domain "${domain.domain}" deleted`);
      await loadDomains();
    } catch (err) {
      toast.errorDescribed("Failed to delete domain", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setDeletingDomainId(null);
    }
  };

  const handleAddDomain = async () => {
    if (!subscriptionId) return;
    const domain = newDomain.trim().toLowerCase();
    if (!domain || !domain.includes(".")) {
      toast.error("Enter a domain you own, such as example.com");
      return;
    }
    setAddingDomain(true);
    try {
      const work = apiClient.post(`/hosting/dns/${subscriptionId}/domains`, { domain });
      toast.promise(work, {
        loading: `Adding ${domain}…`,
        success: `"${domain}" added`,
        error: (e: any) => e?.message || "Failed to add domain",
      });
      await work;
      setAddDomainOpen(false);
      setNewDomain("");
      await loadDomains();
    } catch {
      // error already toasted by promise helper
    } finally {
      setAddingDomain(false);
    }
  };

  const handleSetPrimary = async (domain: Domain) => {
    if (!subscriptionId) return;
    if (domain.is_primary) return;
    if (!confirm(`Set "${domain.domain}" as the primary domain?`)) return;
    setSettingPrimaryId(domain.id);
    try {
      const work = apiClient.put(`/hosting/dns/${subscriptionId}/domains/primary`, {
        domainId: domain.id,
      });
      toast.promise(work, {
        loading: `Setting "${domain.domain}" as primary…`,
        success: `"${domain.domain}" is now the primary domain`,
        error: (e: any) => e?.message || "Failed to set primary domain",
      });
      await work;
      await loadDomains();
    } catch {
      // error already toasted by promise helper
    } finally {
      setSettingPrimaryId(null);
    }
  };

  const handleAddToken = async () => {
    if (!subscriptionId) return;
    const friendlyName = newTokenName.trim();
    const token = newTokenValue.trim();
    if (!friendlyName || !token) {
      toast.error("Friendly name and API token are required");
      return;
    }
    setAddingToken(true);
    try {
      await apiClient.post(`/hosting/dns/${subscriptionId}/cloudflare`, { token, friendlyName });
      toast.short("Cloudflare token added");
      setAddTokenOpen(false);
      setNewTokenName("");
      setNewTokenValue("");
      await refreshDns();
    } catch (err) {
      toast.errorDescribed(
        "Failed to add Cloudflare token",
        err instanceof Error ? err.message : "Unknown error",
      );
    } finally {
      setAddingToken(false);
    }
  };

  const handleDeleteToken = async (key: CloudflareToken) => {
    if (!subscriptionId) return;
    if (!confirm(`Delete Cloudflare token "${key.friendlyName}"? Domains using it will disconnect.`)) return;
    setDeletingTokenId(key.id);
    try {
      await apiClient.delete(`/hosting/dns/${subscriptionId}/cloudflare/${key.id}`);
      toast.short("Cloudflare token deleted");
      await refreshDns();
    } catch (err) {
      toast.errorDescribed(
        "Failed to delete Cloudflare token",
        err instanceof Error ? err.message : "Unknown error",
      );
    } finally {
      setDeletingTokenId(null);
    }
  };

  const handleAttachToken = async () => {
    if (!subscriptionId || !attachDomain || !attachKeyId) return;
    setAttaching(true);
    try {
      await apiClient.put(`/hosting/dns/${subscriptionId}/domains/${attachDomain.id}/cloudflare`, {
        keyId: attachKeyId,
      });
      toast.short(`Cloudflare connected for ${attachDomain.domain}`);
      setAttachDomain(null);
      setAttachKeyId("");
      await loadDomains();
    } catch (err) {
      toast.errorDescribed(
        "Failed to attach Cloudflare token",
        err instanceof Error ? err.message : "Unknown error",
      );
    } finally {
      setAttaching(false);
    }
  };

  const handleDetachToken = async (domain: Domain) => {
    if (!subscriptionId) return;
    if (!confirm(`Disconnect Cloudflare from "${domain.domain}"?`)) return;
    setDetachingDomainId(domain.id);
    try {
      await apiClient.delete(`/hosting/dns/${subscriptionId}/domains/${domain.id}/cloudflare`);
      toast.short(`Cloudflare disconnected for ${domain.domain}`);
      await loadDomains();
    } catch (err) {
      toast.errorDescribed(
        "Failed to detach Cloudflare token",
        err instanceof Error ? err.message : "Unknown error",
      );
    } finally {
      setDetachingDomainId(null);
    }
  };

  const handleViewNameservers = async (domain: Domain) => {
    if (!subscriptionId) return;
    setNsDomain(domain);
    setNsLoading(true);
    setNameServers([]);
    setNsStatus(null);
    try {
      const data = await apiClient.get<{ nameServers: string[]; status: string | null }>(
        `/hosting/dns/${subscriptionId}/domains/${domain.id}/cloudflare/nameservers`,
      );
      setNameServers(data.nameServers ?? []);
      setNsStatus(data.status ?? null);
    } catch (err) {
      toast.errorDescribed(
        "Failed to load Cloudflare nameservers",
        err instanceof Error ? err.message : "Unknown error",
      );
      setNsDomain(null);
    } finally {
      setNsLoading(false);
    }
  };

  const handleCopyNs = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.short("Copied");
    } catch {
      toast.error("Failed to copy");
    }
  };

  const selectedDomainCfConnected = selectedDomain?.cloudflareStatus === "Connected";

  if (loading && domains.length === 0) {
    return (
      <TerminalPanel title="Domains & DNS" prompt="$">
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          <span className="ml-2 text-sm text-muted-foreground">Loading domains...</span>
        </div>
      </TerminalPanel>
    );
  }

  if (error) {
    return (
      <TerminalPanel title="Domains & DNS" prompt="$">
        <div className="px-6 py-8 text-center">
          <AlertTriangle className="h-8 w-8 text-destructive mx-auto mb-3" />
          <p className="text-sm text-muted-foreground mb-3">{error}</p>
          <Button variant="outline" size="sm" onClick={loadDomains}>
            <RefreshCw className="h-3 w-3 mr-1.5" />
            Retry
          </Button>
        </div>
      </TerminalPanel>
    );
  }

  return (
    <TerminalPanel title="Domains & DNS" prompt="$">
      <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-2">
          <Globe className="h-3.5 w-3.5 text-primary" />
          Manage domain mappings and DNS records.
        </p>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setAddDomainOpen(true)}
            disabled={loading}
          >
            <Plus className="h-3 w-3 mr-1.5" />
            Add Domain
          </Button>
          <Button variant="outline" size="sm" onClick={refreshDns} disabled={loading || cfLoading}>
            <RefreshCw className={cn("h-3 w-3 mr-1.5", (loading || cfLoading) && "animate-spin")} />
            Refresh
          </Button>
        </div>
      </div>

      <div className="space-y-6 p-4 sm:p-5">
        {/* Cloudflare tokens */}
        <div className="rounded-lg border border-border/80 bg-muted/10 p-4">
          <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="inline-flex items-center gap-1.5 text-sm font-medium">
                <Cloud className="h-3.5 w-3.5 text-primary" />
                Cloudflare integration
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Connect your own Cloudflare API token, then attach it to a domain to manage DNS and orange-cloud proxy.
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => setAddTokenOpen(true)}>
              <Plus className="h-3 w-3 mr-1.5" />
              Add Token
            </Button>
          </div>
          {cfLoading && cfTokens.length === 0 ? (
            <div className="flex items-center gap-2 py-3 text-sm text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Loading tokens…
            </div>
          ) : cfTokens.length === 0 ? (
            <p className="py-2 text-sm text-muted-foreground">No Cloudflare tokens yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Token</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {cfTokens.map((key) => (
                  <TableRow key={key.id}>
                    <TableCell className="font-medium">{key.friendlyName}</TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {key.token || "••••••••"}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDeleteToken(key)}
                        disabled={deletingTokenId === key.id}
                        className="text-destructive hover:text-destructive"
                      >
                        {deletingTokenId === key.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Trash2 className="h-3 w-3" />
                        )}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>

        {domains.length === 0 ? (
          <div className="text-center py-8">
            <IconStack aria-hidden="true" className="mx-auto mb-3 h-24 w-22 text-primary">
              <Globe className="size-5 text-primary" />
            </IconStack>
            <p className="text-sm text-muted-foreground">No domains found.</p>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Domain</TableHead>
                <TableHead>Primary</TableHead>
                <TableHead>Cloudflare</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {domains.map((domain) => (
                <TableRow key={domain.id}>
                  <TableCell className="font-medium">{domain.domain}</TableCell>
                  <TableCell>
                    {domain.is_primary ? (
                      <span className="inline-flex items-center rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                        Primary
                      </span>
                    ) : (
                      <span className="text-muted-foreground text-xs">&mdash;</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col gap-0.5">
                      <Badge variant={cloudflareBadgeVariant(domain.cloudflareStatus ?? null)}>
                        {domain.cloudflareStatus ?? "Disconnected"}
                      </Badge>
                      {domain.cloudflareFriendlyName ? (
                        <span className="text-[11px] text-muted-foreground">{domain.cloudflareFriendlyName}</span>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      <Button variant="outline" size="sm" onClick={() => handleViewZone(domain)}>
                        <Eye className="h-3 w-3" />
                        <span className="ml-1">DNS</span>
                      </Button>
                      {domain.cloudflareStatus === "Connected" ? (
                        <>
                          <Button variant="outline" size="sm" onClick={() => handleViewNameservers(domain)}>
                            <Server className="h-3 w-3" />
                            <span className="ml-1">NS</span>
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleDetachToken(domain)}
                            disabled={detachingDomainId === domain.id}
                          >
                            {detachingDomainId === domain.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Unlink className="h-3 w-3" />
                            )}
                          </Button>
                        </>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setAttachDomain(domain);
                            setAttachKeyId(cfTokens[0]?.id ?? "");
                          }}
                          disabled={cfTokens.length === 0}
                          title={cfTokens.length === 0 ? "Add a Cloudflare token first" : "Connect Cloudflare"}
                        >
                          <Link2 className="h-3 w-3" />
                          <span className="ml-1">Connect</span>
                        </Button>
                      )}
                      {!domain.is_primary && (
                        <>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleSetPrimary(domain)}
                            disabled={settingPrimaryId === domain.id}
                          >
                            {settingPrimaryId === domain.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Star className="h-3 w-3" />
                            )}
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleDeleteDomain(domain)}
                            disabled={deletingDomainId === domain.id}
                            className="text-destructive hover:text-destructive"
                          >
                            {deletingDomainId === domain.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Trash2 className="h-3 w-3" />
                            )}
                          </Button>
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      {/* DNS Zone Dialog */}
      <Dialog open={zoneOpen} onOpenChange={setZoneOpen}>
        <DialogContent className="flex max-h-[min(90vh,56rem)] w-full max-w-[calc(100%-2rem)] flex-col gap-3 overflow-hidden sm:max-w-3xl">
          <DialogHeader className="shrink-0">
            <DialogTitle className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-primary" />
              DNS Zone: {selectedDomain?.domain}
            </DialogTitle>
            <DialogDescription>
              View and manage DNS records for this domain.
            </DialogDescription>
          </DialogHeader>

          {zoneLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              <span className="ml-2 text-sm text-muted-foreground">Loading DNS zone...</span>
            </div>
          ) : zone && zone.records.length > 0 ? (
            <>
              {/* Search + type filter toolbar */}
              <div className="flex flex-col gap-2 shrink-0 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative flex-1 max-w-xs">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    value={zoneSearch}
                    onChange={(e) => setZoneSearch(e.target.value)}
                    placeholder="Search records…"
                    className="h-8 pl-8 text-sm"
                  />
                </div>
                <Select value={zoneTypeFilter} onValueChange={setZoneTypeFilter}>
                  <SelectTrigger className="h-8 w-[130px] text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">All types</SelectItem>
                    {DNS_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>{t}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="min-h-0 flex-1 overflow-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Type</TableHead>
                      <TableHead>Name</TableHead>
                      <TableHead>Value</TableHead>
                      <TableHead>TTL</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pagedRecords.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center text-sm text-muted-foreground py-6">
                          No records match your search.
                        </TableCell>
                      </TableRow>
                    ) : (
                    pagedRecords.map((record, idx) => (
                      <TableRow key={record.id ?? idx}>
                        <TableCell>
                          <span className="inline-flex items-center rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
                            {record.type}
                          </span>
                        </TableCell>
                        <TableCell className="font-mono text-sm">{record.name}</TableCell>
                        <TableCell className="break-all text-sm max-w-[260px]">
                          {record.value}
                          {record.proxy && (
                            <span className="ml-1.5 inline-flex items-center gap-0.5 rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                              <Cloud className="h-2.5 w-2.5" />Proxied
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-sm">{record.ttl}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            {record.id && (
                              <>
                                <Button variant="ghost" size="sm" onClick={() => handleEditRecord(record)}>
                                  <Pencil className="h-3 w-3" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleDeleteRecord(record.id!)}
                                  disabled={deletingRecordId === record.id}
                                  className="text-destructive hover:text-destructive"
                                >
                                  {deletingRecordId === record.id ? (
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                  ) : (
                                    <Trash2 className="h-3 w-3" />
                                  )}
                                </Button>
                              </>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                    )}
                  </TableBody>
                </Table>
              </div>

              {filteredRecords.length > 0 && (
                <div className="shrink-0 border-t border-border/60 pt-2">
                  <Pagination
                    currentPage={safePage}
                    totalItems={filteredRecords.length}
                    itemsPerPage={zonePageSize}
                    onPageChange={setZonePage}
                    onItemsPerPageChange={setZonePageSize}
                  />
                </div>
              )}
            </>
          ) : (
            <div className="text-center py-8">
              <Globe className="h-10 w-10 text-muted-foreground/30 mx-auto mb-2" />
              <p className="text-sm text-muted-foreground">No DNS records found.</p>
            </div>
          )}

          <DialogFooter className="flex justify-between sm:justify-between">
            <Dialog open={addRecordOpen} onOpenChange={setAddRecordOpen}>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm" disabled={!selectedDomain}>
                  <Plus className="h-3 w-3 mr-1.5" />
                  Add Record
                </Button>
              </DialogTrigger>
              <DialogContent className="w-full max-w-[calc(100%-2rem)] sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>Add DNS Record</DialogTitle>
                  <DialogDescription>
                    Add a new DNS record to {selectedDomain?.domain}.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-2">
                  <div className="space-y-2">
                    <Label htmlFor="record-type">Type</Label>
                    <Select
                      value={newRecord.type}
                      onValueChange={(v) => setNewRecord((prev) => ({ ...prev, type: v }))}
                    >
                      <SelectTrigger id="record-type">
                        <SelectValue placeholder="Select type" />
                      </SelectTrigger>
                      <SelectContent>
                        {DNS_TYPES.map((t) => (
                          <SelectItem key={t} value={t}>
                            {t}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="record-name">Name</Label>
                    <Input
                      id="record-name"
                      value={newRecord.name}
                      onChange={(e) => setNewRecord((prev) => ({ ...prev, name: e.target.value }))}
                      placeholder="@ or subdomain"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="record-value">Value</Label>
                    <Input
                      id="record-value"
                      value={newRecord.value}
                      onChange={(e) => setNewRecord((prev) => ({ ...prev, value: e.target.value }))}
                      placeholder="IP address or target"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="record-ttl">TTL (seconds)</Label>
                    <Input
                      id="record-ttl"
                      type="number"
                      value={newRecord.ttl}
                      onChange={(e) => setNewRecord((prev) => ({ ...prev, ttl: Number(e.target.value) }))}
                      placeholder="3600"
                    />
                  </div>
                  {selectedDomainCfConnected && (
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          id="record-proxy"
                          checked={Boolean(newRecord.proxy)}
                          onChange={(e) => setNewRecord((prev) => ({ ...prev, proxy: e.target.checked }))}
                          className="h-4 w-4 border-input"
                        />
                        <Label htmlFor="record-proxy" className="cursor-pointer text-sm font-normal">
                          CloudFlare proxy (orange cloud)
                        </Label>
                      </div>
                    </div>
                  )}
                </div>
                <DialogFooter>
                  <Button variant="outline" size="sm" onClick={() => setAddRecordOpen(false)}>
                    <X className="h-3 w-3 mr-1.5" />
                    Cancel
                  </Button>
                  <Button size="sm" onClick={handleAddRecord} disabled={addingRecord}>
                    {addingRecord ? (
                      <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />
                    ) : (
                      <Plus className="h-3 w-3 mr-1.5" />
                    )}
                    Add Record
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            <Button size="sm" onClick={() => setZoneOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit DNS Record Dialog */}
      <Dialog open={editRecordOpen} onOpenChange={setEditRecordOpen}>
        <DialogContent className="w-full max-w-[calc(100%-2rem)] sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit DNS Record</DialogTitle>
            <DialogDescription>
              Update DNS record for {selectedDomain?.domain}.
            </DialogDescription>
          </DialogHeader>
          {editRecord && (
            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label>Type</Label>
                <Select
                  value={editRecord.type}
                  onValueChange={(v) => setEditRecord((prev) => prev ? { ...prev, type: v } : prev)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DNS_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Name</Label>
                <Input
                  value={editRecord.name}
                  onChange={(e) => setEditRecord((prev) => prev ? { ...prev, name: e.target.value } : prev)}
                />
              </div>
              <div className="space-y-2">
                <Label>Value</Label>
                <Input
                  value={editRecord.value}
                  onChange={(e) => setEditRecord((prev) => prev ? { ...prev, value: e.target.value } : prev)}
                />
              </div>
              <div className="space-y-2">
                <Label>TTL (seconds)</Label>
                <Input
                  type="number"
                  value={editRecord.ttl}
                  onChange={(e) => setEditRecord((prev) => prev ? { ...prev, ttl: Number(e.target.value) } : prev)}
                />
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="edit-record-proxy"
                    checked={Boolean(editRecord.proxy)}
                    onChange={(e) => setEditRecord((prev) => prev ? { ...prev, proxy: e.target.checked } : prev)}
                    disabled={!selectedDomainCfConnected}
                    className="h-4 w-4 border-input"
                  />
                  <Label
                    htmlFor="edit-record-proxy"
                    className={cn(
                      "text-sm font-normal",
                      selectedDomainCfConnected ? "cursor-pointer" : "cursor-not-allowed text-muted-foreground",
                    )}
                  >
                    CloudFlare proxy (orange cloud)
                  </Label>
                </div>
                {!selectedDomainCfConnected && (
                  <p className="text-xs text-muted-foreground">
                    Connect Cloudflare for this domain to change proxying.
                  </p>
                )}
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => { setEditRecordOpen(false); setEditRecord(null); }}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleSaveRecord} disabled={savingRecord}>
              {savingRecord && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add Cloudflare Token */}
      <Dialog
        open={addTokenOpen}
        onOpenChange={(open) => {
          if (addingToken) return;
          setAddTokenOpen(open);
          if (!open) {
            setNewTokenName("");
            setNewTokenValue("");
          }
        }}
      >
        <DialogContent className="w-full max-w-[calc(100%-2rem)] sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add Cloudflare Token</DialogTitle>
            <DialogDescription>
              Paste an API token from your Cloudflare account. It is stored by Enhance and returned obfuscated.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="cf-token-name">Friendly name</Label>
              <Input
                id="cf-token-name"
                value={newTokenName}
                onChange={(e) => setNewTokenName(e.target.value)}
                placeholder="Production Cloudflare"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cf-token-value">API token</Label>
              <Input
                id="cf-token-value"
                type="password"
                value={newTokenValue}
                onChange={(e) => setNewTokenValue(e.target.value)}
                placeholder="Cloudflare API token"
                autoComplete="off"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setAddTokenOpen(false)} disabled={addingToken}>
              Cancel
            </Button>
            <Button size="sm" onClick={handleAddToken} disabled={addingToken}>
              {addingToken && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}
              Add Token
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Attach Cloudflare Token */}
      <Dialog
        open={Boolean(attachDomain)}
        onOpenChange={(open) => {
          if (attaching) return;
          if (!open) {
            setAttachDomain(null);
            setAttachKeyId("");
          }
        }}
      >
        <DialogContent className="w-full max-w-[calc(100%-2rem)] sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Connect Cloudflare</DialogTitle>
            <DialogDescription>
              Attach a stored token to {attachDomain?.domain}. Point the domain at Cloudflare nameservers after connecting.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Token</Label>
              <Select value={attachKeyId} onValueChange={setAttachKeyId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select a token" />
                </SelectTrigger>
                <SelectContent position="popper">
                  {cfTokens.map((key) => (
                    <SelectItem key={key.id} value={key.id}>
                      {key.friendlyName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setAttachDomain(null);
                setAttachKeyId("");
              }}
              disabled={attaching}
            >
              Cancel
            </Button>
            <Button size="sm" onClick={handleAttachToken} disabled={attaching || !attachKeyId}>
              {attaching && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}
              Connect
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cloudflare Nameservers */}
      <Dialog
        open={Boolean(nsDomain)}
        onOpenChange={(open) => {
          if (!open) {
            setNsDomain(null);
            setNameServers([]);
            setNsStatus(null);
          }
        }}
      >
        <DialogContent className="w-full max-w-[calc(100%-2rem)] sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cloudflare Nameservers</DialogTitle>
            <DialogDescription>
              Use these nameservers at your registrar for {nsDomain?.domain}.
              {nsStatus ? ` Status: ${nsStatus}.` : ""}
            </DialogDescription>
          </DialogHeader>
          {nsLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : nameServers.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">No nameservers returned yet. Try again after Cloudflare finishes syncing the zone.</p>
          ) : (
            <ul className="space-y-2 py-2">
              {nameServers.map((ns) => (
                <li
                  key={ns}
                  className="flex items-center justify-between gap-2 rounded-md border border-border/80 px-3 py-2 font-mono text-sm"
                >
                  <span className="truncate">{ns}</span>
                  <Button variant="ghost" size="sm" className="h-7 px-2" onClick={() => handleCopyNs(ns)}>
                    <Copy className="h-3.5 w-3.5" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setNsDomain(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={addDomainOpen}
        onOpenChange={(open) => {
          if (addingDomain) return;
          setAddDomainOpen(open);
          if (!open) setNewDomain("");
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Add Domain</DialogTitle>
            <DialogDescription>
              Map a domain you own to this website. Staging and preview hostnames
              are not allowed.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="add-domain-name">Domain</Label>
            <Input
              id="add-domain-name"
              placeholder="example.com"
              value={newDomain}
              onChange={(e) => setNewDomain(e.target.value)}
              disabled={addingDomain}
              autoComplete="off"
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setAddDomainOpen(false)}
              disabled={addingDomain}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={() => void handleAddDomain()}
              disabled={addingDomain || !newDomain.trim()}
            >
              {addingDomain && <Loader2 className="h-3 w-3 mr-1.5 animate-spin" />}
              Add Domain
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </TerminalPanel>
  );
}
