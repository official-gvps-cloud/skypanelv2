/**
 * Region Label Manager Component
 * Admin interface for managing whitelabel region display names
 */

import { useState, useEffect, useRef } from "react";
import { Globe, Save, RotateCcw, Loader2, Upload } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { apiClient } from "@/lib/api";

interface RegionLabel {
  id: string;
  region_id: string;
  provider: string;
  display_label: string;
  display_country: string;
  created_at: string;
  updated_at: string;
}

type BulkLabelRow = {
  region_id: string;
  display_label: string;
  display_country: string;
};

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseBulkLabels(text: string, fileName: string): BulkLabelRow[] {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error("File is empty");
  }

  const isCsv =
    fileName.toLowerCase().endsWith(".csv") ||
    (!trimmed.startsWith("[") && !trimmed.startsWith("{"));

  if (!isCsv) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error("Invalid JSON — expected an array or { labels: [...] }");
    }

    let rows: unknown[];
    if (Array.isArray(parsed)) {
      rows = parsed;
    } else if (
      parsed &&
      typeof parsed === "object" &&
      Array.isArray((parsed as { labels?: unknown }).labels)
    ) {
      rows = (parsed as { labels: unknown[] }).labels;
    } else {
      throw new Error("JSON must be an array of labels or { labels: [...] }");
    }

    return rows.map((row, index) => {
      if (!row || typeof row !== "object") {
        throw new Error(`Row ${index + 1}: expected an object`);
      }
      const r = row as Record<string, unknown>;
      const region_id = String(r.region_id ?? "").trim();
      const display_label = String(r.display_label ?? "").trim();
      const display_country = String(r.display_country ?? "").trim();
      if (!region_id || !display_label || !display_country) {
        throw new Error(
          `Row ${index + 1}: region_id, display_label, and display_country are required`,
        );
      }
      return { region_id, display_label, display_country };
    });
  }

  // CSV: header row with region_id,display_label,display_country
  const lines = trimmed.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length < 2) {
    throw new Error("CSV must include a header row and at least one data row");
  }

  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/^\uFEFF/, ""));
  const regionIdx = headers.indexOf("region_id");
  const labelIdx = headers.indexOf("display_label");
  const countryIdx = headers.indexOf("display_country");
  if (regionIdx < 0 || labelIdx < 0 || countryIdx < 0) {
    throw new Error(
      "CSV header must include region_id, display_label, and display_country",
    );
  }

  return lines.slice(1).map((line, index) => {
    const cells = parseCsvLine(line);
    const region_id = (cells[regionIdx] || "").trim();
    const display_label = (cells[labelIdx] || "").trim();
    const display_country = (cells[countryIdx] || "").trim();
    if (!region_id || !display_label || !display_country) {
      throw new Error(
        `CSV row ${index + 2}: region_id, display_label, and display_country are required`,
      );
    }
    return { region_id, display_label, display_country };
  });
}

export default function RegionLabelManager() {
  const [labels, setLabels] = useState<RegionLabel[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<{
    display_label: string;
    display_country: string;
  }>({
    display_label: "",
    display_country: "",
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [bulkImporting, setBulkImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bulkFileInputRef = useRef<HTMLInputElement>(null);

  // Fetch labels on mount
  useEffect(() => {
    fetchLabels();
  }, []);

  const fetchLabels = async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await apiClient.get("/api/admin/platform/region-labels");
      if (response.success) {
        setLabels(response.labels || []);
      } else {
        setError("Failed to fetch region labels");
      }
    } catch (err: any) {
      console.error("Error fetching region labels:", err);
      setError(err.message || "Failed to fetch region labels");
    } finally {
      setLoading(false);
    }
  };

  const handleEdit = (label: RegionLabel) => {
    setEditingId(label.region_id);
    setEditForm({
      display_label: label.display_label,
      display_country: label.display_country,
    });
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setEditForm({ display_label: "", display_country: "" });
  };

  const handleSave = async (regionId: string) => {
    try {
      setSaving(true);
      const work = (async () => {
        const response = await apiClient.put(
          `/api/admin/platform/region-labels/${regionId}`,
          {
            display_label: editForm.display_label,
            display_country: editForm.display_country,
          },
        );
        if (!response.success) {
          throw new Error("Failed to update region label");
        }
        await fetchLabels();
        return response;
      })();
      toast.promise(work, {
        loading: "Updating region label…",
        success: "Region label updated",
        error: (e: any) => e?.message || "Failed to update region label",
      });
      await work;
      setEditingId(null);
    } catch (err: any) {
      // toast.promise already surfaced the error
      console.error("Error updating region label:", err);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async (regionId: string) => {
    try {
      setSaving(true);
      const work = (async () => {
        const response = await apiClient.delete(
          `/api/admin/platform/region-labels/${regionId}`,
        );
        if (!response.success) {
          throw new Error("Failed to reset region label");
        }
        await fetchLabels();
        return response;
      })();
      toast.promise(work, {
        loading: "Resetting region label…",
        success: "Region label reset to default",
        error: (e: any) => e?.message || "Failed to reset region label",
      });
      await work;
    } catch (err: any) {
      // toast.promise already surfaced the error
      console.error("Error resetting region label:", err);
    } finally {
      setSaving(false);
    }
  };

  const handleBulkFile = async (file: File | null) => {
    if (!file) return;
    setBulkImporting(true);
    try {
      const text = await file.text();
      const parsed = parseBulkLabels(text, file.name);
      if (parsed.length === 0) {
        throw new Error("No labels found in file");
      }

      const work = (async () => {
        const response = await apiClient.post(
          "/api/admin/platform/region-labels/bulk",
          { labels: parsed },
        );
        if (!response.success) {
          throw new Error(response.message || "Failed to bulk import region labels");
        }
        await fetchLabels();
        return response;
      })();

      toast.promise(work, {
        loading: `Importing ${parsed.length} region labels…`,
        success: `Updated ${parsed.length} region labels`,
        error: (e: any) => e?.message || "Failed to bulk import region labels",
      });
      await work;
    } catch (err: any) {
      console.error("Error bulk importing region labels:", err);
      toast.error(err?.message || "Failed to bulk import region labels");
    } finally {
      setBulkImporting(false);
      if (bulkFileInputRef.current) {
        bulkFileInputRef.current.value = "";
      }
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center p-12">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (error) {
    return (
      <Card className="border-l-2 border-l-primary/40">
        <CardContent className="p-6">
          <div className="text-center text-destructive">
            <p>{error}</p>
            <Button variant="outline" onClick={fetchLabels} className="mt-4">
              Try Again
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <Card className="border-l-2 border-l-primary/40">
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <Globe className="h-5 w-5 text-primary" />
                <CardTitle>Region Display Labels</CardTitle>
              </div>
              <CardDescription>
                Customize how region names appear to users on the homepage globe and
                throughout the platform. These labels are shown instead of the
                provider&apos;s native region names for whitelabeling.
              </CardDescription>
            </div>
            <div>
              <input
                ref={bulkFileInputRef}
                type="file"
                accept=".json,.csv,application/json,text/csv,text/plain"
                className="hidden"
                onChange={(e) => void handleBulkFile(e.target.files?.[0] ?? null)}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={bulkImporting || saving}
                onClick={() => bulkFileInputRef.current?.click()}
              >
                {bulkImporting ? (
                  <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4 mr-1" />
                )}
                Bulk import
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[140px]">Region ID</TableHead>
                  <TableHead>Display Name</TableHead>
                  <TableHead>Country</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {labels.map((label) => (
                  <TableRow key={label.id}>
                    <TableCell>
                      <Badge variant="outline" className="font-mono text-xs">
                        {label.region_id}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {editingId === label.region_id ? (
                        <Input
                          value={editForm.display_label}
                          onChange={(e) =>
                            setEditForm((prev) => ({
                              ...prev,
                              display_label: e.target.value,
                            }))
                          }
                          className="max-w-[200px]"
                          placeholder="Display name"
                        />
                      ) : (
                        <span className="font-medium">
                          {label.display_label}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      {editingId === label.region_id ? (
                        <Input
                          value={editForm.display_country}
                          onChange={(e) =>
                            setEditForm((prev) => ({
                              ...prev,
                              display_country: e.target.value,
                            }))
                          }
                          className="max-w-[160px]"
                          placeholder="Country"
                        />
                      ) : (
                        <span>{label.display_country}</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        {editingId === label.region_id ? (
                          <>
                            <Button
                              size="sm"
                              onClick={() => handleSave(label.region_id)}
                              disabled={saving}
                            >
                              <Save className="h-4 w-4 mr-1" />
                              Save
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={handleCancelEdit}
                              disabled={saving}
                            >
                              Cancel
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleEdit(label)}
                            >
                              Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleReset(label.region_id)}
                              disabled={saving}
                              title="Reset to default (delete custom label)"
                            >
                              <RotateCcw className="h-4 w-4" />
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {labels.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={4}
                      className="text-center py-8 text-muted-foreground"
                    >
                      No region labels found. Labels will be created when you
                      first edit them.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Card className="border-l-2 border-l-primary/40">
        <CardHeader>
          <CardTitle className="text-base">How It Works</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="list-disc list-inside space-y-2 text-sm text-muted-foreground">
            <li>
              <strong>Display Name:</strong> The friendly name shown on the
              homepage globe and throughout the platform (e.g., &quot;US East
              (Newark)&quot; instead of &quot;Newark&quot;)
            </li>
            <li>
              <strong>Country:</strong> The country name displayed alongside the
              region
            </li>
            <li>
              <strong>Reset:</strong> Clicking the reset button removes the
              custom label and the platform will use the provider&apos;s native
              region name
            </li>
            <li>
              <strong>Bulk import:</strong> Upload a JSON array (or{" "}
              <code className="text-xs">{"{ labels: [...] }"}</code>) or CSV with
              header <code className="text-xs">region_id,display_label,display_country</code>
            </li>
            <li>
              <strong>Globe Visualization:</strong> Changes take effect
              immediately on the homepage 3D globe
            </li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
