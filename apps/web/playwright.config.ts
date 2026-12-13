/**
 * End-to-end tests: Chromium drives the built web UI against the real API.
 *
 * `npm run e2e` builds dist/, then this config copies configs/, content/ and dist/ into a
 * fresh root under var/e2e/, makes an admin there with `script_runner users create-admin`, and
 * starts `script-runner-api` on :8098. Every run starts from an empty database and never touches
 * the development one in var/data/. The tests make any other users they need.
 *
 * Set E2E_BASE_URL, E2E_USERNAME and E2E_PASSWORD (an admin of that stack) to test a stack
 * that is already running instead, such as the Docker one. The tests add users and scripts there (and run them).
 */

import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { defineConfig, devices } from "@playwright/test";

const REPO = resolve(import.meta.dirname, "../..");
const external = process.env.E2E_BASE_URL;
const port = Number(process.env.E2E_API_PORT ?? 8098);

/** The settings the API under test runs with (the admin command uses the same ones). */
const apiEnv = (root: string): Record<string, string> => ({
  SCRIPT_RUNNER_ROOT: root,
  SCRIPT_RUNNER_ENV: "dev",
  SCRIPT_RUNNER_USE_LOCAL_CONFIG: "false",
  SCRIPT_RUNNER_API_HOST: "127.0.0.1",
  SCRIPT_RUNNER_API_PORT: String(port),
});

// The config is loaded again in every worker; the env set here is inherited, so this runs once.
if (!external && !process.env.E2E_ROOT) {
  process.env.E2E_ROOT = makeRoot(join(REPO, "var/e2e"));
  process.env.E2E_USERNAME = "e2e-admin";
  process.env.E2E_PASSWORD = "e2e admin password";
  execFileSync("uv", ["run", "--no-sync", "script_runner", "users", "create-admin", process.env.E2E_USERNAME, "--password-stdin"], {
    cwd: REPO,
    env: { ...process.env, ...apiEnv(process.env.E2E_ROOT) },
    input: `${process.env.E2E_PASSWORD}\n`,
    stdio: ["pipe", "ignore", "inherit"],
  });
}
if (external && !(process.env.E2E_USERNAME && process.env.E2E_PASSWORD)) {
  throw new Error("E2E_BASE_URL needs E2E_USERNAME and E2E_PASSWORD: an admin of the stack under test");
}

/** A throwaway repository root holding just what the API reads, plus the built UI. */
function makeRoot(root: string): string {
  const dist = join(REPO, "apps/web/dist");
  if (!existsSync(join(dist, "index.html"))) {
    throw new Error("apps/web/dist is missing: run `npm run e2e` (it builds first) or `npm run build`");
  }
  rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });
  cpSync(join(REPO, "configs"), join(root, "configs"), {
    recursive: true,
    filter: (source) => !source.startsWith(join(REPO, "configs/local")), // private settings stay out
  });
  cpSync(join(REPO, "content"), join(root, "content"), { recursive: true });
  cpSync(dist, join(root, "apps/web/dist"), { recursive: true });
  return root;
}

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: external ?? `http://127.0.0.1:${port}`,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: external
    ? undefined
    : {
        command: "uv run --no-sync script-runner-api",
        url: `http://127.0.0.1:${port}/livez`,
        reuseExistingServer: false, // a busy port fails loudly instead of testing some other server
        timeout: 60_000,
        env: apiEnv(process.env.E2E_ROOT ?? ""),
      },
});
