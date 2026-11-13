import { defineConfig } from "@playwright/test"
export default defineConfig({
  testDir: __dirname, testMatch: "*.spec.ts", workers: 1, fullyParallel: false, timeout: 30_000,
  reporter: "list", outputDir: "../../../test-results/p06-calendar",
  use: { baseURL: "http://localhost:3206", viewport: { width: 1100, height: 1000 }, trace: "retain-on-failure" },
  webServer: { command: "pnpm exec vite --config tests/browser/p06-calendar/vite.config.ts", cwd: "../../..", url: "http://localhost:3206", reuseExistingServer: false, timeout: 60_000 },
})
