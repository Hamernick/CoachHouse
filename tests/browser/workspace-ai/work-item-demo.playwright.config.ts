import { defineConfig } from "@playwright/test"

export default defineConfig({
  testDir: __dirname,
  testMatch: "work-item-demo.review.ts",
  outputDir: "../../../test-results/work-item-demo",
  timeout: 45000,
  use: { baseURL: "http://localhost:3190", viewport: { width: 1440, height: 950 }, trace: "retain-on-failure" },
})
