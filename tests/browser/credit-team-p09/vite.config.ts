import { defineConfig } from "vite"
import { resolve } from "node:path"
import tailwindcss from "@tailwindcss/postcss"
import particleUiFoundation from "../../../src/components/ui/particle-ui/postcss.cjs"
const repo = resolve(__dirname, "../../..")
export default defineConfig({
  root: __dirname, envDir: false, cacheDir: resolve(repo, "node_modules/.vite-credit-team-p09"),
  esbuild: { jsx: "automatic" }, css: { postcss: { plugins: [particleUiFoundation(), tailwindcss()] } },
  resolve: { alias: { "@": resolve(repo, "src") } },
  plugins: [{ name: "team-budget-action-boundary", enforce: "pre", resolveId(source, importer) {
    const matches = (path: string) => source === path || source === resolve(repo, "src", path.slice(2))
    if (["../limit-actions", "../usage-summary-actions", "../purchase-actions", "../refill-actions", "../allowance-actions", "../usage-actions"].includes(source) && importer?.includes("ai-credits/components/")) return resolve(__dirname, "actions.ts")
    if (matches("@/app/actions/organization-access")) return resolve(__dirname, "actions.ts")
    if (matches("@/features/ai-credits/client")) return "\0team-credit-client"
    if (matches("@/features/organization-access")) return "\0team-invite-copy"
    if (matches("@/lib/toast")) return "\0team-toast"
    if (source === "./organization-access-profile-card") return "\0team-profile"
    if (source === "next/link") return "\0team-link"
  }, load(id) {
    if (id === "\0team-credit-client") return `export {useAiUsage} from ${JSON.stringify(resolve(repo, "src/features/ai-credits/components/ai-usage-provider.tsx"))}; export {CreditTeamBudgets} from ${JSON.stringify(resolve(repo, "src/features/ai-credits/components/credit-team-budgets.tsx"))};`
    if (id === "\0team-invite-copy") return 'export const resolveOrganizationInviteEmailDeliveryDescription=()=>"Delivery unavailable"'
    if (id === "\0team-toast") return 'export const toast={loading:()=>1,error:()=>{},success:()=>{},warning:()=>{}}'
    if (id === "\0team-profile") return 'export function OrganizationAccessProfileCard(){return null}'
    if (id === "\0team-link") return 'import {createElement} from "react";export default function Link(props){return createElement("a",props)}'
  } }],
  server: { host: "127.0.0.1", port: 3198, strictPort: true, watch: null, fs: { allow: [repo] } },
})
