import { defineConfig, mergeConfig } from "vite"
import { resolve } from "node:path"
import base from "../workspace-ai/vite.config"
export default mergeConfig(base, defineConfig({ root: __dirname,
  cacheDir: resolve(__dirname, "../../../node_modules/.vite-p03-form-edits"),
  define: { "process.env.NEXT_PUBLIC_WORKSPACE_AI_PRESENTATION": JSON.stringify("1") },
  server: { host: "127.0.0.1", port: 3196, strictPort: true },
}))
