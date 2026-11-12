import { defineConfig, mergeConfig } from "vite"
import { resolve } from "node:path"
import base from "../workspace-ai/vite.config"
// Reuse existing action adapters and CSS; every data endpoint is controlled by Playwright.
export default mergeConfig(base, defineConfig({
  root: __dirname, cacheDir: resolve(__dirname, "../../../node_modules/.vite-p03-document-lifecycle"),
  server: { port: 3199 },
  // Exercise both branches only inside this controlled component fixture.
  plugins: [{ name: "p03-document-collaboration-branch", enforce: "pre", transform(code, id) {
    if (id.endsWith("/src/lib/feature-flags.ts")) return code.replace(
      'process.env.NEXT_PUBLIC_CORE_DOCUMENT_COLLABORATION_ENABLED === "true"',
      'new URLSearchParams(location.search).has("collaboration")')
  } }],
}))
