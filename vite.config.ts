import path from "path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { visualizer } from "rollup-plugin-visualizer";
import type { Plugin } from 'vite';

// Plugin to remove mock data from all source files in production builds
function removeMockData(): Plugin {
  return {
    name: 'remove-mock-data',
    transform(code, id) {
      // Only process TS/TSX files in src directory
      if (id.includes('/src/') && (id.endsWith('.tsx') || id.endsWith('.ts') || id.endsWith('.jsx') || id.endsWith('.js'))) {
        // Replace all example emails with generic placeholders
        const transformed = code
          // Replace specific example emails
          .replace(/admin@example\.com/gi, '***@***.***')
          .replace(/customer@example\.com/gi, '***@***.***')
          .replace(/sales@example\.com/gi, '***@***.***')
          .replace(/support@example\.com/gi, '***@***.***')
          .replace(/user@example\.com/gi, '***@***.***')
          // Replace dynamic brand emails (legal@, privacy@, security@)
          .replace(/legal@\{BRAND_NAME\.toLowerCase\(\)\}\.com/g, '***@***.***')
          .replace(/privacy@\{BRAND_NAME\.toLowerCase\(\)\}\.com/g, '***@***.***')
          .replace(/security@\{BRAND_NAME\.toLowerCase\(\)\}\.com/g, '***@***.***')
          // Replace example passwords
          .replace(/Sup3rSecure!/g, '***')
          .replace(/N3wSecurePass!/g, '***')
          // Replace example API tokens
          .replace(/sk_live_[*]+/g, 'sk_live_***')
          .replace(/reset_token_here/g, '***');

        // Only return if something actually changed
        if (transformed !== code) {
          return { code: transformed, map: null };
        }
      }
    },
  };
}

/** Keep in sync with DEFAULT_DESCRIPTION in api/lib/spaSocialMeta.ts */
const SHELL_META_DESCRIPTION =
  "Cloud VPS and hosting with a modern control panel, transparent pricing, and reliable infrastructure.";

function htmlShellDefaults(companyName: string): Plugin {
  const shellTitle = `${companyName} | Cloud`;
  const originTrial = process.env.HTML_IN_CANVAS_ORIGIN_TRIAL?.trim() || "";
  const originTrialMeta = originTrial
    ? `\n    <meta http-equiv="origin-trial" content="${originTrial.replace(/"/g, "&quot;")}" />`
    : "";
  return {
    name: "html-shell-defaults",
    transformIndexHtml(html) {
      return html
        .replace("__SHELL_PAGE_TITLE__", shellTitle)
        .replace("__SHELL_META_DESCRIPTION__", SHELL_META_DESCRIPTION)
        .replace("<!-- APP_RUNTIME_HEAD -->", `${originTrialMeta}\n    <!-- APP_RUNTIME_HEAD -->`);
    },
  };
}

// https://vite.dev/config/
export default defineConfig(({ command }) => {
  const companyName = process.env.VITE_COMPANY_NAME || process.env.COMPANY_NAME || process.env.COMPANY_BRAND_NAME || 'GVPSCloud';

  return {
    // Apply es2022 target to ALL esbuild transform paths (dev + build),
    // not just production builds. esbuild 0.28+ refuses to downlevel
    // destructuring for older targets (chrome87/es2020); ES2022 supports
    // it natively. Without this, the dev server (optimizeDeps pre-bundling
    // and on-the-fly source transforms) breaks on framer-motion/d3/motion-dom.
    esbuild: {
      target: 'es2022',
      // Build-only: strip chatty logging but KEEP console.error/console.warn so
      // production failures stay diagnosable. `pure` lets the minifier drop the
      // calls; applying this only on `build` leaves the dev server's console
      // fully intact.
      ...(command === 'build' && {
        pure: ['console.log', 'console.debug', 'console.info'],
        drop: ['debugger' as const],
      }),
    },
    optimizeDeps: {
      // @shadcn/react message-scroller is a subpath ESM export used by the
      // OpenClaw chat shell (@7ovr/ai-chat-3 primitives). Pre-bundle it so
      // Vite doesn't 504 on first lazy load of OpenclawChat.
      include: ["@shadcn/react/message-scroller"],
      esbuildOptions: {
        target: 'es2022',
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
    build: {
      // esbuild 0.28+ is stricter about which syntax it will downlevel.
      // Target a modern baseline so esbuild doesn't try to transform
      // destructuring patterns (which all evergreen browsers support).
      target: 'es2022',
      chunkSizeWarningLimit: 2000,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              // Extract the exact package name (handles @scope/name) so we
              // never substring-match siblings like `@tailwindcss/vite`,
              // `@tailwindcss/typography`, or `tailwindcss-animate`.
              const pkgMatch = id.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/);
              const pkgName = pkgMatch?.[1] ?? '';
              // Email visual editor vendor graph: @react-email/editor drags in
              // react-email (prismjs themes + Tailwind component), and that
              // Tailwind component imports the full tailwindcss v4 compiler +
              // css-tree into the browser. Nothing else in src/ imports the
              // tailwindcss compiler directly, so this chunk is only pulled by
              // Admin → Comms → Email Templates (lazy-mounted editor).
              if (
                pkgName === '@react-email/editor' ||
                pkgName === '@react-email/render' ||
                pkgName === 'react-email' ||
                pkgName === 'prismjs' ||
                pkgName === 'tailwindcss' ||
                pkgName === 'css-tree'
              ) {
                return 'vendor-email-editor';
              }
              if (id.includes('@tiptap/') || id.includes('prosemirror') || id.includes('lowlight')) {
                return 'vendor-tiptap';
              }
              if (id.includes('xterm') || id.includes('xterm-addon')) {
                return 'vendor-xterm';
              }
              if (id.includes('recharts') || id.includes('d3-') || id.includes('d3/') || id.includes('victory-') || id.includes('react-smooth')) {
                return 'vendor-recharts';
              }
              if (id.includes('framer-motion')) {
                return 'vendor-motion';
              }
              if (id.includes('@radix-ui/') || id.includes('cmdk') || id.includes('react-hook-form') || id.includes('@hookform/')) {
                return 'vendor-ui';
              }
              if (id.includes('@tanstack/')) {
                return 'vendor-tanstack';
              }
              if (id.includes('react-dom') || id.includes('scheduler')) {
                return 'vendor-react';
              }
              if (id.includes('react/') || id.includes('react@')) {
                return 'vendor-react';
              }
            }
          },
        },
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      // No tsconfig-paths plugin: `@/*` is resolved by resolve.alias above
      // (the `@` entry). Every published vite-tsconfig-paths pulls the
      // permanently-deprecated tsconfck, and that single native alias covers
      // the repo's only path mapping (@/* → ./src/*).
      htmlShellDefaults(companyName),
      removeMockData(),
      // Opt-in bundle analysis: `ANALYZE=1 npm run build` writes a treemap to
      // dist/stats.html. Normal builds are unaffected.
      ...(process.env.ANALYZE
        ? [visualizer({
            filename: 'dist/stats.html',
            gzipSize: true,
            brotliSize: true,
          }) as Plugin]
        : []),
    ],
  // Expose custom env prefix so frontend can read COMPANY-NAME
  envPrefix: ["VITE_"], // Removed COMPANY- to prevent accidental bundling of sensitive env vars
  server: {
    host: "0.0.0.0", // Allow connections from any IP address
    port: Number(process.env.PORT) || 5173, // Default Vite port (honors preview-harness PORT)
    strictPort: false, // Allow fallback to other ports if 5173 is busy
    allowedHosts: true, // Accept requests for any hostname (useful for custom domains)
    proxy: {
      "/api/": {
        target: "http://localhost:3001",
        changeOrigin: true,
        secure: false,
        ws: true, // Enable WebSocket proxying
        timeout: 0, // Disable timeout for SSE connections
        proxyTimeout: 0, // Disable proxy timeout
        configure: (proxy, _options) => {
          proxy.on("error", (_err, _req, _res) => {
            // Silently handle proxy errors to avoid flooding logs
          });
          proxy.on("proxyReq", (proxyReq, req, _res) => {
            // For SSE connections, ensure proper headers
            if (req.url?.includes("/notifications/stream")) {
              proxyReq.setHeader("Accept", "text/event-stream");
              proxyReq.setHeader("Cache-Control", "no-cache");
            }
          });
          proxy.on("proxyRes", (proxyRes, req, _res) => {
            // For SSE connections, ensure proper headers are passed through
            if (req.url?.includes("/notifications/stream")) {
              proxyRes.headers["cache-control"] = "no-cache";
              proxyRes.headers["connection"] = "keep-alive";
            }
          });
        },
      },
    },
  },
  preview: {
    allowedHosts: true, // Mirror dev server behaviour for Vite preview builds
  },
};
});
