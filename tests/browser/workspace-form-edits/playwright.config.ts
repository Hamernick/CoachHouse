import { defineConfig } from "@playwright/test"
export default defineConfig({ testDir: __dirname, testMatch: "form-edits.spec.ts", workers: 1, timeout: 45_000,
  reporter: "list", outputDir: "../../../test-results/p03-form-edits",
  use: { baseURL: "http://127.0.0.1:3196", viewport: { width: 1000, height: 900 }, trace: "retain-on-failure" },
  webServer: { command: "pnpm exec vite --config tests/browser/workspace-form-edits/vite.config.ts", cwd: "../../..",
    url: "http://127.0.0.1:3196", reuseExistingServer: false, timeout: 60_000 },
})
