import { defineConfig } from "@playwright/test"
export default defineConfig({
  testDir: __dirname, testMatch: "lifecycle.spec.ts", workers: 1, fullyParallel: false, timeout: 45_000,
  reporter: "list", outputDir: "../../../test-results/p03-document-lifecycle",
  use: { baseURL: "http://127.0.0.1:3199", viewport: { width: 1100, height: 1000 }, trace: "retain-on-failure" },
  webServer: { command: "pnpm exec vite --config tests/browser/p03-document-lifecycle/vite.config.ts", cwd: "../../..",
    url: "http://127.0.0.1:3199", reuseExistingServer: false, timeout: 60_000 },
})
