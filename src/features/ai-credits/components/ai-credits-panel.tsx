"use client"

import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import type { AiCreditAccount } from "../types"
import { aiCreditBalance } from "../lib"
import { loadCreditPurchases } from "../purchase-actions"
import type { AiCreditPurchases } from "../purchase-types"
import { CreditAutoRefill } from "./credit-auto-refill"
import { CreditPurchaseControl } from "./credit-purchase-control"
import { CreditSpendingLimits } from "./credit-spending-limits"
import { CreditSubscriptionAllowance } from "./credit-subscription-allowance"
import { useAiUsage } from "./ai-usage-provider"
import { AiUsageOverview } from "./ai-usage-summary"
import { CreditUsageHistory } from "./credit-usage-history"

type Props = { presentation?: "compact" | "settings"; account?: AiCreditAccount; organizationId?: string; documentContexts?: Array<{ sectionId: string; open: () => void }> }
export function AiCreditsPanel(props: Props) {
  return <AiCreditsPanelContent key={props.organizationId ?? "local"} {...props} />
}
function AiCreditsPanelContent({ account, organizationId, documentContexts, presentation = "compact" }: Props) {
  const usage = useAiUsage()
  const refreshUsage = usage?.refresh
  const lastPayments = useRef<string | null>(null)
  const [fresh, setFresh] = useState<{ account: AiCreditAccount; purchases: AiCreditPurchases } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    setError(null)
    if (!organizationId) return
    let disposed = false, loading = false, attempts = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    async function refresh() {
      if (disposed || loading || document.visibilityState === "hidden") return
      clearTimeout(timer)
      loading = true
      try {
        const result = await loadCreditPurchases(organizationId!)
        if (!disposed) {
          setFresh(result); setError(null)
          const payments = JSON.stringify(result.purchases.orders.map(order => [order.id, order.status, order.paymentIssue]))
          if (lastPayments.current !== null && lastPayments.current !== payments) refreshUsage?.()
          lastPayments.current = payments
        }
        // Brief reconciliation after checkout return. Never infer payment from
        // focus/redirect, and never poll indefinitely or start another purchase.
        if (!disposed && result.purchases.orders.some(order => order.status === "pending") && attempts++ < 12) timer = setTimeout(refresh, 5000)
      } catch { if (!disposed) setError("Unable to update credit balance.") }
      finally { loading = false }
    }
    function onFocus() { clearTimeout(timer); attempts = 0; void refresh() }
    void refresh()
    function onVisible() { if (document.visibilityState === "visible") onFocus() }
    window.addEventListener("focus", onFocus)
    window.addEventListener("online", onFocus)
    document.addEventListener("visibilitychange", onVisible)
    return () => { disposed = true; clearTimeout(timer); window.removeEventListener("focus", onFocus); window.removeEventListener("online", onFocus); document.removeEventListener("visibilitychange", onVisible) }
  }, [organizationId, account, retry, refreshUsage])
  const current = fresh?.account ?? account
  if (!current) return <div className="flex items-center justify-between gap-2"><p role="status" className="text-xs text-muted-foreground">{error ?? "Loading usage…"}</p>{error ? <Button variant="ghost" size="sm" className="rounded-full" onClick={() => setRetry(value => value + 1)}>Retry</Button> : null}</div>
  const balance = aiCreditBalance(current)
  const included = current.lots.filter(lot => lot.kind === "included" && !lot.expired)
  const allowance = included.reduce((total, lot) => total + lot.credits, 0)
  const expires = included.map(lot => lot.expiresAt).filter((date): date is string => Boolean(date)).sort()[0]
  return (
    <div className={presentation === "settings" ? "flex flex-col gap-6 text-sm" : "flex flex-col gap-3 text-sm"}>
      {presentation === "settings" ? <AiUsageOverview account={current} /> : <>
      <p><strong className="tabular-nums">{balance.available.toLocaleString()}</strong> credits available</p>
      <dl className="grid grid-cols-2 gap-2 text-muted-foreground">
        <dt>Included</dt><dd className="text-right tabular-nums">{balance.included.toLocaleString()}{allowance ? ` / ${allowance.toLocaleString()}` : ""}</dd>
        <dt>Purchased</dt><dd className="text-right tabular-nums">{balance.purchased.toLocaleString()}</dd>
        <dt>Reserved</dt><dd className="text-right tabular-nums">{balance.reserved.toLocaleString()}</dd>
        {balance.held ? <><dt>Payment hold</dt><dd className="text-right tabular-nums">{balance.held.toLocaleString()}</dd></> : null}
      </dl>
      {expires ? <p className="text-xs text-muted-foreground">Included credits expire {new Date(expires).toLocaleDateString()}.</p> : null}
      </>}
      {current.paymentReview ? <p role="status" className="text-xs text-muted-foreground">A credit purchase needs payment review.</p> : null}
      {organizationId && fresh ? <CreditPurchaseControl key={organizationId} organizationId={organizationId} purchases={fresh.purchases} onStarted={() => setRetry(value => value + 1)} /> : null}
      {organizationId && fresh ? <CreditAutoRefill key={`refill:${organizationId}`} organizationId={organizationId} packs={fresh.purchases.packs} onChanged={() => setRetry(value => value + 1)} /> : null}
      {organizationId ? <CreditSubscriptionAllowance key={`allowance:${organizationId}`} organizationId={organizationId} onAssigned={() => setRetry(value => value + 1)} /> : null}
      {organizationId && current.enabled ? <CreditSpendingLimits key={`limits:${organizationId}`} organizationId={organizationId} /> : null}
      {error ? <div className="flex items-center justify-between gap-2"><p role="status" className="text-xs text-muted-foreground">{error} Showing the last confirmed balance.</p><Button variant="ghost" size="sm" onClick={() => setRetry(value => value + 1)}>Refresh balance</Button></div> : fresh?.purchases.orders.some(order => order.status === "pending") ? <Button variant="ghost" size="sm" className="self-start" onClick={() => setRetry(value => value + 1)}>Check payment status</Button> : null}
      {organizationId ? <CreditUsageHistory key={`history:${organizationId}`} organizationId={organizationId} revision={JSON.stringify(current.history.map(run => [run.id, run.status, run.charged_credits]))} documentContexts={documentContexts} /> : current.history.length ? <ul className="flex max-h-52 flex-col gap-2 overflow-auto" aria-label="Your AI usage">
        {current.history.map(run => <li key={run.id} className="flex justify-between gap-3 border-t border-border/60 pt-2 text-xs">
          <span>{new Date(run.created_at).toLocaleString()} · {run.status}</span>
          <span className="shrink-0 tabular-nums">{run.charged_credits === null ? `${run.max_credits} reserved` : `${run.charged_credits} credits`}</span>
        </li>)}
      </ul> : null}
    </div>
  )
}
