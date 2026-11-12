"use server"

import { z } from "zod"
import { env } from "@/lib/env"
import { preparePurchase, readPurchase, readPurchases } from "./server/purchase-store"
import { createCreditCheckout, reconcileCheckoutExpiration } from "./server/purchase-checkout"
import { readAiAccount } from "./server/accounting"
import { creditBillingContext } from "./server/billing-context"

export async function loadCreditPurchases(organizationId: string) {
  const context = await creditBillingContext(organizationId)
  const purchases = context.runtime
    ? await readPurchases(context.orgId, context.actorId, context.runtime.mode)
    : { canPurchase: false, packs: [], orders: [] }
  // Stopping new sales must not hide an existing payment's confirmation/recovery.
  if (process.env.WORKSPACE_AI_PURCHASES_ENABLED !== "true") {
    purchases.canPurchase = false
    purchases.packs = []
  }
  // A paid order is committed with its grant. Read the balance afterwards so a
  // webhook between these reads cannot show Credited alongside a pre-grant balance.
  const account = await readAiAccount(context.orgId, context.actorId)
  return { account, purchases }
}
export async function startCreditPurchase(input: { organizationId: string; id: string; pack: string }) {
  const body = z.object({ organizationId: z.uuid(), id: z.uuid(), pack: z.string().min(1).max(100) }).strict().parse(input)
  if (process.env.WORKSPACE_AI_PURCHASES_ENABLED !== "true") throw new Error("Credit purchases are not enabled.")
  const context = await creditBillingContext(body.organizationId)
  if (context.orgId !== context.actorId) throw new Error("Only the organization owner can buy credits.")
  if (!context.runtime) throw new Error("Credit purchases are unavailable.")
  const site = env.NEXT_PUBLIC_APP_URL ?? env.NEXT_PUBLIC_SITE_URL
  if (!site) throw new Error("Checkout return address is not configured.")
  const returnUrl = new URL("/workspace", site)
  if (returnUrl.protocol !== "https:" && !(context.runtime.mode === "test" && returnUrl.protocol === "http:" && ["localhost", "127.0.0.1"].includes(returnUrl.hostname))) throw new Error("Checkout requires a secure return address.")
  // A missed/delayed expiration webhook must not strand a verifiably unpaid
  // checkout. Conversely, a local expiry timestamp never permits another charge.
  const purchases = await readPurchases(context.orgId, context.actorId, context.runtime.mode)
  for (const pending of purchases.orders.filter(order => order.status === "pending")) {
    const order = await readPurchase(pending.id)
    if (order.org_id !== context.orgId || order.actor_id !== context.actorId || order.mode !== context.runtime.mode)
      throw new Error("Credit purchase identity conflict.")
    await reconcileCheckoutExpiration(order, context.runtime.client)
  }
  const order = await preparePurchase({ ...context, id: body.id, pack: body.pack, mode: context.runtime.mode, returnUrl: returnUrl.href })
  return createCreditCheckout(order, context.runtime.client)
}
