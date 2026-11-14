"use client"

import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { startCreditPurchase } from "../purchase-actions"
import type { AiCreditPurchases } from "../purchase-types"

function price(amount: number, currency: string) {
  const format = new Intl.NumberFormat(undefined, { style: "currency", currency })
  return format.format(amount / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2))
}
const paymentIssueLabel = { refunded: "Refund confirmed", partially_refunded: "Partial refund · review required", refund_pending: "Refund pending", disputed: "Payment disputed", verification_pending: "Payment verification pending" }
export function CreditPurchaseControl({ organizationId, purchases, onStarted }: { organizationId: string; purchases: AiCreditPurchases; onStarted?: () => void }) {
  return <PurchaseControl key={organizationId} organizationId={organizationId} purchases={purchases} onStarted={onStarted} />
}
function PurchaseControl({ organizationId, purchases, onStarted }: { organizationId: string; purchases: AiCreditPurchases; onStarted?: () => void }) {
  const [expanded, setExpanded] = useState(false)
  const inFlight = useRef(false)
  const [selected, setSelected] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const request = useRef<{ id: string; pack: string } | null>(null)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  useEffect(() => {
    if (purchases.orders.some(order => order.id === request.current?.id && order.status !== "pending")) request.current = null
  }, [purchases.orders])
  const pending = purchases.orders.find(order => order.status === "pending")
  // An existing order keeps its quote even after its pack leaves the catalog.
  // Legacy receipts without a key may only recover through an exact catalog match.
  const pendingKey = pending?.packKey ?? (pending ? purchases.packs.find(item => item.credits === pending.credits && item.amount === pending.amount && item.currency === pending.currency)?.key : undefined)
  const pack = pending
    ? pendingKey ? { key: pendingKey, credits: pending.credits, amount: pending.amount, currency: pending.currency } : undefined
    : purchases.packs.find(item => item.key === selected) ?? purchases.packs[0]
  async function buy() {
    if (!pack || inFlight.current || !purchases.canPurchase) return
    const popup = window.open("about:blank", "_blank")
    if (!popup) { setError("Allow a new tab to open secure checkout."); return }
    popup.opener = null
    inFlight.current = true
    setBusy(true); setError(null)
    if (pending) request.current = { id: pending.id, pack: pack.key }
    else if (!request.current || request.current.pack !== pack.key) request.current = { id: crypto.randomUUID(), pack: pack.key }
    try {
      const result = await startCreditPurchase({ organizationId, ...request.current })
      if (!mounted.current) { popup.close(); return }
      request.current = { id: result.orderId, pack: pack.key }
      popup.location.replace(result.url)
      onStarted?.()
    } catch (cause) {
      popup.close()
      if (mounted.current) {
        setError(cause instanceof Error ? cause.message : "Checkout is unavailable. Retry this purchase.")
        // Recovery may have verified expiry before rejecting the old checkout.
        // Reload authoritative status; an error alone never clears the order.
        if (pending) onStarted?.()
      }
    } finally { inFlight.current = false; if (mounted.current) setBusy(false) }
  }
  return <div className="flex flex-col gap-2 border-t border-border/60 pt-3">
    {purchases.canPurchase && pack && !expanded && !pending ? <Button variant="secondary" className="min-h-11 self-start rounded-full shadow-none" onClick={() => setExpanded(true)}>Buy credits</Button> : null}
    {purchases.canPurchase && pack && (expanded || pending) ? <div className="space-y-2">
    <p className="text-xs text-muted-foreground">Adds credits to {purchases.organizationName || "this organization"}’s shared pool. Member limits stay unchanged.</p>
    <div className="flex items-center gap-2">
      <Select value={pack.key} onValueChange={setSelected} disabled={busy || Boolean(pending)}>
        <SelectTrigger aria-label="Credit pack" className="min-h-11 min-w-0 flex-1 rounded-full shadow-none"><SelectValue /></SelectTrigger>
        <SelectContent>{(pending ? [pack] : purchases.packs).map(item => <SelectItem key={item.key} value={item.key}>{item.credits.toLocaleString()} credits · {price(item.amount, item.currency)}</SelectItem>)}</SelectContent>
      </Select>
      <Button variant="secondary" className="min-h-11 shrink-0 rounded-full shadow-none" disabled={busy} aria-busy={busy} onClick={() => void buy()}>{pending ? "Continue checkout" : "Pay"}{busy ? "…" : ""}</Button>
    </div></div> : null}
    {pending ? <p role="status" className="text-xs text-muted-foreground">Payment confirmation pending. If you already paid, wait here; credits update automatically. Do not pay again.</p> : null}
    {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
    {purchases.orders.length ? <ul aria-label="Credit purchases" aria-live="polite" className="flex max-h-32 flex-col gap-2 overflow-auto text-xs text-muted-foreground">
      {purchases.orders.map(order => <li key={order.id} className="flex justify-between gap-3">
        <span>{order.credits.toLocaleString()} credits · {price(order.amount, order.currency)}</span>
        <span>{order.paymentIssue ? paymentIssueLabel[order.paymentIssue] : order.status === "paid" ? "Credited" : order.status === "pending" ? "Awaiting payment confirmation" : "Checkout expired"}</span>
      </li>)}
    </ul> : null}
  </div>
}
