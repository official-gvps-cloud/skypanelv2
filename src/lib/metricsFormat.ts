/**
 * Unit-aware formatters for the two metrics surfaces in this app.
 *
 * - VPS detail  → Linode: `netv4.in/out` is **bits/sec** (instantaneous rate).
 * - Hosting web → Enhance: `bytesReceived`/`bytesSent` are **cumulative bytes
 *   per hourly window** (volume). See `repo-docs/enhance-oas3-api.yaml`
 *   schema `MetricsEntry` (~line 19839).
 *
 * Do NOT share a single "network rate" formatter across both — the units differ.
 */

/** Bits/sec → auto-scaled bps / Kbps / Mbps / Gbps (decimal, SI). */
export const formatBitsPerSec = (value: number): string => {
	if (!Number.isFinite(value) || value <= 0) return "0 bps";
	if (value < 1_000) return `${value.toFixed(0)} bps`;
	if (value < 1_000_000) return `${(value / 1_000).toFixed(1)} Kbps`;
	if (value < 1_000_000_000) return `${(value / 1_000_000).toFixed(2)} Mbps`;
	return `${(value / 1_000_000_000).toFixed(2)} Gbps`;
};

/** Bytes → auto-scaled B / KB / MB / GB / TB (binary base, 1024). */
export const formatBytes = (bytes: number): string => {
	if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
	const k = 1024;
	const sizes = ["B", "KB", "MB", "GB", "TB"];
	const i = Math.min(
		sizes.length - 1,
		Math.floor(Math.log(bytes) / Math.log(k)),
	);
	return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
};

/** Blocks/sec → `blk/s`. No `<=0` clamp so chart axis ticks render real values. */
export const formatBlocksPerSec = (value: number): string => {
	if (!Number.isFinite(value) || value < 0) return "0 blk/s";
	return `${value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)} blk/s`;
};

/** Percent → `X.X%`. Clamps negatives to 0. */
export const formatPercent = (value: number): string =>
	`${Math.max(0, value).toFixed(1)}%`;
