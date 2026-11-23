"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { aiCreditBalance, CreditPurchaseControl, loadCreditPurchases } from "@/features/ai-credits/client"
import { Button } from "@/components/ui/button"

type CreditState = Awaited<ReturnType<typeof loadCreditPurchases>>

export function ManagedChatCreditStatus({ organizationId, maximum, reason, onRefresh }: {
  organizationId: string; maximum: number; reason: string | null; onRefresh: () => void
}) {
  const [data, setData] = useState<CreditState | null>(null)
  const [error, setError] = useState(false)
  const epoch = useRef(0), mounted = useRef(true)
  const notify = useRef(onRefresh)
  notify.current = onRefresh
  const refresh = useCallback(async (refreshQuote = true) => {
    const version = ++epoch.current
    try {
      const next = await loadCreditPurchases(organizationId)
      if (!mounted.current || version !== epoch.current) return
      setData(next); setError(false)
      if (refreshQuote) notify.current()
    } catch { if (mounted.current && version === epoch.current) { setData(null); setError(true) } }
  }, [organizationId])
  useEffect(() => {
    mounted.current = true
    void refresh(false)
    const focus = () => { if (document.visibilityState === "visible") void refresh() }
    window.addEventListener("focus", focus)
    document.addEventListener("visibilitychange", focus)
    return () => {
      mounted.current = false
      window.removeEventListener("focus", focus); document.removeEventListener("visibilitychange", focus)
    }
  }, [refresh, reason])
  const pending = data?.purchases.orders.some(order => order.status === "pending")
  useEffect(() => {
    if (!pending) return
    const timer = setInterval(() => { if (document.visibilityState === "visible") void refresh() }, 5000)
    return () => clearInterval(timer)
  }, [pending, refresh])
  if (error) return <Button variant="link" type="button" onClick={() => void refresh()}>Retry credit balance</Button>
  if (!data) return null
  const balance = aiCreditBalance(data.account).available
  const matchesPack = (pack: {credits: number; amount: number; currency: string}) => pack.credits === 1000 && pack.amount === 1000 && pack.currency === "usd"
  const otherOrder = data.purchases.orders.some(order => order.status === "pending" && !matchesPack(order))
  const packs = data.purchases.packs.filter(matchesPack)
  const canOffer = data.account.enabled && !data.account.paymentReview && data.purchases.canPurchase && packs.length > 0
  const exhausted = reason === "credits_unavailable" || balance < maximum
  return <div className="px-2 text-xs text-muted-foreground">
    <p role="status">{balance.toLocaleString()} workspace credits available{maximum > 0 ? ` · up to ${maximum} per message` : ""}</p>
    {otherOrder && data.purchases.canPurchase && <p role="status">An earlier credit order is pending. Review it in billing settings.</p>}
    {canOffer && !otherOrder && (exhausted || pending) && <CreditPurchaseControl organizationId={organizationId}
      purchases={{ ...data.purchases, packs }} onStarted={() => { void refresh() }} />}
  </div>
}
