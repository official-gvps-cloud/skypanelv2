/**
 * Docker Compose document helpers for App Platform.
 *
 * Shared by the control plane (template validation, catalog tests) and the
 * agent bundle (deploy-time rewriting), so a template that validates in
 * `/admin#app-platform` renders the same way on the customer's Linode.
 *
 * The central rule: Caddy owns public :80/:443. Operator-declared ports
 * (the Caddy primary plus any extra ports) publish on 127.0.0.1 only —
 * never 0.0.0.0, never network_mode: host. Databases and undeclared
 * sidecars stay on the compose network. The previous blanket rewrite
 * published every service (including MySQL and Postgres) on a loopback
 * port and then guessed which one Caddy should proxy.
 */
import yaml from 'js-yaml';

export const DEFAULT_WEB_SERVICE = 'app';
export const DEFAULT_WEB_PORT = 80;
export const DEFAULT_RESTART_POLICY = 'unless-stopped';

export const RESTART_POLICIES = ['no', 'always', 'on-failure', 'unless-stopped'] as const;
export type PlatformRestartPolicy = (typeof RESTART_POLICIES)[number];

export const PUBLISHED_PORT_PROTOCOLS = ['tcp', 'udp'] as const;
export type PlatformPortProtocol = (typeof PUBLISHED_PORT_PROTOCOLS)[number];

/** One loopback publish: Caddy primary or an extra app port (metrics, WS, S3, …). */
export interface PlatformPublishedPort {
  service: string;
  /** Container port. */
  target: number;
  /** Optional host port. Omit / null for a kernel-assigned `127.0.0.1::<target>`. */
  published?: number | null;
  protocol?: PlatformPortProtocol;
}

export interface PlatformResourceLimits {
  /** Fractional cores, e.g. 0.5 = half a core. */
  cpus?: number;
  /** Hard memory ceiling in MB. */
  memoryMb?: number;
}

export interface ComposeRenderOptions {
  webService?: string | null;
  webPort?: number | null;
  extraPorts?: PlatformPublishedPort[] | null;
  restartPolicy?: string | null;
  resources?: PlatformResourceLimits | null;
}

export interface ComposeInspection {
  services: string[];
  webService: string;
  webPort: number;
  extraPorts: PlatformPublishedPort[];
  warnings: string[];
}

export class PlatformComposeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PlatformComposeError';
  }
}

type ComposeService = Record<string, unknown>;
type ComposeDoc = Record<string, unknown> & { services?: Record<string, ComposeService> };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Parse a compose document, rejecting anything that is not a services map. */
export function parseCompose(composeYaml: string): ComposeDoc {
  let doc: unknown;
  try {
    doc = yaml.load(String(composeYaml ?? ''));
  } catch (err) {
    throw new PlatformComposeError(`Invalid YAML: ${(err as Error).message}`);
  }
  if (!isPlainObject(doc)) {
    throw new PlatformComposeError('Compose file must be a YAML mapping');
  }
  if (!isPlainObject(doc.services)) {
    throw new PlatformComposeError('Compose file must define a top-level "services" mapping');
  }
  const services = doc.services as Record<string, unknown>;
  const names = Object.keys(services);
  if (names.length === 0) {
    throw new PlatformComposeError('Compose file defines no services');
  }
  for (const name of names) {
    if (!isPlainObject(services[name])) {
      throw new PlatformComposeError(`Service "${name}" must be a mapping`);
    }
  }
  return doc as ComposeDoc;
}

export function listComposeServices(composeYaml: string): string[] {
  return Object.keys(parseCompose(composeYaml).services ?? {});
}

/**
 * Pick the service Caddy should proxy: the declared one, then a service named
 * `app`, then the only service. Ambiguity is an error rather than a guess —
 * guessing is what published database ports.
 */
export function resolveWebService(composeYaml: string, preferred?: string | null): string {
  const services = listComposeServices(composeYaml);
  const wanted = String(preferred || '').trim();
  if (wanted) {
    if (!services.includes(wanted)) {
      throw new PlatformComposeError(
        `Web service "${wanted}" is not defined in the compose file (has: ${services.join(', ')})`,
      );
    }
    return wanted;
  }
  if (services.includes(DEFAULT_WEB_SERVICE)) return DEFAULT_WEB_SERVICE;
  if (services.length === 1) return services[0];
  throw new PlatformComposeError(
    `Compose file has ${services.length} services (${services.join(', ')}) — declare which one serves HTTP`,
  );
}

function containerPortFromEntry(entry: unknown): number | null {
  if (typeof entry === 'number' && Number.isInteger(entry) && entry > 0) return entry;
  if (isPlainObject(entry)) {
    const target = Number(entry.target);
    return Number.isInteger(target) && target > 0 ? target : null;
  }
  if (typeof entry !== 'string') return null;
  // "8080:80", "127.0.0.1:8080:80/tcp", "80", "80/tcp"
  const withoutProto = entry.split('/')[0];
  const parts = withoutProto.split(':').filter((part) => part !== '');
  const last = parts[parts.length - 1];
  const port = Number(last);
  return Number.isInteger(port) && port > 0 ? port : null;
}

/** Container port for the web service: declared, else inferred from ports/expose. */
export function resolveWebPort(
  composeYaml: string,
  webService: string,
  preferred?: number | null,
): number {
  const wanted = Number(preferred);
  if (Number.isInteger(wanted) && wanted > 0) return wanted;

  const service = (parseCompose(composeYaml).services ?? {})[webService] ?? {};
  for (const key of ['ports', 'expose'] as const) {
    const list = service[key];
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      const port = containerPortFromEntry(entry);
      if (port) return port;
    }
  }
  return DEFAULT_WEB_PORT;
}

function normalizeProtocol(value: unknown): PlatformPortProtocol {
  return String(value || 'tcp').toLowerCase() === 'udp' ? 'udp' : 'tcp';
}

function parsePortNumber(value: unknown, label: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 65535) {
    throw new PlatformComposeError(`Invalid ${label}: ${String(value)}`);
  }
  return n;
}

/**
 * Merge the Caddy primary (web service + web port) with operator-declared
 * extra ports. The primary is always first. Duplicate service/target/protocol
 * triples collapse. Unknown compose services are a hard error.
 */
export function normalizePublishedPorts(input: {
  composeYaml: string;
  webService?: string | null;
  webPort?: number | null;
  extraPorts?: unknown;
}): PlatformPublishedPort[] {
  const webService = resolveWebService(input.composeYaml, input.webService);
  const webPort = resolveWebPort(input.composeYaml, webService, input.webPort);
  const services = listComposeServices(input.composeYaml);
  const parsed: PlatformPublishedPort[] = [];
  const seen = new Set<string>();

  const push = (raw: { service?: unknown; target?: unknown; published?: unknown; protocol?: unknown }) => {
    const service = String(raw.service || '').trim();
    if (!service) {
      throw new PlatformComposeError('Each published port needs a compose service name');
    }
    if (!services.includes(service)) {
      throw new PlatformComposeError(
        `Published port service "${service}" is not defined in the compose file (has: ${services.join(', ')})`,
      );
    }
    const target = parsePortNumber(raw.target, `container port on "${service}"`);
    let published: number | null = null;
    if (raw.published !== undefined && raw.published !== null && String(raw.published).trim() !== '') {
      published = parsePortNumber(raw.published, `host port on "${service}"`);
    }
    const protocol = normalizeProtocol(raw.protocol);
    const key = `${service}:${target}:${protocol}`;
    if (seen.has(key)) return;
    seen.add(key);
    parsed.push({ service, target, published, protocol });
  };

  if (Array.isArray(input.extraPorts)) {
    for (const entry of input.extraPorts) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      push(entry as { service?: unknown; target?: unknown; published?: unknown; protocol?: unknown });
    }
  }

  const primaryKey = `${webService}:${webPort}:tcp`;
  if (!seen.has(primaryKey)) {
    parsed.unshift({ service: webService, target: webPort, published: null, protocol: 'tcp' });
  } else {
    const idx = parsed.findIndex(
      (p) => p.service === webService && p.target === webPort && (p.protocol || 'tcp') === 'tcp',
    );
    if (idx > 0) {
      const [primary] = parsed.splice(idx, 1);
      parsed.unshift(primary);
    }
  }
  return parsed;
}

function formatLoopbackPublish(port: PlatformPublishedPort): string {
  const host = port.published ? String(port.published) : '';
  const proto = port.protocol && port.protocol !== 'tcp' ? `/${port.protocol}` : '';
  return `127.0.0.1:${host}:${port.target}${proto}`;
}

function memoryLimit(memoryMb: number): string {
  return `${Math.max(6, Math.round(memoryMb))}M`;
}

function applyResourceLimits(service: ComposeService, resources: PlatformResourceLimits) {
  const limits: Record<string, string> = {};
  const cpus = Number(resources.cpus);
  if (Number.isFinite(cpus) && cpus > 0) limits.cpus = cpus.toFixed(2);
  const memoryMb = Number(resources.memoryMb);
  if (Number.isFinite(memoryMb) && memoryMb > 0) limits.memory = memoryLimit(memoryMb);
  if (Object.keys(limits).length === 0) return;

  const deploy = isPlainObject(service.deploy) ? { ...service.deploy } : {};
  const existing = isPlainObject(deploy.resources) ? { ...(deploy.resources as object) } : {};
  deploy.resources = { ...existing, limits };
  service.deploy = deploy;
}

/**
 * Rewrite an admin-authored compose file into what actually runs on a server.
 *
 * - every operator-declared port publishes on `127.0.0.1` (optional host port,
 *   else kernel-assigned). Undeclared services lose their host ports.
 * - `container_name` and the project `name` are dropped so two installs of the
 *   same template on one server cannot collide
 * - `network_mode: host` is dropped because it would bypass the port rule
 * - restart policy and resource limits are applied when supplied
 */
export function renderCompose(composeYaml: string, options: ComposeRenderOptions = {}): string {
  const doc = parseCompose(composeYaml);
  const services = doc.services as Record<string, ComposeService>;
  const webService = resolveWebService(composeYaml, options.webService);
  const published = normalizePublishedPorts({
    composeYaml,
    webService: options.webService,
    webPort: options.webPort,
    extraPorts: options.extraPorts,
  });
  const byService = new Map<string, string[]>();
  for (const port of published) {
    const list = byService.get(port.service) || [];
    list.push(formatLoopbackPublish(port));
    byService.set(port.service, list);
  }
  const restart = String(options.restartPolicy || '').trim() || DEFAULT_RESTART_POLICY;

  delete doc.name;
  // `version` has been obsolete since Compose v2 and only produces a warning.
  delete doc.version;

  for (const [name, original] of Object.entries(services)) {
    const service: ComposeService = { ...original };
    delete service.container_name;
    if (service.network_mode === 'host') delete service.network_mode;

    const pubs = byService.get(name);
    if (pubs && pubs.length > 0) {
      service.ports = pubs;
    } else {
      delete service.ports;
    }

    service.restart = restart;
    if (options.resources && name === webService) {
      applyResourceLimits(service, options.resources);
    }
    services[name] = service;
  }

  return yaml.dump(doc, { lineWidth: 120, noRefs: true });
}

/** `${VAR}` / `${VAR:-default}` / `$VAR` references present in a compose file. */
export function referencedEnvVars(composeYaml: string): Set<string> {
  const found = new Set<string>();
  const text = String(composeYaml ?? '');
  for (const match of text.matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::?[-+?][^}]*)?\}/g)) {
    found.add(match[1]);
  }
  for (const match of text.matchAll(/\$([A-Za-z_][A-Za-z0-9_]*)/g)) {
    found.add(match[1]);
  }
  return found;
}

/**
 * Validate a template before it is saved or shipped in the built-in catalog.
 *
 * Compose only interpolates `${VAR}` from the agent's `.env`; it does not push
 * those values into the container. A template whose required env var is never
 * referenced would silently install with an empty password, so that is an
 * error rather than a warning.
 */
export function inspectComposeTemplate(input: {
  composeYaml: string;
  webService?: string | null;
  webPort?: number | null;
  extraPorts?: unknown;
  envSchema?: Array<{ name?: string; required?: boolean; generate?: string; derive?: string }> | null;
}): ComposeInspection {
  const services = listComposeServices(input.composeYaml);
  const webService = resolveWebService(input.composeYaml, input.webService);
  const webPort = resolveWebPort(input.composeYaml, webService, input.webPort);
  const extraPorts = normalizePublishedPorts({
    composeYaml: input.composeYaml,
    webService: input.webService,
    webPort: input.webPort,
    extraPorts: input.extraPorts,
  });
  const publishedServices = new Set(extraPorts.map((p) => p.service));
  const warnings: string[] = [];

  const referenced = referencedEnvVars(input.composeYaml);
  for (const field of input.envSchema ?? []) {
    const name = String(field?.name || '').trim();
    if (!name) continue;
    if ((field?.required || field?.generate || field?.derive) && !referenced.has(name)) {
      throw new PlatformComposeError(
        `env_schema declares "${name}" but the compose file never references \${${name}}`,
      );
    }
  }

  const doc = parseCompose(input.composeYaml);
  for (const [name, service] of Object.entries(doc.services as Record<string, ComposeService>)) {
    if (!publishedServices.has(name) && Array.isArray(service.ports) && service.ports.length > 0) {
      warnings.push(
        `Host ports on "${name}" are dropped — only operator-declared ports are published on loopback.`,
      );
    }
    if (service.container_name) {
      warnings.push(`container_name on "${name}" is dropped to avoid collisions between installs.`);
    }
    if (service.network_mode === 'host') {
      warnings.push(`network_mode: host on "${name}" is dropped — it would bypass Caddy.`);
    }
    if (!service.image && !service.build) {
      warnings.push(`Service "${name}" has neither image nor build.`);
    }
  }

  return { services, webService, webPort, extraPorts, warnings };
}
