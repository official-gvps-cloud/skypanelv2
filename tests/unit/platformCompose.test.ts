/**
 * App Platform compose rewriting.
 *
 * These guard the rule that makes the template store safe: Caddy owns host
 * :80/:443, so exactly one service publishes, on loopback, and databases never
 * reach the host. The previous blanket rewrite published every service and then
 * guessed which port to proxy — a WordPress install could end up with Caddy
 * pointed at MySQL.
 */
import { describe, expect, it } from "vitest";
import yaml from "js-yaml";
import {
  PlatformComposeError,
  inspectComposeTemplate,
  listComposeServices,
  referencedEnvVars,
  renderCompose,
  resolveWebPort,
  resolveWebService,
} from "../../api/lib/platformCompose.js";

const WORDPRESS = `services:
  wordpress:
    image: wordpress:6-php8.3-apache
    container_name: my-wordpress
    ports:
      - "80:80"
    environment:
      WORDPRESS_DB_HOST: db
      WORDPRESS_DB_PASSWORD: \${DB_PASSWORD}
    volumes:
      - wp_data:/var/www/html
  db:
    image: mariadb:11
    ports:
      - "3306:3306"
    environment:
      MARIADB_ROOT_PASSWORD: \${DB_PASSWORD}
volumes:
  wp_data:
`;

function load(text: string): any {
  return yaml.load(text);
}

describe("renderCompose", () => {
  it("publishes only the declared web service, on loopback", () => {
    const out = load(renderCompose(WORDPRESS, { webService: "wordpress", webPort: 80 }));
    expect(out.services.wordpress.ports).toEqual(["127.0.0.1::80"]);
    expect(out.services.db.ports).toBeUndefined();
  });

  it("keeps the database reachable in-network without a host binding", () => {
    const out = load(renderCompose(WORDPRESS, { webService: "wordpress" }));
    expect(out.services.db.image).toBe("mariadb:11");
    expect(out.services.db).not.toHaveProperty("ports");
  });

  it("drops container_name so two installs of one template cannot collide", () => {
    const out = load(renderCompose(WORDPRESS, { webService: "wordpress" }));
    expect(out.services.wordpress).not.toHaveProperty("container_name");
  });

  it("drops network_mode: host, which would bypass Caddy", () => {
    const src = `services:\n  app:\n    image: nginx\n    network_mode: host\n`;
    const out = load(renderCompose(src));
    expect(out.services.app).not.toHaveProperty("network_mode");
  });

  it("applies a restart policy to every service", () => {
    const out = load(renderCompose(WORDPRESS, { webService: "wordpress", restartPolicy: "always" }));
    expect(out.services.wordpress.restart).toBe("always");
    expect(out.services.db.restart).toBe("always");
  });

  it("defaults the restart policy to unless-stopped", () => {
    const out = load(renderCompose(WORDPRESS, { webService: "wordpress" }));
    expect(out.services.wordpress.restart).toBe("unless-stopped");
  });

  it("writes resource limits onto the web service only", () => {
    const out = load(
      renderCompose(WORDPRESS, {
        webService: "wordpress",
        resources: { cpus: 0.5, memoryMb: 512 },
      }),
    );
    expect(out.services.wordpress.deploy.resources.limits).toEqual({
      cpus: "0.50",
      memory: "512M",
    });
    expect(out.services.db).not.toHaveProperty("deploy");
  });

  it("omits the limits block entirely when no limits are set", () => {
    const out = load(renderCompose(WORDPRESS, { webService: "wordpress", resources: {} }));
    expect(out.services.wordpress).not.toHaveProperty("deploy");
  });

  it("strips the obsolete version key and any project name", () => {
    const src = `version: "3.8"\nname: custom\nservices:\n  app:\n    image: nginx\n`;
    const out = load(renderCompose(src));
    expect(out).not.toHaveProperty("version");
    expect(out).not.toHaveProperty("name");
  });

  it("preserves volumes and other top-level keys", () => {
    const out = load(renderCompose(WORDPRESS, { webService: "wordpress" }));
    expect(out.volumes).toHaveProperty("wp_data");
  });

  it("is idempotent", () => {
    const once = renderCompose(WORDPRESS, { webService: "wordpress", webPort: 80 });
    const twice = renderCompose(once, { webService: "wordpress", webPort: 80 });
    expect(twice).toBe(once);
  });

  it("rejects a compose file with no services mapping", () => {
    expect(() => renderCompose("just: a string")).toThrow(PlatformComposeError);
  });

  it("rejects unparseable YAML", () => {
    expect(() => renderCompose("services:\n  app:\n   - [unclosed")).toThrow(PlatformComposeError);
  });
});

describe("resolveWebService", () => {
  it("prefers the declared service", () => {
    expect(resolveWebService(WORDPRESS, "wordpress")).toBe("wordpress");
  });

  it("falls back to a service named app", () => {
    expect(resolveWebService(`services:\n  app:\n    image: nginx\n  db:\n    image: mariadb\n`)).toBe("app");
  });

  it("falls back to the only service", () => {
    expect(resolveWebService(`services:\n  web:\n    image: nginx\n`)).toBe("web");
  });

  it("refuses to guess between several services", () => {
    expect(() => resolveWebService(WORDPRESS)).toThrow(/declare which one serves HTTP/);
  });

  it("rejects a declared service that does not exist", () => {
    expect(() => resolveWebService(WORDPRESS, "nope")).toThrow(/is not defined/);
  });
});

describe("resolveWebPort", () => {
  it("uses the declared port", () => {
    expect(resolveWebPort(WORDPRESS, "wordpress", 8080)).toBe(8080);
  });

  it("infers the container port from the ports entry", () => {
    const src = `services:\n  app:\n    image: x\n    ports:\n      - "8080:3000"\n`;
    expect(resolveWebPort(src, "app")).toBe(3000);
  });

  it("handles an ip-qualified mapping with a protocol suffix", () => {
    const src = `services:\n  app:\n    image: x\n    ports:\n      - "127.0.0.1:8080:3000/tcp"\n`;
    expect(resolveWebPort(src, "app")).toBe(3000);
  });

  it("handles long-form port syntax", () => {
    const src = `services:\n  app:\n    image: x\n    ports:\n      - target: 5000\n        published: 8080\n`;
    expect(resolveWebPort(src, "app")).toBe(5000);
  });

  it("falls back to expose", () => {
    const src = `services:\n  app:\n    image: x\n    expose:\n      - 9000\n`;
    expect(resolveWebPort(src, "app")).toBe(9000);
  });

  it("defaults to 80 when nothing is declared", () => {
    expect(resolveWebPort(`services:\n  app:\n    image: nginx\n`, "app")).toBe(80);
  });
});

describe("referencedEnvVars", () => {
  it("finds braced, defaulted, and bare references", () => {
    const vars = referencedEnvVars('a: ${ONE}\nb: ${TWO:-x}\nc: $THREE\n');
    expect(vars.has("ONE")).toBe(true);
    expect(vars.has("TWO")).toBe(true);
    expect(vars.has("THREE")).toBe(true);
  });
});

describe("inspectComposeTemplate", () => {
  it("reports services, web service, and port", () => {
    const result = inspectComposeTemplate({
      composeYaml: WORDPRESS,
      webService: "wordpress",
      envSchema: [{ name: "DB_PASSWORD", generate: "password" }],
    });
    expect(result.services.sort()).toEqual(["db", "wordpress"]);
    expect(result.webService).toBe("wordpress");
    expect(result.webPort).toBe(80);
  });

  it("rejects a required env var the compose file never interpolates", () => {
    expect(() =>
      inspectComposeTemplate({
        composeYaml: `services:\n  app:\n    image: nginx\n`,
        envSchema: [{ name: "ADMIN_PASSWORD", required: true }],
      }),
    ).toThrow(/never references/);
  });

  it("warns about host ports that will be dropped", () => {
    const result = inspectComposeTemplate({ composeYaml: WORDPRESS, webService: "wordpress" });
    expect(result.warnings.some((w) => w.includes('Host ports on "db"'))).toBe(true);
  });

  it("warns about a service with neither image nor build", () => {
    const result = inspectComposeTemplate({ composeYaml: `services:\n  app:\n    command: sleep 1\n` });
    expect(result.warnings.some((w) => w.includes("neither image nor build"))).toBe(true);
  });
});

describe("listComposeServices", () => {
  it("returns every service name", () => {
    expect(listComposeServices(WORDPRESS).sort()).toEqual(["db", "wordpress"]);
  });
});

const N8N = `services:
  n8n:
    image: n8nio/n8n:latest
    ports:
      - "5678:5678"
    environment:
      N8N_HOST: \${N8N_HOST}
  db:
    image: postgres:16
    ports:
      - "5432:5432"
`;

const MINIO = `services:
  minio:
    image: minio/minio:latest
    command: server /data --console-address ":9001"
    ports:
      - "9000:9000"
      - "9001:9001"
`;

describe("extra published ports", () => {
  it("publishes extra ports on the same web service, still on loopback", () => {
    const out = load(
      renderCompose(MINIO, {
        webService: "minio",
        webPort: 9001,
        extraPorts: [
          { service: "minio", target: 9001 },
          { service: "minio", target: 9000 },
        ],
      }),
    );
    expect(out.services.minio.ports).toEqual(["127.0.0.1::9001", "127.0.0.1::9000"]);
  });

  it("publishes a declared sidecar port and still strips undeclared database ports", () => {
    const src = `services:
  app:
    image: nginx
    ports:
      - "80:80"
  metrics:
    image: prom/prometheus
    ports:
      - "9090:9090"
  db:
    image: postgres:16
    ports:
      - "5432:5432"
`;
    const out = load(
      renderCompose(src, {
        webService: "app",
        webPort: 80,
        extraPorts: [{ service: "metrics", target: 9090 }],
      }),
    );
    expect(out.services.app.ports).toEqual(["127.0.0.1::80"]);
    expect(out.services.metrics.ports).toEqual(["127.0.0.1::9090"]);
    expect(out.services.db.ports).toBeUndefined();
  });

  it("still strips undeclared db ports when only the Caddy primary is declared", () => {
    const out = load(renderCompose(N8N, { webService: "n8n", webPort: 5678 }));
    expect(out.services.n8n.ports).toEqual(["127.0.0.1::5678"]);
    expect(out.services.db.ports).toBeUndefined();
  });

  it("round-trips n8n-style first-row extraPorts through inspect", () => {
    const result = inspectComposeTemplate({
      composeYaml: N8N,
      webService: "n8n",
      webPort: 5678,
      extraPorts: [{ service: "n8n", target: 5678, protocol: "tcp" }],
    });
    expect(result.webService).toBe("n8n");
    expect(result.webPort).toBe(5678);
    expect(result.extraPorts[0]).toMatchObject({ service: "n8n", target: 5678, protocol: "tcp" });
  });
});
