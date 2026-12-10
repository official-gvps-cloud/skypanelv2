import path from "node:path";
import { defineConfig } from "vitest/config";

/**
 * Vitest configuration.
 *
 * Tests live under `tests/` and never touch a real database, PayRam, or
 * FraudLabsPro — services are mocked. `tests/setup.ts` forces
 * STARTUP_SIDE_EFFECTS_ENABLED=false so importing app modules does not spin
 * up crons / PG LISTEN.
 *
 * Node environment (not jsdom) — these tests target the backend API and
 * service layer, plus pure (non-rendering) frontend helpers such as the ticket
 * SLA state machine, which need the `@/` alias but no DOM.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  test: {
    environment: "node",
    globals: true,
    include: ["tests/**/*.test.ts"],
    setupFiles: ["./tests/setup.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      include: [
        "api/services/fraudLabsProService.ts",
        "api/services/fraudIpDecisionService.ts",
        "api/middleware/fraudGate.ts",
        "api/lib/contentType.ts",
      ],
    },
  },
});
