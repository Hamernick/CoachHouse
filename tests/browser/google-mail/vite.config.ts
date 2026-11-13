import { defineConfig } from "vite"
import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/postcss"
import particleUiFoundation from "../../../src/components/ui/particle-ui/postcss.cjs"
const repo = resolve(__dirname, "../../..")
export default defineConfig({
  root: __dirname, envDir: false, cacheDir: resolve(repo, ".tmp/google-mail/vite-cache"),
  esbuild: { jsx: "automatic" }, css: { postcss: { plugins: [particleUiFoundation(), tailwindcss()] } },
  resolve: { alias: { "@": resolve(repo, "src") } },
  plugins: [{ name: "mail-fixture-framework-boundary", enforce: "pre", resolveId(source) {
    const matches = (path: string) => source === path || source === resolve(repo, "src", path.slice(2))
    if (source === "next/navigation") return "\0mail-navigation"
    if (matches("@/features/workspace-finance")) return "\0mail-unused-finance"
    if (matches("@/lib/toast")) return "\0mail-toast"
    if (source === "next/link") return "\0mail-link"
    return null
  }, load(id) {
    if (id === "\0mail-unused-finance") return 'export function WorkspaceFinanceStripeConnection(){throw new Error("Stripe is outside Gmail fixture")}'
    if (id === "\0mail-navigation") return 'import {useMemo} from "react";export function useRouter(){return useMemo(()=>({refresh(){},replace(url){history.replaceState(null,"",url)},push(url){history.pushState(null,"",url)}}),[])};export function usePathname(){return location.pathname};export function useSearchParams(){return useMemo(()=>new URLSearchParams(location.search),[])}'
    if (id === "\0mail-toast") return 'export const toast={loading:()=>1,error:()=>{},success:()=>{},warning:()=>{}}'
    if (id === "\0mail-link") return 'import {createElement} from "react";export default function Link(props){return createElement("a",props)}'
    return null
  } }],
  server: { host: "localhost", port: 3193, strictPort: true, watch: null, fs: { allow: [repo] } },
})
