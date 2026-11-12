import "server-only"
import type Stripe from "stripe"
import { bindCheckout, expirePurchase, type PurchaseOrder } from "./purchase-store"

const recoveryPending = "Checkout recovery is pending. Payment verification must finish before another purchase; do not pay again."
const canRetryCreation = (order: PurchaseOrder) => Date.parse(order.expires_at) - Date.now() >= 31 * 60_000

export function verifyCheckoutIdentity(order: PurchaseOrder, session: Stripe.Checkout.Session) {
  if (session.client_reference_id !== order.id || session.livemode !== (order.mode === "live") || session.mode !== "payment" ||
      session.metadata?.kind !== "ai_credit_pack" || session.metadata.order_id !== order.id || session.metadata.organization_id !== order.org_id ||
      session.amount_total !== order.amount || session.currency !== order.currency ||
      (order.checkout_session_id && session.id !== order.checkout_session_id)) throw new Error("Checkout identity conflict.")
}

// A lost create/bind response can leave a real checkout without a local session
// ID. Discover positive evidence only; absence (including incomplete pagination)
// never authorizes a replacement. Keep this account-wide read bounded and private.
async function recoverUnboundCheckout(order: PurchaseOrder, stripe: Stripe) {
  const created = { gte: Math.floor(Date.parse(order.created_at) / 1000), lte: Math.floor(Date.parse(order.expires_at) / 1000) }
  if (!Number.isSafeInteger(created.gte) || !Number.isSafeInteger(created.lte) || created.gte > created.lte) throw new Error(recoveryPending)
  let candidate: string | undefined
  let cursor: string | undefined
  const seen = new Set<string>()
  for (let page = 0; page < 3; page++) {
    const sessions = await stripe.checkout.sessions.list({ created, limit: 100, ...(cursor ? { starting_after: cursor } : {}) })
    for (const session of sessions.data) {
      if (seen.has(session.id)) throw new Error(recoveryPending)
      seen.add(session.id)
      if (session.client_reference_id !== order.id && session.metadata?.order_id !== order.id) continue
      verifyCheckoutIdentity(order, session)
      if (candidate) throw new Error("Checkout identity conflict.")
      candidate = session.id
    }
    if (!sessions.has_more) {
      if (!candidate) throw new Error(recoveryPending)
      // List responses can be stale. Recheck current identity/product before any
      // binding or terminal-state write; fulfillment still requires its webhook.
      const session = await stripe.checkout.sessions.retrieve(candidate)
      verifyCheckoutIdentity({ ...order, checkout_session_id: candidate }, session)
      const items = await stripe.checkout.sessions.listLineItems(candidate, { limit: 2 })
      const item = items.data[0]
      if (items.has_more || items.data.length !== 1 || item.quantity !== 1 || item.price?.id !== order.price_id || item.amount_total !== order.amount)
        throw new Error("Credit payment product mismatch.")
      return session
    }
    cursor = sessions.data.at(-1)?.id
    if (!cursor) throw new Error(recoveryPending)
  }
  throw new Error(recoveryPending)
}

export async function reconcileCheckoutExpiration(order: PurchaseOrder, stripe: Stripe) {
  if (order.paid_at || order.checkout_expired_at) return
  if (!order.checkout_session_id && canRetryCreation(order)) return
  const session = order.checkout_session_id
    ? await stripe.checkout.sessions.retrieve(order.checkout_session_id)
    : await recoverUnboundCheckout(order, stripe)
  verifyCheckoutIdentity(order, session)
  if (session.status === "expired" && session.payment_status === "unpaid") await expirePurchase(order, session.id)
  else if (!order.checkout_session_id) await bindCheckout(order.id, session.id)
}

export async function createCreditCheckout(order: PurchaseOrder, stripe: Stripe) {
  if (order.paid_at) throw new Error("This purchase is already credited.")
  if (order.checkout_expired_at) throw new Error("Checkout expired. Refresh usage before starting another purchase.")
  let session: Stripe.Checkout.Session
  if (order.checkout_session_id) {
    session = await stripe.checkout.sessions.retrieve(order.checkout_session_id)
  } else if (!canRetryCreation(order)) {
    session = await recoverUnboundCheckout(order, stripe)
  } else {
    // A fixed one-hour expiry also bounds retries well inside Stripe's 24-hour
    // idempotency retention. Uncertain old orders never mint a fresh session.
    const price = await stripe.prices.retrieve(order.price_id)
    if (!price.active || price.type !== "one_time" || price.unit_amount !== order.amount || price.currency !== order.currency || price.livemode !== (order.mode === "live"))
      throw new Error("This credit pack is unavailable.")
    session = await stripe.checkout.sessions.create({
      mode: "payment", payment_method_types: ["card"], client_reference_id: order.id, adaptive_pricing: { enabled: false },
      line_items: [{ price: order.price_id, quantity: 1 }],
      metadata: { kind: "ai_credit_pack", order_id: order.id, organization_id: order.org_id },
      payment_intent_data: { metadata: { kind: "ai_credit_pack", order_id: order.id } },
      expires_at: Math.floor(Date.parse(order.expires_at) / 1000),
      success_url: order.return_url, cancel_url: order.return_url,
    }, { idempotencyKey: `ai-credit-checkout:${order.mode}:${order.id}` })
  }
  verifyCheckoutIdentity(order, session)
  // Validate before persisting the provider identity. A crash is recovered using
  // the same immutable order and provider idempotency key.
  if (!order.checkout_session_id) await bindCheckout(order.id, session.id)
  if (session.status !== "open" || !session.url) throw new Error("This checkout is no longer open. Payment status will update after verification.")
  const url = new URL(session.url)
  if (url.protocol !== "https:" || url.hostname !== "checkout.stripe.com") throw new Error("Invalid checkout URL.")
  return { orderId: order.id, url: session.url }
}
