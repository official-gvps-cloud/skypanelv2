/**
 * Dotenv bootstrap — MUST be the first import in api/app.ts.
 *
 * ES module imports are hoisted: every `import` in a module is evaluated
 * before any code in the module body runs. So if we call `dotenv.config()`
 * inside `app.ts`'s body, the rest of `app.ts`'s imports (express, services,
 * routes) have already loaded — and their transitive module-load side effects
 * (e.g. tokenBlacklistService reading config.REDIS_URL) have already captured
 * whatever `process.env.REDIS_URL` was inherited from the parent shell.
 *
 * By making this the first import, the import system runs it before
 * anything else, so `.env` values exist before any module captures them.
 */
import dotenv from "dotenv";

if (!process.env.IN_DOCKER) {
  // Standard dotenv precedence: values already present in the real process
  // environment (shell exports, pm2, CI) win over the .env file. This keeps
  // command-line overrides such as
  //   STARTUP_SIDE_EFFECTS_ENABLED=false npm run dev
  // authoritative while .env remains the source of day-to-day configuration.
  // In Docker, compose injects the environment directly and dotenv is skipped.
  dotenv.config();
}

export {};
