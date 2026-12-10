import {
	AlertTriangle,
	ArrowDown,
	ArrowLeft,
	ArrowUp,
	Check,
	ChevronDown,
	ChevronLeft,
	ChevronRight,
	Cloud,
	Copy,
	Cpu,
	Database,
	Dices,
	Edit2,
	HardDrive,
	LifeBuoy,
	Loader2,
	MemoryStick,
	Network,
	Power,
	PowerOff,
	RefreshCw,
	RotateCcw,
	SatelliteDish,
	Search,
	Server,
	Terminal as TerminalIcon,
	Trash2,
	X,
} from "lucide-react";
import { IconStack } from "@/components/shared/icon-stack";
import type React from "react";
import { useQuery } from "@tanstack/react-query";
import {
	lazy,
	Suspense,
	useCallback,
	useEffect,
	useMemo,
	useState,
} from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
	Area,
	AreaChart,
	CartesianGrid,
	Line,
	LineChart,
	XAxis,
	YAxis,
} from "recharts";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { useMoneyFormat } from "@/hooks/useMoneyFormat";
import { BRAND_NAME } from "@/lib/brand";
import { buildVpsTabsForProvider } from "@/lib/vpsTabs";
import { Button } from "@/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import {
	ChartContainer,
	ChartLegend,
	ChartLegendContent,
	ChartTooltip,
	ChartTooltipContent,
} from "@/components/ui/chart";
import {
	formatBitsPerSec,
	formatBlocksPerSec,
	formatPercent,
} from "@/lib/metricsFormat";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
  selectItems,
} from "@/components/ui/select";
import { ActiveHoursDisplay } from "@/components/VPS/ActiveHoursDisplay";
import RebuildOSSelect from "@/components/VPS/RebuildOSSelect";
import { SSHKeyAccordionSelect } from "@/components/VPS/SSHKeyAccordionSelect";
import { Switch } from "@/components/ui/switch";
import {
	Collapsible,
	CollapsibleContent,
	CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { apiClient } from "@/lib/api";
import { generatePassword } from "@/lib/generatePassword";
import { egressService } from "@/services/egressService";
import { useAuth } from "../contexts/AuthContext";
import { useBreadcrumb } from "../contexts/BreadcrumbContext";
import ActivityTab from "./VPSDetail/ActivityTab";
import BackupsTab from "./VPSDetail/BackupsTab";
import FirewallTab from "./VPSDetail/FirewallTab";
import NetworkingTab from "./VPSDetail/NetworkingTab";
import NotesTab from "./VPSDetail/NotesTab";
import OverviewTab from "./VPSDetail/OverviewTab";
import { RecoveryCheatsheet } from "./vps-detail/RecoveryCheatsheet";
import VPSDisksTab from "./vps-detail/VPSDisksTab";
import VolumesTab from "./vps-detail/VolumesTab";

const LazySSHTerminal = lazy(() =>
	import("@/components/VPS/SSHTerminal").then((m) => ({
		default: m.SSHTerminal,
	})),
);

import type {
	BackupPricing,
	FirewallRule,
	RdnsSource,
	TabDefinition,
	TabId,
	InstanceEventSummary,
	VpsDetailResponse,
	VpsInstanceDetail,
} from "./VPSDetail/types";

const statusStyles: Record<string, string> = {
	running:
		"border border-success/25 bg-success/15 text-success dark:border-success/30 dark:bg-success/25 dark:text-success-foreground",
	stopped: "border border-border bg-muted text-muted-foreground",
	provisioning:
		"border border-primary/20 bg-primary/10 text-primary dark:border-primary/40 dark:bg-primary/25 dark:text-primary-foreground",
	migrating:
		"border border-primary/20 bg-primary/10 text-primary dark:border-primary/40 dark:bg-primary/25 dark:text-primary-foreground",
	rebooting:
		"border border-warning/25 bg-warning/15 text-warning dark:border-warning/30 dark:bg-warning/25 dark:text-warning-foreground",
	error:
		"border border-destructive/25 bg-destructive/15 text-destructive dark:border-destructive/30 dark:bg-destructive/25 dark:text-destructive-foreground",
	unknown:
		"border border-muted bg-muted text-muted-foreground dark:border-muted/60 dark:bg-muted/50 dark:text-muted-foreground",
};

const formatDateTime = (value: string | null): string => {
	if (!value) return "—";
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
};



const formatRelativeTime = (value: string | null): string => {
	if (!value) return "";
	const timestamp = new Date(value).getTime();
	if (!Number.isFinite(timestamp)) return "";
	const diffMs = Date.now() - timestamp;
	const minutes = Math.floor(diffMs / 60000);
	if (minutes < 1) return "just now";
	if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
	const days = Math.floor(hours / 24);
	if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;
	const weeks = Math.floor(days / 7);
	if (weeks < 4) return `${weeks} week${weeks === 1 ? "" : "s"} ago`;
	const months = Math.floor(days / 30);
	return `${months} month${months === 1 ? "" : "s"} ago`;
};

const formatMemory = (memoryMb: number): string => {
	if (!Number.isFinite(memoryMb) || memoryMb <= 0) return "—";
	if (memoryMb >= 1024) {
		return `${(memoryMb / 1024).toFixed(1)} GB`;
	}
	return `${memoryMb} MB`;
};

const formatStorage = (disk: number): string => {
	if (!Number.isFinite(disk) || disk <= 0) return "—";
	const diskGb = disk >= 1024 ? disk / 1024 : disk;
	return `${diskGb % 1 === 0 ? diskGb.toFixed(0) : diskGb.toFixed(1)} GB`;
};

const formatTransferAllowance = (transferGb: number): string => {
	if (!Number.isFinite(transferGb) || transferGb <= 0) return "—";
	return `${transferGb} GB`;
};

const formatSizeFromMb = (sizeMb: number): string => {
	if (!Number.isFinite(sizeMb) || sizeMb <= 0) return "—";
	if (sizeMb >= 1024) {
		return `${(sizeMb / 1024).toFixed(2)} GB`;
	}
	return `${sizeMb.toFixed(0)} MB`;
};

/** True when a series has samples but every value is 0 (idle resource, not "no data"). */
const isFlatZero = (series: { value: number }[]): boolean =>
	series.length > 0 && series.every((p) => p.value === 0);

const classifyProviderIpv4 = (
	address: string,
): "public" | "private" | "unknown" => {
	const segments = address.split(".").map((part) => Number(part));
	if (
		segments.length !== 4 ||
		segments.some((part) => Number.isNaN(part) || part < 0 || part > 255)
	) {
		return "unknown";
	}
	const [octet1, octet2] = segments;
	if (octet1 === 10) return "private";
	if (octet1 === 172 && octet2 >= 16 && octet2 <= 31) return "private";
	if (octet1 === 192 && octet2 === 168) return "private";
	if (octet1 === 100 && octet2 >= 64 && octet2 <= 127) return "private";
	return "public";
};

// Helper function to determine if rDNS should be displayed for white-labeling
const shouldDisplayRdns = (rdns: string | null): boolean => {
	if (!rdns || rdns.trim().length === 0) {
		return false;
	}

	// Hide default Linode rDNS domains to maintain white-labeling
	if (rdns.includes(".ip.linodeusercontent.com")) {
		return false;
	}

	// Show any custom rDNS the user has explicitly configured
	return true;
};

const statusActionLabel: Record<"boot" | "shutdown" | "reboot", string> = {
	boot: "Power On",
	shutdown: "Power Off",
	reboot: "Reboot",
};

// Progress indicator helpers
const clampPercent = (value: any): number | null => {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		return null;
	}
	if (value < 0) return 0;
	if (value > 100) return 100;
	return value;
};

const getProgressValue = (detail: VpsInstanceDetail | null): number | null => {
	if (!detail) return null;

	const providerPercent = clampPercent(
		detail.providerProgress?.percent ?? detail.progressPercent ?? null,
	);
	if (providerPercent !== null) {
		if (
			providerPercent >= 100 &&
			(detail.status === "running" || detail.status === "stopped")
		) {
			return null;
		}
		return providerPercent;
	}

	if (detail.status === "provisioning") {
		if (detail.createdAt) {
			const createdTime = new Date(detail.createdAt).getTime();
			if (!Number.isNaN(createdTime)) {
				const now = Date.now();
				const elapsed = now - createdTime;
				const estimatedTotal = 5 * 60 * 1000; // 5 minutes fallback heuristic
				return Math.min(90, (elapsed / estimatedTotal) * 100);
			}
		}
		return 25;
	}
	if (detail.status === "rebooting") return 60;
	if (detail.status === "restoring") return 40;
	if (detail.status === "backing_up") return 70;
	if (detail.status === "rebuilding") return 30;
	return null;
};

const getProgressText = (
	status: string,
	providerMessage?: string | null,
): string => {
	if (
		providerMessage &&
		typeof providerMessage === "string" &&
		providerMessage.trim().length > 0
	) {
		return providerMessage.trim();
	}
	switch (status) {
		case "provisioning":
			return "Provisioning server...";
		case "migrating":
			return "Changing plan — migrating server, please wait...";
		case "rebooting":
			return "Rebooting server...";
		case "restoring":
			return "Restoring backup...";
		case "backing_up":
			return "Creating backup...";
		case "rebuilding":
			return "Rebuilding server...";
		default:
			return "";
	}
};

const isTransitionalState = (status: string): boolean => {
	return [
		"provisioning",
		"migrating",
		"rebooting",
		"restoring",
		"backing_up",
		"rebuilding",
	].includes(status);
};

const BACKUP_DAY_CHOICES: Array<{ value: string; label: string }> = [
	{ value: "", label: "Auto (provider selected)" },
	{ value: "Sunday", label: "Sunday" },
	{ value: "Monday", label: "Monday" },
	{ value: "Tuesday", label: "Tuesday" },
	{ value: "Wednesday", label: "Wednesday" },
	{ value: "Thursday", label: "Thursday" },
	{ value: "Friday", label: "Friday" },
	{ value: "Saturday", label: "Saturday" },
];

const describeBackupWindow = (value: string): string => {
	if (!value.startsWith("W")) {
		return value;
	}
	const startHour = Number(value.slice(1));
	if (!Number.isFinite(startHour)) {
		return value;
	}
	const endHour = (startHour + 2) % 24;
	const startLabel = `${String(startHour).padStart(2, "0")}:00`;
	const endLabel = `${String(endHour).padStart(2, "0")}:00`;
	return `${startLabel} - ${endLabel} UTC`;
};

const BACKUP_WINDOW_CHOICES: Array<{ value: string; label: string }> = [
	{ value: "", label: "Auto (provider selected)" },
	"W0",
	"W2",
	"W4",
	"W6",
	"W8",
	"W10",
	"W12",
	"W14",
	"W16",
	"W18",
	"W20",
	"W22",
].map((option) =>
	typeof option === "string"
		? { value: option, label: describeBackupWindow(option) }
		: option,
);

const VPSDetail: React.FC = () => {
	const { formatPrice: formatCurrency, formatPriceHourly: formatHourlyCurrency } =
		useMoneyFormat();
	const { id, tab: tabParam } = useParams<{ id: string; tab: string }>();
	const navigate = useNavigate();
	const { user } = useAuth();
	const { setDynamicOverride, removeDynamicOverride } = useBreadcrumb();

	const [detail, setDetail] = useState<VpsInstanceDetail | null>(null);
	const [loading, setLoading] = useState<boolean>(true);
	const [refreshing, setRefreshing] = useState<boolean>(false);
	const [error, setError] = useState<string | null>(null);
	const [actionLoading, setActionLoading] = useState<
		"boot" | "shutdown" | "reboot" | null
	>(null);
	// Active tab is URL-driven (/vps/:id/:tab) so the sidebar drill-down and
	// browser back/forward can both navigate. Defaults to "overview" when no
	// tab is in the URL. The two former `setActiveTab` call sites are now
	// `navigate(...)` calls.
	const activeTab: TabId = (tabParam as TabId) || "overview";
	const [sshModalOpen, setSshModalOpen] = useState(false);
	const [sshConfirmOpen, setSshConfirmOpen] = useState(false);
	const [sshConfirmPassword, setSshConfirmPassword] = useState("");
	const [sshConfirmTotp, setSshConfirmTotp] = useState("");
	const [sshConfirmLoading, setSshConfirmLoading] = useState(false);
	const [sshConfirmError, setSshConfirmError] = useState<string | null>(null);
	const [backupAction, setBackupAction] = useState<
		"enable" | "disable" | "snapshot" | null
	>(null);
	const [scheduleDay, setScheduleDay] = useState<string>("");
	const [scheduleWindow, setScheduleWindow] = useState<string>("");
	const [scheduleBusy, setScheduleBusy] = useState<boolean>(false);
	const [restoreBusyId, setRestoreBusyId] = useState<number | null>(null);
	const [snapshotLabel, setSnapshotLabel] = useState<string>("");
	const [rdnsEditor, setRdnsEditor] = useState<
		Record<string, { value: string; editing: boolean; saving: boolean }>
	>({});

	// Hostname editing state
	const [hostnameEditing, setHostnameEditing] = useState<boolean>(false);
	const [hostnameValue, setHostnameValue] = useState<string>("");
	const [hostnameSaving, setHostnameSaving] = useState<boolean>(false);
	const [hostnameError, setHostnameError] = useState<string>("");

	// Watchdog toggle state
	const [watchdogSaving, setWatchdogSaving] = useState<boolean>(false);

	// Notes state
	const [notesValue, setNotesValue] = useState<string>("");
	const [notesEditing, setNotesEditing] = useState<boolean>(false);
	const [notesSaving, setNotesSaving] = useState<boolean>(false);

	// IPv6 RDNS dialog state
	const [ipv6RdnsDialog, setIpv6RdnsDialog] = useState<{
		open: boolean;
		rangeBase: string;
		prefix: number;
		ipAddress: string;
		domain: string;
		saving: boolean;
		deletingAddress: string | null;
		existingRecords: Array<{ address: string; rdns: string }>;
		loadingRecords: boolean;
		recordsFilter: string;
		recordsPage: number;
	}>({
		open: false,
		rangeBase: "",
		prefix: 64,
		ipAddress: "",
		domain: "",
		saving: false,
		deletingAddress: null,
		existingRecords: [],
		loadingRecords: false,
		recordsFilter: "",
		recordsPage: 0,
	});

	// Egress credits state
	const [egressBalance, setEgressBalance] = useState<number | null>(null);
	const [egressLoading, setEgressLoading] = useState<boolean>(false);
	const [egressMonthlyUsed, setEgressMonthlyUsed] = useState<number>(0);

	// Rebuild (reinstall) state
	const [rebuildDialogOpen, setRebuildDialogOpen] = useState<boolean>(false);
	const [rebuildImage, setRebuildImage] = useState<string>("");
	const [rebuildPassword, setRebuildPassword] = useState<string>("");
	const [rebuildConfirmLabel, setRebuildConfirmLabel] = useState<string>("");
	const [rebuildLoading, setRebuildLoading] = useState<boolean>(false);

	// Rescue mode state
	const [rescueDialogOpen, setRescueDialogOpen] = useState<boolean>(false);
	const [rescueConfirmLabel, setRescueConfirmLabel] = useState<string>("");
	const [rescueLoading, setRescueLoading] = useState<boolean>(false);
	const [rescuePassword, setRescuePassword] = useState<string>("");
	const [rescueLastPassword, setRescueLastPassword] = useState<string | null>(null);
	const [rescuePostStartOpen, setRescuePostStartOpen] = useState<boolean>(false);
	const [exitRescueDialogOpen, setExitRescueDialogOpen] = useState<boolean>(false);
	const [exitConfirmLabel, setExitConfirmLabel] = useState<string>("");
	const [exitRescueLoading, setExitRescueLoading] = useState<boolean>(false);
	// When rescue is active we render the in-house SSH terminal inline on the
	// SSH tab (the bridge already authenticates to the recovery environment
	// using the platform's stored rescue credential). The upstream Linode web
	// LISH console cannot be embedded — login.linode.com sets
	// `frame-ancestors 'none'` and requires the user's browser session, which
	// the platform does not have. We no longer open an iframe at all.
	const [rescueDisks, setRescueDisks] = useState<Array<{ id: number; label: string; size: number; filesystem: string }>>([]);
	const [rescueDisksLoading, setRescueDisksLoading] = useState<boolean>(false);
	const [rescueDevices, setRescueDevices] = useState<Record<string, { disk_id?: number }>>({});
	const [availableImages, setAvailableImages] = useState<
		Array<{ id: string; label: string; vendor: string }>
	>([]);
	const [imagesLoading, setImagesLoading] = useState<boolean>(false);
	const [rebuildSSHKeys, setRebuildSSHKeys] = useState<string[]>([]);
	const [organizationSSHKeys, setOrganizationSSHKeys] = useState<
		Array<{ id: string; name: string; fingerprint: string }>
	>([]);
	const [sshKeysLoading, setSshKeysLoading] = useState<boolean>(false);
	const [rebuildBooted, setRebuildBooted] = useState<boolean>(true);
	const [rebuildDiskEncryption, setRebuildDiskEncryption] =
		useState<string>("");
	const [rebuildMaintenancePolicy, setRebuildMaintenancePolicy] =
		useState<string>("");
	const [rebuildShowAdvanced, setRebuildShowAdvanced] =
		useState<boolean>(false);

	const tabDefinitions = useMemo<TabDefinition[]>(
		() =>
			buildVpsTabsForProvider(detail?.providerType).map((t) => ({
				id: t.id,
				label: t.label,
				icon: t.icon,
			})),
		[detail?.providerType],
	);

	// Guard: if the URL holds a tab id that isn't valid for the current
	// provider (user typed /vps/:id/bogus, or a non-Linode instance loaded
	// while on a Linode-only tab), bounce to overview. Mirrors the same
	// pattern in HostingDetail.tsx. `tabDefinitions` includes all 9 tabs
	// during the brief pre-detail-load window (Linode is the default when
	// providerType is undefined), so the guard is only strict about ids
	// that are truly unknown for the resolved provider.
	useEffect(() => {
		if (!id) return;
		const validIds = new Set<string>(tabDefinitions.map((t) => t.id));
		if (tabParam && !validIds.has(tabParam)) {
			navigate(`/vps/${id}`, { replace: true });
		}
	}, [id, tabParam, tabDefinitions, navigate]);

	const resetSshConfirmState = useCallback(() => {
		setSshConfirmPassword("");
		setSshConfirmTotp("");
		setSshConfirmError(null);
	}, []);

	const handleOpenSshRequest = useCallback(() => {
		if (!detail?.id) {
			toast.error("Instance ID unavailable. Please refresh and try again.");
			return;
		}

		resetSshConfirmState();
		setSshConfirmLoading(false);
		setSshConfirmOpen(true);
	}, [detail?.id, resetSshConfirmState]);

	const handleConfirmSshAccess = useCallback(async () => {
		if (!sshConfirmPassword.trim()) {
			setSshConfirmError("Password is required");
			return;
		}

		if (user?.twoFactorEnabled && !sshConfirmTotp.trim()) {
			setSshConfirmError("Authenticator or backup code is required");
			return;
		}

		if (!user) {
			setSshConfirmError("Your session has expired. Please log in again.");
			return;
		}

		setSshConfirmLoading(true);
		try {
			await apiClient.post("/api/auth/verify-password", {
				password: sshConfirmPassword,
				...(user.twoFactorEnabled ? { totpCode: sshConfirmTotp.trim() } : {}),
			});

			setSshConfirmOpen(false);
			resetSshConfirmState();
			setSshModalOpen(true);
		} catch (err) {
			const message =
				err instanceof Error
					? err.message
					: "Unable to verify password. Please try again.";
			setSshConfirmError(message);
		} finally {
			setSshConfirmLoading(false);
		}
	}, [resetSshConfirmState, sshConfirmPassword, sshConfirmTotp, user]);

	const backupPricing = useMemo<BackupPricing | null>(() => {
		const planMonthlyRaw = detail?.plan?.pricing?.monthly;
		const planHourlyRaw = detail?.plan?.pricing?.hourly;

		const planMonthly = Number.isFinite(Number(planMonthlyRaw))
			? Number(planMonthlyRaw)
			: Number.NaN;
		const planHourly = Number.isFinite(Number(planHourlyRaw))
			? Number(planHourlyRaw)
			: Number.NaN;

		let monthlyBase = planMonthly;
		let hourlyBase = planHourly;

		if (
			!Number.isFinite(monthlyBase) &&
			Number.isFinite(hourlyBase) &&
			hourlyBase > 0
		) {
			monthlyBase = hourlyBase * 730;
		}

		if (
			!Number.isFinite(hourlyBase) &&
			Number.isFinite(monthlyBase) &&
			monthlyBase > 0
		) {
			hourlyBase = monthlyBase / 730;
		}

		if (
			Number.isFinite(monthlyBase) &&
			monthlyBase > 0 &&
			Number.isFinite(hourlyBase) &&
			hourlyBase > 0
		) {
			const monthlyRate = monthlyBase * 0.4;
			const hourlyRate = hourlyBase * 0.4;
			return {
				monthly: monthlyRate,
				hourly: hourlyRate,
				currency:
					detail?.plan?.pricing?.currency ??
					detail?.backupPricing?.currency ??
					"USD",
			};
		}

		if (detail?.backupPricing) {
			return detail.backupPricing;
		}

		return null;
	}, [
		detail?.backupPricing,
		detail?.plan?.pricing?.currency,
		detail?.plan?.pricing?.hourly,
		detail?.plan?.pricing?.monthly,
	]);

	const formatEventAction = (value: string | null | undefined): string => {
		if (!value) return "—";
		// Split on both `_` (provider events, e.g. `linode_boot`) and `.`
		// (app activity-log event_types, e.g. `volume.created`) so app rows
		// render as "Volume Created" rather than "Volume.created".
		const formatted = value
			.split(/[_.]/)
			.map((part) => part.charAt(0).toUpperCase() + part.slice(1))
			.join(" ");
		return formatted.replace(/\bLinode\b/g, "VPS");
	};

	const formatStatusLabel = (value: string | null | undefined): string => {
		if (!value) return "Unknown";
		return value
			.replace(/_/g, " ")
			.split(" ")
			.map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
			.join(" ");
	};

	const summarizeFirewallRule = (rule: FirewallRule): string => {
		const action = (rule.action || "ACCEPT").toUpperCase();
		const protocol = rule.protocol ? rule.protocol.toUpperCase() : "ANY";
		const ports = rule.ports ? rule.ports : "all ports";
		return `${action} ${protocol} ${ports}`;
	};

	const statusBadgeClasses = (status: string | null | undefined): string => {
		switch (status) {
			case "completed":
			case "finished":
			case "success":
				return "bg-success/15 text-success dark:bg-success/25 dark:text-success-foreground";
			case "failed":
				return "bg-destructive/15 text-destructive dark:bg-destructive/25 dark:text-destructive-foreground";
			case "in_progress":
			case "started":
				return "bg-warning/15 text-warning dark:bg-warning/25 dark:text-warning-foreground";
			case "scheduled":
				return "bg-primary/15 text-primary dark:bg-primary/25 dark:text-primary-foreground";
			default:
				return "bg-muted text-muted-foreground";
		}
	};

	const ipv4Categories = useMemo(() => {
		const ipv4 = detail?.networking?.ipv4;
		return [
			{
				label: "Public IPv4",
				accent: "text-emerald-500",
				addresses: ipv4?.public ?? [],
			},
			{
				label: "Private IPv4",
				accent: "text-purple-500",
				addresses: ipv4?.private ?? [],
			},
		];
	}, [detail?.networking?.ipv4]);

	const ipv6Info = detail?.networking?.ipv6 ?? null;
	const eventFeed = useMemo(() => detail?.activity ?? [], [detail?.activity]);

	// App-level activity log rows for this VPS (volume.created / detached /
	// attached / resized / deleted, plus any future `entity_type='vps'`
	// entries). The provider event feed above is already part of `detail`.
	// Merged + sorted by `created` desc client-side so the Activity tab shows
	// a single unified feed.
	const { data: appActivity } = useQuery<{ events: InstanceEventSummary[] }>({
		queryKey: ["vps-activity", id],
		queryFn: () =>
			apiClient.get<{ events: InstanceEventSummary[] }>(
				`/vps/${id}/activity`,
			),
		enabled: Boolean(id) && activeTab === "activity",
		staleTime: 30_000,
	});

	const mergedActivityFeed = useMemo<InstanceEventSummary[]>(() => {
		const providerEvents: InstanceEventSummary[] = (eventFeed ?? []).map(
			(e) => ({ ...e, source: "provider" as const }),
		);
		const appEvents: InstanceEventSummary[] = (appActivity?.events ?? []).map(
			(e) => ({ ...e, source: "app" as const }),
		);
		const combined = [...appEvents, ...providerEvents];
		combined.sort((a, b) => {
			const at = a.created ? Date.parse(a.created) : 0;
			const bt = b.created ? Date.parse(b.created) : 0;
			return bt - at;
		});
		return combined;
	}, [eventFeed, appActivity?.events]);
	const transferInfo = detail?.transfer ?? null;
	const transferQuotaGb = transferInfo?.quotaGb ?? 0;
	const transferUsedGb = transferInfo?.usedGb ?? 0;
	const transferBillableGb = transferInfo?.billableGb ?? 0;
	const accountTransferInfo = transferInfo?.account ?? null;
	const accountQuotaGb = accountTransferInfo?.quotaGb ?? null;
	const accountUsedGb = accountTransferInfo?.usedGb ?? null;
	const accountBillableGb = accountTransferInfo?.billableGb ?? null;
	const usageQuotaGb = accountQuotaGb ?? transferQuotaGb;
	const usageUsedGb = accountUsedGb ?? transferUsedGb;
	const transferUsagePercent =
		usageQuotaGb > 0
			? Math.min(100, Math.max(0, (usageUsedGb / usageQuotaGb) * 100))
			: 0;
	const usageRemainingGb =
		usageQuotaGb > 0 ? Math.max(usageQuotaGb - usageUsedGb, 0) : null;
	const transferRemainingGb = transferInfo
		? Math.max(transferQuotaGb - transferUsedGb, 0)
		: null;
	const transferUsageTitle = accountTransferInfo
		? `${detail?.label ?? "Server"} transfer pool`
		: `${detail?.label ?? "Server"} transfer usage`;
	const transferUsageDescription = accountTransferInfo
		? "Bandwidth figures pulled directly from the upstream provider for this server's shared pool."
		: "Track bandwidth consumption for this specific server instance.";
	const usageLabel = accountTransferInfo ? "Account usage" : "Usage";
	const effectiveBillableGb = accountBillableGb ?? transferBillableGb;
	const hasTransferData = Boolean(transferInfo);
	const totalIpv4Count = ipv4Categories.reduce(
		(total, category) => total + category.addresses.length,
		0,
	);
	const publicIpv4Count = detail?.networking?.ipv4?.public?.length ?? 0;
	const privateIpv4Count = detail?.networking?.ipv4?.private?.length ?? 0;
	const hasSlaacIpv6 = Boolean(ipv6Info?.slaac?.address);
	const rdnsEditable = detail?.rdnsEditable ?? true;
	const rdnsSources = useMemo<RdnsSource[]>(() => {
		const sources: RdnsSource[] = [];
		const ipv4Buckets = detail?.networking?.ipv4;
		if (ipv4Buckets) {
			(ipv4Buckets.public ?? []).forEach((addr) => {
				if (addr?.address) {
					sources.push({ address: addr.address, rdns: addr.rdns ?? null });
				}
			});
			(ipv4Buckets.reserved ?? []).forEach((addr) => {
				if (addr?.address) {
					sources.push({ address: addr.address, rdns: addr.rdns ?? null });
				}
			});
			(ipv4Buckets.shared ?? []).forEach((addr) => {
				if (addr?.address) {
					sources.push({ address: addr.address, rdns: addr.rdns ?? null });
				}
			});
		}
		const slaacAddress = detail?.networking?.ipv6?.slaac?.address;
		if (slaacAddress) {
			sources.push({
				address: slaacAddress,
				rdns: detail?.networking?.ipv6?.slaac?.rdns ?? null,
			});
		}
		return sources;
	}, [
		detail?.networking?.ipv4,
		detail?.networking?.ipv6?.slaac?.address,
		detail?.networking?.ipv6?.slaac?.rdns,
	]);

	const slaacAddress = ipv6Info?.slaac?.address ?? null;
	const slaacEditorState = slaacAddress ? rdnsEditor[slaacAddress] : undefined;
	const slaacEditing = slaacEditorState?.editing ?? false;
	const slaacSaving = slaacEditorState?.saving ?? false;
	const slaacCurrentValue =
		slaacEditorState?.value ?? ipv6Info?.slaac?.rdns ?? "";
	const canEditSlaacRdns = Boolean(slaacAddress && rdnsEditable);

	useEffect(() => {
		setRdnsEditor((prev) => {
			if (rdnsSources.length === 0) {
				return Object.keys(prev).length === 0 ? prev : {};
			}
			const next: Record<
				string,
				{ value: string; editing: boolean; saving: boolean }
			> = {};
			rdnsSources.forEach((source) => {
				const previous = prev[source.address];
				next[source.address] = {
					value: previous?.editing ? previous.value : (source.rdns ?? ""),
					editing: previous?.editing ?? false,
					saving: false,
				};
			});
			return next;
		});
	}, [rdnsSources]);

	const providerImageLabel = useMemo(() => {
		const raw = detail?.image || detail?.provider?.image;
		if (!raw) return "—";
		const segments = raw.split("/");
		return segments[segments.length - 1] || raw;
	}, [detail?.image, detail?.provider?.image]);

	const providerIpv6Address = useMemo(() => {
		if (detail?.provider?.ipv6) {
			return detail.provider.ipv6;
		}
		return detail?.networking?.ipv6?.slaac?.address || null;
	}, [detail?.networking?.ipv6?.slaac?.address, detail?.provider?.ipv6]);

	const primaryIpv4Rdns = useMemo(() => {
		const ipv4Buckets = detail?.networking?.ipv4;
		if (!ipv4Buckets) {
			return null;
		}
		const orderedBuckets = [
			ipv4Buckets.public ?? [],
			ipv4Buckets.reserved ?? [],
			ipv4Buckets.shared ?? [],
			ipv4Buckets.private ?? [],
		];
		for (const bucket of orderedBuckets) {
			for (const record of bucket) {
				const candidate = record?.rdns;
				if (typeof candidate === "string" && candidate.trim().length > 0) {
					return candidate.trim();
				}
			}
		}
		return null;
	}, [detail?.networking?.ipv4]);

	const findRdnsSourceValue = useCallback(
		(address: string) => {
			const match = rdnsSources.find((item) => item.address === address);
			return match?.rdns ?? "";
		},
		[rdnsSources],
	);

	const configBootDiskId = useMemo(() => {
		const configs = detail?.providerConfigs;
		if (!Array.isArray(configs) || configs.length === 0) return null;
		const config = configs[0];
		if (!config) return null;
		const rootDevice = config.rootDevice ?? null;
		if (!rootDevice) return null;
		const slot = rootDevice.replace("/dev/", "");
		const deviceEntry = config.devices?.[slot];
		if (!deviceEntry) return null;
		return deviceEntry.disk_id ?? null;
	}, [detail?.providerConfigs]);

	const effectiveBootDiskId = useMemo(
		() => detail?.osDiskId ?? configBootDiskId ?? null,
		[detail?.osDiskId, configBootDiskId],
	);

	const loadData = useCallback(
		async (options?: { silent?: boolean }) => {
			if (!id) return;
			const silent = options?.silent === true;
			if (silent) {
				setRefreshing(true);
			} else {
				setLoading(true);
			}
			setError(null);

			try {
				const payload = await apiClient.get<VpsDetailResponse>(
					`/api/vps/${id}`,
				);
				const parsed = payload as VpsDetailResponse;
				if (!parsed || !parsed.instance) {
					throw new Error("Malformed response from server");
				}
				setDetail(parsed.instance);
				// Only sync notes from server when user isn't actively editing — prevents
				// the 30-second poll from wiping unsaved text mid-keystroke.
				if (!notesEditing) {
					setNotesValue(parsed.instance.notes || "");
				}
			} catch (err) {
				console.error("Failed to load VPS instance detail:", err);
				const message =
					err instanceof Error ? err.message : "Failed to load instance";
				setError(message);
				toast.errorDescribed("Failed to load instance", message || "Unknown error");
			} finally {
				if (silent) {
					setRefreshing(false);
				} else {
					setLoading(false);
				}
			}
		},
		[id],
	);

	useEffect(() => {
		loadData();
	}, [loadData]);

	// Adaptive polling: refresh instance detail for live status
	// Uses faster interval (10s) for transitioning states, slower (30s) for stable states
	useEffect(() => {
		if (!detail) return;

		const hasTransitioning = isTransitionalState(detail.status ?? "");
		const pollingInterval = hasTransitioning ? 10000 : 30000; // 10s for transitioning, 30s for stable

		const interval = setInterval(() => {
			loadData();
		}, pollingInterval);

		return () => clearInterval(interval);
	}, [detail, loadData]);

	// Set dynamic breadcrumb when VPS data is loaded
	useEffect(() => {
		if (!id) return;

		if (detail) {
			// Use label (hostname) if available, otherwise fall back to id (UUID)
			const displayName =
				detail.label && detail.label.trim() ? detail.label.trim() : detail.id;

			setDynamicOverride(`/vps/${id}`, `VPS: ${displayName}`);
		} else {
			// Clear override when no data (will show default "VPS Details")
			removeDynamicOverride(`/vps/${id}`);
		}
	}, [detail, id, setDynamicOverride, removeDynamicOverride]);

	const handleCopy = useCallback(async (value: string, label?: string) => {
		if (!value) {
			return;
		}
		try {
			// Try modern Clipboard API first (requires HTTPS)
			if (
				typeof navigator !== "undefined" &&
				navigator.clipboard &&
				navigator.clipboard.writeText
			) {
				await navigator.clipboard.writeText(value);
				toast.short(`${label ?? "Value"} copied to clipboard`);
				return;
			}

			// Fallback for non-HTTPS environments
			const textArea = document.createElement("textarea");
			textArea.value = value;
			textArea.style.position = "fixed";
			textArea.style.left = "-999999px";
			textArea.style.top = "-999999px";
			document.body.appendChild(textArea);
			textArea.focus();
			textArea.select();

			const successful = document.execCommand("copy");
			document.body.removeChild(textArea);

			if (successful) {
				toast.short(`${label ?? "Value"} copied to clipboard`);
			} else {
				throw new Error("Copy command failed");
			}
		} catch (err) {
			console.error("Failed to copy value to clipboard:", err);
			toast.error("Unable to copy to clipboard. Please copy manually.");
		}
	}, []);

	useEffect(() => {
		const currentDay = detail?.backups?.schedule?.day;
		const currentWindow = detail?.backups?.schedule?.window;
		setScheduleDay(
			!currentDay || currentDay === "Scheduling" ? "" : currentDay,
		);
		setScheduleWindow(
			!currentWindow || currentWindow === "Scheduling" ? "" : currentWindow,
		);
	}, [detail?.backups?.schedule?.day, detail?.backups?.schedule?.window]);

	// Load egress credit balance
	useEffect(() => {
		const loadEgressData = async () => {
			if (!detail?.id) return;

			setEgressLoading(true);
			try {
				// Get organization's credit balance
				const balanceResult = await egressService.getBalance();
				if (balanceResult.success && balanceResult.data) {
					setEgressBalance(balanceResult.data.creditsGb);
				}

				// Get monthly credits used by this VPS
				const summaryResult = await egressService.getVPSUsageSummary(detail.id);
				if (summaryResult.success && summaryResult.data) {
					setEgressMonthlyUsed(summaryResult.data.monthlyCreditsUsed);
				}
			} catch (err) {
				console.error("Failed to load egress data:", err);
			} finally {
				setEgressLoading(false);
			}
		};

		loadEgressData();
	}, [detail?.id]);

	const performAction = useCallback(
		async (action: "boot" | "shutdown" | "reboot") => {
			if (!detail) return;
			setActionLoading(action);
			const label = detail.label || "instance";
			try {
				// sonner.promise returns a toast id — await the work promise separately.
				const work = apiClient
					.post(`/api/vps/${detail.id}/${action}`)
					.then(() => loadData({ silent: true }));
				toast.promise(work, {
					loading: `${statusActionLabel[action]} ${label}…`,
					success: `${statusActionLabel[action]} request sent for ${label}`,
					error: (err: unknown) =>
						err instanceof Error ? err.message : `Failed to ${action} instance`,
				});
				await work;
			} catch (err) {
				// toast.promise already surfaced the error
				console.error("Failed to perform VPS action:", { action, error: err });
			} finally {
				setActionLoading(null);
			}
		},
		[detail, loadData],
	);

	const transitionalState = isTransitionalState(detail?.status ?? "");
	// Lifecycle controls are hard-locked during any transitional state (notably
	// `migrating` during a plan change). The backend has matching INSTANCE_BUSY
	// 409 guards, but the UI must reflect the lock so the buttons look disabled.
	const allowStart = !transitionalState && detail?.status === "stopped";
	const allowStop = !transitionalState && detail?.status === "running";
	const allowReboot =
		!transitionalState &&
		(detail?.status === "running" || detail?.status === "rebooting");
	const allowRebuild =
		!transitionalState &&
		(detail?.status === "running" || detail?.status === "stopped");
	// Rescue mode boots the instance into Linode's Finnix recovery image,
	// which requires the instance to be powered off first.
	const allowRescue = !transitionalState && detail?.status === "stopped";

	const openRebuildDialog = useCallback(async () => {
		setRebuildDialogOpen(true);
		setRebuildImage("");
		setRebuildPassword("");
		setRebuildConfirmLabel("");
		setRebuildSSHKeys([]);
		setRebuildBooted(true);
		setRebuildDiskEncryption("");
		setRebuildMaintenancePolicy("");
		setRebuildShowAdvanced(false);

		// Fetch SSH keys for this organization
		if (organizationSSHKeys.length === 0) {
			setSshKeysLoading(true);
			try {
				const data = await apiClient.get<{ keys?: any[] }>("/api/ssh-keys");
				if (Array.isArray(data.keys)) {
					setOrganizationSSHKeys(
						data.keys.map((key: any) => ({
							id: String(key.id),
							name: key.name,
							fingerprint: key.fingerprint,
						})),
					);
				}
			} catch (err) {
				console.error("Failed to fetch SSH keys:", err);
			} finally {
				setSshKeysLoading(false);
			}
		}

		// Fetch available images
		if (availableImages.length === 0) {
			setImagesLoading(true);
			try {
				const providerId = detail?.providerId;
				if (!providerId) {
					throw new Error("Provider context missing for image catalog");
				}
				const data = await apiClient.get<{ images?: any[] }>(
					`/api/vps/images?provider_id=${encodeURIComponent(providerId)}`,
				);
				if (Array.isArray(data.images)) {
					setAvailableImages(
						data.images
							.map((img: any) => ({
								id: img.id,
								label: img.label,
								vendor: img.distribution || "",
							}))
							.sort((a: any, b: any) => a.label.localeCompare(b.label)),
					);
				}
			} catch (err) {
				console.error("Failed to fetch images:", err);
				toast.error("Failed to load available images");
			} finally {
				setImagesLoading(false);
			}
		}
	}, [availableImages.length, detail, organizationSSHKeys.length]);

	const performRebuild = useCallback(async () => {
		if (!detail) return;
		if (!rebuildImage) {
			toast.error("Please select an image");
			return;
		}
		if (!rebuildPassword || rebuildPassword.length < 6) {
			toast.critical("Root password must be at least 6 characters");
			return;
		}
		if (rebuildConfirmLabel !== detail.label) {
			toast.error("Please type the instance label to confirm");
			return;
		}

		setRebuildLoading(true);
		try {
			const work = apiClient.post(`/api/vps/${detail.id}/rebuild`, {
				image: rebuildImage,
				rootPassword: rebuildPassword,
				sshKeys: rebuildSSHKeys,
				booted: rebuildBooted,
				...(rebuildDiskEncryption
					? { diskEncryption: rebuildDiskEncryption }
					: {}),
				...(rebuildMaintenancePolicy
					? { maintenancePolicy: rebuildMaintenancePolicy }
					: {}),
			});
			toast.promise(work, {
				loading: `Rebuilding ${detail.label}…`,
				success: `Rebuild request sent for ${detail.label}`,
				error: (err: unknown) =>
					err instanceof Error ? err.message : "Failed to rebuild instance",
			});
			await work;
			setRebuildDialogOpen(false);
			setRebuildImage("");
			setRebuildPassword("");
			setRebuildConfirmLabel("");
			setRebuildSSHKeys([]);
			setRebuildBooted(true);
			setRebuildDiskEncryption("");
			setRebuildMaintenancePolicy("");
			setRebuildShowAdvanced(false);
			await loadData({ silent: true });
		} catch (err) {
			console.error("Failed to rebuild VPS instance:", err);
			// toast.promise already surfaced the error
		} finally {
			setRebuildLoading(false);
		}
	}, [
		detail,
		rebuildImage,
		rebuildPassword,
		rebuildConfirmLabel,
		rebuildSSHKeys,
		rebuildBooted,
		rebuildDiskEncryption,
		rebuildMaintenancePolicy,
		loadData,
	]);

	const openRescueDialog = useCallback(async () => {
		setRescueConfirmLabel("");
		setRescuePassword(generatePassword(16));
		setRescueDevices({});
		setRescueDisks([]);
		setRescueDialogOpen(true);

		if (!detail?.id) return;
		setRescueDisksLoading(true);
		try {
			const resp = await apiClient.get<{ disks: Array<{ id: number; label: string; size: number; filesystem: string }>; bootDiskId: number | null }>(
				`/api/vps/${detail.id}/disks`
			);
			const disks = (resp.disks || []).filter((d) => d.filesystem !== "swap");
			setRescueDisks(disks);
			if (resp.bootDiskId && disks.some((d) => d.id === resp.bootDiskId)) {
				setRescueDevices({ sda: { disk_id: resp.bootDiskId } });
			} else if (disks.length > 0) {
				setRescueDevices({ sda: { disk_id: disks[0].id } });
			}
		} catch (err) {
			console.warn("Failed to load disks for rescue picker:", err);
		} finally {
			setRescueDisksLoading(false);
		}
	}, [detail?.id]);

	const performRescue = useCallback(async () => {
		if (!detail) return;
		if (rescueConfirmLabel !== detail.label) {
			toast.error("Please type the instance label to confirm");
			return;
		}

		setRescueLoading(true);
		try {
			const payload: { rescuePassword?: string; devices?: Record<string, { disk_id?: number }> } = {};
			if (rescuePassword && rescuePassword.length >= 8) {
				payload.rescuePassword = rescuePassword;
			}
			const assignedSlots = Object.entries(rescueDevices).filter(
				([, v]) => v && typeof v.disk_id === "number",
			);
			if (assignedSlots.length > 0) {
				payload.devices = Object.fromEntries(assignedSlots);
			}
			const work = apiClient.post(`/api/vps/${detail.id}/rescue`, payload);
			toast.promise(work, {
				loading: `Starting rescue mode on ${detail.label}…`,
				success: `Rescue mode started on ${detail.label}`,
				error: (err: unknown) =>
					err instanceof Error ? err.message : "Failed to start rescue mode",
			});
			await work;
			setRescueLastPassword(rescuePassword && rescuePassword.length >= 8 ? rescuePassword : null);
			setRescueDialogOpen(false);
			setRescueConfirmLabel("");
			setRescuePostStartOpen(true);
			await loadData({ silent: true });
		} catch (err) {
			console.error("Failed to start rescue mode:", err);
			// toast.promise already surfaced the error
		} finally {
			setRescueLoading(false);
		}
	}, [detail, rescueConfirmLabel, rescuePassword, rescueDevices, loadData]);

	const performExitRescue = useCallback(async () => {
		if (!detail) return;
		if (exitConfirmLabel !== detail.label) {
			toast.error("Please type the instance label to confirm");
			return;
		}

		setExitRescueLoading(true);
		try {
			const work = apiClient.post(`/api/vps/${detail.id}/rescue/exit`, {});
			toast.promise(work, {
				loading: `Exiting rescue mode on ${detail.label}…`,
				success: `Exiting rescue mode on ${detail.label}`,
				error: (err: unknown) =>
					err instanceof Error ? err.message : "Failed to exit rescue mode",
			});
			await work;
			setExitRescueDialogOpen(false);
			setExitConfirmLabel("");
			setRescueLastPassword(null);
			await loadData({ silent: true });
		} catch (err) {
			console.error("Failed to exit rescue mode:", err);
			// toast.promise already surfaced the error
		} finally {
			setExitRescueLoading(false);
		}
	}, [detail, exitConfirmLabel, loadData]);

	const backupsEnabled = detail?.backups?.enabled ?? false;
	const backupToggleBusy =
		backupAction === "enable" || backupAction === "disable";
	const snapshotBusy = backupAction === "snapshot";
	const originalScheduleDay = detail?.backups?.schedule?.day;
	const originalScheduleWindow = detail?.backups?.schedule?.window;
	const normalizedOriginalDay =
		!originalScheduleDay || originalScheduleDay === "Scheduling"
			? ""
			: originalScheduleDay;
	const normalizedOriginalWindow =
		!originalScheduleWindow || originalScheduleWindow === "Scheduling"
			? ""
			: originalScheduleWindow;
	const scheduleDirty =
		scheduleDay !== normalizedOriginalDay ||
		scheduleWindow !== normalizedOriginalWindow;
	const snapshotId =
		typeof detail?.backups?.snapshot?.id === "number"
			? detail.backups.snapshot.id
			: null;
	const snapshotRestoreBusy =
		snapshotId !== null && restoreBusyId === snapshotId;

	const [enableBackupsDialogOpen, setEnableBackupsDialogOpen] = useState(false);
	const [disableBackupsDialogOpen, setDisableBackupsDialogOpen] = useState(false);
	const [restoreDialogState, setRestoreDialogState] = useState<
		{ backupId: number } | null
	>(null);

	const runBackupAction = useCallback(
		async (action: "enable" | "disable" | "snapshot") => {
			if (!detail) return;
			setBackupAction(action);
			try {
				const endpoint = action === "snapshot" ? "snapshot" : action;
				const body =
					action === "snapshot"
						? {
								label:
									snapshotLabel.trim().length > 0
										? snapshotLabel.trim()
										: undefined,
							}
						: undefined;
				await apiClient.post(`/api/vps/${detail.id}/backups/${endpoint}`, body);
				if (action === "snapshot") {
					toast.short("Snapshot requested");
					setSnapshotLabel("");
				} else if (action === "enable") {
					toast.short("Backups enabled");
				} else {
					toast.short("Backups disabled");
				}
				await loadData({ silent: true });
			} catch (err) {
				console.error("Backup operation failed:", err);
				const message =
					err instanceof Error ? err.message : "Backup operation failed";
				toast.errorDescribed("Backup operation failed", message || "Unknown error");
			} finally {
				setBackupAction(null);
			}
		},
		[detail, loadData, snapshotLabel],
	);

	const handleBackupAction = useCallback(
		async (action: "enable" | "disable" | "snapshot") => {
			if (!detail) return;
			// Cost-acknowledge before enabling backups via the AlertDialog so the
			// user sees a styled SkyPanel prompt instead of the OS confirm().
			// Disable also needs a confirmation so the user is warned about
			// the 24-hour re-enable cooldown before they pull the trigger.
			if (action === "enable" && backupPricing) {
				setEnableBackupsDialogOpen(true);
				return;
			}
			if (action === "disable") {
				setDisableBackupsDialogOpen(true);
				return;
			}
			await runBackupAction(action);
		},
		[detail, backupPricing, runBackupAction],
	);

	const confirmEnableBackups = useCallback(async () => {
		setEnableBackupsDialogOpen(false);
		await runBackupAction("enable");
	}, [runBackupAction]);

	const confirmDisableBackups = useCallback(async () => {
		setDisableBackupsDialogOpen(false);
		await runBackupAction("disable");
	}, [runBackupAction]);

	const handleBackupScheduleSave = useCallback(async () => {
		if (!detail) return;
		setScheduleBusy(true);
		try {
			const work = apiClient.post(`/api/vps/${detail.id}/backups/schedule`, {
				day: scheduleDay === "" ? null : scheduleDay,
				window: scheduleWindow === "" ? null : scheduleWindow,
			});
			toast.promise(work, {
				loading: "Updating backup schedule…",
				success: "Backup schedule updated",
				error: (e: unknown) =>
					e instanceof Error ? e.message : "Failed to update backup schedule",
			});
			await work;
			await loadData({ silent: true });
		} catch (err) {
			console.error("Failed to update backup schedule:", err);
			// toast.promise already surfaced the error
		} finally {
			setScheduleBusy(false);
		}
	}, [detail, loadData, scheduleDay, scheduleWindow]);

	const handleBackupScheduleReset = useCallback(() => {
		setScheduleDay(normalizedOriginalDay);
		setScheduleWindow(normalizedOriginalWindow);
	}, [normalizedOriginalDay, normalizedOriginalWindow]);

	const runBackupRestore = useCallback(
		async (backupId: number) => {
			if (!detail?.id || !Number.isFinite(backupId)) {
				return;
			}
			setRestoreBusyId(backupId);
			try {
				const work = apiClient.post(
					`/api/vps/${detail.id}/backups/${backupId}/restore`,
					{ overwrite: true },
				);
				toast.promise(work, {
					loading: "Restoring backup…",
					success: "Backup restore initiated",
					error: (e: unknown) =>
						e instanceof Error ? e.message : "Failed to restore backup",
				});
				await work;
				await loadData({ silent: true });
			} catch (err) {
				console.error("Backup restore failed:", err);
				// toast.promise already surfaced the error
			} finally {
				setRestoreBusyId(null);
			}
		},
		[detail?.id, loadData],
	);

	const handleBackupRestore = useCallback(
		(backupId: number) => {
			if (!detail?.id || !Number.isFinite(backupId)) {
				return;
			}
			setRestoreDialogState({ backupId });
		},
		[detail?.id],
	);

	const confirmRestoreBackup = useCallback(async () => {
		const state = restoreDialogState;
		setRestoreDialogState(null);
		if (!state) return;
		await runBackupRestore(state.backupId);
	}, [restoreDialogState, runBackupRestore]);

	const beginEditRdns = useCallback(
		(address: string) => {
			setRdnsEditor((prev) => {
				const next = { ...prev };
				const existing = next[address];
				const sourceValue = findRdnsSourceValue(address);
				next[address] = {
					value: existing?.value ?? sourceValue,
					editing: true,
					saving: false,
				};
				return next;
			});
		},
		[findRdnsSourceValue],
	);

	const cancelEditRdns = useCallback(
		(address: string) => {
			setRdnsEditor((prev) => {
				const next = { ...prev };
				const sourceValue = findRdnsSourceValue(address);
				next[address] = {
					value: sourceValue,
					editing: false,
					saving: false,
				};
				return next;
			});
		},
		[findRdnsSourceValue],
	);

	const updateRdnsValue = useCallback((address: string, value: string) => {
		setRdnsEditor((prev) => {
			const existing = prev[address] ?? {
				value: "",
				editing: true,
				saving: false,
			};
			return {
				...prev,
				[address]: {
					...existing,
					value,
				},
			};
		});
	}, []);

	const saveRdns = useCallback(
		async (address: string) => {
			if (!detail) return;
			const editorState = rdnsEditor[address];
			if (!editorState) return;
			setRdnsEditor((prev) => ({
				...prev,
				[address]: { ...prev[address], saving: true },
			}));
			try {
				await apiClient.post(`/api/vps/${detail.id}/networking/rdns`, {
					address,
					rdns:
						editorState.value.trim().length > 0
							? editorState.value.trim()
							: null,
				});
				toast.short("Reverse DNS updated");
				await loadData({ silent: true });
			} catch (err) {
				console.error("rDNS update failed:", err);
				const message =
					err instanceof Error ? err.message : "Failed to update reverse DNS";
				toast.errorDescribed("Failed to update reverse DNS", message || "Unknown error");
				setRdnsEditor((prev) => ({
					...prev,
					[address]: { ...prev[address], saving: false },
				}));
				return;
			}
			setRdnsEditor((prev) => ({
				...prev,
				[address]: { ...prev[address], saving: false, editing: false },
			}));
		},
		[detail, loadData, rdnsEditor],
	);

	// IPv6 RDNS dialog functions
	const openIpv6RdnsDialog = useCallback(
		async (rangeBase: string, prefix: number) => {
			const defaultAddress = rangeBase.endsWith("::")
				? `${rangeBase}1`
				: `${rangeBase}::1`;
			setIpv6RdnsDialog({
				open: true,
				rangeBase,
				prefix,
				ipAddress: defaultAddress,
				domain: "",
				saving: false,
				deletingAddress: null,
				existingRecords: [],
				loadingRecords: true,
				recordsFilter: "",
				recordsPage: 0,
			});
			if (!detail) return;
			try {
				const payload = await apiClient.get<{ records?: any[] }>(
					`/api/vps/${detail.id}/networking/ipv6-rdns-records`,
				);
				setIpv6RdnsDialog((prev) => ({
					...prev,
					existingRecords: payload.records ?? [],
					loadingRecords: false,
				}));
			} catch {
				setIpv6RdnsDialog((prev) => ({ ...prev, loadingRecords: false }));
			}
		},
		[detail],
	);

	const saveIpv6Rdns = useCallback(async () => {
		if (!detail) return;
		const { ipAddress, domain } = ipv6RdnsDialog;
		if (!ipAddress.trim()) {
			toast.error("An IPv6 address is required");
			return;
		}
		setIpv6RdnsDialog((prev) => ({ ...prev, saving: true }));
		try {
			await apiClient.post(`/api/vps/${detail.id}/networking/rdns`, {
				address: ipAddress.trim(),
				rdns: domain.trim().length > 0 ? domain.trim() : null,
			});
			toast.short("Reverse DNS updated");
			setIpv6RdnsDialog((prev) => ({
				...prev,
				saving: false,
				existingRecords: domain.trim()
					? [
							...prev.existingRecords.filter(
								(r) => r.address !== ipAddress.trim(),
							),
							{ address: ipAddress.trim(), rdns: domain.trim() },
						]
					: prev.existingRecords.filter((r) => r.address !== ipAddress.trim()),
				domain: "",
			}));
			await loadData({ silent: true });
		} catch (err) {
			const message =
				err instanceof Error ? err.message : "Failed to update reverse DNS";
			toast.errorDescribed("Failed to update reverse DNS", message || "Unknown error");
			setIpv6RdnsDialog((prev) => ({ ...prev, saving: false }));
		}
	}, [detail, ipv6RdnsDialog, loadData]);

	const clearIpv6RdnsRecord = useCallback(
		async (address: string) => {
			if (!detail) return;
			setIpv6RdnsDialog((prev) => ({ ...prev, deletingAddress: address }));
			try {
				await apiClient.post(`/api/vps/${detail.id}/networking/rdns`, {
					address,
					rdns: null,
				});
				toast.short("Reverse DNS cleared");
				setIpv6RdnsDialog((prev) => ({
					...prev,
					deletingAddress: null,
					existingRecords: prev.existingRecords.filter(
						(r) => r.address !== address,
					),
					recordsPage: 0,
				}));
				await loadData({ silent: true });
			} catch (err) {
				const message =
					err instanceof Error ? err.message : "Failed to clear reverse DNS";
				toast.errorDescribed("Failed to clear reverse DNS", message || "Unknown error");
				setIpv6RdnsDialog((prev) => ({ ...prev, deletingAddress: null }));
			}
		},
		[detail, loadData],
	);

	// Hostname editing functions
	const validateHostname = useCallback((hostname: string): string => {
		if (!hostname.trim()) {
			return "Hostname is required";
		}
		if (hostname.length < 3) {
			return "Hostname must be at least 3 characters";
		}
		if (hostname.length > 64) {
			return "Hostname must be no more than 64 characters";
		}
		if (!/^[a-zA-Z0-9._-]+$/.test(hostname)) {
			return "Hostname can only contain letters, numbers, hyphens, underscores, and periods";
		}
		if (hostname.startsWith("-") || hostname.endsWith("-")) {
			return "Hostname cannot start or end with a hyphen";
		}
		return "";
	}, []);

	const startEditingHostname = useCallback(() => {
		setHostnameValue(detail?.label || "");
		setHostnameEditing(true);
		setHostnameError("");
	}, [detail?.label]);

	const cancelEditingHostname = useCallback(() => {
		setHostnameEditing(false);
		setHostnameValue("");
		setHostnameError("");
	}, []);

	const saveHostname = useCallback(async () => {
		if (!detail || !hostnameValue.trim()) return;

		const validationError = validateHostname(hostnameValue.trim());
		if (validationError) {
			setHostnameError(validationError);
			return;
		}

		setHostnameSaving(true);
		setHostnameError("");

		try {
			await apiClient.put(`/api/vps/${detail.id}/hostname`, {
				hostname: hostnameValue.trim(),
			});

			toast.short("Hostname updated successfully");
			setHostnameEditing(false);
			setHostnameValue("");
			await loadData({ silent: true });
		} catch (err) {
			console.error("Hostname update failed:", err);
			const message =
				err instanceof Error ? err.message : "Failed to update hostname";
			setHostnameError(message);
			toast.errorDescribed("Failed to update hostname", message || "Unknown error");
		} finally {
			setHostnameSaving(false);
		}
	}, [detail, hostnameValue, validateHostname, loadData]);

	// Toggle watchdog (Lassie) setting
	const toggleWatchdog = useCallback(
		async (enabled: boolean) => {
			if (!detail?.id) return;

			setWatchdogSaving(true);
			// Optimistic update
			setDetail((prev) => {
				if (!prev || !prev.provider) return prev;
				return {
					...prev,
					provider: { ...prev.provider, watchdog_enabled: enabled },
				};
			});

			try {
				await apiClient.put(`/api/vps/${detail.id}/watchdog`, {
					watchdog_enabled: enabled,
				});

				toast.short(`Shutdown Watchdog ${enabled ? "enabled" : "disabled"}`);
			} catch (err) {
				console.error("Watchdog update failed:", err);
				// Revert optimistic update on failure
				setDetail((prev) => {
					if (!prev || !prev.provider) return prev;
					return {
						...prev,
						provider: { ...prev.provider, watchdog_enabled: !enabled },
					};
				});
				const message =
					err instanceof Error
						? err.message
						: "Failed to update watchdog setting";
				toast.errorDescribed("Failed to update watchdog setting", message || "Unknown error");
			} finally {
				setWatchdogSaving(false);
			}
		},
		[detail?.id],
	);

	// Save notes function
	const saveNotes = useCallback(async () => {
		if (!detail?.id) return;

		setNotesSaving(true);
		try {
			await apiClient.put<{ message?: string }>(
				`/api/vps/${detail.id}/notes`,
				{
					notes: notesValue,
				},
			);

			// Update the detail with new notes
			setDetail((prev) =>
				prev ? { ...prev, notes: notesValue || null } : null,
			);
			setNotesEditing(false);
			toast.short("Notes saved successfully");
		} catch (err) {
			console.error("Failed to save notes:", err);
			const message =
				err instanceof Error ? err.message : "Failed to save notes";
			toast.errorDescribed("Failed to save notes", message || "Unknown error");
		} finally {
			setNotesSaving(false);
		}
	}, [detail?.id, notesValue]);

	const cancelEditingNotes = useCallback(() => {
		setNotesValue(detail?.notes || "");
		setNotesEditing(false);
	}, [detail?.notes]);

	const cpuSummary = detail?.metrics?.cpu?.summary;
	const inboundSummary = detail?.metrics?.network?.inbound?.summary;
	const outboundSummary = detail?.metrics?.network?.outbound?.summary;
	const ioSummary = detail?.metrics?.io?.read?.summary;
	const swapSummary = detail?.metrics?.io?.swap?.summary;
	const cpuSeries = detail?.metrics?.cpu?.series ?? [];
	const inboundSeries = detail?.metrics?.network?.inbound?.series ?? [];
	const outboundSeries = detail?.metrics?.network?.outbound?.series ?? [];
	const ioSeries = detail?.metrics?.io?.read?.series ?? [];
	const swapSeries = detail?.metrics?.io?.swap?.series ?? [];

	const timeframeLabel = useMemo(() => {
		if (!detail?.metrics?.timeframe?.start || !detail.metrics.timeframe.end)
			return null;
		const start = new Date(detail.metrics.timeframe.start).toLocaleString();
		const end = new Date(detail.metrics.timeframe.end).toLocaleString();
		return `${start} → ${end}`;
	}, [detail?.metrics?.timeframe?.end, detail?.metrics?.timeframe?.start]);

	if (loading && !detail) {
		return (
			<div className="space-y-6">
				<div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
					<div className="space-y-6 animate-pulse">
						<div className="h-8 w-48 bg-muted rounded" />
						<div className="h-4 w-64 bg-muted rounded" />
						<div className="h-72 bg-muted rounded-lg" />
						<div className="h-64 bg-muted rounded-lg" />
						<div className="h-64 bg-muted rounded-lg" />
					</div>
				</div>
			</div>
		);
	}

	if (error && !detail) {
		return (
			<div className="space-y-6">
				<div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
					<div className="rounded-lg border border-destructive/30 bg-card p-8 text-center">
						<AlertTriangle className="mx-auto h-12 w-12 text-destructive" />
						<h1 className="mt-4 text-xl font-semibold text-foreground">
							Unable to load server details
						</h1>
						<p className="mt-2 text-muted-foreground">{error}</p>
						<div className="mt-6 flex justify-center gap-3">
							<button
								type="button"
								onClick={() => loadData()}
								className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-primary"
							>
								<RefreshCw className="h-4 w-4" />
								Retry
							</button>
							<Link
								to="/vps"
								className="inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted/50 border text-muted-foreground hover:bg-muted"
							>
								<ArrowLeft className="h-4 w-4" />
								Back to instances
							</Link>
						</div>
					</div>
				</div>
			</div>
		);
	}

	return (
		<div className="w-full min-w-0">
				<div className="mb-4 sm:mb-5 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
					<div className="min-w-0 flex-1">
						<div className="flex items-center gap-2 sm:gap-3 text-xs sm:text-sm text-primary dark:text-primary">
							<Link
								to="/vps"
								className="inline-flex items-center gap-1 hover:underline"
							>
								<ArrowLeft className="h-3 w-3 sm:h-4 sm:w-4" />
								<span className="hidden xs:inline">Back to VPS</span>
								<span className="xs:hidden">Back</span>
							</Link>
							<span className="text-muted-foreground ">/</span>
							<span className="text-muted-foreground truncate">
								{detail?.id}
							</span>
						</div>
						<div className="mt-2 flex items-start gap-2 sm:gap-3">
							<Server className="h-6 w-6 sm:h-8 sm:w-8 text-primary flex-shrink-0 mt-1" />
							{hostnameEditing ? (
								<div className="flex-1 min-w-0">
									<div className="flex items-center gap-2">
										<input
											type="text"
											value={hostnameValue}
											onChange={(e) => setHostnameValue(e.target.value)}
											onKeyDown={(e) => {
												if (e.key === "Enter") {
													saveHostname();
												} else if (e.key === "Escape") {
													cancelEditingHostname();
												}
											}}
											className="text-xl sm:text-2xl lg:text-3xl font-semibold text-foreground bg-transparent border-b-2 border-primary focus:outline-none focus:border-primary min-w-0 flex-1"
											placeholder="Enter hostname"
											autoFocus
											disabled={hostnameSaving}
										/>
										<Button
											type="button"
											size="icon-sm"
											onClick={saveHostname}
											disabled={hostnameSaving || !hostnameValue.trim()}
											className="shrink-0"
										>
											{hostnameSaving ? (
												<RefreshCw className="h-4 w-4 animate-spin" />
											) : (
												<Check className="h-4 w-4" />
											)}
										</Button>
										<Button
											type="button"
											size="icon-sm"
											variant="outline"
											onClick={cancelEditingHostname}
											disabled={hostnameSaving}
											className="shrink-0"
										>
											<X className="h-4 w-4" />
										</Button>
									</div>
									{hostnameError && (
										<p className="mt-1 text-sm text-destructive">
											{hostnameError}
										</p>
									)}
								</div>
							) : (
								<div className="flex-1 min-w-0">
									<h1
										className="font-mono text-sm sm:text-base font-medium text-muted-foreground hover:text-foreground cursor-pointer transition-colors group flex items-center gap-2 break-words"
										onClick={startEditingHostname}
										title="Click to edit hostname"
									>
										<span className="break-words">
											{detail?.label || "Cloud Instance"}
										</span>
										<Edit2 className="h-4 w-4 opacity-0 group-hover:opacity-100 transition-opacity text-primary flex-shrink-0" />
									</h1>
								</div>
							)}
						</div>
						{detail?.status && (
							<div className="mt-2 flex flex-col gap-3">
								<div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 flex-wrap">
									<span
										className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs sm:text-sm font-medium w-fit ${statusStyles[detail.status] || statusStyles.unknown}`}
									>
										<span className="inline-block h-2 w-2 rounded-full bg-current"></span>
										{detail.status.toUpperCase()}
									</span>
									{(detail?.providerName || detail?.providerType) && (
										<span className="inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs sm:text-sm font-medium w-fit border border-primary/20 text-primary bg-primary/10 dark:border-primary/60 dark:text-primary dark:bg-primary/30">
											<Cloud className="h-3 w-3" />
											{/* SECURITY: Use providerName (whitelabel) or generic "Cloud" fallback */}
											{/* Never expose raw providerType to users */}
											{detail.providerName || "Cloud"}
										</span>
									)}
									{detail?.updatedAt && (
										<span className="text-xs sm:text-sm text-muted-foreground">
											Updated {formatRelativeTime(detail.updatedAt)}
										</span>
									)}
								</div>
								{isTransitionalState(detail.status) && (
									<div className="space-y-2">
										<div className="flex items-center justify-between">
											<span className="text-sm text-muted-foreground">
												{getProgressText(
													detail.status,
													detail.providerProgress?.message,
												)}
											</span>
											{getProgressValue(detail) !== null && (
												<span className="text-sm text-muted-foreground font-medium">
													{Math.round(getProgressValue(detail)!)}%
												</span>
											)}
										</div>
										<Progress
											value={getProgressValue(detail) ?? undefined}
											className="h-2"
										/>
									</div>
								)}
							</div>
						)}
					</div>
					<div className="flex flex-col gap-3 sm:flex-row sm:items-center lg:justify-end lg:flex-shrink-0">
						{/* Power Control Buttons */}
						<div className="grid grid-cols-2 gap-2 sm:flex sm:flex-row sm:flex-wrap sm:gap-2">
							<Button
								type="button"
								size="sm"
								disabled={!allowStart || actionLoading === "boot"}
								onClick={() => performAction("boot")}
								className="bg-success text-white hover:bg-success/90 hover:text-white"
							>
								<Power className="h-4 w-4 shrink-0" />
								<span className="hidden xs:inline sm:hidden md:inline">
									{actionLoading === "boot" ? "Starting…" : "Power On"}
								</span>
							</Button>
							<Button
								type="button"
								size="sm"
								variant="destructive"
								disabled={!allowStop || actionLoading === "shutdown"}
								onClick={() => performAction("shutdown")}
								className="bg-destructive text-white hover:bg-destructive/90 hover:text-white"
							>
								<PowerOff className="h-4 w-4 shrink-0" />
								<span className="hidden xs:inline sm:hidden md:inline">
									{actionLoading === "shutdown" ? "Stopping…" : "Power Off"}
								</span>
							</Button>
							<Button
								type="button"
								size="sm"
								variant="outline"
								disabled={!allowReboot || actionLoading === "reboot"}
								onClick={() => performAction("reboot")}
							>
								<RotateCcw
									className={`h-4 w-4 shrink-0 ${actionLoading === "reboot" ? "animate-spin" : ""}`}
								/>
								<span className="hidden xs:inline sm:hidden md:inline">
									{actionLoading === "reboot" ? "Rebooting…" : "Reboot"}
								</span>
							</Button>
							<Button
								type="button"
								size="sm"
								variant="outline"
								disabled={!allowRebuild || rebuildLoading}
								onClick={openRebuildDialog}
								className="border-warning/50 text-warning hover:bg-warning/10 hover:text-warning"
							>
								<HardDrive className="h-4 w-4 shrink-0" />
								<span className="hidden xs:inline sm:hidden md:inline">
									{rebuildLoading ? "Rebuilding…" : "Rebuild"}
								</span>
							</Button>
							<Button
								type="button"
								size="sm"
								variant="outline"
								disabled={!allowRescue || rescueLoading}
								onClick={openRescueDialog}
								title={
									!allowRescue && detail?.status !== "stopped"
										? "Power the server off first to enter rescue mode"
										: undefined
								}
								className="border-primary/50 text-primary hover:bg-primary/10 hover:text-primary"
							>
								<LifeBuoy className="h-4 w-4 shrink-0" />
								<span className="hidden xs:inline sm:hidden md:inline">
									{rescueLoading ? "Starting…" : "Rescue"}
								</span>
							</Button>
							<Button
								type="button"
								size="sm"
								variant="outline"
								onClick={() => loadData({ silent: true })}
								disabled={refreshing}
							>
								<RefreshCw
									className={`h-4 w-4 ${refreshing ? "animate-spin text-primary" : ""}`}
								/>
								<span className="hidden xs:inline sm:hidden md:inline">
									Refresh
								</span>
							</Button>
						</div>
					</div>
				</div>

				{/* Rescue Mode Banner */}
				{detail?.rescueActive && (
					<div className="mb-6 rounded-lg border border-primary/40 bg-primary/10 p-4 space-y-3">
						<div className="flex items-start gap-3">
							<LifeBuoy className="h-5 w-5 text-primary flex-shrink-0 mt-0.5" />
							<div className="flex-1 space-y-1">
								<div className="text-sm font-semibold text-primary">
									RESCUE MODE ACTIVE
								</div>
								<div className="text-xs text-muted-foreground">
									Your server is in the recovery environment. Open the{" "}
									<strong>SSH</strong> tab to access the recovery environment
									terminal. The recovery password you set has been applied to
									your boot disk and will be active when you exit rescue and
									the server reboots.
								</div>
							</div>
						</div>
						<div className="flex flex-wrap gap-2 pt-1">
							<Button
								size="sm"
								variant="default"
								onClick={() => {
									setExitConfirmLabel("");
									setExitRescueDialogOpen(true);
								}}
							>
								<LifeBuoy className="h-3.5 w-3.5 mr-1.5" />
								Exit Rescue Mode
							</Button>
							<Button
								size="sm"
								variant="outline"
								onClick={() => setRescuePostStartOpen(true)}
							>
								View Recovery Guide
							</Button>
						</div>
					</div>
				)}

				{/* Two-column layout: Main Content | Provider Telemetry (always on) */}
				<div className="flex w-full min-w-0 flex-col xl:flex-row xl:items-start gap-4 sm:gap-6 xl:gap-8">
					{/* Main Content */}
					<div className="flex-1 min-w-0 w-full space-y-6 sm:space-y-8">
						{activeTab === "overview" && (
							<OverviewTab
								detail={detail}
								watchdogSaving={watchdogSaving}
								onToggleWatchdog={toggleWatchdog}
								isTransitionalState={isTransitionalState}
								formatMemory={formatMemory}
								formatStorage={formatStorage}
								formatTransferAllowance={formatTransferAllowance}
								formatCurrency={formatCurrency}
								formatHourlyCurrency={formatHourlyCurrency}
								formatDateTime={formatDateTime}
								onRefresh={() => loadData({ silent: true })}
							/>
						)}

						{activeTab === "notes" && (
							<NotesTab
								detail={detail}
								notesEditing={notesEditing}
								notesValue={notesValue}
								notesSaving={notesSaving}
								onStartEditing={() => setNotesEditing(true)}
								onNotesChange={setNotesValue}
								onCancelEditing={cancelEditingNotes}
								onSave={saveNotes}
							/>
						)}

						{activeTab === "storage" && (
							<div className="space-y-8">
								<section>
									<h3 className="text-lg font-semibold mb-3 flex items-center gap-2">
										<HardDrive className="h-5 w-5 text-muted-foreground" />
										Disks
									</h3>
									<VPSDisksTab
										instanceId={detail?.id}
										instanceLabel={detail?.label}
										instanceStatus={detail?.status}
										totalDiskAllocation={detail?.plan?.specs?.disk}
										bootDiskId={effectiveBootDiskId}
									/>
								</section>
								<section>
									<h3 className="text-lg font-semibold mb-3 flex items-center gap-2">
										<Database className="h-5 w-5 text-muted-foreground" />
										Volumes
									</h3>
									<VolumesTab
										instanceId={detail?.id}
										instanceLabel={detail?.label}
										providerType={detail?.providerType}
									/>
								</section>
							</div>
						)}

						{activeTab === "backups" && (
							<BackupsTab
								detail={detail}
								backupPricing={backupPricing}
								backupsEnabled={backupsEnabled}
								backupToggleBusy={backupToggleBusy}
								snapshotBusy={snapshotBusy}
								snapshotLabel={snapshotLabel}
								scheduleDay={scheduleDay}
								scheduleWindow={scheduleWindow}
								scheduleBusy={scheduleBusy}
								scheduleDirty={scheduleDirty}
								normalizedOriginalDay={normalizedOriginalDay}
								normalizedOriginalWindow={normalizedOriginalWindow}
								restoreBusyId={restoreBusyId}
								snapshotId={snapshotId}
								snapshotRestoreBusy={snapshotRestoreBusy}
								backupDayChoices={BACKUP_DAY_CHOICES}
								backupWindowChoices={BACKUP_WINDOW_CHOICES}
								onSnapshotLabelChange={setSnapshotLabel}
								onScheduleDayChange={setScheduleDay}
								onScheduleWindowChange={setScheduleWindow}
								onBackupAction={handleBackupAction}
								onBackupScheduleSave={handleBackupScheduleSave}
								onBackupScheduleReset={handleBackupScheduleReset}
								onBackupRestore={handleBackupRestore}
								describeBackupWindow={describeBackupWindow}
								formatCurrency={formatCurrency}
								formatHourlyCurrency={formatHourlyCurrency}
								formatDateTime={formatDateTime}
								formatRelativeTime={formatRelativeTime}
								formatSizeFromMb={formatSizeFromMb}
							/>
						)}

						{activeTab === "networking" && id && (
							<NetworkingTab
								transferUsageTitle={transferUsageTitle}
								transferUsageDescription={transferUsageDescription}
								hasTransferData={hasTransferData}
								transferUsagePercent={transferUsagePercent}
								usageLabel={usageLabel}
								usageUsedGb={usageUsedGb}
								usageQuotaGb={usageQuotaGb}
								accountTransferInfo={accountTransferInfo}
								transferUsedGb={transferUsedGb}
								transferRemainingGb={transferRemainingGb}
								usageRemainingGb={usageRemainingGb}
								effectiveBillableGb={effectiveBillableGb}
								egressLoading={egressLoading}
								egressBalance={egressBalance}
								egressMonthlyUsed={egressMonthlyUsed}
								publicIpv4Count={publicIpv4Count}
								privateIpv4Count={privateIpv4Count}
								rdnsEditable={rdnsEditable}
								hasSlaacIpv6={hasSlaacIpv6}
								totalIpv4Count={totalIpv4Count}
								ipv4Categories={ipv4Categories}
								rdnsEditor={rdnsEditor}
								ipv6Info={ipv6Info}
								slaacAddress={slaacAddress}
								slaacCurrentValue={slaacCurrentValue}
								slaacEditing={slaacEditing}
								slaacSaving={slaacSaving}
								canEditSlaacRdns={canEditSlaacRdns}
								onHandleCopy={handleCopy}
								onUpdateRdnsValue={updateRdnsValue}
								onSaveRdns={saveRdns}
								onCancelEditRdns={cancelEditRdns}
								onBeginEditRdns={beginEditRdns}
								onOpenIpv6RdnsDialog={openIpv6RdnsDialog}
								formatStatusLabel={formatStatusLabel}
								shouldDisplayRdns={shouldDisplayRdns}
							/>
						)}

						{activeTab === "activity" && (
							<ActivityTab
								eventFeed={mergedActivityFeed}
								formatEventAction={formatEventAction}
								formatStatusLabel={formatStatusLabel}
								statusBadgeClasses={statusBadgeClasses}
								formatDateTime={formatDateTime}
							/>
						)}

						{activeTab === "firewall" && detail && (
							<FirewallTab instanceId={detail.id} />
						)}

						{activeTab === "metrics" && (
							<section className="rounded-lg border border-border border-l-2 border-l-primary/40 bg-card">
								<div className="px-4 py-4 space-y-1">
									<h2 className="text-lg font-semibold text-foreground">
										Detailed Metrics
									</h2>
									<p className="text-sm text-muted-foreground">
										Last reported utilisation from the infrastructure provider.
									</p>
								</div>
								<div className="px-4 py-4 space-y-4">
									{detail?.metrics ? (
										<>
											{timeframeLabel && (
												<div className="rounded-lg border border-primary/20 bg-primary/10 px-4 py-3 text-xs text-primary">
													Observation window: {timeframeLabel}
												</div>
											)}

											<div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
												{([
													{
														icon: Cpu,
														label: "CPU",
														last: cpuSummary
															? formatPercent(cpuSummary.last)
															: "—",
														avg: cpuSummary
															? formatPercent(cpuSummary.average)
															: "—",
														peak: cpuSummary
															? formatPercent(cpuSummary.peak)
															: "—",
													},
													{
														icon: ArrowDown,
														label: "Network (inbound)",
														last: inboundSummary
															? formatBitsPerSec(inboundSummary.last)
															: "—",
														avg: inboundSummary
															? formatBitsPerSec(inboundSummary.average)
															: "—",
														peak: inboundSummary
															? formatBitsPerSec(inboundSummary.peak)
															: "—",
													},
													{
														icon: ArrowUp,
														label: "Network (outbound)",
														last: outboundSummary
															? formatBitsPerSec(outboundSummary.last)
															: "—",
														avg: outboundSummary
															? formatBitsPerSec(outboundSummary.average)
															: "—",
														peak: outboundSummary
															? formatBitsPerSec(outboundSummary.peak)
															: "—",
													},
													{
														icon: HardDrive,
														label: "Disk I/O",
														last: ioSummary
															? formatBlocksPerSec(ioSummary.last)
															: "—",
														avg: ioSummary
															? formatBlocksPerSec(ioSummary.average)
															: "—",
														peak: swapSummary
															? formatBlocksPerSec(swapSummary.last)
															: "—",
														peakLabel: "Swap",
													},
												] as const).map((card) => (
													<div
														key={card.label}
														className="group flex flex-col gap-3 rounded-lg border border-border bg-card p-4 ring-1 ring-foreground/10 transition-colors hover:bg-muted/40 hover:border-primary/40"
													>
														<div className="flex items-center gap-2.5">
															<span className="rounded-md border border-border/60 bg-primary/10 p-1.5 text-primary transition-[background-color,color] group-hover:bg-primary group-hover:text-primary-foreground">
																<card.icon className="h-4 w-4" />
															</span>
															<p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
																{card.label}
															</p>
														</div>
														<div>
															<p className="text-2xl font-semibold tabular-nums text-foreground">
																{card.last}
															</p>
															<p className="mt-0.5 text-xs tabular-nums text-muted-foreground">
																Avg {card.avg} ·{" "}
																{"peakLabel" in card && card.peakLabel
																	? card.peakLabel
																	: "Peak"}{" "}
																{card.peak}
															</p>
														</div>
													</div>
												))}
											</div>

											<div className="grid gap-6 lg:grid-cols-2">
												<Card className="">
													<CardHeader className="pb-3">
														<CardTitle className="text-sm font-semibold text-foreground">
															CPU Usage Over Time
														</CardTitle>
														<CardDescription className="text-xs text-muted-foreground">
															{cpuSeries.length > 0
																? `${cpuSeries.length} data points`
																: "No data available"}
														</CardDescription>
													</CardHeader>
													<CardContent>
														{cpuSeries.length > 0 ? (
															<>
															<ChartContainer
																config={{
																	cpu: {
																		label: "CPU Usage",
																		color: "var(--primary)",
																	},
																}}
																className="h-[200px] w-full"
															>
																<AreaChart
																	data={cpuSeries.map((point) => ({
																		timestamp: point.timestamp,
																		cpu: point.value,
																		time: new Date(
																			point.timestamp,
																		).toLocaleTimeString("en-US", {
																			hour: "2-digit",
																			minute: "2-digit",
																		}),
																	}))}
																	margin={{ left: 0, right: 0 }}
																>
																	<defs>
																		<linearGradient
																			id="fillCpu"
																			x1="0"
																			y1="0"
																			x2="0"
																			y2="1"
																		>
																			<stop
																				offset="5%"
																				stopColor="var(--color-cpu)"
																				stopOpacity={0.3}
																			/>
																			<stop
																				offset="95%"
																				stopColor="var(--color-cpu)"
																				stopOpacity={0}
																			/>
																		</linearGradient>
																	</defs>
																	<CartesianGrid vertical={false} />
																	<XAxis
																		dataKey="time"
																		tick={{ fontSize: 10 }}
																		tickLine={false}
																		axisLine={false}
																		tickMargin={8}
																		minTickGap={24}
																	/>
																	<YAxis
																		tick={{ fontSize: 10 }}
																		tickLine={false}
																		axisLine={false}
																		width={48}
																		domain={[
																			0,
																			(max: number) =>
																				Math.min(
																					100,
																					Math.max(10, Math.ceil(max * 1.2)),
																				),
																		]}
																		tickFormatter={(value) =>
																			formatPercent(value)
																		}
																	/>
																	<ChartTooltip
																		cursor={false}
																		content={
																			<ChartTooltipContent
																				formatter={(value) => [
																					formatPercent(Number(value)),
																					"CPU Usage",
																				]}
																			/>
																		}
																	/>
																	<Area
																		type="monotone"
																		dataKey="cpu"
																		stroke="var(--color-cpu)"
																		fill="url(#fillCpu)"
																		strokeWidth={2}
																		dot={false}
																		activeDot={{ r: 4, strokeWidth: 0 }}
																	/>
																</AreaChart>
															</ChartContainer>
															{isFlatZero(cpuSeries) && (
																<p className="pt-2 text-xs italic text-muted-foreground">
																	No CPU usage recorded in this window.
																</p>
															)}
															</>
														) : (
																<div className="flex h-[200px] flex-col items-center justify-center gap-3 text-center">
																	<IconStack aria-hidden="true" className="h-20 w-18 text-primary">
																		<Cpu className="size-5 text-primary" />
																	</IconStack>
																	<p className="text-xs text-muted-foreground">
																		No CPU samples recorded.
																	</p>
																</div>
														)}
													</CardContent>
												</Card>

												<Card className="">
													<CardHeader className="pb-3">
														<CardTitle className="text-sm font-semibold text-foreground">
															Network Throughput
														</CardTitle>
														<CardDescription className="text-xs text-muted-foreground">
															Inbound and outbound traffic over time
														</CardDescription>
													</CardHeader>
													<CardContent>
														{inboundSeries.length > 0 ||
														outboundSeries.length > 0 ? (
															<>
															<ChartContainer
																config={{
																	inbound: {
																		label: "Inbound",
																		color: "var(--primary)",
																	},
																	outbound: {
																		label: "Outbound",
																		color: "var(--warning)",
																	},
																}}
																className="h-[220px] w-full"
															>
																<LineChart
																	data={(() => {
																		const timestamps = new Set([
																			...inboundSeries.map((p) => p.timestamp),
																			...outboundSeries.map((p) => p.timestamp),
																		]);
																		return Array.from(timestamps)
																			.sort()
																			.map((timestamp) => ({
																				timestamp,
																				time: new Date(
																					timestamp,
																				).toLocaleTimeString("en-US", {
																					hour: "2-digit",
																					minute: "2-digit",
																				}),
																				inbound:
																					inboundSeries.find(
																						(p) => p.timestamp === timestamp,
																					)?.value || 0,
																				outbound:
																					outboundSeries.find(
																						(p) => p.timestamp === timestamp,
																					)?.value || 0,
																			}));
																	})()}
																	margin={{ left: 0, right: 0 }}
																>
																	<CartesianGrid vertical={false} />
																	<XAxis
																		dataKey="time"
																		tick={{ fontSize: 10 }}
																		tickLine={false}
																		axisLine={false}
																		tickMargin={8}
																		minTickGap={24}
																	/>
																	<YAxis
																		tick={{ fontSize: 10 }}
																		tickLine={false}
																		axisLine={false}
																		width={64}
																		domain={[0, "dataMax"]}
																		allowDataOverflow={false}
																		tickFormatter={(value) =>
																			formatBitsPerSec(value)
																		}
																	/>
																	<ChartTooltip
																		cursor={false}
																		content={
																			<ChartTooltipContent
																				formatter={(value, name) => [
																					formatBitsPerSec(Number(value)),
																					name === "inbound"
																						? "Inbound"
																						: "Outbound",
																				]}
																			/>
																		}
																	/>
																	<Line
																		type="monotone"
																		dataKey="inbound"
																		stroke="var(--color-inbound)"
																		strokeWidth={2}
																		dot={false}
																		activeDot={{ r: 4, strokeWidth: 0 }}
																	/>
																	<Line
																		type="monotone"
																		dataKey="outbound"
																		stroke="var(--color-outbound)"
																		strokeWidth={2}
																		dot={false}
																		activeDot={{ r: 4, strokeWidth: 0 }}
																	/>
																	<ChartLegend
																		content={<ChartLegendContent />}
																	/>
																</LineChart>
															</ChartContainer>
															{(isFlatZero(inboundSeries) &&
																isFlatZero(outboundSeries)) && (
																<p className="pt-2 text-xs italic text-muted-foreground">
																	No network traffic recorded in this window.
																</p>
															)}
															</>
														) : (
																<div className="flex h-[220px] flex-col items-center justify-center gap-3 text-center">
																	<IconStack aria-hidden="true" className="h-20 w-18 text-primary">
																		<Network className="size-5 text-primary" />
																	</IconStack>
																	<p className="text-xs text-muted-foreground">
																		No network samples recorded.
																	</p>
																</div>
														)}
													</CardContent>
												</Card>

												<Card className="">
													<CardHeader className="pb-3">
														<CardTitle className="text-sm font-semibold text-foreground">
															Disk I/O Activity
														</CardTitle>
														<CardDescription className="text-xs text-muted-foreground">
															{ioSeries.length > 0
																? `${ioSeries.length} data points`
																: "No data available"}
														</CardDescription>
													</CardHeader>
													<CardContent>
														{ioSeries.length > 0 ? (
															<>
															<ChartContainer
																config={{
																	io: {
																		label: "Disk Reads",
																		color: "var(--primary)",
																	},
																}}
																className="h-[200px] w-full"
															>
																<AreaChart
																	data={ioSeries.map((point) => ({
																		timestamp: point.timestamp,
																		io: point.value,
																		time: new Date(
																			point.timestamp,
																		).toLocaleTimeString("en-US", {
																			hour: "2-digit",
																			minute: "2-digit",
																		}),
																	}))}
																	margin={{ left: 0, right: 0 }}
																>
																	<defs>
																		<linearGradient
																			id="fillIo"
																			x1="0"
																			y1="0"
																			x2="0"
																			y2="1"
																		>
																			<stop
																				offset="5%"
																				stopColor="var(--color-io)"
																				stopOpacity={0.3}
																			/>
																			<stop
																				offset="95%"
																				stopColor="var(--color-io)"
																				stopOpacity={0}
																			/>
																		</linearGradient>
																	</defs>
																	<CartesianGrid vertical={false} />
																	<XAxis
																		dataKey="time"
																		tick={{ fontSize: 10 }}
																		tickLine={false}
																		axisLine={false}
																		tickMargin={8}
																		minTickGap={24}
																	/>
																	<YAxis
																		tick={{ fontSize: 10 }}
																		tickLine={false}
																		axisLine={false}
																		width={56}
																		domain={[0, "dataMax"]}
																		allowDataOverflow={false}
																		tickFormatter={(value) =>
																			formatBlocksPerSec(value)
																		}
																	/>
																	<ChartTooltip
																		cursor={false}
																		content={
																			<ChartTooltipContent
																				formatter={(value) => [
																					formatBlocksPerSec(Number(value)),
																					"Disk Reads",
																				]}
																			/>
																		}
																	/>
																	<Area
																		type="monotone"
																		dataKey="io"
																		stroke="var(--color-io)"
																		fill="url(#fillIo)"
																		strokeWidth={2}
																		dot={false}
																		activeDot={{ r: 4, strokeWidth: 0 }}
																	/>
																</AreaChart>
															</ChartContainer>
															{isFlatZero(ioSeries) && (
																<p className="pt-2 text-xs italic text-muted-foreground">
																	No disk I/O recorded in this window.
																</p>
															)}
															</>
														) : (
																<div className="flex h-[200px] flex-col items-center justify-center gap-3 text-center">
																	<IconStack aria-hidden="true" className="h-20 w-18 text-primary">
																		<HardDrive className="size-5 text-primary" />
																	</IconStack>
																	<p className="text-xs text-muted-foreground">
																		No disk samples recorded.
																	</p>
																</div>
														)}
													</CardContent>
												</Card>

												<Card className="">
													<CardHeader className="pb-3">
														<CardTitle className="text-sm font-semibold text-foreground">
															Swap Activity
														</CardTitle>
														<CardDescription className="text-xs text-muted-foreground">
															{swapSeries.length > 0
																? `${swapSeries.length} data points`
																: "No data available"}
														</CardDescription>
													</CardHeader>
													<CardContent>
														{swapSeries.length > 0 ? (
															<>
															<ChartContainer
																config={{
																	swap: {
																		label: "Swap Usage",
																		color: "var(--primary)",
																	},
																}}
																className="h-[200px] w-full"
															>
																<AreaChart
																	data={swapSeries.map((point) => ({
																		timestamp: point.timestamp,
																		swap: point.value,
																		time: new Date(
																			point.timestamp,
																		).toLocaleTimeString("en-US", {
																			hour: "2-digit",
																			minute: "2-digit",
																		}),
																	}))}
																	margin={{ left: 0, right: 0 }}
																>
																	<defs>
																		<linearGradient
																			id="fillSwap"
																			x1="0"
																			y1="0"
																			x2="0"
																			y2="1"
																		>
																			<stop
																				offset="5%"
																				stopColor="var(--color-swap)"
																				stopOpacity={0.3}
																			/>
																			<stop
																				offset="95%"
																				stopColor="var(--color-swap)"
																				stopOpacity={0}
																			/>
																		</linearGradient>
																	</defs>
																	<CartesianGrid vertical={false} />
																	<XAxis
																		dataKey="time"
																		tick={{ fontSize: 10 }}
																		tickLine={false}
																		axisLine={false}
																		tickMargin={8}
																		minTickGap={24}
																	/>
																	<YAxis
																		tick={{ fontSize: 10 }}
																		tickLine={false}
																		axisLine={false}
																		width={56}
																		domain={[0, "dataMax"]}
																		allowDataOverflow={false}
																		tickFormatter={(value) =>
																			formatBlocksPerSec(value)
																		}
																	/>
																	<ChartTooltip
																		cursor={false}
																		content={
																			<ChartTooltipContent
																				formatter={(value) => [
																					formatBlocksPerSec(Number(value)),
																					"Swap Usage",
																				]}
																			/>
																		}
																	/>
																	<Area
																		type="monotone"
																		dataKey="swap"
																		stroke="var(--color-swap)"
																		fill="url(#fillSwap)"
																		strokeWidth={2}
																		dot={false}
																		activeDot={{ r: 4, strokeWidth: 0 }}
																	/>
																</AreaChart>
															</ChartContainer>
															{isFlatZero(swapSeries) && (
																<p className="pt-2 text-xs italic text-muted-foreground">
																	No swap activity recorded in this window.
																</p>
															)}
															</>
														) : (
																<div className="flex h-[200px] flex-col items-center justify-center gap-3 text-center">
																	<IconStack aria-hidden="true" className="h-20 w-18 text-primary">
																		<MemoryStick className="size-5 text-primary" />
																	</IconStack>
																	<p className="text-xs text-muted-foreground">
																		No swap samples recorded.
																	</p>
																</div>
														)}
													</CardContent>
												</Card>
											</div>
										</>
									) : (
										<div className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
											Metrics have not been reported for this instance yet.
										</div>
									)}
								</div>
							</section>
						)}

						{activeTab === "ssh" && (
							<section className="rounded-lg border border-border border-l-2 border-l-primary/40 bg-card">
								<div className="px-4 py-4 space-y-1">
									<h2 className="flex items-center gap-2 text-lg font-semibold text-foreground">
										<TerminalIcon className="h-5 w-5 text-primary" />
										SSH Console
									</h2>
								<p className="text-sm text-muted-foreground">
									{detail?.rescueActive
										? "Recovery environment is active — use the terminal below to access the recovery shell."
										: "Single sign-on web shell into this VPS instance."}
								</p>
							</div>
							<div className="px-4 py-4 space-y-4">
								{detail?.rescueActive ? (
									<div className="space-y-3">
										<div className="rounded-lg border border-primary/40 bg-primary/10 p-4 text-sm">
											<div className="flex items-start gap-3">
												<LifeBuoy className="h-4 w-4 text-primary flex-shrink-0 mt-0.5" />
												<div className="space-y-1">
													<div className="font-semibold text-primary">
														Recovery Terminal
													</div>
													<p className="text-xs text-muted-foreground">
														The in-house SSH terminal connects to the recovery
														environment via the LISH gateway. Log in with{" "}
														<code className="rounded bg-muted px-1 py-0.5 text-[0.7rem] font-mono">root</code>
														{rescueLastPassword ? (
															<>
																{" "}and your recovery password{" "}
																<code className="rounded bg-muted px-1 py-0.5 text-[0.7rem] font-mono">
																	{rescueLastPassword}
																</code>
																.
															</>
														) : (
															"."
														)}
													</p>
												</div>
											</div>
										</div>
										<div className="flex flex-wrap items-center gap-3">
											<button
												type="button"
												onClick={handleOpenSshRequest}
												disabled={!detail?.id}
												className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
											>
												<TerminalIcon className="h-4 w-4" />
												Open SSH Console
											</button>
											<span className="text-xs text-muted-foreground">
												The terminal auto-connects to the recovery environment.
											</span>
										</div>
									</div>
								) : (
									<>
										<p className="text-sm text-muted-foreground">
											Launch the embedded SSH console fullscreen after confirming
											your account password.
										</p>
										<div className="flex flex-wrap items-center gap-3">
											<button
												type="button"
												onClick={handleOpenSshRequest}
												disabled={!detail?.id}
												className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
											>
												<TerminalIcon className="h-4 w-4" />
												Open SSH Console
											</button>
											<span className="text-xs text-muted-foreground">
												Sessions auto-authenticate using your current account
												token.
											</span>
										</div>
										{!detail?.id && (
											<div className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
												Instance ID unavailable. Please refresh and try again.
											</div>
										)}
									</>
								)}
				</div>
				</section>
					)}
				</div>

					{/* Right Column - Provider Telemetry */}
					<aside className="w-full xl:w-80 2xl:w-96 flex-shrink-0">
						<section className="rounded-lg border border-border border-l-2 border-l-primary/40 bg-card">
							<div className="px-4 py-4 space-y-1">
								<h2 className="flex items-center gap-2 text-base sm:text-lg font-semibold text-foreground">
									<SatelliteDish className="h-4 w-4 sm:h-5 sm:w-5 text-primary" />
									Provider Telemetry
								</h2>
								<p className="text-xs sm:text-sm text-muted-foreground">
									Details reported by the infrastructure provider.
								</p>
							</div>
							<div className="px-4 py-4 space-y-4 text-sm text-foreground">
								<p className="text-xs text-muted-foreground">
									The following IP details are reported directly by the cloud
									provider and may include public and private reachability.
								</p>
								<div className="space-y-4 sm:space-y-5">
									{(detail?.providerName || detail?.providerType) && (
										<div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
											<span className="text-muted-foreground">Provider</span>
											<span className="font-medium text-foreground flex items-center gap-2 sm:text-right">
												<Cloud className="h-3.5 w-3.5 text-primary" />
												{/* SECURITY: Use providerName (whitelabel) or generic "Cloud" fallback */}
												{detail.providerName || "Cloud"}
											</span>
										</div>
									)}
									<div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
										<span className="text-muted-foreground">Image</span>
										<span className="font-medium text-foreground break-words sm:text-right">
											{providerImageLabel}
										</span>
									</div>
									<div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
										<span className="text-muted-foreground">
											Provider status
										</span>
										<span className="font-medium text-foreground sm:text-right">
											{detail?.provider
												? detail.provider.status
												: "Unavailable"}
										</span>
									</div>
									<div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
										<span className="text-muted-foreground">Region code</span>
										<span className="font-medium text-foreground break-words sm:text-right">
											{detail?.provider?.region || detail?.region || "—"}
										</span>
									</div>
									<div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
										<span className="text-muted-foreground">Created</span>
										<span className="font-medium text-foreground sm:text-right">
											{formatDateTime(detail?.provider?.created || null)}
										</span>
									</div>
									<div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
										<span className="text-muted-foreground">Active Hours</span>
										<div className="sm:text-right">
											<ActiveHoursDisplay
												createdAt={
													detail?.createdAt || detail?.provider?.created || null
												}
												deletedAt={detail?.deletedAt || null}
												hourlyRate={detail?.plan?.pricing?.hourly}
												context="detail"
												className="text-sm font-medium"
											/>
										</div>
									</div>
									<div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
										<span className="text-muted-foreground">Last update</span>
										<span className="font-medium text-foreground sm:text-right">
											{formatDateTime(detail?.provider?.updated || null)}
										</span>
									</div>
									<div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
										<span className="text-muted-foreground">rDNS edits</span>
										<span className="font-medium text-foreground sm:text-right">
											{rdnsEditable ? "Allowed" : "Read-only"}
										</span>
									</div>
									<div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
										<span className="text-muted-foreground">IPv4 rDNS</span>
										<div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
											{shouldDisplayRdns(primaryIpv4Rdns) ? (
												<>
													<span
														className="max-w-full truncate font-medium text-foreground sm:max-w-[220px] sm:text-right"
														title={primaryIpv4Rdns ?? "Not set"}
													>
														{primaryIpv4Rdns}
													</span>
													<button
														type="button"
														onClick={() =>
															handleCopy(primaryIpv4Rdns!, "IPv4 rDNS")
														}
														className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:border-primary hover:text-primary focus:outline-none focus:ring-2 focus:ring-primary border text-muted-foreground dark:hover:border-primary"
														aria-label="Copy IPv4 rDNS"
													>
														<Copy className="h-3.5 w-3.5" />
													</button>
												</>
											) : (
												<span className="italic text-muted-foreground">
													Setting up...
												</span>
											)}
										</div>
									</div>
									{slaacAddress ? (
										<div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
											<span className="text-muted-foreground">IPv6 rDNS</span>
											<div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
												<span
													className="max-w-full truncate font-medium text-foreground sm:max-w-[220px] sm:text-right"
													title={slaacCurrentValue || "Not set"}
												>
													{slaacCurrentValue || "Not set"}
												</span>
												{slaacCurrentValue ? (
													<button
														type="button"
														onClick={() =>
															handleCopy(slaacCurrentValue, "IPv6 rDNS")
														}
														className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:border-primary hover:text-primary focus:outline-none focus:ring-2 focus:ring-primary border text-muted-foreground dark:hover:border-primary"
														aria-label="Copy IPv6 rDNS"
													>
														<Copy className="h-3.5 w-3.5" />
													</button>
												) : null}
											</div>
										</div>
									) : null}
								</div>
								{detail?.provider?.ipv4?.length || providerIpv6Address ? (
									<div className="space-y-2">
										<span className="block text-xs uppercase tracking-wide text-muted-foreground">
											Provider IP addresses
										</span>
										<ul className="space-y-2 text-xs text-muted-foreground ">
											{(detail.provider?.ipv4 ?? []).map((ip) => {
												const classification = classifyProviderIpv4(ip);
												const descriptor =
													classification === "private"
														? "private network"
														: classification === "public"
															? "public network"
															: "unclassified";
												return (
													<li
														key={ip}
														className="flex flex-col gap-2 rounded bg-muted px-3 py-2 sm:flex-row sm:items-center sm:justify-between bg-card"
													>
														<div className="min-w-0">
															<p
																className="truncate font-semibold text-foreground "
																title={ip}
															>
																{ip}
															</p>
															<p className="text-xs text-muted-foreground">
																({descriptor}, provider assigned)
															</p>
														</div>
														<button
															type="button"
															onClick={() => handleCopy(ip, "Provider IPv4")}
															className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center self-start rounded-md border border-border text-muted-foreground transition-colors hover:border-primary hover:text-primary focus:outline-none focus:ring-2 focus:ring-primary border text-muted-foreground dark:hover:border-primary"
															aria-label={`Copy provider IPv4 ${ip}`}
														>
															<Copy className="h-3.5 w-3.5" />
														</button>
													</li>
												);
											})}
											{providerIpv6Address && (
												<li className="flex flex-col gap-2 rounded bg-muted px-3 py-2 sm:flex-row sm:items-center sm:justify-between bg-card">
													<div className="min-w-0">
														<p
															className="break-all font-semibold text-foreground "
															title={providerIpv6Address}
														>
															{providerIpv6Address}
														</p>
														<p className="text-xs text-muted-foreground">
															(ipv6 slaac, provider assigned)
														</p>
													</div>
													<button
														type="button"
														onClick={() =>
															handleCopy(providerIpv6Address, "Provider IPv6")
														}
														className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center self-start rounded-md border border-border text-muted-foreground transition-colors hover:border-primary hover:text-primary focus:outline-none focus:ring-2 focus:ring-primary border text-muted-foreground dark:hover:border-primary"
														aria-label="Copy provider IPv6"
													>
														<Copy className="h-3.5 w-3.5" />
													</button>
												</li>
											)}
										</ul>
									</div>
								) : null}
							</div>
</section>
						</aside>
					</div>

				<Dialog
					open={sshConfirmOpen}
					onOpenChange={(open) => {
						setSshConfirmOpen(open);
						if (!open) {
							resetSshConfirmState();
							setSshConfirmLoading(false);
						}
					}}
				>
				<DialogContent className="sm:max-w-md">
					<DialogHeader>
						<DialogTitle>Confirm Password</DialogTitle>
						<DialogDescription>
							For security purposes, please confirm your account password before
							launching the SSH console.
						</DialogDescription>
					</DialogHeader>
					<div className="space-y-4">
						<div className="space-y-2">
							<Label htmlFor="ssh-password">Password</Label>
							<Input
								id="ssh-password"
								type="password"
								autoComplete="current-password"
								placeholder="Enter your account password"
								value={sshConfirmPassword}
								onChange={(event) => {
									setSshConfirmPassword(event.target.value);
									if (sshConfirmError) {
										setSshConfirmError(null);
									}
								}}
								onKeyDown={(event) => {
									if (event.key === "Enter") {
										event.preventDefault();
										handleConfirmSshAccess();
									}
								}}
								disabled={sshConfirmLoading}
								autoFocus
							/>
						</div>
						{user?.twoFactorEnabled ? (
							<div className="space-y-2">
								<Label htmlFor="ssh-totp">Authenticator or backup code</Label>
								<Input
									id="ssh-totp"
									type="text"
									autoComplete="one-time-code"
									placeholder="6-digit or xxxx-xxxx"
									value={sshConfirmTotp}
									onChange={(event) => {
										setSshConfirmTotp(event.target.value);
										if (sshConfirmError) {
											setSshConfirmError(null);
										}
									}}
									onKeyDown={(event) => {
										if (event.key === "Enter") {
											event.preventDefault();
											handleConfirmSshAccess();
										}
									}}
									disabled={sshConfirmLoading}
								/>
							</div>
						) : null}
						{sshConfirmError ? (
							<p className="text-sm text-destructive">{sshConfirmError}</p>
						) : null}
					</div>
					<DialogFooter>
						<Button
							type="button"
							variant="outline"
							onClick={() => {
								setSshConfirmOpen(false);
								resetSshConfirmState();
								setSshConfirmLoading(false);
							}}
						>
							Cancel
						</Button>
						<Button
							type="button"
							onClick={handleConfirmSshAccess}
							disabled={
								sshConfirmLoading ||
								!sshConfirmPassword.trim() ||
								(Boolean(user?.twoFactorEnabled) && !sshConfirmTotp.trim())
							}
						>
							{sshConfirmLoading ? "Verifying..." : "Confirm & Open"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* Rebuild (Reinstall OS) Dialog */}
			<Dialog
				open={rebuildDialogOpen}
				onOpenChange={(open) => {
					if (!rebuildLoading) {
						setRebuildDialogOpen(open);
						if (!open) {
							setRebuildImage("");
							setRebuildPassword("");
							setRebuildConfirmLabel("");
							setRebuildSSHKeys([]);
							setRebuildBooted(true);
							setRebuildDiskEncryption("");
							setRebuildMaintenancePolicy("");
							setRebuildShowAdvanced(false);
						}
					}
				}}
			>
				<DialogContent className="sm:max-w-lg">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2 text-destructive">
							<AlertTriangle className="h-5 w-5" />
							Rebuild Server
						</DialogTitle>
						<DialogDescription>
							This will{" "}
							<strong className="text-destructive">destroy all data</strong> on
							this server and reinstall with a fresh operating system. This
							action cannot be undone.
						</DialogDescription>
					</DialogHeader>

					<div className="space-y-4 py-2">
						{/* Image Selection */}
						<div className="space-y-2">
							<Label>Operating System</Label>
							<RebuildOSSelect
								images={availableImages}
								selectedImageId={rebuildImage}
								onImageSelect={setRebuildImage}
								loading={imagesLoading}
							/>
						</div>

						{/* Root Password */}
						<div className="space-y-2">
							<Label htmlFor="rebuild-password">New Root Password</Label>
							<Input
								id="rebuild-password"
								type="password"
								placeholder="Minimum 6 characters"
								value={rebuildPassword}
								onChange={(e) => setRebuildPassword(e.target.value)}
								autoComplete="new-password"
							/>
						</div>

						{/* SSH Keys */}
						<SSHKeyAccordionSelect
							sshKeys={organizationSSHKeys.map((key) => ({
								id: key.id,
								label: key.name,
								ssh_key: key.fingerprint,
								created: "",
							}))}
							selectedKeyIds={rebuildSSHKeys}
							onKeyToggle={(keyId) => {
								const id = String(keyId);
								setRebuildSSHKeys((prev) =>
									prev.includes(id)
										? prev.filter((k) => k !== id)
										: [...prev, id],
								);
							}}
							loading={sshKeysLoading}
						/>

						{/* Advanced Options */}
						<Collapsible
							open={rebuildShowAdvanced}
							onOpenChange={setRebuildShowAdvanced}
							className="rounded-lg border border-border"
						>
							<CollapsibleTrigger asChild>
								<button
									type="button"
									className="flex w-full items-center justify-between px-3 py-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
								>
									Advanced Options
									<ChevronDown
										className={cn("h-4 w-4 transition-transform", rebuildShowAdvanced && "rotate-180")}
									/>
								</button>
							</CollapsibleTrigger>
							<CollapsibleContent className="space-y-4 border-t border-border px-3 py-3">
								{/* Boot after rebuild */}
								<div className="flex items-center justify-between">
									<div>
										<Label className="text-sm font-medium">
											Boot after rebuild
										</Label>
										<p className="text-xs text-muted-foreground">
											Automatically start the server after rebuild completes
										</p>
									</div>
									<Switch
										checked={rebuildBooted}
										onCheckedChange={setRebuildBooted}
									/>
								</div>

								{/* Disk Encryption */}
								<div className="space-y-2">
									<Label htmlFor="rebuild-disk-encryption">
										Disk Encryption
									</Label>
									<Select
										value={rebuildDiskEncryption || "default"}
										onValueChange={(v) =>
											setRebuildDiskEncryption(v === "default" ? "" : v)
										}
									>
										<SelectTrigger
											className="w-full"
											id="rebuild-disk-encryption"
										>
											<SelectValue placeholder="Default (provider setting)" />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="default">
												Default (provider setting)
											</SelectItem>
											<SelectItem value="enabled">Enabled</SelectItem>
											<SelectItem value="disabled">Disabled</SelectItem>
										</SelectContent>
									</Select>
								</div>

								{/* Maintenance Policy */}
								<div className="space-y-2">
									<Label htmlFor="rebuild-maintenance-policy">
										Maintenance Policy
									</Label>
									<Select
										value={rebuildMaintenancePolicy || "default"}
										onValueChange={(v) =>
											setRebuildMaintenancePolicy(v === "default" ? "" : v)
										}
									>
										<SelectTrigger
											className="w-full"
											id="rebuild-maintenance-policy"
										>
											<SelectValue placeholder="Default" />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="default">Default</SelectItem>
											<SelectItem value="linode/migrate">
												Live Migration
											</SelectItem>
											<SelectItem value="linode/power_off_on">
												Power Off / On
											</SelectItem>
										</SelectContent>
									</Select>
									<p className="text-xs text-muted-foreground">
										Defines how the server behaves during provider maintenance
									</p>
								</div>
							</CollapsibleContent>
						</Collapsible>

						{/* Confirmation */}
						<div className="space-y-2 rounded-lg border border-destructive/50 bg-destructive/5 p-3">
							<Label
								htmlFor="rebuild-confirm"
								className="text-sm font-medium text-destructive"
							>
								Type <strong>{detail?.label || "instance-label"}</strong> to
								confirm
							</Label>
							<Input
								id="rebuild-confirm"
								type="text"
								placeholder={detail?.label || ""}
								value={rebuildConfirmLabel}
								onChange={(e) => setRebuildConfirmLabel(e.target.value)}
								autoComplete="off"
							/>
						</div>
					</div>

					<DialogFooter className="gap-2 sm:gap-0">
						<Button
							type="button"
							variant="outline"
							disabled={rebuildLoading}
							onClick={() => {
								setRebuildDialogOpen(false);
								setRebuildImage("");
								setRebuildPassword("");
								setRebuildConfirmLabel("");
								setRebuildSSHKeys([]);
								setRebuildBooted(true);
								setRebuildDiskEncryption("");
								setRebuildMaintenancePolicy("");
								setRebuildShowAdvanced(false);
							}}
						>
							Cancel
						</Button>
						<Button
							type="button"
							variant="destructive"
							disabled={
								rebuildLoading ||
								!rebuildImage ||
								!rebuildPassword ||
								rebuildPassword.length < 6 ||
								rebuildConfirmLabel !== (detail?.label || "")
							}
							onClick={performRebuild}
						>
							{rebuildLoading ? (
								<>
									<Loader2 className="mr-2 h-4 w-4 animate-spin" />
									Rebuilding...
								</>
							) : (
								"Rebuild Server"
							)}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* Rescue Mode Dialog */}
			<Dialog
				open={rescueDialogOpen}
				onOpenChange={(open) => {
					if (!rescueLoading) {
						setRescueDialogOpen(open);
						if (!open) setRescueConfirmLabel("");
					}
				}}
			>
				<DialogContent className="sm:max-w-lg">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2 text-primary">
							<LifeBuoy className="h-5 w-5" />
							Enter Rescue Mode
						</DialogTitle>
						<DialogDescription>
							Boots this server into a recovery environment. Your disks
							remain intact and accessible. Use this to repair a broken
							system, reset a root password, or recover data.
						</DialogDescription>
					</DialogHeader>

					<div className="space-y-4">
						<div className="rounded-lg border border-border bg-card p-3 text-xs text-muted-foreground space-y-1">
							<p>
								<strong className="text-foreground">How rescue mode works:</strong>
							</p>
							<ol className="list-decimal ml-4 space-y-1">
								<li>The server boots into a recovery environment with your disks attached.</li>
								<li>
									The platform prepares SSH on the recovery environment and
									resets your boot disk's root password to the one you set below.
								</li>
								<li>
									Once rescue is active, open the web console from the SSH tab
									to access the recovery environment.
								</li>
								<li>
									Mount and repair your disks (e.g. <code>fsck</code>,{" "}
									<code>passwd</code>).
								</li>
								<li>
									When finished, click <strong>Exit Rescue Mode</strong> on the
									banner. The server reboots into your normal OS with the new
									root password.
								</li>
							</ol>
						</div>

						<div className="space-y-2">
							<Label htmlFor="rescue-password" className="text-sm font-medium">
								Recovery password
							</Label>
							<div className="flex gap-2">
								<Input
									id="rescue-password"
									type="text"
									value={rescuePassword}
									onChange={(e) => setRescuePassword(e.target.value)}
									placeholder="Set a recovery password (min 8 chars)"
									autoComplete="off"
									className="font-mono text-xs"
								/>
								<Button
									type="button"
									variant="outline"
									size="sm"
									onClick={() => setRescuePassword(generatePassword(16))}
									className="flex-shrink-0"
								>
									<Dices className="h-3.5 w-3.5 mr-1" />
									Generate
								</Button>
							</div>
							<p className="text-xs text-muted-foreground">
								The platform resets the root password on your boot disk to this
								value. The new password takes effect when you exit rescue and the
								normal OS boots. Leave empty to keep the existing disk password.
							</p>
						</div>

						{/* Disk slot picker */}
						{rescueDisksLoading ? (
							<div className="flex items-center gap-2 text-xs text-muted-foreground">
								<Loader2 className="h-3.5 w-3.5 animate-spin" />
								Loading disks…
							</div>
						) : rescueDisks.length > 0 ? (
							<div className="space-y-2">
								<Label className="text-sm font-medium">Disk slots (optional)</Label>
								<p className="text-xs text-muted-foreground">
									Leave all slots as auto-assign to let disks be assigned
									automatically (recommended). Override only if you need a specific
									disk at a specific device.
								</p>
								<div className="space-y-2">
									{["sda", "sdb", "sdc", "sdd", "sde", "sdf", "sdg"]
										.slice(0, Math.max(rescueDisks.length, 1))
										.map((slot) => (
											<div key={slot} className="flex items-center gap-2">
												<code className="text-xs w-12 text-muted-foreground">
													/dev/{slot}
												</code>
												<Select
														items={[
														{ value: "__auto__", label: "auto-assign" },
														...selectItems(
															rescueDisks,
															(disk) => String(disk.id),
															(disk) =>
																`${disk.label} (${Math.round(disk.size / 1024)} GB${disk.filesystem ? `, ${disk.filesystem}` : ""})`,
														),
													]}
													value={
														rescueDevices[slot]?.disk_id
															? String(rescueDevices[slot].disk_id)
															: "__auto__"
													}
													onValueChange={(val) => {
														setRescueDevices((prev) => {
															const next = { ...prev };
															if (val === "__auto__") {
																delete next[slot];
															} else {
																next[slot] = { disk_id: Number(val) };
															}
															return next;
														});
													}}
												>
													<SelectTrigger className="flex-1 h-8 text-xs">
														<SelectValue placeholder="auto-assign" />
													</SelectTrigger>
													<SelectContent>
														<SelectItem value="__auto__">auto-assign</SelectItem>
														{rescueDisks.map((disk) => (
															<SelectItem
																key={disk.id}
																value={String(disk.id)}
															>
																{disk.label} ({Math.round(disk.size / 1024)} GB{disk.filesystem ? `, ${disk.filesystem}` : ""})
															</SelectItem>
														))}
													</SelectContent>
												</Select>
											</div>
										))}
								</div>
							</div>
						) : null}

						<div className="space-y-2 rounded-lg border border-destructive/50 bg-destructive/5 p-3">
							<Label
								htmlFor="rescue-confirm"
								className="text-sm font-medium text-destructive"
							>
								Type <strong>{detail?.label || "instance-label"}</strong> to
								confirm
							</Label>
							<Input
								id="rescue-confirm"
								type="text"
								placeholder={detail?.label || ""}
								value={rescueConfirmLabel}
								onChange={(e) => setRescueConfirmLabel(e.target.value)}
								autoComplete="off"
							/>
						</div>
					</div>

					<DialogFooter className="gap-2 sm:gap-0">
						<Button
							type="button"
							variant="outline"
							disabled={rescueLoading}
							onClick={() => {
								setRescueDialogOpen(false);
								setRescueConfirmLabel("");
							}}
						>
							Cancel
						</Button>
						<Button
							type="button"
							disabled={
								rescueLoading ||
								rescueConfirmLabel !== (detail?.label || "")
							}
							onClick={performRescue}
						>
							{rescueLoading ? (
								<>
									<Loader2 className="mr-2 h-4 w-4 animate-spin" />
									Starting...
								</>
							) : (
								<>
									<LifeBuoy className="mr-2 h-4 w-4" />
									Enter Rescue Mode
								</>
							)}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* Post-rescue Recovery Guide Dialog */}
			<Dialog
				open={rescuePostStartOpen}
				onOpenChange={(open) => setRescuePostStartOpen(open)}
			>
				<DialogContent className="sm:max-w-2xl">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2 text-primary">
							<LifeBuoy className="h-5 w-5" />
							Recovery Guide — Next Steps
						</DialogTitle>
						<DialogDescription>
							Your server is in the recovery environment. Follow these steps to access it.
						</DialogDescription>
					</DialogHeader>

					<div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
						<ol className="list-decimal ml-5 space-y-3 text-sm">
							<li>
								Your server is now in the recovery environment. Your disks are
								attached and accessible.
							</li>
							<li>
								The recovery password you set has been applied to your boot disk.
								{rescueLastPassword ? (
									<>
										{" "}
										It is{" "}
										<code className="rounded bg-muted px-1 py-0.5 text-[0.7rem] font-mono">
											{rescueLastPassword}
										</code>{" "}
										— keep this safe.
									</>
								) : null}
							</li>
							<li>
								From the <strong>SSH tab</strong>, click{" "}
								<strong>Open SSH Console</strong> to connect to the
								recovery environment terminal.
							</li>
							<li>
								Run recovery commands. Use the cheatsheet below for common tasks.
							</li>
							<li>
								When finished, click <strong>Exit Rescue Mode</strong> on the
								banner. The server reboots into your normal OS with the new
								password.
							</li>
						</ol>

						<RecoveryCheatsheet />
					</div>

					<DialogFooter>
						<Button type="button" onClick={() => setRescuePostStartOpen(false)}>
							Got it
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* Exit Rescue Mode Confirmation Dialog */}
			<Dialog
				open={exitRescueDialogOpen}
				onOpenChange={(open) => {
					if (!exitRescueLoading) {
						setExitRescueDialogOpen(open);
						if (!open) setExitConfirmLabel("");
					}
				}}
			>
				<DialogContent className="sm:max-w-md">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2">
							<LifeBuoy className="h-5 w-5" />
							Exit Rescue Mode
						</DialogTitle>
						<DialogDescription>
							This will shut the server down, then boot it back into its normal
							operating system. The recovery password will be cleared.
						</DialogDescription>
					</DialogHeader>

					<div className="space-y-2 rounded-lg border border-destructive/50 bg-destructive/5 p-3">
						<Label
							htmlFor="exit-rescue-confirm"
							className="text-sm font-medium text-destructive"
						>
							Type <strong>{detail?.label || "instance-label"}</strong> to confirm
						</Label>
						<Input
							id="exit-rescue-confirm"
							type="text"
							placeholder={detail?.label || ""}
							value={exitConfirmLabel}
							onChange={(e) => setExitConfirmLabel(e.target.value)}
							autoComplete="off"
						/>
					</div>

					<DialogFooter className="gap-2 sm:gap-0">
						<Button
							type="button"
							variant="outline"
							disabled={exitRescueLoading}
							onClick={() => {
								setExitRescueDialogOpen(false);
								setExitConfirmLabel("");
							}}
						>
							Cancel
						</Button>
						<Button
							type="button"
							variant="destructive"
							disabled={
								exitRescueLoading ||
								exitConfirmLabel !== (detail?.label || "")
							}
							onClick={performExitRescue}
						>
							{exitRescueLoading ? (
								<>
									<Loader2 className="mr-2 h-4 w-4 animate-spin" />
									Exiting...
								</>
							) : (
								<>
									<PowerOff className="mr-2 h-4 w-4" />
									Exit Rescue Mode
								</>
							)}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* IPv6 Reverse DNS Dialog */}
			<Dialog
				open={ipv6RdnsDialog.open}
				onOpenChange={(open) => {
					if (!ipv6RdnsDialog.saving) {
						setIpv6RdnsDialog((prev) => ({ ...prev, open }));
					}
				}}
			>
				<DialogContent className="w-full max-w-md sm:max-w-lg max-h-[90dvh] flex flex-col overflow-hidden">
					<DialogHeader className="pb-2">
						<DialogTitle>Edit Reverse DNS</DialogTitle>
						<DialogDescription className="text-xs">
							Set a custom reverse DNS record for an IPv6 address within{" "}
							<span className="font-mono text-foreground">
								{ipv6RdnsDialog.rangeBase}/{ipv6RdnsDialog.prefix}
							</span>
						</DialogDescription>
					</DialogHeader>

					<ScrollArea className="flex-1">
						{/* Compact 2-column grid for inputs on sm+, stacked on mobile */}
						<div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
							<div className="space-y-1">
								<Label htmlFor="ipv6-rdns-address" className="text-xs">
									IPv6 address
								</Label>
								<Input
									id="ipv6-rdns-address"
									value={ipv6RdnsDialog.ipAddress}
									onChange={(e) =>
										setIpv6RdnsDialog((prev) => ({
											...prev,
											ipAddress: e.target.value,
										}))
									}
									placeholder={`${ipv6RdnsDialog.rangeBase}1`}
									className="font-mono text-xs h-8"
									disabled={ipv6RdnsDialog.saving}
								/>
							</div>
							<div className="space-y-1">
								<Label htmlFor="ipv6-rdns-domain" className="text-xs">
									Domain
								</Label>
								<Input
									id="ipv6-rdns-domain"
									value={ipv6RdnsDialog.domain}
									onChange={(e) =>
										setIpv6RdnsDialog((prev) => ({
											...prev,
											domain: e.target.value,
										}))
									}
									placeholder="mail.example.com"
									className="text-xs h-8"
									disabled={ipv6RdnsDialog.saving}
								/>
							</div>
						</div>

						<p className="text-[10px] text-muted-foreground -mt-1">
							Leave domain blank to clear rDNS. Records may take up to 24 hours
							to propagate.
						</p>

						{/* Existing Records — scrollable list with max height */}
						{(ipv6RdnsDialog.loadingRecords ||
							ipv6RdnsDialog.existingRecords.length > 0) &&
							(() => {
								const PAGE_SIZE = 4;
								const filtered = ipv6RdnsDialog.existingRecords.filter(
									(r) =>
										ipv6RdnsDialog.recordsFilter.trim() === "" ||
										r.address
											.toLowerCase()
											.includes(
												ipv6RdnsDialog.recordsFilter.trim().toLowerCase(),
											) ||
										r.rdns
											.toLowerCase()
											.includes(
												ipv6RdnsDialog.recordsFilter.trim().toLowerCase(),
											),
								);
								const totalPages = Math.max(
									1,
									Math.ceil(filtered.length / PAGE_SIZE),
								);
								const page = Math.min(
									ipv6RdnsDialog.recordsPage,
									totalPages - 1,
								);
								const pageRecords = filtered.slice(
									page * PAGE_SIZE,
									page * PAGE_SIZE + PAGE_SIZE,
								);
								return (
									<div className="border-t border-border pt-3 space-y-2">
										<div className="flex items-center justify-between gap-2">
											<p className="text-xs font-medium text-foreground">
												Existing Records
												{!ipv6RdnsDialog.loadingRecords && (
													<span className="ml-1 text-xs font-normal text-muted-foreground">
														({filtered.length})
													</span>
												)}
											</p>
										</div>

										{ipv6RdnsDialog.loadingRecords ? (
											<div className="flex items-center gap-1.5 text-xs text-muted-foreground">
												<Loader2 className="h-3 w-3 animate-spin" />
												Loading…
											</div>
										) : (
											<>
												<div className="relative">
													<Search className="absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground pointer-events-none" />
													<Input
														value={ipv6RdnsDialog.recordsFilter}
														onChange={(e) =>
															setIpv6RdnsDialog((prev) => ({
																...prev,
																recordsFilter: e.target.value,
																recordsPage: 0,
															}))
														}
														placeholder="Filter…"
														className="pl-7 h-7 text-xs"
													/>
												</div>

												{pageRecords.length === 0 ? (
													<p className="text-xs text-muted-foreground py-1">
														No records match your filter.
													</p>
												) : (
													<ScrollArea className="max-h-40">
														<ul className="space-y-1">
															{pageRecords.map((record) => {
																const isDeleting =
																	ipv6RdnsDialog.deletingAddress ===
																	record.address;
																return (
																	<li
																		key={record.address}
																		className="flex items-center justify-between gap-2 rounded-md bg-muted/60 px-2 py-1.5 text-xs group"
																	>
																		<button
																			type="button"
																			className="flex flex-col gap-0.5 text-left min-w-0 flex-1 hover:opacity-75 transition-opacity"
																			title="Click to edit"
																			onClick={() =>
																				setIpv6RdnsDialog((prev) => ({
																					...prev,
																					ipAddress: record.address,
																					domain: record.rdns,
																				}))
																			}
																		>
																			<span className="font-mono font-medium text-foreground truncate block text-[10px]">
																				{record.address}
																			</span>
																			<span className="text-muted-foreground truncate block">
																				{record.rdns}
																			</span>
																		</button>
																		<button
																			type="button"
																			title="Clear rDNS"
																			disabled={
																				isDeleting ||
																				ipv6RdnsDialog.saving ||
																				ipv6RdnsDialog.deletingAddress !== null
																			}
																			onClick={() =>
																				clearIpv6RdnsRecord(record.address)
																			}
																			className="flex-shrink-0 inline-flex h-5 w-5 items-center justify-center rounded-md border border-border text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity hover:border-destructive hover:text-destructive focus:outline-none focus:opacity-100 disabled:pointer-events-none disabled:opacity-40"
																		>
																			{isDeleting ? (
																				<Loader2 className="h-2.5 w-2.5 animate-spin" />
																			) : (
																				<Trash2 className="h-2.5 w-2.5" />
																			)}
																		</button>
																	</li>
																);
															})}
														</ul>
													</ScrollArea>
												)}

												{totalPages > 1 && (
													<div className="flex items-center justify-between pt-0.5">
														<span className="text-[10px] text-muted-foreground">
															{page + 1}/{totalPages}
														</span>
														<div className="flex items-center gap-1">
															<button
																type="button"
																disabled={page === 0}
																onClick={() =>
																	setIpv6RdnsDialog((prev) => ({
																		...prev,
																		recordsPage: prev.recordsPage - 1,
																	}))
																}
																className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:border-primary hover:text-primary disabled:pointer-events-none disabled:opacity-40"
															>
																<ChevronLeft className="h-3 w-3" />
															</button>
															<button
																type="button"
																disabled={page >= totalPages - 1}
																onClick={() =>
																	setIpv6RdnsDialog((prev) => ({
																		...prev,
																		recordsPage: prev.recordsPage + 1,
																	}))
																}
																className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:border-primary hover:text-primary disabled:pointer-events-none disabled:opacity-40"
															>
																<ChevronRight className="h-3 w-3" />
															</button>
														</div>
													</div>
												)}
											</>
										)}
									</div>
								);
							})()}
					</ScrollArea>

					<DialogFooter className="pt-1">
						<Button
							variant="outline"
							size="sm"
							onClick={() =>
								setIpv6RdnsDialog((prev) => ({ ...prev, open: false }))
							}
							disabled={ipv6RdnsDialog.saving}
						>
							Close
						</Button>
						<Button
							size="sm"
							onClick={saveIpv6Rdns}
							disabled={
								ipv6RdnsDialog.saving || !ipv6RdnsDialog.ipAddress.trim()
							}
						>
							{ipv6RdnsDialog.saving ? (
								<>
									<Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
									Saving…
								</>
							) : (
								"Save"
							)}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* Backups: cost acknowledgement before enabling */}
			<AlertDialog
				open={enableBackupsDialogOpen}
				onOpenChange={setEnableBackupsDialogOpen}
			>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>Enable backups?</AlertDialogTitle>
						<AlertDialogDescription>
							Enabling backups adds approximately{" "}
							{formatCurrency(backupPricing?.monthly ?? 0)}/month (
							{formatHourlyCurrency(backupPricing?.hourly ?? 0)}/hour) to this
							server. You will be billed hourly. Continue?
							<span className="mt-2 block">
								Note: {BRAND_NAME} enforces a 24-hour cooldown after
								backups are disabled. If you disabled backups for this
								server within the last 24 hours, re-enabling will be
								rejected until the cooldown expires.
							</span>
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel disabled={backupToggleBusy}>
							Cancel
						</AlertDialogCancel>
						<AlertDialogAction
							onClick={confirmEnableBackups}
							disabled={backupToggleBusy}
						>
							Enable backups
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>

			{/* Backups: destructive acknowledgement before disabling */}
			<AlertDialog
				open={disableBackupsDialogOpen}
				onOpenChange={setDisableBackupsDialogOpen}
			>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>Disable backups?</AlertDialogTitle>
						<AlertDialogDescription>
							Disabling backups will remove the existing manual snapshot and
							stop all automatic weekly snapshots for this server. Hourly
							billing for the backup add-on stops immediately.
							<span className="mt-2 block font-medium text-foreground">
								{BRAND_NAME} enforces a 24-hour cooldown after backups are
								disabled. If you change your mind, you will not be able to
								re-enable backups on this server for 24 hours from the
								moment they are disabled.
							</span>
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel disabled={backupToggleBusy}>
							Keep backups enabled
						</AlertDialogCancel>
						<AlertDialogAction
							onClick={confirmDisableBackups}
							disabled={backupToggleBusy}
						>
							Disable backups
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>

			{/* Backups: destructive acknowledgement before restoring */}
			<AlertDialog
				open={restoreDialogState !== null}
				onOpenChange={(open) => {
					if (!open) setRestoreDialogState(null);
				}}
			>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>Restore backup?</AlertDialogTitle>
						<AlertDialogDescription>
							Restoring this backup will overwrite all disks on this VPS.
							Continue?
						</AlertDialogDescription>
					</AlertDialogHeader>
					<AlertDialogFooter>
						<AlertDialogCancel disabled={restoreBusyId !== null}>
							Cancel
						</AlertDialogCancel>
						<AlertDialogAction
							onClick={confirmRestoreBackup}
							disabled={restoreBusyId !== null}
						>
							Restore
						</AlertDialogAction>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>

			{/* SSH Console — viewport overlay */}
			<Dialog open={sshModalOpen} onOpenChange={setSshModalOpen}>
				<DialogContent className="fixed inset-0 top-0 left-0 z-50 flex h-dvh w-dvw max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden border-0 bg-card p-0 ring-0 sm:max-w-none">
					<DialogHeader className="px-4 py-2 border-b border-border/20 bg-muted/10 shrink-0">
						<DialogTitle className="text-sm font-mono flex items-center gap-2 text-foreground">
							<TerminalIcon className="h-4 w-4" />
							SSH Console{" "}
							{detail?.id && (
								<span className="opacity-50">
									:: {detail?.label || detail?.id}
								</span>
							)}
						</DialogTitle>
						<DialogDescription className="sr-only">
							Browser-based SSH terminal for this VPS instance.
						</DialogDescription>
					</DialogHeader>
					<div className="flex-1 overflow-hidden relative bg-background">
						{sshModalOpen && detail?.id && (
							<Suspense
								fallback={
									<div className="flex items-center justify-center h-full text-muted-foreground text-sm">
										Loading terminal…
									</div>
								}
							>
								<LazySSHTerminal
									instanceId={detail.id}
									isFullScreen
									fitContainer
								/>
							</Suspense>
						)}
					</div>
				</DialogContent>
			</Dialog>
</div>
	);
};

export default VPSDetail;
