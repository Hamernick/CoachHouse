import { defineConfig, devices } from "@playwright/test"

// Run from a clean local checkout with port 3297 available, local-only provider
// configuration and a migrated Supabase fixture. Its signed-in, editable member
// must have completed onboarding and see Organization Overview on a populated
// board at normal zoom. Name the org "Disposable Workspace Performance Fixture".
// Supply WORKSPACE_MEMBER_STORAGE_STATE for localhost, WORKSPACE_MEMBER_SUPABASE_URL
// and WORKSPACE_MEMBER_ANON_KEY. Set WORKSPACE_MEMBER_JOURNEY=1 and run
// pnpm exec playwright test --config=tests/workspace-member/playwright.config.ts
const enabled = process.env.WORKSPACE_MEMBER_JOURNEY === "1"
const baseURL = "http://localhost:3297"
const backend = process.env.WORKSPACE_MEMBER_SUPABASE_URL ?? ""
const anonKey = process.env.WORKSPACE_MEMBER_ANON_KEY ?? ""
const state = process.env.WORKSPACE_MEMBER_STORAGE_STATE

if (enabled) {
  const url = new URL(backend)
  if (url.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(url.hostname)) {
    throw new Error("Use a disposable local Supabase instance.")
  }
  if (!anonKey || !state) throw new Error("Supply the local anon key and member storage state.")
}

export default defineConfig({
  testDir: ".",
  testMatch: "member-workspace.spec.ts",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  workers: 1,
  retries: 0,
  use: { baseURL, storageState: state, serviceWorkers: "block" },
  projects: [
    { name: "android", use: devices["Pixel 5"] },
    { name: "iphone", use: devices["iPhone 13"] },
    { name: "tablet", use: devices["iPad (gen 7)"] },
    { name: "desktop", use: devices["Desktop Chrome"] },
  ],
  webServer: enabled ? {
    command: "pnpm dev --hostname localhost --port 3297",
    cwd: process.cwd(),
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: backend,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey,
      SUPABASE_SERVICE_ROLE_KEY: process.env.WORKSPACE_MEMBER_SERVICE_ROLE_KEY ?? "",
    },
  } : undefined,
})
