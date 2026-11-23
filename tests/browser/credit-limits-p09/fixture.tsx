import { StrictMode, useState } from "react"
import { createRoot } from "react-dom/client"
import { Button } from "@/components/ui/button"
import { CreditSpendingLimits } from "@/features/ai-credits/components/credit-spending-limits"
import { AiUsageOverview } from "@/features/ai-credits/components/ai-usage-summary"
import "../../../src/app/globals.css"
function Fixture() {
  const [organizationId, setOrganizationId] = useState("72000000-0000-4000-8000-000000000001")
  return <main className="mx-auto w-full max-w-sm bg-background p-3 text-foreground"><Button onClick={() => setOrganizationId("72000000-0000-4000-8000-000000000002")}>Switch organization</Button><AiUsageOverview account={{ enabled: true, history: [], lots: [{ kind: "purchased", credits: 150, spent: 20, reserved: 5, expiresAt: null }] }} /><CreditSpendingLimits organizationId={organizationId} /></main>
}
createRoot(document.getElementById("root")!).render(<StrictMode><Fixture /></StrictMode>)
