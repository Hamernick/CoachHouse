import { resolve } from "node:path"
import { defineConfig } from "vite"

const repo = resolve(__dirname, "../../..")
export default defineConfig({
  root: __dirname, envDir: false, cacheDir: resolve(repo, "node_modules/.vite-research-draft-recovery"),
  esbuild: { jsx: "automatic" }, css: { postcss: { plugins: [] } },
  resolve: { alias: [
    // This hook consumes only schemas, not the barrel's unrelated server-backed panels.
    { find: /^@\/features\/workspace-data-views$/, replacement: resolve(repo, "src/features/workspace-data-views/lib/index.ts") },
    { find: "@", replacement: resolve(repo, "src") },
  ] },
  server: { host: "127.0.0.1", port: 3199, strictPort: true, fs: { allow: [repo] } },
  plugins: [{ name: "draft-action-fixture", enforce: "pre", resolveId(source, importer) {
    if (source === "../research-draft-actions" && importer?.endsWith("use-research-draft-checkpoint.ts")) return resolve(__dirname, "actions.ts")
  } }],
})
