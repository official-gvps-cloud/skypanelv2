/**
 * Built-in App Platform store catalog (defaults / factory seed).
 *
 * Lives in code so a catalog edit is a reviewable diff instead of a new
 * migration. `platformStoreService.seedBuiltinTemplates()` INSERTs these into
 * `platform_templates` (`ON CONFLICT DO NOTHING`, keyed on `(slug, version)`)
 * — existing rows are never touched, so the DB is the source of truth after
 * the first seed and admin edits persist. `resetBuiltinTemplates()` (the
 * admin "Reset built-ins to defaults" action) restores `is_builtin = true`
 * rows to these values; admin-authored rows (`is_builtin = false`) are never
 * touched by either path.
 *
 * Every compose entry is validated by `inspectComposeTemplate()`
 * (`api/lib/platformCompose.ts`) in `tests/unit/platformStoreCatalog.test.ts`:
 * parses as YAML, the declared web service exists, and every `required` or
 * `generate` env var is actually referenced in the compose file. A template
 * that fails that check cannot ship.
 */
import type { PlatformEnvDerivation, PlatformEnvGenerator } from './platformEnvSchema.js';
import type { PlatformPublishedPort } from './platformCompose.js';

export type PlatformCatalogInstallType = 'compose';

export interface PlatformCatalogEnvField {
  name: string;
  label: string;
  required?: boolean;
  secret?: boolean;
  default?: string;
  generate?: PlatformEnvGenerator;
  derive?: PlatformEnvDerivation;
  helpText?: string;
}

export interface PlatformCatalogEntry {
  slug: string;
  version: number;
  name: string;
  category: string;
  description: string;
  tags: string[];
  minRamMb: number;
  featured?: boolean;
  docsUrl?: string;
  installType: PlatformCatalogInstallType;
  /** compose templates only */
  composeYaml?: string;
  webService?: string;
  webPort?: number;
  extraPorts?: PlatformPublishedPort[];
  envSchema: PlatformCatalogEnvField[];
}

const compose = (
  entry: Omit<PlatformCatalogEntry, 'installType' | 'version'> & { version?: number },
): PlatformCatalogEntry => ({
  installType: 'compose',
  version: 1,
  ...entry,
});

// ---------------------------------------------------------------------------
// Web / CMS
// ---------------------------------------------------------------------------

const WEB_CMS: PlatformCatalogEntry[] = [
  compose({
    slug: 'nginx',
    name: 'Nginx',
    category: 'Web',
    description: 'Static file / reverse-proxy starter using the official nginx:alpine image.',
    tags: ['web', 'static'],
    minRamMb: 256,
    featured: true,
    webService: 'app',
    webPort: 80,
    envSchema: [],
    composeYaml: `services:
  app:
    image: nginx:alpine
`,
  }),
  compose({
    slug: 'wordpress',
    version: 2,
    name: 'WordPress',
    category: 'Web',
    description: 'WordPress with a private MariaDB backend. The database is not exposed to the internet.',
    tags: ['cms', 'php', 'blog'],
    minRamMb: 1024,
    featured: true,
    webService: 'wordpress',
    webPort: 80,
    docsUrl: 'https://hub.docker.com/_/wordpress',
    envSchema: [
      { name: 'DB_PASSWORD', label: 'Database password', generate: 'password', secret: true },
      { name: 'WP_TABLE_PREFIX', label: 'Table prefix', default: 'wp_' },
    ],
    composeYaml: `services:
  wordpress:
    image: wordpress:6-php8.3-apache
    environment:
      WORDPRESS_DB_HOST: db
      WORDPRESS_DB_USER: wordpress
      WORDPRESS_DB_PASSWORD: \${DB_PASSWORD}
      WORDPRESS_DB_NAME: wordpress
      WORDPRESS_TABLE_PREFIX: \${WP_TABLE_PREFIX}
    volumes:
      - ./data/wp_data:/var/www/html
    depends_on:
      - db
  db:
    image: mariadb:11
    environment:
      MARIADB_DATABASE: wordpress
      MARIADB_USER: wordpress
      MARIADB_PASSWORD: \${DB_PASSWORD}
      MARIADB_RANDOM_ROOT_PASSWORD: "1"
    volumes:
      - ./data/wp_db:/var/lib/mysql
`,
  }),
  compose({
    slug: 'ghost',
    version: 3,
    name: 'Ghost',
    category: 'Web',
    description: 'Ghost publishing platform with a private MySQL backend.',
    tags: ['cms', 'blog'],
    minRamMb: 1024,
    webService: 'ghost',
    webPort: 2368,
    docsUrl: 'https://hub.docker.com/_/ghost',
    envSchema: [
      { name: 'DB_PASSWORD', label: 'Database password', generate: 'password', secret: true },
      { name: 'GHOST_URL', label: 'Public URL (set automatically)', derive: 'app_url' },
    ],
    composeYaml: `services:
  ghost:
    image: ghost:5-alpine
    environment:
      url: \${GHOST_URL}
      database__client: mysql
      database__connection__host: db
      database__connection__user: ghost
      database__connection__password: \${DB_PASSWORD}
      database__connection__database: ghost
    volumes:
      - ./data/ghost_data:/var/lib/ghost/content
    depends_on:
      - db
  db:
    image: mysql:8
    environment:
      MYSQL_DATABASE: ghost
      MYSQL_USER: ghost
      MYSQL_PASSWORD: \${DB_PASSWORD}
      MYSQL_RANDOM_ROOT_PASSWORD: "1"
    volumes:
      - ./data/ghost_db:/var/lib/mysql
`,
  }),
  compose({
    slug: 'directus',
    version: 2,
    name: 'Directus',
    category: 'Web',
    description: 'Headless CMS / data platform backed by Postgres.',
    tags: ['cms', 'headless', 'api'],
    minRamMb: 1024,
    webService: 'directus',
    webPort: 8055,
    docsUrl: 'https://docs.directus.io/self-hosted/docker-guide.html',
    envSchema: [
      { name: 'DB_PASSWORD', label: 'Database password', generate: 'password', secret: true },
      { name: 'ADMIN_EMAIL', label: 'Admin email', required: true },
      { name: 'ADMIN_PASSWORD', label: 'Admin password', generate: 'password', secret: true },
      { name: 'KEY', label: 'Directus KEY', generate: 'hex', secret: true },
      { name: 'SECRET', label: 'Directus SECRET', generate: 'hex', secret: true },
    ],
    composeYaml: `services:
  directus:
    image: directus/directus:latest
    environment:
      KEY: \${KEY}
      SECRET: \${SECRET}
      DB_CLIENT: pg
      DB_HOST: db
      DB_PORT: "5432"
      DB_DATABASE: directus
      DB_USER: directus
      DB_PASSWORD: \${DB_PASSWORD}
      ADMIN_EMAIL: \${ADMIN_EMAIL}
      ADMIN_PASSWORD: \${ADMIN_PASSWORD}
    volumes:
      - ./data/directus_uploads:/directus/uploads
    depends_on:
      - db
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: directus
      POSTGRES_USER: directus
      POSTGRES_PASSWORD: \${DB_PASSWORD}
    volumes:
      - ./data/directus_db:/var/lib/postgresql/data
`,
  }),
  compose({
    slug: 'strapi',
    version: 2,
    name: 'Strapi',
    category: 'Web',
    description: 'Strapi headless CMS backed by Postgres.',
    tags: ['cms', 'headless', 'api'],
    minRamMb: 1024,
    webService: 'strapi',
    webPort: 1337,
    docsUrl: 'https://docs.strapi.io/dev-docs/installation/docker',
    envSchema: [
      { name: 'DB_PASSWORD', label: 'Database password', generate: 'password', secret: true },
      { name: 'APP_KEYS', label: 'App keys', generate: 'base64', secret: true },
      { name: 'JWT_SECRET', label: 'JWT secret', generate: 'hex', secret: true },
    ],
    composeYaml: `services:
  strapi:
    image: strapi/strapi:latest
    environment:
      DATABASE_CLIENT: postgres
      DATABASE_HOST: db
      DATABASE_PORT: "5432"
      DATABASE_NAME: strapi
      DATABASE_USERNAME: strapi
      DATABASE_PASSWORD: \${DB_PASSWORD}
      APP_KEYS: \${APP_KEYS}
      JWT_SECRET: \${JWT_SECRET}
    volumes:
      - ./data/strapi_data:/opt/app
    depends_on:
      - db
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: strapi
      POSTGRES_USER: strapi
      POSTGRES_PASSWORD: \${DB_PASSWORD}
    volumes:
      - ./data/strapi_db:/var/lib/postgresql/data
`,
  }),
];

// ---------------------------------------------------------------------------
// Databases
// ---------------------------------------------------------------------------

const DATABASES: PlatformCatalogEntry[] = [
  compose({
    slug: 'postgres',
    version: 2,
    name: 'PostgreSQL',
    category: 'Databases',
    description: 'Standalone PostgreSQL, reachable only from other apps on this server.',
    tags: ['database', 'sql'],
    minRamMb: 512,
    webService: 'db',
    webPort: 5432,
    envSchema: [{ name: 'POSTGRES_PASSWORD', label: 'Password', generate: 'password', secret: true }],
    composeYaml: `services:
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_PASSWORD: \${POSTGRES_PASSWORD}
    volumes:
      - ./data/pg_data:/var/lib/postgresql/data
`,
  }),
  compose({
    slug: 'mysql',
    version: 2,
    name: 'MySQL',
    category: 'Databases',
    description: 'Standalone MySQL 8, reachable only from other apps on this server.',
    tags: ['database', 'sql'],
    minRamMb: 512,
    webService: 'db',
    webPort: 3306,
    envSchema: [{ name: 'MYSQL_ROOT_PASSWORD', label: 'Root password', generate: 'password', secret: true }],
    composeYaml: `services:
  db:
    image: mysql:8
    environment:
      MYSQL_ROOT_PASSWORD: \${MYSQL_ROOT_PASSWORD}
    volumes:
      - ./data/mysql_data:/var/lib/mysql
`,
  }),
  compose({
    slug: 'mariadb',
    version: 2,
    name: 'MariaDB',
    category: 'Databases',
    description: 'Standalone MariaDB, reachable only from other apps on this server.',
    tags: ['database', 'sql'],
    minRamMb: 512,
    webService: 'db',
    webPort: 3306,
    envSchema: [{ name: 'MARIADB_ROOT_PASSWORD', label: 'Root password', generate: 'password', secret: true }],
    composeYaml: `services:
  db:
    image: mariadb:11
    environment:
      MARIADB_ROOT_PASSWORD: \${MARIADB_ROOT_PASSWORD}
    volumes:
      - ./data/mariadb_data:/var/lib/mysql
`,
  }),
  compose({
    slug: 'redis',
    version: 2,
    name: 'Redis',
    category: 'Databases',
    description: 'Redis with a required password, append-only persistence enabled.',
    tags: ['database', 'cache', 'queue'],
    minRamMb: 256,
    webService: 'redis',
    webPort: 6379,
    envSchema: [{ name: 'REDIS_PASSWORD', label: 'Password', generate: 'password', secret: true }],
    composeYaml: `services:
  redis:
    image: redis:7-alpine
    command: ["redis-server", "--requirepass", "\${REDIS_PASSWORD}", "--appendonly", "yes"]
    volumes:
      - ./data/redis_data:/data
`,
  }),
  compose({
    slug: 'mongodb',
    version: 2,
    name: 'MongoDB',
    category: 'Databases',
    description: 'Standalone MongoDB with a root user.',
    tags: ['database', 'nosql'],
    minRamMb: 512,
    webService: 'mongo',
    webPort: 27017,
    envSchema: [
      { name: 'MONGO_ROOT_USER', label: 'Root user', default: 'root' },
      { name: 'MONGO_ROOT_PASSWORD', label: 'Root password', generate: 'password', secret: true },
    ],
    composeYaml: `services:
  mongo:
    image: mongo:7
    environment:
      MONGO_INITDB_ROOT_USERNAME: \${MONGO_ROOT_USER}
      MONGO_INITDB_ROOT_PASSWORD: \${MONGO_ROOT_PASSWORD}
    volumes:
      - ./data/mongo_data:/data/db
`,
  }),
  compose({
    slug: 'pgadmin',
    version: 2,
    name: 'pgAdmin',
    category: 'Databases',
    description: 'Web UI for administering Postgres servers you point it at.',
    tags: ['database', 'admin', 'sql'],
    minRamMb: 512,
    webService: 'pgadmin',
    webPort: 80,
    envSchema: [
      { name: 'ADMIN_EMAIL', label: 'Login email', required: true },
      { name: 'ADMIN_PASSWORD', label: 'Login password', generate: 'password', secret: true },
    ],
    composeYaml: `services:
  pgadmin:
    image: dpage/pgadmin4:latest
    environment:
      PGADMIN_DEFAULT_EMAIL: \${ADMIN_EMAIL}
      PGADMIN_DEFAULT_PASSWORD: \${ADMIN_PASSWORD}
    volumes:
      - ./data/pgadmin_data:/var/lib/pgadmin
`,
  }),
  compose({
    slug: 'adminer',
    name: 'Adminer',
    category: 'Databases',
    description: 'Lightweight single-page database manager for MySQL, Postgres, and SQLite.',
    tags: ['database', 'admin'],
    minRamMb: 256,
    webService: 'adminer',
    webPort: 8080,
    envSchema: [],
    composeYaml: `services:
  adminer:
    image: adminer:latest
`,
  }),
];

// ---------------------------------------------------------------------------
// Automation
// ---------------------------------------------------------------------------

const AUTOMATION: PlatformCatalogEntry[] = [
  compose({
    slug: 'n8n',
    version: 2,
    name: 'n8n',
    category: 'Automation',
    description: 'Workflow automation with a persisted SQLite volume.',
    tags: ['automation', 'workflow', 'low-code'],
    minRamMb: 1024,
    featured: true,
    webService: 'n8n',
    webPort: 5678,
    docsUrl: 'https://docs.n8n.io/hosting/',
    envSchema: [
      { name: 'N8N_ENCRYPTION_KEY', label: 'Encryption key', generate: 'hex', secret: true },
      { name: 'N8N_OWNER_EMAIL', label: 'Owner email', default: '' },
      { name: 'N8N_OWNER_FIRST_NAME', label: 'Owner first name', default: 'Admin' },
      { name: 'N8N_OWNER_LAST_NAME', label: 'Owner last name', default: 'User' },
      { name: 'N8N_OWNER_PASSWORD', label: 'Owner password', generate: 'password', secret: true },
    ],
    composeYaml: `services:
  n8n:
    image: n8nio/n8n:2.17.0
    environment:
      N8N_ENCRYPTION_KEY: \${N8N_ENCRYPTION_KEY}
      N8N_HOST: \${N8N_HOST}
      N8N_PROTOCOL: \${N8N_PROTOCOL}
      WEBHOOK_URL: \${WEBHOOK_URL}
      N8N_PORT: "5678"
      N8N_INSTANCE_OWNER_MANAGED_BY_ENV: "true"
      N8N_INSTANCE_OWNER_EMAIL: \${N8N_OWNER_EMAIL}
      N8N_INSTANCE_OWNER_FIRST_NAME: \${N8N_OWNER_FIRST_NAME}
      N8N_INSTANCE_OWNER_LAST_NAME: \${N8N_OWNER_LAST_NAME}
      N8N_INSTANCE_OWNER_PASSWORD_HASH: \${N8N_INSTANCE_OWNER_PASSWORD_HASH}
    # panel-only generated secret (not passed into the container): \${N8N_OWNER_PASSWORD}
    volumes:
      - ./data/n8n_data:/home/node/.n8n
`,
  }),
  compose({
    slug: 'node-red',
    version: 2,
    name: 'Node-RED',
    category: 'Automation',
    description: 'Flow-based automation and IoT tool.',
    tags: ['automation', 'iot', 'low-code'],
    minRamMb: 512,
    webService: 'node-red',
    webPort: 1880,
    envSchema: [],
    composeYaml: `services:
  node-red:
    image: nodered/node-red:latest
    volumes:
      - ./data/node_red_data:/data
`,
  }),
  compose({
    slug: 'typebot',
    version: 3,
    name: 'Typebot',
    category: 'Automation',
    description: 'Conversational form / chatbot builder backed by Postgres.',
    tags: ['automation', 'forms', 'chatbot'],
    minRamMb: 1024,
    webService: 'builder',
    webPort: 3000,
    docsUrl: 'https://docs.typebot.io/self-hosting/instructions',
    envSchema: [
      { name: 'DB_PASSWORD', label: 'Database password', generate: 'password', secret: true },
      { name: 'ENCRYPTION_SECRET', label: 'Encryption secret', generate: 'hex', secret: true },
      { name: 'NEXTAUTH_URL', label: 'Public URL (set automatically)', derive: 'app_url' },
    ],
    composeYaml: `services:
  builder:
    image: baptistearno/typebot-builder:latest
    environment:
      DATABASE_URL: postgresql://typebot:\${DB_PASSWORD}@db:5432/typebot
      ENCRYPTION_SECRET: \${ENCRYPTION_SECRET}
      NEXTAUTH_URL: \${NEXTAUTH_URL}
      NEXT_PUBLIC_VIEWER_URL: \${NEXTAUTH_URL}
    depends_on:
      - db
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: typebot
      POSTGRES_USER: typebot
      POSTGRES_PASSWORD: \${DB_PASSWORD}
    volumes:
      - ./data/typebot_db:/var/lib/postgresql/data
`,
  }),
  compose({
    slug: 'listmonk',
    version: 2,
    name: 'Listmonk',
    category: 'Automation',
    description: 'Self-hosted newsletter and mailing list manager, backed by Postgres.',
    tags: ['email', 'marketing'],
    minRamMb: 512,
    webService: 'listmonk',
    webPort: 9000,
    docsUrl: 'https://listmonk.app/docs/installation/',
    envSchema: [{ name: 'DB_PASSWORD', label: 'Database password', generate: 'password', secret: true }],
    composeYaml: `services:
  listmonk:
    image: listmonk/listmonk:latest
    environment:
      LISTMONK_db__host: db
      LISTMONK_db__port: "5432"
      LISTMONK_db__user: listmonk
      LISTMONK_db__password: \${DB_PASSWORD}
      LISTMONK_db__database: listmonk
    depends_on:
      - db
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: listmonk
      POSTGRES_USER: listmonk
      POSTGRES_PASSWORD: \${DB_PASSWORD}
    volumes:
      - ./data/listmonk_db:/var/lib/postgresql/data
`,
  }),
  compose({
    slug: 'calcom',
    version: 3,
    name: 'Cal.com',
    category: 'Automation',
    description: 'Scheduling / booking platform. Requires a public URL for auth callbacks.',
    tags: ['scheduling', 'booking'],
    minRamMb: 1024,
    webService: 'calcom',
    webPort: 3000,
    docsUrl: 'https://cal.com/docs/self-hosting/installation',
    envSchema: [
      { name: 'DB_PASSWORD', label: 'Database password', generate: 'password', secret: true },
      { name: 'NEXTAUTH_SECRET', label: 'NextAuth secret', generate: 'hex', secret: true },
      { name: 'CALENDSO_ENCRYPTION_KEY', label: 'Encryption key', generate: 'hex', secret: true },
      { name: 'NEXT_PUBLIC_WEBAPP_URL', label: 'Public URL (set automatically)', derive: 'app_url' },
    ],
    composeYaml: `services:
  calcom:
    image: calcom/cal.com:latest
    environment:
      DATABASE_URL: postgresql://calcom:\${DB_PASSWORD}@db:5432/calcom
      NEXTAUTH_SECRET: \${NEXTAUTH_SECRET}
      CALENDSO_ENCRYPTION_KEY: \${CALENDSO_ENCRYPTION_KEY}
      NEXTAUTH_URL: \${NEXT_PUBLIC_WEBAPP_URL}
      NEXT_PUBLIC_WEBAPP_URL: \${NEXT_PUBLIC_WEBAPP_URL}
    depends_on:
      - db
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: calcom
      POSTGRES_USER: calcom
      POSTGRES_PASSWORD: \${DB_PASSWORD}
    volumes:
      - ./data/calcom_db:/var/lib/postgresql/data
`,
  }),
];

// ---------------------------------------------------------------------------
// Monitoring
// ---------------------------------------------------------------------------

const MONITORING: PlatformCatalogEntry[] = [
  compose({
    slug: 'uptime-kuma',
    version: 2,
    name: 'Uptime Kuma',
    category: 'Monitoring',
    description: 'Self-hosted uptime monitor with status pages.',
    tags: ['monitoring', 'status'],
    minRamMb: 256,
    featured: true,
    webService: 'uptime-kuma',
    webPort: 3001,
    envSchema: [],
    composeYaml: `services:
  uptime-kuma:
    image: louislam/uptime-kuma:1
    volumes:
      - ./data/uptime_kuma_data:/app/data
`,
  }),
  compose({
    slug: 'grafana',
    version: 2,
    name: 'Grafana',
    category: 'Monitoring',
    description: 'Dashboards and visualization for metrics you point it at.',
    tags: ['monitoring', 'dashboards'],
    minRamMb: 512,
    webService: 'grafana',
    webPort: 3000,
    envSchema: [{ name: 'ADMIN_PASSWORD', label: 'Admin password', generate: 'password', secret: true }],
    composeYaml: `services:
  grafana:
    image: grafana/grafana:latest
    environment:
      GF_SECURITY_ADMIN_PASSWORD: \${ADMIN_PASSWORD}
    volumes:
      - ./data/grafana_data:/var/lib/grafana
`,
  }),
  compose({
    slug: 'prometheus',
    version: 2,
    name: 'Prometheus',
    category: 'Monitoring',
    description: 'Metrics collection and alerting engine with a minimal default config.',
    tags: ['monitoring', 'metrics'],
    minRamMb: 512,
    webService: 'prometheus',
    webPort: 9090,
    envSchema: [],
    composeYaml: `services:
  prometheus:
    image: prom/prometheus:latest
    volumes:
      - ./data/prometheus_data:/prometheus
`,
  }),
  compose({
    slug: 'netdata',
    version: 2,
    name: 'Netdata',
    category: 'Monitoring',
    description: 'Real-time performance monitoring for this server.',
    tags: ['monitoring', 'realtime'],
    minRamMb: 512,
    webService: 'netdata',
    webPort: 19999,
    envSchema: [],
    composeYaml: `services:
  netdata:
    image: netdata/netdata:latest
    cap_add:
      - SYS_PTRACE
    security_opt:
      - apparmor:unconfined
    volumes:
      - ./data/netdata_config:/etc/netdata
      - ./data/netdata_lib:/var/lib/netdata
      - ./data/netdata_cache:/var/cache/netdata
`,
  }),
];

// ---------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------

const ANALYTICS: PlatformCatalogEntry[] = [
  compose({
    slug: 'plausible',
    version: 3,
    name: 'Plausible Analytics',
    category: 'Analytics',
    description: 'Privacy-friendly web analytics, backed by Postgres and Clickhouse.',
    tags: ['analytics', 'privacy'],
    minRamMb: 1536,
    webService: 'plausible',
    webPort: 8000,
    docsUrl: 'https://plausible.io/docs/self-hosting',
    envSchema: [
      { name: 'SECRET_KEY_BASE', label: 'Secret key base', generate: 'base64', secret: true },
      { name: 'BASE_URL', label: 'Public URL (set automatically)', derive: 'app_url' },
    ],
    composeYaml: `services:
  plausible:
    image: plausible/analytics:latest
    command: sh -c "sleep 10 && /entrypoint.sh db createdb && /entrypoint.sh db migrate && /entrypoint.sh run"
    environment:
      BASE_URL: \${BASE_URL}
      SECRET_KEY_BASE: \${SECRET_KEY_BASE}
      DATABASE_URL: postgresql://plausible:plausible@db:5432/plausible
      CLICKHOUSE_DATABASE_URL: http://events_db:8123/plausible
    depends_on:
      - db
      - events_db
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: plausible
      POSTGRES_USER: plausible
      POSTGRES_PASSWORD: plausible
    volumes:
      - ./data/plausible_db:/var/lib/postgresql/data
  events_db:
    image: clickhouse/clickhouse-server:24-alpine
    volumes:
      - ./data/plausible_events:/var/lib/clickhouse
`,
  }),
  compose({
    slug: 'umami',
    version: 2,
    name: 'Umami',
    category: 'Analytics',
    description: 'Simple, privacy-focused web analytics backed by Postgres.',
    tags: ['analytics', 'privacy'],
    minRamMb: 512,
    webService: 'umami',
    webPort: 3000,
    docsUrl: 'https://umami.is/docs/install',
    envSchema: [
      { name: 'DB_PASSWORD', label: 'Database password', generate: 'password', secret: true },
      { name: 'APP_SECRET', label: 'App secret', generate: 'hex', secret: true },
    ],
    composeYaml: `services:
  umami:
    image: ghcr.io/umami-software/umami:postgresql-latest
    environment:
      DATABASE_URL: postgresql://umami:\${DB_PASSWORD}@db:5432/umami
      APP_SECRET: \${APP_SECRET}
    depends_on:
      - db
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: umami
      POSTGRES_USER: umami
      POSTGRES_PASSWORD: \${DB_PASSWORD}
    volumes:
      - ./data/umami_db:/var/lib/postgresql/data
`,
  }),
  compose({
    slug: 'metabase',
    version: 2,
    name: 'Metabase',
    category: 'Analytics',
    description: 'BI dashboards over your own data sources, with its own Postgres app database.',
    tags: ['analytics', 'bi', 'dashboards'],
    minRamMb: 1024,
    webService: 'metabase',
    webPort: 3000,
    docsUrl: 'https://www.metabase.com/docs/latest/installation-and-operation/running-metabase-on-docker',
    envSchema: [{ name: 'DB_PASSWORD', label: 'Database password', generate: 'password', secret: true }],
    composeYaml: `services:
  metabase:
    image: metabase/metabase:latest
    environment:
      MB_DB_TYPE: postgres
      MB_DB_DBNAME: metabase
      MB_DB_PORT: "5432"
      MB_DB_USER: metabase
      MB_DB_PASS: \${DB_PASSWORD}
      MB_DB_HOST: db
    depends_on:
      - db
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: metabase
      POSTGRES_USER: metabase
      POSTGRES_PASSWORD: \${DB_PASSWORD}
    volumes:
      - ./data/metabase_db:/var/lib/postgresql/data
`,
  }),
];

// ---------------------------------------------------------------------------
// Dev tools
// ---------------------------------------------------------------------------

const DEV_TOOLS: PlatformCatalogEntry[] = [
  compose({
    slug: 'gitea',
    version: 2,
    name: 'Gitea',
    category: 'Dev tools',
    description: 'Lightweight self-hosted Git service.',
    tags: ['git', 'ci'],
    minRamMb: 512,
    webService: 'gitea',
    webPort: 3000,
    docsUrl: 'https://docs.gitea.com/installation/install-with-docker',
    envSchema: [],
    composeYaml: `services:
  gitea:
    image: gitea/gitea:latest
    environment:
      GITEA__database__DB_TYPE: sqlite3
    volumes:
      - ./data/gitea_data:/data
`,
  }),
  compose({
    slug: 'portainer',
    version: 2,
    name: 'Portainer CE',
    category: 'Dev tools',
    description: 'Docker management UI for this server, mounting the host socket read/write.',
    tags: ['docker', 'admin'],
    minRamMb: 512,
    webService: 'portainer',
    webPort: 9000,
    docsUrl: 'https://docs.portainer.io/start/install-ce/server/docker',
    envSchema: [],
    composeYaml: `services:
  portainer:
    image: portainer/portainer-ce:latest
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
      - ./data/portainer_data:/data
`,
  }),
  compose({
    slug: 'verdaccio',
    version: 2,
    name: 'Verdaccio',
    category: 'Dev tools',
    description: 'Private npm registry / proxy cache.',
    tags: ['npm', 'registry'],
    minRamMb: 256,
    webService: 'verdaccio',
    webPort: 4873,
    envSchema: [],
    composeYaml: `services:
  verdaccio:
    image: verdaccio/verdaccio:latest
    volumes:
      - ./data/verdaccio_data:/verdaccio/storage
`,
  }),
  compose({
    slug: 'code-server',
    version: 2,
    name: 'code-server',
    category: 'Dev tools',
    description: 'VS Code in the browser, password protected.',
    tags: ['ide', 'browser'],
    minRamMb: 1024,
    webService: 'code-server',
    webPort: 8080,
    docsUrl: 'https://coder.com/docs/code-server/latest/install',
    envSchema: [{ name: 'PASSWORD', label: 'Login password', generate: 'password', secret: true }],
    composeYaml: `services:
  code-server:
    image: codercom/code-server:latest
    environment:
      PASSWORD: \${PASSWORD}
    volumes:
      - ./data/code_server_data:/home/coder/project
`,
  }),
];

// ---------------------------------------------------------------------------
// Storage / media
// ---------------------------------------------------------------------------

const STORAGE_MEDIA: PlatformCatalogEntry[] = [
  compose({
    slug: 'minio',
    version: 2,
    name: 'MinIO',
    category: 'Storage',
    description: 'S3-compatible object storage with the built-in console.',
    tags: ['storage', 's3'],
    minRamMb: 512,
    webService: 'minio',
    webPort: 9001,
    extraPorts: [
      { service: 'minio', target: 9001, protocol: 'tcp' },
      { service: 'minio', target: 9000, protocol: 'tcp' },
    ],
    docsUrl: 'https://min.io/docs/minio/container/index.html',
    envSchema: [
      { name: 'ROOT_USER', label: 'Root user', default: 'admin' },
      { name: 'ROOT_PASSWORD', label: 'Root password', generate: 'password', secret: true },
    ],
    composeYaml: `services:
  minio:
    image: minio/minio:latest
    command: server /data --console-address ":9001"
    environment:
      MINIO_ROOT_USER: \${ROOT_USER}
      MINIO_ROOT_PASSWORD: \${ROOT_PASSWORD}
    volumes:
      - ./data/minio_data:/data
`,
  }),
  compose({
    slug: 'nextcloud',
    version: 2,
    name: 'Nextcloud',
    category: 'Storage',
    description: 'File sync and collaboration platform with a private Postgres backend.',
    tags: ['storage', 'files', 'collaboration'],
    minRamMb: 1536,
    featured: true,
    webService: 'nextcloud',
    webPort: 80,
    docsUrl: 'https://docs.nextcloud.com/server/latest/admin_manual/installation/docker.html',
    envSchema: [
      { name: 'DB_PASSWORD', label: 'Database password', generate: 'password', secret: true },
      { name: 'ADMIN_USER', label: 'Admin user', default: 'admin' },
      { name: 'ADMIN_PASSWORD', label: 'Admin password', generate: 'password', secret: true },
    ],
    composeYaml: `services:
  nextcloud:
    image: nextcloud:apache
    environment:
      POSTGRES_HOST: db
      POSTGRES_DB: nextcloud
      POSTGRES_USER: nextcloud
      POSTGRES_PASSWORD: \${DB_PASSWORD}
      NEXTCLOUD_ADMIN_USER: \${ADMIN_USER}
      NEXTCLOUD_ADMIN_PASSWORD: \${ADMIN_PASSWORD}
    volumes:
      - ./data/nextcloud_data:/var/www/html
    depends_on:
      - db
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: nextcloud
      POSTGRES_USER: nextcloud
      POSTGRES_PASSWORD: \${DB_PASSWORD}
    volumes:
      - ./data/nextcloud_db:/var/lib/postgresql/data
`,
  }),
  compose({
    slug: 'jellyfin',
    version: 2,
    name: 'Jellyfin',
    category: 'Media',
    description: 'Self-hosted media server for movies, TV, and music.',
    tags: ['media', 'streaming'],
    minRamMb: 1024,
    webService: 'jellyfin',
    webPort: 8096,
    docsUrl: 'https://jellyfin.org/docs/general/installation/container',
    envSchema: [],
    composeYaml: `services:
  jellyfin:
    image: jellyfin/jellyfin:latest
    volumes:
      - ./data/jellyfin_config:/config
      - ./data/jellyfin_media:/media
`,
  }),
  compose({
    slug: 'immich',
    version: 2,
    name: 'Immich',
    category: 'Media',
    description: 'Self-hosted photo and video backup, backed by Postgres and Redis.',
    tags: ['media', 'photos', 'backup'],
    minRamMb: 2048,
    webService: 'immich-server',
    webPort: 2283,
    docsUrl: 'https://immich.app/docs/install/docker-compose',
    envSchema: [
      { name: 'DB_PASSWORD', label: 'Database password', generate: 'password', secret: true },
    ],
    composeYaml: `services:
  immich-server:
    image: ghcr.io/immich-app/immich-server:release
    environment:
      DB_HOSTNAME: db
      DB_USERNAME: immich
      DB_PASSWORD: \${DB_PASSWORD}
      DB_DATABASE_NAME: immich
      REDIS_HOSTNAME: redis
    volumes:
      - ./data/immich_uploads:/usr/src/app/upload
    depends_on:
      - db
      - redis
  redis:
    image: redis:7-alpine
  db:
    image: tensorchord/pgvecto-rs:pg16-v0.2.0
    environment:
      POSTGRES_DB: immich
      POSTGRES_USER: immich
      POSTGRES_PASSWORD: \${DB_PASSWORD}
    volumes:
      - ./data/immich_db:/var/lib/postgresql/data
`,
  }),
  compose({
    slug: 'vaultwarden',
    version: 2,
    name: 'Vaultwarden',
    category: 'Storage',
    description: 'Lightweight Bitwarden-compatible password manager server.',
    tags: ['security', 'passwords'],
    minRamMb: 256,
    webService: 'vaultwarden',
    webPort: 80,
    docsUrl: 'https://github.com/dani-garcia/vaultwarden/wiki/Using-Docker-Compose',
    envSchema: [
      { name: 'ADMIN_TOKEN', label: 'Admin panel token', generate: 'hex', secret: true },
      { name: 'SIGNUPS_ALLOWED', label: 'Allow signups (true/false)', default: 'false' },
    ],
    composeYaml: `services:
  vaultwarden:
    image: vaultwarden/server:latest
    environment:
      ADMIN_TOKEN: \${ADMIN_TOKEN}
      SIGNUPS_ALLOWED: \${SIGNUPS_ALLOWED}
    volumes:
      - ./data/vaultwarden_data:/data
`,
  }),
];

// ---------------------------------------------------------------------------
// Comms
// ---------------------------------------------------------------------------

const COMMS: PlatformCatalogEntry[] = [
  compose({
    slug: 'mattermost',
    version: 2,
    name: 'Mattermost',
    category: 'Communication',
    description: 'Self-hosted team chat, backed by Postgres.',
    tags: ['chat', 'team'],
    minRamMb: 1536,
    webService: 'mattermost',
    webPort: 8065,
    docsUrl: 'https://docs.mattermost.com/install/install-docker.html',
    envSchema: [{ name: 'DB_PASSWORD', label: 'Database password', generate: 'password', secret: true }],
    composeYaml: `services:
  mattermost:
    image: mattermost/mattermost-team-edition:latest
    environment:
      MM_SQLSETTINGS_DRIVERNAME: postgres
      MM_SQLSETTINGS_DATASOURCE: "postgres://mattermost:\${DB_PASSWORD}@db:5432/mattermost?sslmode=disable"
    volumes:
      - ./data/mattermost_data:/mattermost/data
    depends_on:
      - db
  db:
    image: postgres:16-alpine
    environment:
      POSTGRES_DB: mattermost
      POSTGRES_USER: mattermost
      POSTGRES_PASSWORD: \${DB_PASSWORD}
    volumes:
      - ./data/mattermost_db:/var/lib/postgresql/data
`,
  }),
  compose({
    slug: 'rocketchat',
    version: 3,
    name: 'Rocket.Chat',
    category: 'Communication',
    description: 'Self-hosted team chat, backed by MongoDB.',
    tags: ['chat', 'team'],
    minRamMb: 1536,
    webService: 'rocketchat',
    webPort: 3000,
    docsUrl: 'https://docs.rocket.chat/docs/deploy-with-docker-docker-compose',
    envSchema: [{ name: 'ROOT_URL', label: 'Public URL (set automatically)', derive: 'app_url' }],
    composeYaml: `services:
  rocketchat:
    image: rocket.chat:latest
    environment:
      MONGO_URL: mongodb://mongo:27017/rocketchat?replicaSet=rs0
      MONGO_OPLOG_URL: mongodb://mongo:27017/local?replicaSet=rs0
      ROOT_URL: \${ROOT_URL}
    depends_on:
      - mongo
  mongo:
    image: mongo:6
    command: ["--replSet", "rs0", "--oplogSize", "128"]
    volumes:
      - ./data/rocketchat_mongo:/data/db
`,
  }),
];

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

const UTILITIES: PlatformCatalogEntry[] = [
  compose({
    slug: 'whoami',
    name: 'Whoami',
    category: 'Utilities',
    description: 'Tiny identity service that prints request headers. Useful for verifying deploys and custom domains.',
    tags: ['debug', 'utility'],
    minRamMb: 256,
    webService: 'app',
    webPort: 80,
    envSchema: [{ name: 'WHOAMI_NAME', label: 'Display name', required: false }],
    composeYaml: `services:
  app:
    image: traefik/whoami:latest
    environment:
      WHOAMI_NAME: \${WHOAMI_NAME}
`,
  }),
  compose({
    slug: 'homepage',
    version: 3,
    name: 'Homepage',
    category: 'Utilities',
    description: 'Modern, config-driven dashboard for links to your other services.',
    tags: ['dashboard', 'utility'],
    minRamMb: 256,
    webService: 'homepage',
    webPort: 3000,
    docsUrl: 'https://gethomepage.dev/installation/docker/',
    envSchema: [
      { name: 'HOMEPAGE_ALLOWED_HOSTS', label: 'Allowed host (set automatically)', derive: 'app_host' },
    ],
    composeYaml: `services:
  homepage:
    image: ghcr.io/gethomepage/homepage:latest
    environment:
      HOMEPAGE_ALLOWED_HOSTS: \${HOMEPAGE_ALLOWED_HOSTS}
    volumes:
      - ./data/homepage_config:/app/config
`,
  }),
  compose({
    slug: 'stirling-pdf',
    version: 2,
    name: 'Stirling PDF',
    category: 'Utilities',
    description: 'Self-hosted PDF manipulation toolkit (merge, split, convert, OCR).',
    tags: ['pdf', 'tools'],
    minRamMb: 512,
    webService: 'stirling-pdf',
    webPort: 8080,
    docsUrl: 'https://docs.stirlingpdf.com/Installation/Docker%20Installation',
    envSchema: [],
    composeYaml: `services:
  stirling-pdf:
    image: frooodle/s-pdf:latest
    volumes:
      - ./data/stirling_data:/usr/share/tessdata
`,
  }),
  compose({
    slug: 'it-tools',
    name: 'IT Tools',
    category: 'Utilities',
    description: 'Collection of handy developer utilities in one page (JSON, base64, JWT, regex, ...).',
    tags: ['tools', 'utility'],
    minRamMb: 256,
    webService: 'it-tools',
    webPort: 80,
    envSchema: [],
    composeYaml: `services:
  it-tools:
    image: corentinth/it-tools:latest
`,
  }),
  compose({
    slug: 'excalidraw',
    name: 'Excalidraw',
    category: 'Utilities',
    description: 'Self-hosted virtual whiteboard for sketching diagrams.',
    tags: ['diagrams', 'whiteboard'],
    minRamMb: 256,
    webService: 'excalidraw',
    webPort: 80,
    envSchema: [],
    composeYaml: `services:
  excalidraw:
    image: excalidraw/excalidraw:latest
`,
  }),
  compose({
    slug: 'changedetection',
    version: 2,
    name: 'Change Detection',
    category: 'Utilities',
    description: 'Monitor web pages for changes and get notified.',
    tags: ['monitoring', 'automation'],
    minRamMb: 512,
    webService: 'changedetection',
    webPort: 5000,
    envSchema: [],
    composeYaml: `services:
  changedetection:
    image: dgtlmoon/changedetection.io:latest
    volumes:
      - ./data/changedetection_data:/datastore
`,
  }),
];

export const PLATFORM_STORE_CATALOG: PlatformCatalogEntry[] = [
  ...WEB_CMS,
  ...DATABASES,
  ...AUTOMATION,
  ...MONITORING,
  ...ANALYTICS,
  ...DEV_TOOLS,
  ...STORAGE_MEDIA,
  ...COMMS,
  ...UTILITIES,
];

export const PLATFORM_STORE_CATALOG_ALL: PlatformCatalogEntry[] = PLATFORM_STORE_CATALOG;
