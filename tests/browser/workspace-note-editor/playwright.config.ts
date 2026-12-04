import { defineConfig, devices } from "@playwright/test"
export default defineConfig({
  testDir: __dirname, testMatch: "*.spec.ts", workers: 1, timeout: 30_000,
  reporter: "list", outputDir: "../../../test-results/workspace-note-editor",
  projects: process.env.WORKSPACE_DEVICE_MATRIX === "1"
    ? ["Pixel 5", "iPhone 13", "iPad (gen 7)", "Desktop Chrome"].map(name => ({ name, use: devices[name] }))
    : [{ name: "chromium", use: { browserName: "chromium" } }],
})
