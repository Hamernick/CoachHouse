import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: __dirname, testMatch: "*.spec.ts", workers: 1, timeout: 15_000, reporter: "list",
  outputDir: "../../../test-results/research-draft-recovery",
  use: { baseURL: "http://127.0.0.1:3199", trace: "retain-on-failure" },
  webServer: { command: "pnpm exec vite --config tests/browser/research-draft-recovery/vite.config.ts", cwd: "../../..",
    url: "http://127.0.0.1:3199", reuseExistingServer: false, timeout: 30_000 },
})
