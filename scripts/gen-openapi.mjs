#!/usr/bin/env node
/**
 * gen-openapi.mjs
 *
 * Scans the Express backend (api/app.ts + api/routes/**) and emits an
 * OpenAPI 3.1 specification (YAML + JSON) to docs/openapi.yaml and
 * docs/openapi.json.
 *
 * The generator reuses the same AST-based approach as scripts/audit-api-docs.mjs:
 *   - parseAppMounts() walks api/app.ts to find every `app.use(basePath, router)`
 *     and resolves the imported route file.
 *   - parseRouteFile() walks each route file for `router.METHOD(path, ...)` calls
 *     and detects auth markers in the middleware chain.
 *   - parseIndexFileNestedRoutes() handles sub-routers mounted via
 *     `router.use(prefix, subRouter)`.
 *
 * Reasonable inferences are made:
 *   - Express `:id` path params -> OpenAPI `{id}` with type=string
 *   - detectAuthenticated() -> security: [{ bearerAuth: [] }]
 *   - admin routes -> tagged with `x-admin: true` extension
 *   - response is generic `application/json`; refined schemas are a future
 *     iteration (see plan.md -> "Further considerations").
 *
 * Usage:
 *   node scripts/gen-openapi.mjs            # write files
 *   node scripts/gen-openapi.mjs --check    # exit 1 if files are out of date
 *   node scripts/gen-openapi.mjs --stdout   # write JSON to stdout
 */

import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import {
  isClientApiRoute,
  isComputeMutationRoute,
  resolveRouteAdmin,
} from "./lib/api-docs-surface.mjs";

const repoRoot = process.cwd();
const appFile = path.join(repoRoot, "api", "app.ts");
const docsDir = path.join(repoRoot, "docs");
const yamlOut = path.join(docsDir, "openapi.yaml");
const jsonOut = path.join(docsDir, "openapi.json");

const args = new Set(process.argv.slice(2));
const checkMode = args.has("--check");
const stdoutMode = args.has("--stdout");

const ROUTE_METHODS = new Set(["get", "post", "put", "patch", "delete"]);
const AUTH_MARKERS = [
  "authenticateToken",
  "requireAdmin",
  "requireOrganization",
  "authenticateSSE",
];
const ADMIN_MARKER = "requireAdmin";

// ---------------------------------------------------------------------------
// AST helpers (lifted from scripts/audit-api-docs.mjs to keep this script
// runnable in isolation).
// ---------------------------------------------------------------------------

const readSource = (filePath) => {
  const text = fs.readFileSync(filePath, "utf8");
  const source = ts.createSourceFile(
    filePath,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  return { text, source };
};

const walk = (node, cb) => {
  cb(node);
  ts.forEachChild(node, (child) => walk(child, cb));
};

const isRouterCall = (node, methodName) =>
  ts.isCallExpression(node) &&
  ts.isPropertyAccessExpression(node.expression) &&
  ts.isIdentifier(node.expression.expression) &&
  node.expression.expression.text === "router" &&
  node.expression.name.text === methodName;

const getStringLiteralValue = (node) => {
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  return null;
};

const hasAuthMarker = (text) =>
  AUTH_MARKERS.some((marker) => text.includes(marker));

const hasQueryTokenJwtAuth = (text) =>
  text.includes("req.query.token") && text.includes("JWT_SECRET");

const hasAdminMarker = (text) => text.includes(ADMIN_MARKER);

const normalizePath = (value) => {
  if (!value) return "/";
  const collapsed = value.replace(/\/{2,}/g, "/");
  if (collapsed.length > 1 && collapsed.endsWith("/")) {
    return collapsed.slice(0, -1);
  }
  return collapsed;
};

// Express `:id` -> OpenAPI `{id}`
const toOpenApiPath = (expressPath) => {
  const trimmed = normalizePath(expressPath);
  return trimmed.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, "{$1}");
};

// ---------------------------------------------------------------------------
// Route discovery (mirrors audit-api-docs.mjs).
// ---------------------------------------------------------------------------

const parseAppMounts = () => {
  const { source } = readSource(appFile);
  const importMap = new Map();
  const mounts = [];

  walk(source, (node) => {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      if (!clause || !clause.name) return;
      const mod = node.moduleSpecifier;
      if (!ts.isStringLiteral(mod)) return;
      const spec = mod.text;
      if (!spec.startsWith("./routes/")) return;
      importMap.set(clause.name.text, spec);
      return;
    }

    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === "app" &&
      node.expression.name.text === "use"
    ) {
      const [baseArg, routerArg] = node.arguments;
      const basePath = getStringLiteralValue(baseArg);
      if (!basePath || !basePath.startsWith("/api")) return;
      if (!routerArg || !ts.isIdentifier(routerArg)) return;
      const routeSpec = importMap.get(routerArg.text);
      if (!routeSpec) return;
      mounts.push({ basePath, routeSpec, routerVar: routerArg.text });
    }
  });

  return mounts;
};

const parseRouteFile = (absolutePath, basePath) => {
  const { source } = readSource(absolutePath);
  let defaultProtected = false;
  let defaultAdmin = false;
  const entries = [];

  walk(source, (node) => {
    if (isRouterCall(node, "use")) {
      const callText = node.getText(source);
      if (hasAuthMarker(callText)) defaultProtected = true;
      if (hasAdminMarker(callText)) defaultAdmin = true;
      return;
    }

    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === "router" &&
      ROUTE_METHODS.has(node.expression.name.text)
    ) {
      const method = node.expression.name.text.toUpperCase();
      const routePath = getStringLiteralValue(node.arguments[0]);
      if (!routePath) return;

      const restArgsText = node.arguments
        .slice(1)
        .map((arg) => arg.getText(source))
        .join(" ");
      const isProtected =
        defaultProtected ||
        hasAuthMarker(restArgsText) ||
        hasQueryTokenJwtAuth(restArgsText);
      const isAdmin = defaultAdmin || hasAdminMarker(restArgsText);

      entries.push({
        method,
        path: normalizePath(`${basePath}${routePath}`),
        protected: isProtected,
        admin: isAdmin,
        source: path.relative(repoRoot, absolutePath),
      });
    }
  });

  return entries;
};

const parseIndexFileNestedRoutes = (indexAbsolutePath, apiBase) => {
  const { source } = readSource(indexAbsolutePath);
  const importMap = new Map();

  walk(source, (node) => {
    if (!ts.isImportDeclaration(node)) return;
    const mod = node.moduleSpecifier;
    if (!ts.isStringLiteral(mod)) return;
    const spec = mod.text;
    if (!spec.startsWith("./")) return;
    const clause = node.importClause;
    if (!clause?.name) return;
    importMap.set(clause.name.text, spec);
  });

  const nested = [];

  walk(source, (node) => {
    if (!isRouterCall(node, "use")) return;
    if (node.arguments.length < 2) return;
    const pathArg = node.arguments[0];
    const routerArg = node.arguments[1];
    const mountLiteral = getStringLiteralValue(pathArg);
    if (mountLiteral == null) return;
    if (!ts.isIdentifier(routerArg)) return;
    const rel = importMap.get(routerArg.text);
    if (!rel) return;
    const subTs = path.join(
      path.dirname(indexAbsolutePath),
      rel.replace(/\.js$/, ".ts"),
    );
    if (!fs.existsSync(subTs)) return;
    const subBase =
      mountLiteral === "/"
        ? apiBase
        : normalizePath(`${apiBase}${mountLiteral}`);
    nested.push(...parseRouteFile(subTs, subBase));
  });

  return nested;
};

const parseAllRoutes = () => {
  const mounts = parseAppMounts();
  const routes = [];

  for (const mount of mounts) {
    const routeTsPath = mount.routeSpec.replace(/^\.\/routes\//, "");
    const absolutePath = path.join(
      repoRoot,
      "api",
      "routes",
      routeTsPath.replace(/\.js$/, ".ts"),
    );
    if (!fs.existsSync(absolutePath)) {
      console.warn(
        `[gen-openapi] missing route file for mount ${mount.basePath}: ${absolutePath}`,
      );
      continue;
    }
    routes.push(...parseRouteFile(absolutePath, mount.basePath));
    routes.push(...parseIndexFileNestedRoutes(absolutePath, mount.basePath));
  }

  // Special case mirrored from audit-api-docs.mjs
  const merged = routes.map((r) => {
    if (r.method === "GET" && r.path === "/api/admin/tickets/:id/stream") {
      return { ...r, admin: true };
    }
    return { ...r, admin: resolveRouteAdmin(r) };
  });

  // Dedupe (method + path) keeping the first occurrence
  const deduped = new Map();
  for (const route of merged) {
    const key = `${route.method} ${route.path}`;
    if (!deduped.has(key)) deduped.set(key, route);
  }

  return Array.from(deduped.values()).sort((a, b) =>
    `${a.path} ${a.method}`.localeCompare(`${b.path} ${b.method}`),
  );
};

// ---------------------------------------------------------------------------
// OpenAPI assembly
// ---------------------------------------------------------------------------

const buildSpec = (routes) => {
  const paths = {};
  const tagNames = new Set();

  for (const route of routes) {
    const oaPath = toOpenApiPath(route.path);
    paths[oaPath] ??= {};
    const tag = sectionFromPath(route.path);
    tagNames.add(tag);
    const operation = {
      operationId: operationIdFor(route),
      tags: [tag],
      summary: humanize(route.path, route.method),
      responses: buildResponses(route),
    };
    if (route.protected) {
      operation.security = [{ bearerAuth: [] }];
      if (route.admin) {
        operation.security.push({ apiKeyAuth: [] });
      }
    }
    if (route.admin) {
      operation["x-admin"] = true;
    }
    if (isComputeMutationRoute(route)) {
      operation["x-dashboard-only"] = true;
    }
    if (
      isClientApiRoute({
        method: route.method,
        path: route.path,
        admin: route.admin,
        dashboardOnly: isComputeMutationRoute(route),
      })
    ) {
      operation["x-client"] = true;
    }
    if (route.method !== "GET") {
      operation.requestBody = {
        required: false,
        content: {
          "application/json": {
            schema: { type: "object", additionalProperties: true },
          },
        },
      };
    }
    paths[oaPath][route.method.toLowerCase()] = operation;
  }

  return {
    openapi: "3.1.0",
    info: {
      title: "GVPS.Cloud API",
      version: "2.0.0",
      description:
        "GVPS.Cloud API — auto-generated from Express routes. Regenerate via `node scripts/gen-openapi.mjs`.",
    },
    servers: [
      { url: "https://gvps.cloud/api", description: "Production" },
      { url: "http://localhost:3001/api", description: "Local development" },
    ],
    tags: Array.from(tagNames)
      .sort()
      .map((name) => ({ name })),
    paths,
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "JWT",
        },
        apiKeyAuth: {
          type: "apiKey",
          in: "header",
          name: "X-API-Key",
        },
        csrfToken: {
          type: "apiKey",
          in: "header",
          name: "X-CSRF-Token",
        },
      },
    },
  };
};

const sectionFromPath = (p) => {
  const parts = p.split("/").filter(Boolean);
  if (parts[0] !== "api") return "misc";
  if (parts[1] === "admin") return "admin";
  return parts[1] ?? "misc";
};

const humanize = (p, method) => `${method} ${p}`;

const buildResponses = (route) => {
  const out = {
    "200": {
      description: "OK",
      content: {
        "application/json": {
          schema: { type: "object", additionalProperties: true },
        },
      },
    },
  };
  if (route.protected) {
    out["401"] = { description: "Unauthorized" };
    if (route.admin) out["403"] = { description: "Forbidden" };
  }
  return out;
};

const operationIdFor = (route) => {
  const cleaned = route.path
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return `${route.method.toLowerCase()}_${cleaned || "root"}`;
};

// ---------------------------------------------------------------------------
// YAML serializer (focused subset: strings, numbers, booleans, arrays, objects).
// Avoids pulling in a dependency.
// ---------------------------------------------------------------------------

const yamlString = (s) => {
  if (s == null) return "null";
  if (typeof s === "number" || typeof s === "boolean") return String(s);
  if (Array.isArray(s) || typeof s === "object") {
    throw new Error("yamlString called with non-scalar");
  }
  // Always quote for safety
  return JSON.stringify(String(s));
};

const yamlScalar = (v) => {
  if (v === null || v === undefined) return "null";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "number") return String(v);
  return yamlString(String(v));
};

const yamlSerialize = (value, indent = 0) => {
  const pad = " ".repeat(indent);
  if (value === null || value === undefined) return "null\n";
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]\n";
    let out = "";
    for (const item of value) {
      if (item && typeof item === "object" && !Array.isArray(item)) {
        const entries = Object.entries(item);
        if (entries.length === 0) {
          out += `${pad}{}\n`;
          continue;
        }
        const [firstKey, firstVal] = entries[0];
        const firstRendered = renderScalarOrBlock(firstVal, indent + 2, firstKey);
        out += `${pad}- ${firstKey}: ${firstRendered}`;
        if (firstRendered.endsWith("\n")) {
          // already terminated; nothing else
        } else {
          out += "\n";
        }
        for (let i = 1; i < entries.length; i += 1) {
          const [k, v] = entries[i];
          const rendered = renderScalarOrBlock(v, indent + 4, k);
          if (rendered.endsWith("\n")) {
            // Block value starting on its own line
            const trimmed = rendered.replace(/^\n/, "");
            out += `${pad}  ${k}:\n${trimmed}`;
            // ensure terminator
            if (!out.endsWith("\n")) out += "\n";
          } else {
            out += `${pad}  ${k}: ${rendered}\n`;
          }
        }
      } else {
        out += `${pad}- ${yamlScalar(item)}\n`;
      }
    }
    return out;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value);
    if (entries.length === 0) return "{}\n";
    let out = "";
    for (const [k, v] of entries) {
      const rendered = renderScalarOrBlock(v, indent + 2, k);
      if (rendered.endsWith("\n")) {
        const trimmed = rendered.replace(/^\n/, "");
        out += `${pad}${k}:\n${trimmed}`;
        if (!out.endsWith("\n")) out += "\n";
      } else {
        out += `${pad}${k}: ${rendered}\n`;
      }
    }
    return out;
  }
  return `${yamlScalar(value)}\n`;
};

const renderScalarOrBlock = (v, indent, _key) => {
  if (v === null || v === undefined) return "null";
  if (typeof v === "boolean" || typeof v === "number") return yamlScalar(v);
  if (typeof v === "string") {
    // Use block scalar for multi-line strings
    if (v.includes("\n")) {
      const pad = " ".repeat(indent);
      return `\n${pad}|-\n${v
        .split("\n")
        .map((l) => `${pad}${l}`)
        .join("\n")}\n`;
    }
    return yamlString(v);
  }
  return yamlSerialize(v, indent);
};

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

const main = () => {
  const routes = parseAllRoutes();
  const spec = buildSpec(routes);
  const json = JSON.stringify(spec, null, 2) + "\n";
  const yaml = yamlSerialize(spec);

  if (stdoutMode) {
    process.stdout.write(json);
    return;
  }

  fs.mkdirSync(docsDir, { recursive: true });

  if (checkMode) {
    const committedYaml = fs.existsSync(yamlOut)
      ? fs.readFileSync(yamlOut, "utf8")
      : "";
    const committedJson = fs.existsSync(jsonOut)
      ? fs.readFileSync(jsonOut, "utf8")
      : "";
    if (committedYaml !== yaml || committedJson !== json) {
      console.error(
        "[gen-openapi] spec is out of date. Run `npm run gen:openapi` and commit the result.",
      );
      process.exit(1);
    }
    console.log("[gen-openapi] spec is up to date");
    return;
  }

  fs.writeFileSync(yamlOut, yaml, "utf8");
  fs.writeFileSync(jsonOut, json, "utf8");
  console.log(
    `[gen-openapi] wrote ${path.relative(repoRoot, yamlOut)} (${routes.length} routes) and ${path.relative(repoRoot, jsonOut)}`,
  );
};

main();
