import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "@/lib/toast";
import { ChevronDown, Loader2, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { TerminalPanel } from "@/components/terminal/TerminalPanel";
import { apiClient } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import {
  buildPresetDeleteItem,
  buildPresetUpdateItem,
  buildRedirectUpdateItem,
  CANONICAL_PRESETS,
  compileRedirectChain,
  findPresetForChain,
  isRedirectChain,
  isRedirectInputValid,
  renderChainSnippet,
  summarizeRedirectChain,
  type CanonicalPreset,
  type RedirectKind,
  type RedirectSourceType,
  type RewriteChain,
} from "./redirectBuilder";

interface Domain { id: string; domain: string; }

interface HtaccessChain {
  lineNumber: number;
  conds: { testString: string; condPattern: string; flags: string[] }[];
  rule: { pattern: string; substitution: string; flags: string[] };
}

interface WebserverRewrite {
  path: string;
  destinationFile: string;
}

interface Props {
  subscriptionId: string;
  domains: Domain[];
  mode?: "htaccess" | "webserver" | "both";
}

function nextLineNumber(chains: HtaccessChain[]): number {
  return chains.reduce((max, chain) => Math.max(max, chain.lineNumber), 0) + 1;
}

function formatChainFlags(flags: string[] | undefined): string {
  return (flags ?? []).filter(Boolean).join(",");
}

export default function RewritesCard({ subscriptionId, domains, mode = "both" }: Props) {
  const [htaccessChains, setHtaccessChains] = useState<HtaccessChain[]>([]);
  const [webserverRewrites, setWebserverRewrites] = useState<WebserverRewrite[]>([]);
  const [loadingHt, setLoadingHt] = useState(true);
  const [loadingWs, setLoadingWs] = useState(false);
  const [selectedDomainId, setSelectedDomainId] = useState<string>("");
  const [saving, setSaving] = useState(false);

  // Friendly redirect builder state
  const [sourceType, setSourceType] = useState<RedirectSourceType>("page");
  const [sourcePath, setSourcePath] = useState("");
  const [target, setTarget] = useState("");
  const [redirectKind, setRedirectKind] = useState<RedirectKind>("permanent");
  const [keepSubpath, setKeepSubpath] = useState(true);

  // Advanced raw editor state
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [editingLineNumber, setEditingLineNumber] = useState<number | null>(null);
  const [rawPattern, setRawPattern] = useState("");
  const [rawSubstitution, setRawSubstitution] = useState("");
  const [rawFlags, setRawFlags] = useState("L");

  const htBase = `/hosting/web/${subscriptionId}/htaccess`;
  const wsBase = `/hosting/web/${subscriptionId}/domains/${selectedDomainId}/webserver-rewrites`;
  const showHtaccess = mode === "htaccess" || mode === "both";
  const showWebserver = mode === "webserver" || mode === "both";

  const loadHtaccess = useCallback(async () => {
    if (!showHtaccess) return;
    setLoadingHt(true);
    try {
      const data = await apiClient.get<{ items: HtaccessChain[] }>(htBase);
      setHtaccessChains(data?.items ?? []);
    } catch {
      setHtaccessChains([]);
    } finally {
      setLoadingHt(false);
    }
  }, [htBase, showHtaccess]);

  const loadWebserver = useCallback(async () => {
    if (!showWebserver || !selectedDomainId) return;
    setLoadingWs(true);
    try {
      const data = await apiClient.get<{ rewrites: WebserverRewrite[] }>(wsBase);
      setWebserverRewrites(data?.rewrites ?? []);
    } catch {
      setWebserverRewrites([]);
    } finally {
      setLoadingWs(false);
    }
  }, [wsBase, selectedDomainId, showWebserver]);

  useEffect(() => { if (showHtaccess) loadHtaccess(); }, [loadHtaccess, showHtaccess]);
  useEffect(() => { if (showWebserver && selectedDomainId) loadWebserver(); }, [selectedDomainId, loadWebserver, showWebserver]);
  useEffect(() => {
    if (showWebserver && domains.length > 0 && !selectedDomainId) setSelectedDomainId(domains[0].id);
  }, [domains, selectedDomainId, showWebserver]);

  // ---------------------------------------------------------------------------
  // Derived lists (memoized — stable identity across renders)
  // ---------------------------------------------------------------------------

  const redirectChains = useMemo(
    () => htaccessChains.filter((chain) => isRedirectChain(chain as unknown as RewriteChain)),
    [htaccessChains],
  );

  const presetChainByLine = useMemo(() => {
    const map = new Map<string, HtaccessChain>();
    for (const preset of CANONICAL_PRESETS) {
      const match = htaccessChains.find(
        (chain) => findPresetForChain(chain as unknown as RewriteChain)?.id === preset.id,
      );
      if (match) map.set(preset.id, match);
    }
    return map;
  }, [htaccessChains]);

  // ---------------------------------------------------------------------------
  // Friendly builder: live compile + preview
  // ---------------------------------------------------------------------------

  const builderInput = { sourceType, sourcePath, target, kind: redirectKind, keepSubpath };
  const builderValid = isRedirectInputValid(builderInput);
  const compiledPreview = builderValid ? compileRedirectChain(builderInput) : null;

  const handleAddRedirect = async () => {
    const item = buildRedirectUpdateItem(builderInput, nextLineNumber(htaccessChains));
    if (!item) return;
    setSaving(true);
    try {
      await apiClient.patch(htBase, { items: [item] });
      toast.short("Redirect added");
      setSourcePath("");
      setTarget("");
      await loadHtaccess();
    } catch (err) {
      toast.errorDescribed("Failed to add redirect", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setSaving(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Canonical presets: one-click enable / remove
  // ---------------------------------------------------------------------------

  const handleTogglePreset = async (preset: CanonicalPreset) => {
    const existing = presetChainByLine.get(preset.id);
    setSaving(true);
    try {
      if (existing) {
        await apiClient.patch(htBase, { items: [buildPresetDeleteItem(existing.lineNumber)] });
        toast.short(`${preset.label} removed`);
      } else {
        await apiClient.patch(htBase, { items: [buildPresetUpdateItem(preset, nextLineNumber(htaccessChains))] });
        toast.short(`${preset.label} enabled`);
      }
      await loadHtaccess();
    } catch (err) {
      toast.errorDescribed(
        existing ? `Failed to remove ${preset.label}` : `Failed to enable ${preset.label}`,
        err instanceof Error ? err.message : "Unknown error",
      );
    } finally {
      setSaving(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Advanced raw editor: edit-in-place / delete / add
  // ---------------------------------------------------------------------------

  const resetRawForm = () => {
    setEditingLineNumber(null);
    setRawPattern("");
    setRawSubstitution("");
    setRawFlags("L");
  };

  const handleStartEditChain = (chain: HtaccessChain) => {
    setEditingLineNumber(chain.lineNumber);
    setRawPattern(chain.rule?.pattern ?? "");
    setRawSubstitution(chain.rule?.substitution ?? "");
    setRawFlags(formatChainFlags(chain.rule?.flags) || "L");
    setAdvancedOpen(true);
  };

  const handleDeleteChain = async (lineNumber: number) => {
    if (!confirm("Delete this rewrite chain?")) return;
    setSaving(true);
    try {
      await apiClient.patch(htBase, { items: [{ lineNumber }] });
      toast.short("Rewrite chain deleted");
      if (editingLineNumber === lineNumber) resetRawForm();
      await loadHtaccess();
    } catch (err) {
      toast.errorDescribed("Failed to delete chain", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitRaw = async () => {
    if (!rawPattern.trim() || !rawSubstitution.trim()) return;
    const flags = rawFlags
      .split(/[\s,]+/)
      .map((flag) => flag.trim())
      .filter(Boolean);

    const original = editingLineNumber !== null
      ? htaccessChains.find((chain) => chain.lineNumber === editingLineNumber)
      : undefined;
    const lineNumber = editingLineNumber !== null ? editingLineNumber : nextLineNumber(htaccessChains);

    setSaving(true);
    try {
      await apiClient.patch(htBase, {
        items: [{
          lineNumber,
          conds: original?.conds ?? [],
          rule: {
            pattern: rawPattern.trim(),
            substitution: rawSubstitution.trim(),
            flags,
          },
        }],
      });
      toast.short(editingLineNumber !== null ? `Updated line ${lineNumber}` : ".htaccess rewrite added");
      resetRawForm();
      await loadHtaccess();
    } catch (err) {
      toast.errorDescribed("Failed to save .htaccess rewrite", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setSaving(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Nginx webserver rewrites (simple path -> destination file)
  // ---------------------------------------------------------------------------

  const [newRewritePath, setNewRewritePath] = useState("");
  const [newRewriteDest, setNewRewriteDest] = useState("");

  const handleAddWebserverRewrite = async () => {
    if (!newRewritePath.trim() || !newRewriteDest.trim()) return;
    setSaving(true);
    try {
      await apiClient.put(wsBase, { path: newRewritePath.trim(), destinationFile: newRewriteDest.trim() });
      toast.short("Webserver rewrite added");
      setNewRewritePath("");
      setNewRewriteDest("");
      await loadWebserver();
    } catch (err) {
      toast.errorDescribed("Failed to add rewrite", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteWebserverRewrite = async (path: string) => {
    setSaving(true);
    try {
      await apiClient.delete(`${wsBase}?path=${encodeURIComponent(path)}`);
      toast.short("Rewrite deleted");
      await loadWebserver();
    } catch (err) {
      toast.errorDescribed("Failed to delete rewrite", err instanceof Error ? err.message : "Unknown error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <TerminalPanel title="URL Rewrites" prompt="$">
      <div className="flex flex-col gap-2 border-b border-border/80 bg-muted/15 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground inline-flex items-center gap-2">
          {showWebserver && !showHtaccess
            ? "Map request paths to files for this website's Nginx domains."
            : "Set up redirects and canonical rules without writing rewrite syntax."}
        </p>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => { if (showHtaccess) loadHtaccess(); if (showWebserver && selectedDomainId) loadWebserver(); }}>
            <RefreshCw className="h-3 w-3 mr-1.5" />Refresh
          </Button>
        </div>
      </div>
      <div className="p-4 sm:p-5 space-y-6">
        {showHtaccess && loadingHt ? (
          <div className="flex items-center justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : null}

        {showHtaccess && !loadingHt && (
          <>
            {/* ------------------------------------------------ Redirect builder */}
            <section className="space-y-3">
              <div>
                <h3 className="text-sm font-medium">Redirects</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Send visitors from an old address to a new one. No rewrite syntax needed — we write the rules for you.
                </p>
              </div>
              <div className="grid gap-3 lg:grid-cols-[170px_1fr_1fr_170px_auto] lg:items-end">
                <div className="flex flex-col gap-1">
                  <Label className="text-xs">What are you redirecting?</Label>
                  <Select value={sourceType} onValueChange={(value) => setSourceType(value as RedirectSourceType)}>
                    <SelectTrigger className="h-9 w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="page">A single page</SelectItem>
                      <SelectItem value="folder">Everything in a folder</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1">
                  <Label className="text-xs">{sourceType === "page" ? "Old page address" : "Old folder address"}</Label>
                  <Input
                    placeholder={sourceType === "page" ? "old-page" : "old-folder"}
                    value={sourcePath}
                    onChange={(event) => setSourcePath(event.target.value)}
                    className="h-9"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label className="text-xs">Send visitors to</Label>
                  <Input
                    placeholder="/new-path/ or https://example.com/page"
                    value={target}
                    onChange={(event) => setTarget(event.target.value)}
                    className="h-9"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label className="text-xs">Redirect type</Label>
                  <Select value={redirectKind} onValueChange={(value) => setRedirectKind(value as RedirectKind)}>
                    <SelectTrigger className="h-9 w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="permanent">Permanent (301)</SelectItem>
                      <SelectItem value="temporary">Temporary (302)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <Button size="sm" className="h-9" onClick={handleAddRedirect} disabled={saving || !builderValid}>
                  <Plus className="h-3 w-3 mr-1.5" />Add redirect
                </Button>
              </div>
              {sourceType === "folder" && (
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Switch size="sm" checked={keepSubpath} onCheckedChange={setKeepSubpath} />
                  Also redirect everything inside this folder, keeping the rest of the path
                </label>
              )}
              <div className="rounded-lg border border-border/70 bg-muted/20 p-3">
                <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground mb-1.5">
                  What we will write to .htaccess
                </p>
                {compiledPreview ? (
                  <pre className="font-mono text-xs text-foreground/90 whitespace-pre-wrap break-all">{renderChainSnippet(compiledPreview)}</pre>
                ) : (
                  <p className="text-xs text-muted-foreground">Fill in the fields above to preview the rewrite rules.</p>
                )}
              </div>

              {redirectChains.length > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>From</TableHead>
                      <TableHead>To</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead className="w-12" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {redirectChains.map((chain) => {
                      const summary = summarizeRedirectChain(chain as unknown as RewriteChain);
                      if (!summary) return null;
                      return (
                        <TableRow key={chain.lineNumber}>
                          <TableCell className="font-mono text-xs">
                            /{summary.source}
                            {summary.keepSubpath && <Badge variant="secondary" className="ml-1.5 text-[10px]">folder + subpages</Badge>}
                          </TableCell>
                          <TableCell className="font-mono text-xs">{summary.target}</TableCell>
                          <TableCell>
                            <Badge variant={summary.code === "302" ? "secondary" : "default"} className="text-[10px]">
                              {summary.code === "302" ? "Temporary (302)" : "Permanent (301)"}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => handleDeleteChain(chain.lineNumber)} disabled={saving}>
                              <Trash2 className="h-3.5 w-3.5 text-destructive" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              ) : (
                <p className="text-xs text-muted-foreground">No redirects yet. Add one above — most sites only need a few.</p>
              )}
            </section>

            {/* ------------------------------------------------ Canonical presets */}
            <section className="space-y-3">
              <div>
                <h3 className="text-sm font-medium">One-click setup</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Common setups applied for you. Click again to remove one.
                </p>
              </div>
              <div className="grid gap-3 md:grid-cols-3">
                {CANONICAL_PRESETS.map((preset) => {
                  const existing = presetChainByLine.get(preset.id);
                  const active = Boolean(existing);
                  return (
                    <div key={preset.id} className={cn(
                      "flex flex-col gap-2 rounded-lg border border-border/70 bg-card p-3",
                      active && "border-primary/40 ring-1 ring-primary/20",
                    )}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium">{preset.label}</span>
                        <Badge variant={active ? "default" : "secondary"} className="text-[10px]">
                          {active ? "Active" : "Not set"}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground flex-1">{preset.description}</p>
                      <pre className="font-mono text-[10px] leading-relaxed text-muted-foreground whitespace-pre-wrap break-all rounded-md bg-muted/30 p-2">
                        {renderChainSnippet(preset.core)}
                      </pre>
                      <Button
                        size="sm"
                        variant={active ? "outline" : "default"}
                        onClick={() => handleTogglePreset(preset)}
                        disabled={saving}
                      >
                        {active ? "Remove" : "Enable"}
                      </Button>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* ------------------------------------------------ Advanced raw editor */}
            <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
              <div className="rounded-lg border border-border/70">
                <CollapsibleTrigger asChild>
                  <button type="button" className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left">
                    <span>
                      <span className="text-sm font-medium block">Advanced</span>
                      <span className="text-xs text-muted-foreground">Raw .htaccess rules for patterns, flags, and conditions.</span>
                    </span>
                    <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", advancedOpen && "rotate-180")} />
                  </button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="border-t border-border/70 p-4 space-y-4">
                    {htaccessChains.length > 0 ? (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="w-14">Line</TableHead>
                            <TableHead>Conditions</TableHead>
                            <TableHead>Rule</TableHead>
                            <TableHead className="w-20" />
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {htaccessChains.map((chain) => (
                            <TableRow key={chain.lineNumber}>
                              <TableCell className="text-xs text-muted-foreground">{chain.lineNumber}</TableCell>
                              <TableCell className="font-mono text-xs text-muted-foreground">
                                {(chain.conds ?? []).length > 0 ? (
                                  <div className="space-y-0.5">
                                    {(chain.conds ?? []).map((cond, index) => (
                                      <div key={index}>
                                        {`RewriteCond ${cond.testString} ${cond.condPattern}${formatChainFlags(cond.flags) ? ` [${formatChainFlags(cond.flags)}]` : ""}`}
                                      </div>
                                    ))}
                                  </div>
                                ) : "—"}
                              </TableCell>
                              <TableCell className="font-mono text-xs">
                                <span className="text-blue-500">{chain.rule?.pattern}</span>
                                {" → "}
                                <span className="text-green-500">{chain.rule?.substitution}</span>
                                {formatChainFlags(chain.rule?.flags) && (
                                  <Badge variant="secondary" className="ml-1.5 text-[10px]">{formatChainFlags(chain.rule?.flags)}</Badge>
                                )}
                              </TableCell>
                              <TableCell>
                                <div className="flex items-center gap-1">
                                  <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => handleStartEditChain(chain)} disabled={saving}>
                                    <Pencil className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => handleDeleteChain(chain.lineNumber)} disabled={saving}>
                                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    ) : (
                      <p className="text-xs text-muted-foreground">No .htaccess rewrite rules found.</p>
                    )}
                    <div className="grid gap-3 lg:grid-cols-[1fr_1fr_160px_auto] lg:items-end">
                      <div className="flex flex-col gap-1">
                        <Label className="text-xs">Pattern</Label>
                        <Input placeholder="^old-path/?$" value={rawPattern} onChange={(event) => setRawPattern(event.target.value)} className="h-9" />
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label className="text-xs">Substitution</Label>
                        <Input placeholder="/new-path/" value={rawSubstitution} onChange={(event) => setRawSubstitution(event.target.value)} className="h-9" />
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label className="text-xs">Flags</Label>
                        <Input placeholder="L,R=301" value={rawFlags} onChange={(event) => setRawFlags(event.target.value)} className="h-9" />
                      </div>
                      <div className="flex items-center gap-2">
                        {editingLineNumber !== null && (
                          <Button variant="ghost" size="sm" className="h-9" onClick={resetRawForm} disabled={saving}>
                            Cancel
                          </Button>
                        )}
                        <Button size="sm" className="h-9" onClick={handleSubmitRaw} disabled={saving || !rawPattern.trim() || !rawSubstitution.trim()}>
                          {editingLineNumber !== null ? `Update line ${editingLineNumber}` : <><Plus className="h-3 w-3 mr-1.5" />Add</>}
                        </Button>
                      </div>
                    </div>
                    {editingLineNumber !== null && (
                      <p className="text-xs text-muted-foreground">
                        Editing line {editingLineNumber}. Conditions on this line are kept as-is; edit them via the pattern fields above only if you know what you are changing.
                      </p>
                    )}
                  </div>
                </CollapsibleContent>
              </div>
            </Collapsible>
          </>
        )}

        {/* ------------------------------------------------ Nginx webserver rewrites */}
        {showWebserver && (
          <section className="space-y-3">
            <div>
              <h3 className="text-sm font-medium">Webserver Rewrites</h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Nginx maps each path straight to a destination file. Status codes like 301/302 do not apply here.
              </p>
            </div>
            <div className="max-w-xs">
              <Label className="text-xs">Domain</Label>
              <Select value={selectedDomainId} onValueChange={setSelectedDomainId}>
                <SelectTrigger className="h-9 mt-1 w-full"><SelectValue placeholder="Select domain" /></SelectTrigger>
                <SelectContent>
                  {domains.map((d) => (<SelectItem key={d.id} value={d.id}>{d.domain}</SelectItem>))}
                </SelectContent>
              </Select>
            </div>
            {!selectedDomainId ? null : loadingWs ? (
              <div className="flex items-center justify-center py-4"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
            ) : (
              <>
                {webserverRewrites.length > 0 ? (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Path</TableHead>
                        <TableHead>Destination</TableHead>
                        <TableHead className="w-12" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {webserverRewrites.map((rw) => (
                        <TableRow key={rw.path}>
                          <TableCell className="font-mono text-sm">{rw.path}</TableCell>
                          <TableCell className="font-mono text-sm">{rw.destinationFile}</TableCell>
                          <TableCell>
                            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => handleDeleteWebserverRewrite(rw.path)} disabled={saving}>
                              <Trash2 className="h-3.5 w-3.5 text-destructive" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <p className="text-xs text-muted-foreground mb-3">No webserver rewrites found.</p>
                )}
                <div className="flex items-end gap-2 mt-3">
                  <div className="flex-1 space-y-1">
                    <Label className="text-xs">Path</Label>
                    <Input placeholder="/old-path" value={newRewritePath} onChange={(e) => setNewRewritePath(e.target.value)} className="h-9" />
                  </div>
                  <div className="flex-1 space-y-1">
                    <Label className="text-xs">Destination File</Label>
                    <Input placeholder="/new-path/index.html" value={newRewriteDest} onChange={(e) => setNewRewriteDest(e.target.value)} className="h-9" />
                  </div>
                  <Button size="sm" onClick={handleAddWebserverRewrite} disabled={saving || !newRewritePath.trim() || !newRewriteDest.trim()}>
                    <Plus className="h-3 w-3 mr-1.5" />Add
                  </Button>
                </div>
              </>
            )}
          </section>
        )}
      </div>
    </TerminalPanel>
  );
}