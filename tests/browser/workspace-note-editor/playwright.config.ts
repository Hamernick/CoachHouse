import { defineConfig } from "@playwright/test"
export default defineConfig({
  testDir: __dirname, testMatch: "*.spec.ts", workers: 1, timeout: 30_000,
  reporter: "list", outputDir: "../../../test-results/workspace-note-editor",
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
})
