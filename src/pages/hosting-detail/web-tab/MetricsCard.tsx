import { useCallback, useEffect, useState } from "react";
import { Activity, Loader2 } from "lucide-react";
import { IconStack } from "@/components/shared/icon-stack";
import {
	Bar,
	BarChart,
	CartesianGrid,
	XAxis,
	YAxis,
} from "recharts";
import { apiClient } from "@/lib/api";
import { formatBytes } from "@/lib/metricsFormat";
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
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";

interface MetricsEntry {
	datetime: string;
	bytesReceived: number;
	bytesSent: number;
	uniqueHits: number;
	botHits: number;
	totalHits: number;
}

interface Props {
	subscriptionId: string;
}

function formatNumber(n: number): string {
	return new Intl.NumberFormat().format(n);
}

/** Short axis label for an hourly bandwidth entry. */
const formatHourLabel = (datetime: string): string => {
	const d = new Date(datetime);
	return `${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })} ${d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`;
};

const RANGES = [
	{ value: "24h", label: "Last 24 Hours" },
	{ value: "7d", label: "Last 7 Days" },
	{ value: "30d", label: "Last 30 Days" },
];

const chartConfig = {
	received: { label: "Received", color: "var(--primary)" },
	sent: { label: "Sent", color: "color-mix(in srgb, var(--primary) 55%, var(--muted-foreground))" },
};

export default function MetricsCard({ subscriptionId }: Props) {
	const [entries, setEntries] = useState<MetricsEntry[]>([]);
	const [loading, setLoading] = useState(true);
	const [range, setRange] = useState("24h");

	const load = useCallback(async () => {
		if (!subscriptionId) return;
		setLoading(true);
		try {
			const now = new Date();
			let start: Date;
			if (range === "24h") start = new Date(now.getTime() - 24 * 60 * 60 * 1000);
			else if (range === "7d") start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
			else start = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

			const params = new URLSearchParams({
				start: start.toISOString(),
				end: now.toISOString(),
			});
			const data = await apiClient.get<{ items: MetricsEntry[] }>(
				`/hosting/web/${subscriptionId}/metrics?${params}`,
			);
			setEntries(data?.items ?? []);
		} catch {
			setEntries([]);
		} finally {
			setLoading(false);
		}
	}, [subscriptionId, range]);

	useEffect(() => {
		load();
	}, [load]);

	const totalReceived = entries.reduce((s, e) => s + e.bytesReceived, 0);
	const totalSent = entries.reduce((s, e) => s + e.bytesSent, 0);
	const totalUnique = entries.reduce((s, e) => s + e.uniqueHits, 0);
	const totalBot = entries.reduce((s, e) => s + e.botHits, 0);
	const totalHits = entries.reduce((s, e) => s + e.totalHits, 0);

	const chartData = entries
		.map((e) => ({
			datetime: e.datetime,
			label: formatHourLabel(e.datetime),
			received: e.bytesReceived,
			sent: e.bytesSent,
		}))
		.sort((a, b) => new Date(a.datetime).getTime() - new Date(b.datetime).getTime());

	return (
		<Card className="border-l-2 border-l-primary/40">
			<CardHeader className="pb-3">
				<div className="flex items-center justify-between gap-2">
					<div>
						<CardTitle className="text-sm font-semibold text-foreground">
							Website Analytics
						</CardTitle>
						<CardDescription className="text-xs text-muted-foreground">
							Traffic and bandwidth from Enhance
						</CardDescription>
					</div>
					<Select value={range} onValueChange={setRange}>
						<SelectTrigger className="h-8 w-[150px] text-xs">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{RANGES.map((r) => (
								<SelectItem key={r.value} value={r.value}>
									{r.label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>
			</CardHeader>
			<CardContent>
				{loading ? (
					<div className="flex h-[280px] items-center justify-center">
						<Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
					</div>
				) : entries.length === 0 ? (
					<div className="py-10 text-center">
						<IconStack aria-hidden="true" className="mx-auto mb-3 h-24 w-22 text-primary">
							<Activity className="size-5 text-primary" />
						</IconStack>
						<p className="text-sm font-medium text-foreground">
							No metrics data available.
						</p>
						<p className="mt-1 text-xs text-muted-foreground">
							Traffic and bandwidth appear here once the website serves requests.
						</p>
					</div>
				) : (
					<div className="space-y-6">
						<div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
							{[
								{ label: "Bandwidth In", value: formatBytes(totalReceived) },
								{ label: "Bandwidth Out", value: formatBytes(totalSent) },
								{ label: "Unique Hits", value: formatNumber(totalUnique) },
								{ label: "Bot Hits", value: formatNumber(totalBot) },
								{ label: "Total Hits", value: formatNumber(totalHits) },
							].map((item) => (
								<div
									key={item.label}
									className="rounded-lg border border-border bg-card p-3 text-center"
								>
									<p className="text-xs text-muted-foreground">{item.label}</p>
									<p className="mt-1 text-lg font-semibold text-foreground">
										{item.value}
									</p>
								</div>
							))}
						</div>

						<div>
							<h3 className="mb-3 text-sm font-medium text-foreground">
								Bandwidth Over Time
							</h3>
							<ChartContainer
								config={chartConfig}
								className="h-[240px] w-full"
							>
								<BarChart data={chartData} margin={{ left: 0, right: 0 }}>
									<CartesianGrid vertical={false} />
									<XAxis
										dataKey="label"
										tick={{ fontSize: 10 }}
										tickLine={false}
										axisLine={false}
										tickMargin={8}
										minTickGap={32}
									/>
									<YAxis
										tick={{ fontSize: 10 }}
										tickLine={false}
										axisLine={false}
										width={56}
										tickFormatter={(value) => formatBytes(value)}
									/>
									<ChartTooltip
										cursor={false}
										content={
											<ChartTooltipContent
												labelKey="label"
												formatter={(value, name) => [
													formatBytes(Number(value)),
													name === "received" ? "Received" : "Sent",
												]}
											/>
										}
									/>
									<Bar
										dataKey="received"
										stackId="bw"
										fill="var(--color-received)"
										radius={[0, 0, 0, 0]}
									/>
									<Bar
										dataKey="sent"
										stackId="bw"
										fill="var(--color-sent)"
										radius={[2, 2, 0, 0]}
									/>
									<ChartLegend content={<ChartLegendContent />} />
								</BarChart>
							</ChartContainer>
						</div>
					</div>
				)}
			</CardContent>
		</Card>
	);
}
