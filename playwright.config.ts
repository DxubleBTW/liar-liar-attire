import { defineConfig, devices } from "@playwright/test";

const PORT = 3310;
/** Set E2E_URL to test a site that already runs, like the one online. */
const running = process.env.E2E_URL;
const baseURL = running ?? `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  retries: 0,
  workers: 2,
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    { name: "phone", use: { ...devices["Desktop Chrome"], viewport: { width: 375, height: 812 } } },
    { name: "tablet", use: { ...devices["Desktop Chrome"], viewport: { width: 768, height: 1024 } } },
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
  ],
  ...(!running && { webServer: {
    // The finished build, not `next dev`: it is what people get, and it can run while a dev server is open.
    command: `npx next build && npx next start -p ${PORT}`,
    url: baseURL,
    reuseExistingServer: true,
    timeout: 180_000,
    env: {
      DATA_DIR: ".data-e2e",
      // Next does not let .env override variables that are already set, so live try-ons stay off and no test can reach Clothsy.
      LIVE_TRYON_ENABLED: "no",
      CLOTHSY_API_KEY: "",
    },
  } }),
});
