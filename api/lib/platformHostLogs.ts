/**
 * Allowlisted App Platform host-log sources.
 *
 * Control plane and agent share this so a customer cannot pick an arbitrary
 * journal unit or file path. First-boot is a fixed file, not a unit.
 */

export const HOST_LOG_SOURCES = ['agent', 'caddy', 'docker', 'firstboot'] as const;
export type HostLogSource = (typeof HOST_LOG_SOURCES)[number];

/** Merged view streaming every source at once — expanded agent-side, never a unit name. */
export const HOST_LOG_SOURCE_ALL = 'all' as const;
export type HostLogRequestSource = HostLogSource | typeof HOST_LOG_SOURCE_ALL;

export const FIRSTBOOT_LOG_PATH = '/var/log/skypanel-firstboot.log';
export const FIRSTBOOT_MISSING_MESSAGE = 'No first-boot log yet.';

/** Lines fetched for a full download — far deeper than the live-stream tail clamp. */
export const HOST_LOG_DOWNLOAD_TAIL = 5000;

/** New name first; pre-rename hosts still journal under skypanel-agent. */
const UNITS: Record<Exclude<HostLogSource, 'firstboot'>, readonly string[]> = {
  agent: ['gvpscloud-agent', 'skypanel-agent'],
  caddy: ['caddy'],
  docker: ['docker'],
};

export function isHostLogSource(value: string): value is HostLogSource {
  return (HOST_LOG_SOURCES as readonly string[]).includes(value);
}

export function parseHostLogSource(value: unknown): HostLogRequestSource | null {
  if (typeof value !== 'string') return null;
  if (value === HOST_LOG_SOURCE_ALL) return HOST_LOG_SOURCE_ALL;
  return isHostLogSource(value) ? value : null;
}

/** Expand a request source (possibly 'all') into the concrete sources to run. */
export function hostLogSourcesFor(requestSource: HostLogRequestSource): readonly HostLogSource[] {
  return requestSource === HOST_LOG_SOURCE_ALL ? HOST_LOG_SOURCES : [requestSource];
}

export function clampHostLogTail(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 25;
  return Math.min(Math.max(Math.floor(n), 1), 1000);
}

export function hostLogCommand(
  source: string,
  tail: number,
  follow: boolean,
): { cmd: string; args: string[] } {
  if (!isHostLogSource(source)) {
    throw new Error('Unknown host log source');
  }
  const n = String(clampHostLogTail(tail));
  if (source === 'firstboot') {
    return follow
      ? { cmd: 'tail', args: ['-F', '-n', n, FIRSTBOOT_LOG_PATH] }
      : { cmd: 'tail', args: ['-n', n, FIRSTBOOT_LOG_PATH] };
  }
  const args: string[] = [];
  for (const unit of UNITS[source]) {
    args.push('-u', unit);
  }
  // short-iso keeps the timestamp on each line; `-o cat` stripped it, which
  // made streamed logs useless for timing-related debugging.
  args.push('-n', n, '--no-pager', '-o', 'short-iso');
  if (follow) args.push('-f');
  return { cmd: 'journalctl', args };
}

/** One-shot dump for the download endpoint — deepest tail, never follows. */
export function hostLogDownloadCommand(source: string): { cmd: string; args: string[] } {
  if (!isHostLogSource(source)) {
    throw new Error('Unknown host log source');
  }
  if (source === 'firstboot') {
    return { cmd: 'tail', args: ['-n', String(HOST_LOG_DOWNLOAD_TAIL), FIRSTBOOT_LOG_PATH] };
  }
  const args: string[] = [];
  for (const unit of UNITS[source]) {
    args.push('-u', unit);
  }
  args.push('-n', String(HOST_LOG_DOWNLOAD_TAIL), '--no-pager', '-o', 'short-iso');
  return { cmd: 'journalctl', args };
}
