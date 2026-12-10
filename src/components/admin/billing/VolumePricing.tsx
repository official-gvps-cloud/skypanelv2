/**
 * Volume Pricing admin component.
 *
 * Now uses the single global pricing config (base cost + markup, per GB/month)
 * instead of the discontinued SSD/NVMe tier model. Also provides full cross-org
 * volumes management: list, create-on-behalf, grow-only resize, delete.
 *
 * Backend mount: /api/admin/volume-billing.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "@/lib/toast";
import {
	HardDrive,
	Loader2,
	Plus,
	RefreshCw,
	Trash2,
	Lock,
	ArrowUpNarrowWide,
} from "lucide-react";

import { apiClient } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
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
} from "@/components/ui/dialog";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
  selectItems,
} from "@/components/ui/select";

interface PricingConfig {
	base_price_per_gb_month: number;
	markup_price_per_gb_month: number;
	min_size_gb: number;
	max_size_gb: number;
	max_volumes_per_provider: number;
	is_active: boolean;
	notes: string | null;
	updated_at: string;
}

interface PricingGetResponse {
	pricing: PricingConfig;
	rates: { per_gb_month: number; per_gb_hour: number };
	preview: {
		min_size_gb_monthly: number;
		max_size_gb_monthly: number;
		sample_50gb_monthly: number;
		sample_50gb_hourly: number;
	};
}

interface VolumeRow {
	id: string;
	organization_id: string;
	organization_name: string;
	vps_id: string | null;
	vps_label: string | null;
	provider_volume_id: string;
	label: string;
	region: string;
	size_gb: number;
	status: string;
	hourly_price: number;
	encryption_enabled: boolean;
	last_billed_at: string | null;
	created_at: string;
}

interface OverviewResponse {
	stats: {
		total_volumes: number;
		active_volumes: number;
		total_capacity_gb: number;
	};
	by_status: Array<{ status: string; count: string; total_gb: string }>;
	by_organization: Array<{
		id: string;
		name: string;
		volume_count: string;
		total_gb: string;
	}>;
	pricing: PricingConfig;
}

interface TargetGroup {
	organization_id: string;
	organization_name: string;
	instances: Array<{
		id: string;
		label: string;
		status: string;
		region: string;
	}>;
}

type Tab = "pricing" | "volumes";

const HOURS_PER_MONTH = 730;

function fmtMoney(n: number | string | undefined | null, digits = 4): string {
	if (n === null || n === undefined || n === "") return "$0.0000";
	const num = typeof n === "number" ? n : parseFloat(n);
	if (Number.isNaN(num)) return "$0.0000";
	return `$${num.toFixed(digits)}`;
}

export function VolumePricing() {
	const [activeTab, setActiveTab] = useState<Tab>("pricing");
	const [pricing, setPricing] = useState<PricingConfig | null>(null);
	const [rates, setRates] = useState<{
		per_gb_month: number;
		per_gb_hour: number;
	}>({ per_gb_month: 0, per_gb_hour: 0 });
	const [overview, setOverview] = useState<OverviewResponse | null>(null);
	const [volumes, setVolumes] = useState<VolumeRow[]>([]);
	const [loading, setLoading] = useState(true);

	// Pricing edit form state
	const [pricingForm, setPricingForm] = useState<PricingConfig | null>(null);
	const [pricingSaving, setPricingSaving] = useState(false);

	// Create-on-behalf dialog state
	const [targets, setTargets] = useState<TargetGroup[]>([]);
	const [createOpen, setCreateOpen] = useState(false);
	const [creating, setCreating] = useState(false);
	const [form, setForm] = useState({
		organization_id: "",
		vps_id: "",
		label: "",
		size_gb: 50,
		encryption_enabled: false,
	});

	// Resize dialog
	const [resizeTarget, setResizeTarget] = useState<VolumeRow | null>(null);
	const [resizeSize, setResizeSize] = useState<number>(0);
	const [resizing, setResizing] = useState(false);

	// Delete confirm
	const [deleteTarget, setDeleteTarget] = useState<VolumeRow | null>(null);
	const [deleting, setDeleting] = useState(false);

	const loadPricing = useCallback(async () => {
		try {
			const data = await apiClient.get<PricingGetResponse>(
				"/admin/volume-billing/pricing",
			);
			setPricing(data.pricing);
			setRates(data.rates);
			setPricingForm(data.pricing);
		} catch {
			toast.error("Failed to load volume pricing config");
		}
	}, []);

	const loadVolumes = useCallback(async () => {
		try {
			const data = await apiClient.get<{ volumes: VolumeRow[] }>(
				"/admin/volume-billing/volumes",
			);
			setVolumes(data.volumes || []);
		} catch {
			toast.error("Failed to load volumes");
		}
	}, []);

	const loadOverview = useCallback(async () => {
		try {
			const data = await apiClient.get<OverviewResponse>(
				"/admin/volume-billing/volumes/overview",
			);
			setOverview(data);
		} catch {
			toast.error("Failed to load overview");
		}
	}, []);

	const loadAll = useCallback(async () => {
		setLoading(true);
		await Promise.all([loadPricing(), loadVolumes(), loadOverview()]);
		setLoading(false);
	}, [loadPricing, loadVolumes, loadOverview]);

	useEffect(() => {
		loadAll();
	}, [loadAll]);

	const loadTargets = useCallback(async () => {
		try {
			const data = await apiClient.get<{ targets: TargetGroup[] }>(
				"/admin/volume-billing/targets",
			);
			setTargets(data.targets || []);
		} catch {
			toast.error("Failed to load instances for create");
		}
	}, []);

	// --- Pricing form handlers ---
	const onPricingField = <K extends keyof PricingConfig>(
		key: K,
		value: PricingConfig[K],
	) => {
		setPricingForm((prev) => (prev ? { ...prev, [key]: value } : prev));
	};

	const savePricing = async () => {
		if (!pricingForm) return;
		if (pricingForm.min_size_gb > pricingForm.max_size_gb) {
			toast.error("Minimum size cannot exceed maximum size");
			return;
		}
		setPricingSaving(true);
		try {
			const work = apiClient.put<{ pricing: PricingConfig; rates: any }>(
				"/admin/volume-billing/pricing",
				pricingForm,
			);
			toast.promise(work, {
				loading: "Saving volume pricing…",
				success: "Volume pricing updated",
				error: (e: any) => e?.message || "Failed to save pricing",
			});
			const data = await work;
			setPricing(data.pricing);
			setRates({
				per_gb_month: data.rates.per_gb_month,
				per_gb_hour: data.rates.per_gb_hour,
			});
			setPricingForm(data.pricing);
		} catch {
			// toast.promise already surfaced
		} finally {
			setPricingSaving(false);
		}
	};

	// --- Create handlers ---
	const openCreate = async () => {
		await loadTargets();
		setForm({
			organization_id: "",
			vps_id: "",
			label: "",
			size_gb: pricing?.min_size_gb ?? 10,
			encryption_enabled: false,
		});
		setCreateOpen(true);
	};

	// Organizations available for the create-on-behalf dialog.
	const orgsForCreate = useMemo(
		() =>
			targets.map((t) => ({
				id: t.organization_id,
				name: t.organization_name,
			})),
		[targets],
	);

	// Instances for the currently selected organization.
	const vpsForSelectedOrg = useMemo(() => {
		const group = targets.find(
			(t) => t.organization_id === form.organization_id,
		);
		return group?.instances ?? [];
	}, [form.organization_id, targets]);

	const createVolume = async () => {
		if (!form.organization_id || !form.vps_id) {
			toast.error("Select an organization and an instance");
			return;
		}
		if (!form.label.trim()) {
			toast.error("Label is required");
			return;
		}
		setCreating(true);
		try {
			const work = apiClient.post("/admin/volume-billing/volumes", {
				organization_id: form.organization_id,
				vps_id: form.vps_id,
				label: form.label.trim(),
				size_gb: Number(form.size_gb),
				encryption_enabled: Boolean(form.encryption_enabled),
			});
			toast.promise(work, {
				loading: "Creating volume…",
				success: "Volume created and attached",
				error: (e: any) => e?.message || "Failed to create volume",
			});
			await work;
			setCreateOpen(false);
			await Promise.all([loadVolumes(), loadOverview()]);
		} catch {
			// toast.promise already surfaced
		} finally {
			setCreating(false);
		}
	};

	// --- Resize handlers ---
	const openResize = (vol: VolumeRow) => {
		setResizeTarget(vol);
		setResizeSize(vol.size_gb);
	};
	const doResize = async () => {
		if (!resizeTarget) return;
		if (resizeSize <= resizeTarget.size_gb) {
			toast.error("New size must be larger than current size");
			return;
		}
		setResizing(true);
		try {
			const work = apiClient.put(
				`/admin/volume-billing/volumes/${resizeTarget.id}/resize`,
				{ size_gb: Number(resizeSize) },
			);
			toast.promise(work, {
				loading: "Resizing volume…",
				success: "Volume resize requested",
				error: (e: any) => e?.message || "Failed to resize volume",
			});
			await work;
			setResizeTarget(null);
			await Promise.all([loadVolumes(), loadOverview()]);
		} catch {
			// toast.promise already surfaced
		} finally {
			setResizing(false);
		}
	};

	// --- Delete handlers ---
	const doDelete = async () => {
		if (!deleteTarget) return;
		setDeleting(true);
		try {
			const work = apiClient.delete(
				`/admin/volume-billing/volumes/${deleteTarget.id}`,
			);
			toast.promise(work, {
				loading: "Deleting volume…",
				success: "Volume deleted",
				error: (e: any) => e?.message || "Failed to delete volume",
			});
			await work;
			setDeleteTarget(null);
			await Promise.all([loadVolumes(), loadOverview()]);
		} catch {
			// toast.promise already surfaced
		} finally {
			setDeleting(false);
		}
	};


	const doDetach = async (vol: VolumeRow) => {
		if (!window.confirm(`Detach volume "${vol.label || vol.id}" from its instance?`)) return;
		try {
			const work = apiClient.post(`/admin/volume-billing/volumes/${vol.id}/detach`, {});
			toast.promise(work, {
				loading: "Detaching volume…",
				success: "Volume detach requested",
				error: (e: any) => e?.message || "Failed to detach volume",
			});
			await work;
			await Promise.all([loadVolumes(), loadOverview()]);
		} catch {
			// toast.promise already surfaced
		}
	};

	const doAttach = async (vol: VolumeRow) => {
		const vpsId = window.prompt("Enter VPS instance UUID to attach this volume to:");
		if (!vpsId?.trim()) return;
		try {
			const work = apiClient.post(`/admin/volume-billing/volumes/${vol.id}/attach`, {
				vps_id: vpsId.trim(),
			});
			toast.promise(work, {
				loading: "Attaching volume…",
				success: "Volume attach requested",
				error: (e: any) => e?.message || "Failed to attach volume",
			});
			await work;
			await Promise.all([loadVolumes(), loadOverview()]);
		} catch {
			// toast.promise already surfaced
		}
	};

	const openVolumeBilling = async (vol: VolumeRow) => {
		try {
			const data = await apiClient.get(`/admin/volume-billing/volumes/${vol.id}/billing`);
			const pretty = JSON.stringify(data, null, 2);
			window.alert(pretty.slice(0, 4000));
		} catch (e: any) {
			toast.error(e?.message || "Failed to load volume billing");
		}
	};

	const statusBadge = (status: string) => {
		const cls = {
			active: "bg-green-500/10 text-green-600",
			creating: "bg-yellow-500/10 text-yellow-600",
			resizing: "bg-blue-500/10 text-blue-600",
			detaching: "bg-blue-500/10 text-blue-600",
			deleting: "bg-orange-500/10 text-orange-600",
			failed: "bg-red-500/10 text-red-600",
		}[status] || "bg-muted text-muted-foreground";
		return <Badge className={cls}>{status}</Badge>;
	};

	if (loading) {
		return (
			<div className="flex items-center justify-center py-12">
				<Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
			</div>
		);
	}

	return (
		<div className="space-y-6">
			{/* Overview Stats */}
			{overview && (
				<div className="grid grid-cols-3 gap-4">
					<Card className="border-l-2 border-l-primary/40">
						<CardHeader className="pb-2">
							<CardTitle className="text-sm font-medium text-muted-foreground">
								Total Volumes
							</CardTitle>
						</CardHeader>
						<CardContent>
							<div className="text-2xl font-bold">
								{overview.stats.total_volumes}
							</div>
						</CardContent>
					</Card>
					<Card className="border-l-2 border-l-primary/40">
						<CardHeader className="pb-2">
							<CardTitle className="text-sm font-medium text-muted-foreground">
								Active Volumes
							</CardTitle>
						</CardHeader>
						<CardContent>
							<div className="text-2xl font-bold">
								{overview.stats.active_volumes}
							</div>
						</CardContent>
					</Card>
					<Card className="border-l-2 border-l-primary/40">
						<CardHeader className="pb-2">
							<CardTitle className="text-sm font-medium text-muted-foreground">
								Total Capacity
							</CardTitle>
						</CardHeader>
						<CardContent>
							<div className="text-2xl font-bold">
								{overview.stats.total_capacity_gb} GB
							</div>
						</CardContent>
					</Card>
				</div>
			)}

			{/* Tabs */}
			<div className="flex gap-4 border-b">
				<button
					className={cn(
						"px-4 py-2 text-sm font-medium border-b-2 transition-colors",
						activeTab === "pricing"
							? "border-primary text-primary"
							: "border-transparent text-muted-foreground hover:text-foreground",
					)}
					onClick={() => setActiveTab("pricing")}
				>
					Pricing
				</button>
				<button
					className={cn(
						"px-4 py-2 text-sm font-medium border-b-2 transition-colors",
						activeTab === "volumes"
							? "border-primary text-primary"
							: "border-transparent text-muted-foreground hover:text-foreground",
					)}
					onClick={() => setActiveTab("volumes")}
				>
					All Volumes
				</button>
				<div className="ml-auto flex items-center gap-2">
					<Button variant="outline" size="sm" onClick={loadAll}>
						<RefreshCw className="h-4 w-4 mr-1" /> Refresh
					</Button>
					{activeTab === "volumes" && (
						<Button size="sm" onClick={openCreate}>
							<Plus className="h-4 w-4 mr-1" /> Create Volume
						</Button>
					)}
				</div>
			</div>

			{/* Pricing Tab */}
			{activeTab === "pricing" && pricingForm && (
				<Card className="border-l-2 border-l-primary/40">
					<CardHeader>
						<CardTitle className="flex items-center gap-2">
							<HardDrive className="h-5 w-5" /> Volume Pricing
						</CardTitle>
						<CardDescription>
							Configure the base cost (what the upstream provider charges) and
							your markup, per GB per month. Customer rate = base + markup.
							Billing runs hourly from volume creation until deletion.
						</CardDescription>
					</CardHeader>
					<CardContent className="space-y-6">
						<div className="grid grid-cols-2 gap-4">
							<div>
								<Label>Base price / GB / month (upstream cost)</Label>
								<Input
									type="number"
									step="0.0001"
									value={pricingForm.base_price_per_gb_month}
									onChange={(e) =>
										onPricingField(
											"base_price_per_gb_month",
											parseFloat(e.target.value) || 0,
										)
									}
								/>
								<p className="text-xs text-muted-foreground mt-1">
									Block Storage typically costs ~$0.10/GB/mo upstream.
								</p>
							</div>
							<div>
								<Label>Markup / GB / month (your margin)</Label>
								<Input
									type="number"
									step="0.0001"
									value={pricingForm.markup_price_per_gb_month}
									onChange={(e) =>
										onPricingField(
											"markup_price_per_gb_month",
											parseFloat(e.target.value) || 0,
										)
									}
								/>
								<p className="text-xs text-muted-foreground mt-1">
									Added on top of base. Profit per GB/mo.
								</p>
							</div>
							<div>
								<Label>Minimum size (GB)</Label>
								<Input
									type="number"
									value={pricingForm.min_size_gb}
									onChange={(e) =>
										onPricingField(
											"min_size_gb",
											parseInt(e.target.value, 10) || 0,
										)
									}
								/>
							</div>
							<div>
								<Label>Maximum size (GB)</Label>
								<Input
									type="number"
									value={pricingForm.max_size_gb}
									onChange={(e) =>
										onPricingField(
											"max_size_gb",
											parseInt(e.target.value, 10) || 0,
										)
									}
								/>
								<p className="text-xs text-muted-foreground mt-1">
									Upstream hard cap is 10240 GB (10 TB).
								</p>
							</div>
							<div>
								<Label>Max volumes per instance</Label>
								<Input
									type="number"
									value={pricingForm.max_volumes_per_provider}
									onChange={(e) =>
										onPricingField(
											"max_volumes_per_provider",
											parseInt(e.target.value, 10) || 0,
										)
									}
								/>
							</div>
							<div className="flex flex-col">
								<Label>Active</Label>
								<div className="h-10 flex items-center">
									<Switch
										checked={pricingForm.is_active}
										onCheckedChange={(v) => onPricingField("is_active", v)}
									/>
									<span className="ml-3 text-sm text-muted-foreground">
										{pricingForm.is_active
											? "Customers can create volumes"
											: "Hidden from customers"}
									</span>
								</div>
							</div>
						</div>

						{/* Live preview */}
						<div className="rounded-md border border-primary/20 bg-muted/30 p-4 text-sm space-y-1">
							<div>
								Customer pays{" "}
								<span className="font-bold text-primary">
									{fmtMoney(rates.per_gb_month)}
								</span>{" "}
								/ GB / month ({" "}
								<span className="font-mono">
									{fmtMoney(rates.per_gb_hour, 8)}
								</span>{" "}
								/ GB / hour)
							</div>
							<div className="text-muted-foreground">
								A 50 GB volume: {fmtMoney(rates.per_gb_month * 50, 2)}/mo ≈{" "}
								{fmtMoney(
									(rates.per_gb_month / HOURS_PER_MONTH) * 50,
									6,
								)}
								/hr
							</div>
						</div>

						<div className="flex justify-end">
							<Button onClick={savePricing} disabled={pricingSaving}>
								{pricingSaving && (
									<Loader2 className="h-4 w-4 mr-2 animate-spin" />
								)}
								Save Changes
							</Button>
						</div>
					</CardContent>
				</Card>
			)}

			{/* Volumes Tab */}
			{activeTab === "volumes" && (
				<Card className="border-l-2 border-l-primary/40">
					<CardHeader>
						<CardTitle className="flex items-center gap-2">
							<HardDrive className="h-5 w-5" /> All Volumes
						</CardTitle>
						<CardDescription>
							Cross-organization Block Storage volumes. Admins can resize
							(grow only) or delete any volume.
						</CardDescription>
					</CardHeader>
					<CardContent>
						<div className="w-full overflow-auto">
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead>Label</TableHead>
										<TableHead>Organization</TableHead>
										<TableHead>Instance</TableHead>
										<TableHead>Region</TableHead>
										<TableHead>Size</TableHead>
										<TableHead>Encrypted</TableHead>
										<TableHead>$/mo</TableHead>
										<TableHead>Status</TableHead>
										<TableHead className="w-[110px]">Actions</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{volumes.length === 0 ? (
										<TableRow>
											<TableCell
												colSpan={9}
												className="text-center text-muted-foreground py-8"
											>
												No volumes provisioned yet.
											</TableCell>
										</TableRow>
									) : (
										volumes.map((v) => (
											<TableRow key={v.id}>
												<TableCell className="font-medium">
													{v.label}
												</TableCell>
												<TableCell>{v.organization_name}</TableCell>
												<TableCell>{v.vps_label || "—"}</TableCell>
												<TableCell>{v.region}</TableCell>
												<TableCell>{v.size_gb} GB</TableCell>
												<TableCell>
													{v.encryption_enabled ? (
														<Badge className="bg-primary/10 text-primary">
															<Lock className="h-3 w-3 mr-1" /> Yes
														</Badge>
													) : (
														<span className="text-muted-foreground">
															No
														</span>
													)}
												</TableCell>
												<TableCell>
													{rates.per_gb_month
														? fmtMoney(rates.per_gb_month * v.size_gb, 2)
														: fmtMoney(
																Number(v.hourly_price) * HOURS_PER_MONTH,
																2,
															)}
												</TableCell>
												<TableCell>{statusBadge(v.status)}</TableCell>
												<TableCell>
													<div className="flex gap-1">
														<Button
															variant="ghost"
															size="sm"
															className="h-8 w-8 p-0"
															title="Resize (grow only)"
															onClick={() => openResize(v)}
														>
															<ArrowUpNarrowWide className="h-4 w-4" />
														</Button>
														{v.vps_id ? (
															<Button
																variant="ghost"
																size="sm"
																className="h-8 px-2 text-xs"
																title="Detach volume"
																onClick={() => void doDetach(v)}
															>
																Detach
															</Button>
														) : (
															<Button
																variant="ghost"
																size="sm"
																className="h-8 px-2 text-xs"
																title="Attach volume"
																onClick={() => void doAttach(v)}
															>
																Attach
															</Button>
														)}
														<Button
															variant="ghost"
															size="sm"
															className="h-8 px-2 text-xs"
															title="Billing detail"
															onClick={() => void openVolumeBilling(v)}
														>
															Bill
														</Button>
														<Button
															variant="ghost"
															size="sm"
															className="h-8 w-8 p-0 text-destructive"
															title="Delete volume"
															onClick={() => setDeleteTarget(v)}
														>
															<Trash2 className="h-4 w-4" />
														</Button>
													</div>
												</TableCell>
											</TableRow>
										))
									)}
								</TableBody>
							</Table>
						</div>
					</CardContent>
				</Card>
			)}

			{/* Create-on-behalf dialog */}
			<Dialog open={createOpen} onOpenChange={setCreateOpen}>
				<DialogContent className="max-w-lg">
					<DialogHeader>
						<DialogTitle>Create Volume</DialogTitle>
						<DialogDescription>
							Create and attach a Block Storage volume to a customer instance.
						</DialogDescription>
					</DialogHeader>
					<div className="grid gap-4 py-2">
						<div>
							<Label>Organization</Label>
							<Select
                items={selectItems(orgsForCreate, (o) => o.id, (o) => o.name)}
								value={form.organization_id}
								onValueChange={(v) =>
									setForm((f) => ({ ...f, organization_id: v, vps_id: "" }))
								}
							>
								<SelectTrigger>
									<SelectValue placeholder="Select organization" />
								</SelectTrigger>
								<SelectContent>
									{orgsForCreate.map((o) => (
										<SelectItem key={o.id} value={o.id}>
											{o.name}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
						<div>
							<Label>Instance</Label>
							<Select
                items={selectItems(vpsForSelectedOrg, (s) => s.id, (s) => `${s.label} (${s.region}) — ${s.status}`)}
								value={form.vps_id}
								onValueChange={(v) => setForm((f) => ({ ...f, vps_id: v }))}
								disabled={!form.organization_id}
							>
								<SelectTrigger>
									<SelectValue placeholder="Select instance" />
								</SelectTrigger>
								<SelectContent>
									{vpsForSelectedOrg.map((s) => (
										<SelectItem key={s.id} value={s.id}>
											{s.label} ({s.region}) — {s.status}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
						<div>
							<Label>Label</Label>
							<Input
								value={form.label}
								onChange={(e) =>
									setForm((f) => ({ ...f, label: e.target.value }))
								}
								placeholder="data-volume-1"
							/>
						</div>
						<div>
							<Label>
								Size (GB) — range {pricing?.min_size_gb ?? 10} to{" "}
								{pricing?.max_size_gb ?? 10240}
							</Label>
							<Input
								type="number"
								min={pricing?.min_size_gb ?? 10}
								max={pricing?.max_size_gb ?? 10240}
								value={form.size_gb}
								onChange={(e) =>
									setForm((f) => ({
										...f,
										size_gb: parseInt(e.target.value, 10) || 0,
									}))
								}
							/>
							<p className="text-xs text-muted-foreground mt-1">
								~{fmtMoney(rates.per_gb_month * (form.size_gb || 0), 2)}/mo{" "}
								≈{" "}
								{fmtMoney(
									(rates.per_gb_month / HOURS_PER_MONTH) * (form.size_gb || 0),
									6,
								)}
								/hr for the customer
							</p>
						</div>
						<div className="flex items-center gap-3">
							<Switch
								checked={form.encryption_enabled}
								onCheckedChange={(v) =>
									setForm((f) => ({ ...f, encryption_enabled: v }))
								}
							/>
							<Label className="cursor-pointer">
								Encrypt volume (data at rest)
							</Label>
						</div>
						<p className="text-xs text-muted-foreground">
							Encrypted volumes may have slightly lower IOPS performance and
							cannot be decrypted after creation.
						</p>
					</div>
					<DialogFooter>
						<Button
							variant="outline"
							onClick={() => setCreateOpen(false)}
							disabled={creating}
						>
							Cancel
						</Button>
						<Button onClick={createVolume} disabled={creating}>
							{creating && (
								<Loader2 className="h-4 w-4 mr-2 animate-spin" />
							)}
							Create Volume
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* Resize dialog */}
			<Dialog
				open={!!resizeTarget}
				onOpenChange={(o) => !o && setResizeTarget(null)}
			>
				<DialogContent className="max-w-sm">
					<DialogHeader>
						<DialogTitle>Resize {resizeTarget?.label}</DialogTitle>
						<DialogDescription>
							Volumes can only be grown, not shrunk. Increase takes effect
							immediately; billing adjusts next cycle.
						</DialogDescription>
					</DialogHeader>
					<div className="py-2 space-y-2">
						<Label>
							New size (GB) — current {resizeTarget?.size_gb}
						</Label>
						<Input
							type="number"
							min={resizeTarget?.size_gb ?? 0}
							max={pricing?.max_size_gb ?? 10240}
							value={resizeSize}
							onChange={(e) =>
								setResizeSize(parseInt(e.target.value, 10) || 0)
							}
						/>
					</div>
					<DialogFooter>
						<Button
							variant="outline"
							onClick={() => setResizeTarget(null)}
							disabled={resizing}
						>
							Cancel
						</Button>
						<Button onClick={doResize} disabled={resizing}>
							{resizing && (
								<Loader2 className="h-4 w-4 mr-2 animate-spin" />
							)}
							Resize
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* Delete confirm dialog */}
			<Dialog
				open={!!deleteTarget}
				onOpenChange={(o) => !o && setDeleteTarget(null)}
			>
				<DialogContent className="max-w-sm">
					<DialogHeader>
						<DialogTitle>Delete {deleteTarget?.label}?</DialogTitle>
						<DialogDescription>
							This permanently destroys the volume and all of its data. The
							customer will be billed for the partial hour up to deletion.
						</DialogDescription>
					</DialogHeader>
					<DialogFooter>
						<Button
							variant="outline"
							onClick={() => setDeleteTarget(null)}
							disabled={deleting}
						>
							Cancel
						</Button>
						<Button
							variant="destructive"
							onClick={doDelete}
							disabled={deleting}
						>
							{deleting && (
								<Loader2 className="h-4 w-4 mr-2 animate-spin" />
							)}
							Delete Permanently
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</div>
	);
}
