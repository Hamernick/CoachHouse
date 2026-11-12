import { defineConfig } from "vite"
import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/postcss"
import particleUiFoundation from "../../../src/components/ui/particle-ui/postcss.cjs"
const repo = resolve(__dirname, "../../..")
export default defineConfig({
  root: __dirname, envDir: false, cacheDir: resolve(repo, "node_modules/.vite-credit-limits-p09"),
  esbuild: { jsx: "automatic" }, css: { postcss: { plugins: [particleUiFoundation(), tailwindcss()] } },
  resolve: { alias: { "@": resolve(repo, "src") } },
  plugins: [{ name: "limit-action-boundary", enforce: "pre", resolveId(source, importer) {
    if (source === "../limit-actions" && importer?.includes("ai-credits/components/")) return resolve(__dirname, "actions.ts")
  } }],
  server: { host: "127.0.0.1", port: 3196, strictPort: true, watch: null, fs: { allow: [repo] } },
})
