"use client"

import { useId } from "react"
import { useAiUsage } from "./ai-usage-provider"
import { CreditSpendingLimits } from "./credit-spending-limits"

export function CreditTeamBudgets({ organizationId }: { organizationId: string | undefined }) {
  const usage = useAiUsage()
  const headingId = useId()
  if (!organizationId || !usage?.data?.account.enabled || usage.data.organizationId !== organizationId) return null

  return <section aria-labelledby={headingId} className="space-y-2">
    <h3 id={headingId} className="text-sm font-medium">Team AI budgets</h3>
    <CreditSpendingLimits key={usage.data.organizationId} organizationId={usage.data.organizationId} />
  </section>
}
