import { useState } from "react"
import { createRoot } from "react-dom/client"
import { Button } from "@/components/ui/button"
import { AiUsageProvider, useAiUsage } from "@/features/ai-credits/components/ai-usage-provider"
import { AiCreditsPanel } from "@/features/ai-credits/components/ai-credits-panel"
import { aiCreditBalance } from "@/features/ai-credits/lib"
import { OrganizationAccessManager } from "@/components/account-settings/sections/organization-access-manager"
import { firstOrganization, secondOrganization, selectFixtureOrganization } from "./actions"
import "../../../src/app/globals.css"

function PaymentConsumer() {
  const usage = useAiUsage()
  return <>
    <p aria-label="Shared usage balance">{usage?.data ? aiCreditBalance(usage.data.account).available.toLocaleString() : "Loading"}</p>
    {usage?.data ? <AiCreditsPanel account={usage.data.account} organizationId={usage.data.organizationId} /> : null}
  </>
}

function Fixture() {
  const [scope, setScope] = useState(firstOrganization)
  return <main className="mx-auto w-full max-w-3xl bg-background p-3 text-foreground">
    <Button onClick={() => { selectFixtureOrganization(secondOrganization); setScope(secondOrganization) }}>Switch organization</Button>
    <AiUsageProvider enabled={!new URLSearchParams(location.search).has("disabled")} scope={scope}>
      {new URLSearchParams(location.search).has("payment") ? <PaymentConsumer /> : <OrganizationAccessManager organizationName={scope === firstOrganization ? "First team" : "Second team"} />}
    </AiUsageProvider>
  </main>
}
createRoot(document.getElementById("root")!).render(<Fixture />)
