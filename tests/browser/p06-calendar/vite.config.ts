import { defineConfig } from "vite"
import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/postcss"
import particleUiFoundation from "../../../src/components/ui/particle-ui/postcss.cjs"
const repo = resolve(__dirname, "../../..")
export default defineConfig({
  root: __dirname, envDir: false, cacheDir: resolve(repo, "node_modules/.vite-p06-calendar"),
  esbuild: { jsx: "automatic" }, css: { postcss: { plugins: [particleUiFoundation(), tailwindcss()] } },
  resolve: { alias: { "@": resolve(repo, "src") } },
  server: { host: "localhost", port: 3206, strictPort: true, watch: null, fs: { allow: [repo] } },
})
