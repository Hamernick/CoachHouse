import { defineConfig } from "@playwright/test"
export default defineConfig({
  testDir: __dirname, testMatch: "*.spec.ts", workers: 1, fullyParallel: false, timeout: 30_000,
  reporter: "list", outputDir: "../../../test-results/credit-limits-p09",
  use: { baseURL: "http://127.0.0.1:3196", viewport: { width: 1100, height: 950 }, trace: "retain-on-failure" },
  webServer: { command: "pnpm exec vite --config tests/browser/credit-limits-p09/vite.config.ts", cwd: "../../..", url: "http://127.0.0.1:3196", reuseExistingServer: false, timeout: 60_000 },
})
