import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  use: { baseURL: "http://localhost:3100", viewport: { width: 1512, height: 982 } },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1512, height: 982 } },
    },
  ],
  webServer: {
    command:
      "NEXT_DIST_DIR=.next-e2e pnpm build && NEXT_DIST_DIR=.next-e2e LEADDESK_DATA_FILE=.data/e2e.json LLM_PROVIDER=mock TRACE_STEP_DELAY_MS=0 DEMO_NOW=2026-11-26T10:54:00+05:30 pnpm start -p 3100",
    url: "http://localhost:3100/demo",
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
});
