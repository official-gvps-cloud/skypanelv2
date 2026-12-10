import {
	AlertTriangle,
	Database,
	Edit2,
	Loader2,
	Lock,
	Plus,
	RefreshCw,
	Unplug,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "@/lib/toast";
import { ConfirmationDialog } from "@/components/admin/ConfirmationDialog";
import { Button } from "@/components/ui/button";
import { IconStack } from "@/components/shared/icon-stack";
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
import { Switch } from "@/components/ui/switch";
import { apiClient } from "@/lib/api";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import { getProviderDisplayName } from "@/lib/providerErrors";

interface Volume {
	id: string;
	label: string;
	status: string;
	size_gb: number;
	region: string;
	encryption_enabled: boolean;
	hourly_price_computed: number;
	monthly_price: number;
	filesystem_path: string | null;
	created_at: string;
	updated_at: string;
}

interface VolumePricing {
	is_active: boolean;
	per_gb_month: number;
	per_gb_hour: number;
	min_size_gb: number;
	max_size_gb: number;
	max_volumes_per_provider: number;
	current_count: number;
}

interface VolumesResponse {
	volumes: Volume[];
	pricing: VolumePricing;
}

interface VolumesTabProps {
	instanceId?: string;
	instanceLabel?: string;
	providerType?: string;
}


export default function VolumesTab({
	instanceId,
	instanceLabel,
	providerType,
}: VolumesTabProps) {
	const { formatPrice } = useMoneyFormat();
	const formatCurrency = (value: number, fractionDigits = 2) =>
		formatPrice(value, {
			minimumFractionDigits: fractionDigits,
			maximumFractionDigits: fractionDigits,
		});
	const formatRate = (value: number) =>
		formatPrice(value, {
			minimumFractionDigits: 4,
			maximumFractionDigits: 4,
		});
	const [volumes, setVolumes] = useState<Volume[]>([]);
	const [pricing, setPricing] = useState<VolumePricing | null>(null);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);

	// Create dialog
	const [createOpen, setCreateOpen] = useState(false);
	const [createLabel, setCreateLabel] = useState("");
	const [createSize, setCreateSize] = useState<string>("");
	const [createEncrypt, setCreateEncrypt] = useState(false);
	const [creating, setCreating] = useState(false);

	// Resize dialog
	const [resizeTarget, setResizeTarget] = useState<Volume | null>(null);
	const [resizeSize, setResizeSize] = useState<string>("");
	const [resizing, setResizing] = useState(false);

	// Detach confirmation
	const [detachTarget, setDetachTarget] = useState<Volume | null>(null);
	const [detaching, setDetaching] = useState(false);

	const providerName = useMemo(
		() => getProviderDisplayName(providerType),
		[providerType],
	);

	const loadVolumes = useCallback(async () => {
		if (!instanceId) return;
		setLoading(true);
		setError(null);
		try {
			const data = await apiClient.get<VolumesResponse>(
				`/vps/${instanceId}/volumes`,
			);
			setVolumes(data.volumes ?? []);
			setPricing(data.pricing ?? null);
		} catch (err: any) {
			setError(err?.message ?? "Failed to load volumes");
		} finally {
			setLoading(false);
		}
	}, [instanceId]);

	useEffect(() => {
		void loadVolumes();
	}, [loadVolumes]);

	const canMutate = pricing === null || pricing.is_active !== false;
	const slotsRemaining = pricing
		? Math.max(0, pricing.max_volumes_per_provider - volumes.length)
		: 0;
	const canAdd = canMutate && slotsRemaining > 0;

	const addDisabledReason = !pricing
		? "Loading…"
		: !pricing.is_active
			? "Volume sales are currently disabled. Contact support."
			: slotsRemaining <= 0
				? `Maximum volumes per instance reached (${pricing.max_volumes_per_provider}).`
				: undefined;

	const openCreate = () => {
		if (!pricing) return;
		setCreateLabel("");
		setCreateSize(String(pricing.min_size_gb));
		setCreateEncrypt(false);
		setCreateOpen(true);
	};

	const closeCreate = () => {
		if (creating) return;
		setCreateOpen(false);
	};

	const createSizeNumber = useMemo(() => {
		const n = Number(createSize);
		return Number.isFinite(n) ? n : 0;
	}, [createSize]);

	const createPreview = useMemo(() => {
		if (!pricing || createSizeNumber <= 0) return null;
		const monthly = pricing.per_gb_month * createSizeNumber;
		const hourly = pricing.per_gb_hour * createSizeNumber;
		return { monthly, hourly };
	}, [pricing, createSizeNumber]);

	const createInvalid = useMemo(() => {
		if (!pricing) return true;
		if (!createLabel.trim()) return true;
		if (createSizeNumber < pricing.min_size_gb) return true;
		if (createSizeNumber > pricing.max_size_gb) return true;
		return false;
	}, [pricing, createLabel, createSizeNumber]);

	const handleCreate = async () => {
		if (!instanceId || !pricing || createInvalid) return;
		setCreating(true);
		try {
			await apiClient.post(`/vps/${instanceId}/volumes`, {
				label: createLabel.trim(),
				size_gb: createSizeNumber,
				encryption_enabled: createEncrypt,
			});
			toast.short(`Volume "${createLabel.trim()}" created`);
			setCreateOpen(false);
			await loadVolumes();
		} catch (err: any) {
			toast.errorDescribed("Failed to create volume", err?.message ?? "Unknown error");
		} finally {
			setCreating(false);
		}
	};

	const openResize = (vol: Volume) => {
		setResizeTarget(vol);
		setResizeSize(String(vol.size_gb + 1));
	};

	const closeResize = () => {
		if (resizing) return;
		setResizeTarget(null);
	};

	const resizeSizeNumber = useMemo(() => {
		const n = Number(resizeSize);
		return Number.isFinite(n) ? n : 0;
	}, [resizeSize]);

	const resizePreview = useMemo(() => {
		if (!pricing || resizeSizeNumber <= 0) return null;
		const monthly = pricing.per_gb_month * resizeSizeNumber;
		const hourly = pricing.per_gb_hour * resizeSizeNumber;
		return { monthly, hourly };
	}, [pricing, resizeSizeNumber]);

	const resizeInvalid = useMemo(() => {
		if (!resizeTarget || !pricing) return true;
		if (resizeSizeNumber <= resizeTarget.size_gb) return true;
		if (resizeSizeNumber > pricing.max_size_gb) return true;
		return false;
	}, [resizeTarget, pricing, resizeSizeNumber]);

	const handleResize = async () => {
		if (!instanceId || !resizeTarget || resizeInvalid) return;
		setResizing(true);
		try {
			await apiClient.post(
				`/vps/${instanceId}/volumes/${resizeTarget.id}/resize`,
				{ size_gb: resizeSizeNumber },
			);
			toast.short(`Volume "${resizeTarget.label}" resized to ${resizeSizeNumber} GB`);
			setResizeTarget(null);
			await loadVolumes();
		} catch (err: any) {
			toast.errorDescribed("Failed to resize volume", err?.message ?? "Unknown error");
		} finally {
			setResizing(false);
		}
	};

	const handleDetach = async () => {
		if (!instanceId || !detachTarget) return;
		setDetaching(true);
		try {
			await apiClient.post(
				`/vps/${instanceId}/volumes/${detachTarget.id}/detach`,
			);
			toast.short(`Volume "${detachTarget.label}" detached`);
			setDetachTarget(null);
			await loadVolumes();
		} catch (err: any) {
			toast.errorDescribed("Failed to detach volume", err?.message ?? "Unknown error");
		} finally {
			setDetaching(false);
		}
	};

	if (loading && volumes.length === 0) {
		return (
			<section className="rounded-lg border border-border border-l-2 border-l-primary/40 bg-card p-4">
				<div className="flex items-center justify-center py-12">
					<Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
					<span className="ml-2 text-sm text-muted-foreground">
						Loading volumes...
					</span>
				</div>
			</section>
		);
	}

	if (error) {
		return (
			<section className="rounded-lg border border-border border-l-2 border-l-primary/40 bg-card p-4">
				<div className="py-8 text-center">
					<AlertTriangle className="h-8 w-8 text-destructive mx-auto mb-3" />
					<p className="text-sm text-muted-foreground mb-3">{error}</p>
					<Button variant="outline" size="sm" onClick={loadVolumes}>
						<RefreshCw className="h-3 w-3 mr-1.5" />
						Retry
					</Button>
				</div>
			</section>
		);
	}

	return (
		<section className="rounded-lg border border-border border-l-2 border-l-primary/40 bg-card p-4 space-y-4">
			<div className="flex items-start justify-between gap-3">
				<div className="space-y-1 min-w-0">
					<h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
						<Database className="h-4 w-4 text-primary" />
						<span>Volumes</span>
					</h2>
					<p className="text-sm text-muted-foreground">
						Block storage volumes attached to {instanceLabel ?? "this instance"}.
					</p>
					{pricing ? (
						<div className="space-y-1 text-xs text-muted-foreground">
							<div>
								Volumes are billed hourly at {formatRate(pricing.per_gb_month)}/GB-month
								({formatRate(pricing.per_gb_hour)}/GB-hour). {pricing.current_count} of{" "}
								{pricing.max_volumes_per_provider} slots used.
							</div>
							{!pricing.is_active ? (
								<div className="inline-flex items-center rounded-md bg-destructive/10 text-destructive px-2 py-1 text-xs font-medium">
									<AlertTriangle className="h-3 w-3 mr-1.5" />
									Volume sales are currently disabled.
								</div>
							) : null}
						</div>
					) : null}
				</div>
				<div className="flex gap-2 flex-shrink-0">
					<Button
						variant="outline"
						size="sm"
						onClick={openCreate}
						disabled={!canAdd}
						title={addDisabledReason ?? "Add a new volume"}
					>
						<Plus className="h-3 w-3 mr-1.5" />
						Add Volume
					</Button>
					<Button
						variant="outline"
						size="sm"
						onClick={loadVolumes}
						disabled={loading}
					>
						<RefreshCw
							className={`h-3 w-3 mr-1.5 ${loading ? "animate-spin" : ""}`}
						/>
						Refresh
					</Button>
				</div>
			</div>

			{volumes.length === 0 ? (
				<div className="rounded-lg border border-dashed border-border px-4 py-8 text-center">
					<IconStack aria-hidden="true" className="mx-auto mb-3 h-24 w-22 text-primary">
						<Database className="size-5 text-primary" />
					</IconStack>
					<p className="text-sm text-muted-foreground">
						No volumes attached. Add a volume to expand storage.
					</p>
				</div>
			) : (
				<div className="space-y-3">
					{volumes.map((vol) => (
						<div
							key={vol.id}
							className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-border bg-card p-4"
						>
								<div className="flex-1 min-w-0">
									<div className="flex items-center gap-2 flex-wrap">
										<Database className="h-4 w-4 text-muted-foreground flex-shrink-0" />
										<span className="font-medium text-sm text-foreground truncate">
											{vol.label}
										</span>
										<span
											className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
												vol.status === "active"
													? "bg-success/15 text-success border border-success/25"
													: vol.status === "failed"
														? "bg-destructive/15 text-destructive border border-destructive/25"
														: "bg-warning/15 text-warning border border-warning/25"
											}`}
										>
											{vol.status}
										</span>
										{vol.encryption_enabled ? (
											<span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium bg-primary/10 text-primary border border-primary/20">
												<Lock className="h-3 w-3" />
												Encrypted
											</span>
										) : (
											<span className="inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium bg-muted text-muted-foreground">
												Not encrypted
											</span>
										)}
									</div>
									<div className="mt-1 text-xs text-muted-foreground flex flex-wrap gap-x-4 gap-y-1">
										<span>Size: {vol.size_gb} GB</span>
										<span className="font-mono">{vol.region}</span>
										<span className="font-mono">
											{formatRate(vol.hourly_price_computed)}/hr
										</span>
										<span className="font-mono">
											{formatCurrency(vol.monthly_price)}/mo
										</span>
									</div>
								</div>
								<div className="flex gap-2">
									<Button
										variant="outline"
										size="sm"
										onClick={() => openResize(vol)}
										disabled={!canMutate || vol.status !== "active"}
										title={
											!canMutate
												? "Volume sales are currently disabled."
												: vol.status !== "active"
													? "Volume must be active to resize"
													: "Resize volume"
										}
									>
										<Edit2 className="h-3 w-3 mr-1.5" />
										Resize
									</Button>
									<Button
										variant="outline"
										size="sm"
										onClick={() => setDetachTarget(vol)}
										disabled={!canMutate || vol.status !== "active"}
										title={
											!canMutate
												? "Volume sales are currently disabled."
												: vol.status !== "active"
													? "Volume must be active to detach"
													: "Detach volume (becomes portable)"
										}
									>
										<Unplug className="h-3 w-3 mr-1.5" />
										Detach
									</Button>
								</div>
							</div>
						))}
					</div>
				)}

			{/* Create dialog */}
			<Dialog open={createOpen} onOpenChange={(open) => (!open ? closeCreate() : null)}>
				<DialogContent className="sm:max-w-lg">
					<DialogHeader>
						<DialogTitle>Add Volume</DialogTitle>
						<DialogDescription>
							Attach a new block storage volume to {instanceLabel ?? "this instance"}.
							Volumes are billed hourly from creation until deletion.
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-4">
						<div>
							<Label htmlFor="volume-label">Label</Label>
							<Input
								id="volume-label"
								value={createLabel}
								onChange={(e) => setCreateLabel(e.target.value)}
								placeholder="e.g. data-disk"
								maxLength={32}
								disabled={creating}
							/>
						</div>
						<div>
							<Label htmlFor="volume-size">Size (GB)</Label>
							<Input
								id="volume-size"
								type="number"
								value={createSize}
								onChange={(e) => setCreateSize(e.target.value)}
								min={pricing?.min_size_gb}
								max={pricing?.max_size_gb}
								disabled={creating}
							/>
							{pricing ? (
								<p className="mt-1 text-xs text-muted-foreground">
									Between {pricing.min_size_gb} and {pricing.max_size_gb} GB.
								</p>
							) : null}
						</div>
						<div className="space-y-2 rounded-lg border border-border bg-card p-3">
							<div className="flex items-center justify-between gap-3">
								<div>
									<Label htmlFor="volume-encrypt" className="cursor-pointer">
										Encrypt this volume
									</Label>
									<p className="text-xs text-muted-foreground mt-0.5">
										Encryption is configured at creation only.
									</p>
								</div>
								<Switch
									id="volume-encrypt"
									checked={createEncrypt}
									onCheckedChange={setCreateEncrypt}
									disabled={creating}
								/>
							</div>
							<div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs text-warning space-y-1.5">
								<div className="flex items-start gap-2">
									<AlertTriangle className="h-3.5 w-3.5 mt-0.5 flex-shrink-0" />
									<div>
										Once a volume is set as encrypted it cannot be undone.
									</div>
								</div>
								<div>
									Encryption overhead may impact volume IOPS performance. This may
									compound when multiple encryption-enabled volumes are attached to
									the same instance.
								</div>
								<div>
									User-side encryption on top of encryption-enabled volumes is
									discouraged at this time, as it could severely impact volume
									performance.
								</div>
							</div>
						</div>
						{createPreview ? (
							<div className="rounded-md bg-muted/40 p-3 text-xs text-muted-foreground">
								Estimated cost:{" "}
								<span className="font-mono text-foreground">
									{formatCurrency(createPreview.monthly)}/mo
								</span>{" "}
								(
								<span className="font-mono">
									{formatRate(createPreview.hourly)}/hr
								</span>
								)
							</div>
						) : null}
					</div>
					<DialogFooter>
						<Button variant="outline" onClick={closeCreate} disabled={creating}>
							Cancel
						</Button>
						<Button
							onClick={handleCreate}
							disabled={creating || createInvalid}
						>
							{creating ? (
								<>
									<Loader2 className="h-3 w-3 mr-1.5 animate-spin" />
									Creating...
								</>
							) : (
								"Create Volume"
							)}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* Resize dialog */}
			<Dialog
				open={!!resizeTarget}
				onOpenChange={(open) => (!open ? closeResize() : null)}
			>
				<DialogContent className="sm:max-w-md">
					<DialogHeader>
						<DialogTitle>Resize volume</DialogTitle>
						<DialogDescription>
							{resizeTarget
								? `Increase the size of "${resizeTarget.label}". Volumes can only be grown, not shrunk.`
								: ""}
						</DialogDescription>
					</DialogHeader>
					{resizeTarget ? (
						<div className="space-y-4">
							<div className="text-xs text-muted-foreground">
								Current: {resizeTarget.size_gb} GB ·{" "}
								<span className="font-mono">
									{formatCurrency(resizeTarget.monthly_price)}/mo
								</span>
							</div>
							<div>
								<Label htmlFor="resize-size">New size (GB)</Label>
								<Input
									id="resize-size"
									type="number"
									value={resizeSize}
									onChange={(e) => setResizeSize(e.target.value)}
									min={resizeTarget.size_gb + 1}
									max={pricing?.max_size_gb}
									disabled={resizing}
								/>
								{pricing ? (
									<p className="mt-1 text-xs text-muted-foreground">
										Between {resizeTarget.size_gb + 1} and {pricing.max_size_gb} GB.
									</p>
								) : null}
							</div>
							{resizePreview ? (
								<div className="rounded-md bg-muted/40 p-3 text-xs text-muted-foreground">
									New cost:{" "}
									<span className="font-mono text-foreground">
										{formatCurrency(resizePreview.monthly)}/mo
									</span>{" "}
									(
									<span className="font-mono">
										{formatRate(resizePreview.hourly)}/hr
									</span>
									)
								</div>
							) : null}
						</div>
					) : null}
					<DialogFooter>
						<Button variant="outline" onClick={closeResize} disabled={resizing}>
							Cancel
						</Button>
						<Button onClick={handleResize} disabled={resizing || resizeInvalid}>
							{resizing ? (
								<>
									<Loader2 className="h-3 w-3 mr-1.5 animate-spin" />
									Resizing...
								</>
							) : (
								"Resize"
							)}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* Detach confirmation */}
			<ConfirmationDialog
				isOpen={!!detachTarget}
				onClose={() => {
					if (!detaching) setDetachTarget(null);
				}}
				title={detachTarget ? `Detach volume "${detachTarget.label}"?` : "Detach volume?"}
				description={`This detaches the volume from ${instanceLabel ?? "this instance"} on ${providerName}; data is preserved and billing continues. You can attach it to another ${providerName} instance in the same region from the Volumes page.`}
				confirmText={detaching ? "Detaching..." : "Detach"}
				variant="warning"
				onConfirm={handleDetach}
				isLoading={detaching}
			/>
		</section>
	);
}
