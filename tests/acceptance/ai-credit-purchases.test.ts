import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type Stripe from "stripe"
import { createCreditCheckout, reconcileCheckoutExpiration } from "@/features/ai-credits/server/purchase-checkout"
import { processAiCreditPurchase } from "@/features/ai-credits/server/purchase-webhook"
import type { PurchaseOrder } from "@/features/ai-credits/server/purchase-store"
import { loadCreditPurchases, startCreditPurchase } from "@/features/ai-credits/purchase-actions"

const store = vi.hoisted(() => ({ bindCheckout: vi.fn(), readPurchase: vi.fn(), fulfillPurchase: vi.fn(), expirePurchase: vi.fn(), preparePurchase: vi.fn(), readPurchases: vi.fn() }))
const restrictions = vi.hoisted(() => ({ processAiCreditReversal: vi.fn(), syncCreditPaymentRestrictions: vi.fn(), verifyCreditPayment: vi.fn() }))
vi.mock("@/features/ai-credits/server/payment-restrictions", () => restrictions)
const auth = vi.hoisted(() => ({ getUser: vi.fn(), active: vi.fn(), runtime: vi.fn() }))
vi.mock("@/features/ai-credits/server/purchase-store", async importOriginal => ({...await importOriginal<typeof import("@/features/ai-credits/server/purchase-store")>(),...store}))
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ auth: { getUser: auth.getUser } }) }))
vi.mock("@/lib/organization/active-org", () => ({ resolveActiveOrganization: auth.active }))
vi.mock("@/lib/billing/stripe-runtime", () => ({ resolveStripeRuntimeConfigForAudience: auth.runtime }))
vi.mock("@/lib/devtools/audience", () => ({ resolveDevtoolsAudience: async () => ({ isTester: true }), resolveTesterMetadata: () => true }))
vi.mock("@/lib/env", () => ({ env: { NEXT_PUBLIC_APP_URL: "http://localhost:3008" } }))
const accounting = vi.hoisted(() => ({ readAiAccount: vi.fn() }))
vi.mock("@/features/ai-credits/server/accounting", () => accounting)
const order: PurchaseOrder = { id: "71000000-0000-4000-8000-000000000001", org_id: "71000000-0000-4000-8000-000000000002", actor_id: "71000000-0000-4000-8000-000000000002",
  pack_key: "fixture", mode: "test", price_id: "price_fixture", credits: 1000, amount: 1000, currency: "usd", return_url: "http://localhost:3008/workspace",
  created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 60 * 60_000).toISOString(), checkout_session_id: null, paid_at: null }
const staleOrder = { ...order, created_at: new Date(Date.now() - 49 * 60 * 60_000).toISOString(), expires_at: new Date(Date.now() - 48 * 60 * 60_000).toISOString() }
const payment = { id: "pi_fixture", status: "succeeded", amount_received: 1000, currency: "usd", livemode: false, metadata: { kind: "ai_credit_pack", order_id: order.id } }
const session = { id: "cs_fixture", mode: "payment", status: "open", payment_status: "paid", livemode: false, client_reference_id: order.id, amount_total: 1000, currency: "usd",
  payment_intent: payment, metadata: { kind: "ai_credit_pack", order_id: order.id, organization_id: order.org_id }, url: "https://checkout.stripe.com/c/pay/fixture" }
const stripeMock = { prices: { retrieve: vi.fn() }, checkout: { sessions: { create: vi.fn(), retrieve: vi.fn(), list: vi.fn(), listLineItems: vi.fn() } } }
const stripe = stripeMock as unknown as Stripe
const event = { id: "evt_checkout", created: 1794484800, livemode: false, type: "checkout.session.completed", data: { object: session } } as unknown as Stripe.Event
beforeEach(() => {
  vi.clearAllMocks()
  restrictions.processAiCreditReversal.mockResolvedValue(false)
  restrictions.syncCreditPaymentRestrictions.mockResolvedValue(undefined)
  auth.getUser.mockResolvedValue({ data: { user: { id: order.actor_id, user_metadata: {} } } })
  auth.active.mockResolvedValue({ orgId: order.org_id, role: "owner" })
  auth.runtime.mockReturnValue({ mode: "test", client: stripe })
  store.preparePurchase.mockResolvedValue({ ...order })
  store.readPurchase.mockResolvedValue({ ...order })
  store.readPurchases.mockResolvedValue({ canPurchase: true, packs: [{ key: "fixture", credits: 1000, amount: 1000, currency: "usd" }], orders: [] })
  accounting.readAiAccount.mockResolvedValue({ availableCredits: 100 })
  store.bindCheckout.mockResolvedValue(undefined); store.fulfillPurchase.mockResolvedValue(undefined)
  store.expirePurchase.mockResolvedValue(undefined)
  stripeMock.prices.retrieve.mockResolvedValue({ active: true, type: "one_time", unit_amount: 1000, currency: "usd", livemode: false })
  stripeMock.checkout.sessions.create.mockResolvedValue({ ...session })
  stripeMock.checkout.sessions.retrieve.mockResolvedValue({ ...session })
  stripeMock.checkout.sessions.list.mockResolvedValue({ has_more: false, data: [] })
  stripeMock.checkout.sessions.listLineItems.mockResolvedValue({ has_more: false, data: [{ quantity: 1, price: { id: "price_fixture" }, amount_total: 1000 }] })
})
afterEach(() => vi.unstubAllEnvs())
describe("credit purchase server action boundary", () => {
  const input = { organizationId: order.org_id, id: order.id, pack: order.pack_key }
  it("stays off by default and never calls Stripe", async () => {
    vi.stubEnv("WORKSPACE_AI_PURCHASES_ENABLED", "false")
    store.readPurchases.mockResolvedValue({ canPurchase: true, packs: [], orders: [{ id: order.id, packKey: order.pack_key, status: "pending" }] })
    await expect(startCreditPurchase(input)).rejects.toThrow("not enabled")
    expect(store.readPurchases).not.toHaveBeenCalled()
    expect(store.preparePurchase).not.toHaveBeenCalled()
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled()
    expect(stripeMock.checkout.sessions.retrieve).not.toHaveBeenCalled()
    expect(stripeMock.checkout.sessions.list).not.toHaveBeenCalled()
  })
  it("rejects signed-out, changed-organization, and non-owner purchases before creating an order", async () => {
    vi.stubEnv("WORKSPACE_AI_PURCHASES_ENABLED", "true")
    auth.getUser.mockResolvedValueOnce({ data: { user: null } })
    await expect(startCreditPurchase(input)).rejects.toThrow("Sign in")
    auth.active.mockResolvedValueOnce({ orgId: "71000000-0000-4000-8000-000000000003", role: "owner" })
    await expect(startCreditPurchase(input)).rejects.toThrow("organization changed")
    auth.getUser.mockResolvedValueOnce({ data: { user: { id: "71000000-0000-4000-8000-000000000003" } } })
    await expect(startCreditPurchase(input)).rejects.toThrow("Only the organization owner")
    expect(store.preparePurchase).not.toHaveBeenCalled()
    expect(stripeMock.checkout.sessions.list).not.toHaveBeenCalled()
  })
  it("binds verified actor and organization; rejects caller-supplied price and credits", async () => {
    vi.stubEnv("WORKSPACE_AI_PURCHASES_ENABLED", "true")
    await expect(startCreditPurchase({ ...input, amount: 1 } as typeof input)).rejects.toThrow()
    await startCreditPurchase(input)
    expect(store.preparePurchase).toHaveBeenCalledWith(expect.objectContaining({ actorId: order.actor_id, orgId: order.org_id,
      mode: "test", pack: order.pack_key, returnUrl: "http://localhost:3008/workspace" }))
  })
  it("keeps existing payment history visible after new purchases are disabled", async () => {
    vi.stubEnv("WORKSPACE_AI_PURCHASES_ENABLED", "false")
    const pending = { id: order.id, status: "pending", credits: 1000, amount: 1000, currency: "usd", created_at: order.created_at }
    store.readPurchases.mockResolvedValueOnce({ canPurchase: true, packs: [{ key: "fixture" }], orders: [pending] })
    expect((await loadCreditPurchases(order.org_id)).purchases).toEqual({ canPurchase: false, packs: [], orders: [pending] })
    expect(store.readPurchases).toHaveBeenCalledWith(order.org_id, order.actor_id, "test")
    expect(store.preparePurchase).not.toHaveBeenCalled()
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled()
  })
  it("reads the balance after purchase confirmation to include a concurrent webhook grant", async () => {
    vi.stubEnv("WORKSPACE_AI_PURCHASES_ENABLED", "true")
    let availableCredits = 100
    store.readPurchases.mockImplementationOnce(async () => {
      availableCredits += 1000
      return { canPurchase: true, packs: [], orders: [{ id: order.id, status: "paid" }] }
    })
    accounting.readAiAccount.mockImplementationOnce(async () => ({ availableCredits }))
    const result = await loadCreditPurchases(order.org_id)
    expect(result.purchases.orders[0].status).toBe("paid")
    expect(result.account).toEqual({ availableCredits: 1100 })
  })
  it("rejects account switches and removed access before exposing payment history", async () => {
    auth.active.mockResolvedValueOnce({ orgId: "71000000-0000-4000-8000-000000000003", role: "owner" })
    await expect(loadCreditPurchases(order.org_id)).rejects.toThrow("organization changed")
    auth.active.mockRejectedValueOnce(new Error("Membership removed"))
    await expect(loadCreditPurchases(order.org_id)).rejects.toThrow("Membership removed")
    expect(store.readPurchases).not.toHaveBeenCalled()
    expect(accounting.readAiAccount).not.toHaveBeenCalled()
  })
  it("verifies outstanding checkout expiration before preparing another purchase", async () => {
    vi.stubEnv("WORKSPACE_AI_PURCHASES_ENABLED", "true")
    store.readPurchases.mockResolvedValueOnce({ canPurchase: true, packs: [], orders: [{ id: order.id, status: "pending" }] })
    store.readPurchase.mockResolvedValueOnce({ ...order, checkout_session_id: session.id })
    stripeMock.checkout.sessions.retrieve.mockResolvedValueOnce({ ...session, status: "expired", payment_status: "unpaid", url: null })
    await startCreditPurchase(input)
    expect(store.expirePurchase).toHaveBeenCalledWith(expect.objectContaining({ id: order.id }), session.id)
    expect(store.expirePurchase.mock.invocationCallOrder[0]).toBeLessThan(store.preparePurchase.mock.invocationCallOrder[0])
  })
  it("does not prepare a new purchase if outstanding checkout verification fails", async () => {
    vi.stubEnv("WORKSPACE_AI_PURCHASES_ENABLED", "true")
    store.readPurchases.mockResolvedValueOnce({ canPurchase: true, packs: [], orders: [{ id: order.id, status: "pending" }] })
    store.readPurchase.mockResolvedValueOnce({ ...order, checkout_session_id: session.id })
    stripeMock.checkout.sessions.retrieve.mockRejectedValueOnce(new Error("Stripe unavailable"))
    await expect(startCreditPurchase(input)).rejects.toThrow("Stripe unavailable")
    expect(store.preparePurchase).not.toHaveBeenCalled()
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled()
  })
  it.each(["bound", "unbound"])("recovers a %s retired-pack order without repricing or replacing it", async binding => {
    vi.stubEnv("WORKSPACE_AI_PURCHASES_ENABLED", "true")
    const retired = { ...staleOrder, checkout_session_id: binding === "bound" ? session.id : null }
    store.readPurchases.mockResolvedValue({ canPurchase: true, packs: [{ key: "replacement" }], orders: [{ id: order.id, packKey: order.pack_key, status: "pending" }] })
    store.readPurchase.mockResolvedValue(retired)
    store.preparePurchase.mockResolvedValue(retired)
    stripeMock.checkout.sessions.list.mockResolvedValue({ has_more: false, data: [{ ...session, payment_status: "unpaid" }] })
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({ ...session, payment_status: "unpaid" })
    await expect(startCreditPurchase(input)).resolves.toEqual({ orderId: order.id, url: session.url })
    expect(store.preparePurchase).toHaveBeenCalledWith(expect.objectContaining({ id: order.id, pack: order.pack_key, orgId: order.org_id, actorId: order.actor_id }))
    expect(stripeMock.prices.retrieve).not.toHaveBeenCalled()
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled()
    expect(store.expirePurchase).not.toHaveBeenCalled()
    expect(store.fulfillPurchase).not.toHaveBeenCalled()
  })
})
describe("bound AI credit checkout", () => {
  it("uses the stored quote and stable provider idempotency; never grants on checkout creation", async () => {
    await createCreditCheckout(order, stripe)
    expect(stripeMock.checkout.sessions.create).toHaveBeenCalledWith(expect.objectContaining({ mode: "payment", client_reference_id: order.id,
      line_items: [{ price: order.price_id, quantity: 1 }], success_url: order.return_url, payment_method_types: ["card"] }), { idempotencyKey: `ai-credit-checkout:test:${order.id}` })
    expect(store.bindCheckout).toHaveBeenCalledWith(order.id, "cs_fixture")
    expect(store.fulfillPurchase).not.toHaveBeenCalled()
  })
  it("reuses recorded checkout and never creates again", async () => {
    await createCreditCheckout({ ...order, checkout_session_id: "cs_fixture" }, stripe)
    expect(stripeMock.checkout.sessions.retrieve).toHaveBeenCalledWith("cs_fixture")
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled()
  })
  it("refuses old uncertain orders and mismatched prices before provider mutation", async () => {
    await expect(createCreditCheckout({ ...order, expires_at: new Date().toISOString() }, stripe)).rejects.toThrow("recovery")
    stripeMock.prices.retrieve.mockResolvedValue({ active: true, type: "one_time", unit_amount: 1000, currency: "usd", livemode: true })
    await expect(createCreditCheckout(order, stripe)).rejects.toThrow("unavailable")
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled()
  })
  it("preserves the idempotency key when DB binding fails after Stripe creates checkout", async () => {
    store.bindCheckout.mockRejectedValueOnce(new Error("database offline"))
    await expect(createCreditCheckout(order, stripe)).rejects.toThrow("database offline")
    await createCreditCheckout(order, stripe)
    expect(stripeMock.checkout.sessions.create.mock.calls[0]).toEqual(stripeMock.checkout.sessions.create.mock.calls[1])
  })
  it.each([
    { mode: "subscription" }, { client_reference_id: "other" }, { livemode: true },
    { metadata: { ...session.metadata, organization_id: "other" } },
    { metadata: { ...session.metadata, order_id: "other" } },
    { metadata: { ...session.metadata, kind: "other" } }, { amount_total: 1 }, { currency: "eur" },
  ])("refuses an incorrectly bound checkout before persisting it: %j", async patch => {
    stripeMock.checkout.sessions.create.mockResolvedValueOnce({ ...session, ...patch })
    await expect(createCreditCheckout(order, stripe)).rejects.toThrow("identity conflict")
    expect(store.bindCheckout).not.toHaveBeenCalled()
  })
  it("refuses a different session during recorded-checkout recovery", async () => {
    stripeMock.checkout.sessions.retrieve.mockResolvedValueOnce({ ...session, id: "cs_other" })
    await expect(createCreditCheckout({ ...order, checkout_session_id: session.id }, stripe)).rejects.toThrow("identity conflict")
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled()
  })
  it("does not create another checkout when the existing payment awaits webhook confirmation", async () => {
    stripeMock.checkout.sessions.retrieve.mockResolvedValueOnce({ ...session, status: "complete", url: null })
    await expect(createCreditCheckout({ ...order, checkout_session_id: session.id }, stripe)).rejects.toThrow("Payment status will update")
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled()
    expect(store.fulfillPurchase).not.toHaveBeenCalled()
  })
  it.each([
    { status: "complete", payment_status: "paid" },
    { status: "complete", payment_status: "unpaid" },
    { status: "open", payment_status: "unpaid" },
    { status: "expired", payment_status: "paid" },
  ])("retains uncertain/paid checkout rather than marking expiry: %j", async patch => {
    stripeMock.checkout.sessions.retrieve.mockResolvedValueOnce({ ...session, ...patch })
    await reconcileCheckoutExpiration({ ...order, checkout_session_id: session.id, expires_at: new Date(0).toISOString() }, stripe)
    expect(store.expirePurchase).not.toHaveBeenCalled()
    expect(store.fulfillPurchase).not.toHaveBeenCalled()
  })
  it("retains an unbound old order without attempting a new provider session", async () => {
    await expect(reconcileCheckoutExpiration(staleOrder, stripe)).rejects.toThrow("recovery")
    expect(store.expirePurchase).not.toHaveBeenCalled()
    expect(stripeMock.checkout.sessions.retrieve).not.toHaveBeenCalled()
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled()
  })
})
describe("unbound checkout recovery", () => {
  const unrelated = { ...session, id: "cs_unrelated", client_reference_id: "another-order", metadata: { kind: "coaching_booking" } }
  it("finds the same open checkout across pages without creating, repricing or granting", async () => {
    stripeMock.checkout.sessions.list.mockResolvedValueOnce({ has_more: true, data: [unrelated] })
      .mockResolvedValueOnce({ has_more: false, data: [session] })
    await expect(createCreditCheckout(staleOrder, stripe)).resolves.toEqual({ orderId: order.id, url: session.url })
    const created = { gte: Math.floor(Date.parse(staleOrder.created_at) / 1000), lte: Math.floor(Date.parse(staleOrder.expires_at) / 1000) }
    expect(stripeMock.checkout.sessions.list.mock.calls).toEqual([[{ created, limit: 100 }], [{ created, limit: 100, starting_after: unrelated.id }]])
    expect(stripeMock.checkout.sessions.retrieve).toHaveBeenCalledWith(session.id)
    expect(store.bindCheckout).toHaveBeenCalledWith(order.id, session.id)
    expect(stripeMock.prices.retrieve).not.toHaveBeenCalled()
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled()
    expect(store.fulfillPurchase).not.toHaveBeenCalled()
  })
  it("reconciles verified expiry through the owner action before the next preparation", async () => {
    vi.stubEnv("WORKSPACE_AI_PURCHASES_ENABLED", "true")
    store.readPurchases.mockResolvedValue({ canPurchase: true, packs: [], orders: [{ id: order.id, status: "pending" }] })
    store.readPurchase.mockResolvedValue(staleOrder)
    stripeMock.checkout.sessions.list.mockResolvedValue({ has_more: false, data: [session] })
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({ ...session, status: "expired", payment_status: "unpaid", url: null })
    store.preparePurchase.mockResolvedValue({ ...staleOrder, checkout_session_id: session.id, checkout_expired_at: new Date().toISOString() })
    await expect(startCreditPurchase({ organizationId: order.org_id, id: order.id, pack: order.pack_key })).rejects.toThrow("Checkout expired")
    expect(store.expirePurchase).toHaveBeenCalledWith(staleOrder, session.id)
    expect(store.expirePurchase.mock.invocationCallOrder[0]).toBeLessThan(store.preparePurchase.mock.invocationCallOrder[0])
    expect(store.preparePurchase).toHaveBeenCalledWith(expect.objectContaining({ id: order.id, pack: order.pack_key }))
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled()
  })
  it("binds a discovered payment but grants only through the unchanged verified webhook", async () => {
    stripeMock.checkout.sessions.list.mockResolvedValue({ has_more: false, data: [session] })
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({ ...session, status: "complete", payment_status: "paid", url: null })
    await reconcileCheckoutExpiration(staleOrder, stripe)
    expect(store.bindCheckout).toHaveBeenCalledWith(order.id, session.id)
    expect(store.expirePurchase).not.toHaveBeenCalled()
    expect(store.fulfillPurchase).not.toHaveBeenCalled()
    store.readPurchase.mockResolvedValue({ ...staleOrder, checkout_session_id: session.id })
    await processAiCreditPurchase(event, stripe, "test")
    expect(store.fulfillPurchase).toHaveBeenCalledWith(expect.objectContaining({ id: order.id }), session.id, payment.id)
  })
  it("retains a zero-match order without preparing a replacement, even after 24 hours", async () => {
    vi.stubEnv("WORKSPACE_AI_PURCHASES_ENABLED", "true")
    store.readPurchases.mockResolvedValue({ canPurchase: true, packs: [], orders: [{ id: order.id, status: "pending" }] })
    store.readPurchase.mockResolvedValue(staleOrder)
    await expect(startCreditPurchase({ organizationId: order.org_id, id: order.id, pack: order.pack_key })).rejects.toThrow("recovery")
    expect(store.preparePurchase).not.toHaveBeenCalled()
    expect(store.expirePurchase).not.toHaveBeenCalled()
    expect(store.bindCheckout).not.toHaveBeenCalled()
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled()
  })
  it("requires complete pagination even after a matching first page", async () => {
    stripeMock.checkout.sessions.list.mockResolvedValueOnce({ has_more: true, data: [session] })
      .mockResolvedValueOnce({ has_more: true, data: [unrelated] })
      .mockResolvedValueOnce({ has_more: true, data: [{ ...unrelated, id: "cs_third" }] })
    await expect(createCreditCheckout(staleOrder, stripe)).rejects.toThrow("recovery")
    expect(stripeMock.checkout.sessions.list).toHaveBeenCalledTimes(3)
    expect(stripeMock.checkout.sessions.retrieve).not.toHaveBeenCalled()
    expect(store.bindCheckout).not.toHaveBeenCalled()
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled()
  })
  it("refuses conflicting candidates on later pages", async () => {
    stripeMock.checkout.sessions.list.mockResolvedValueOnce({ has_more: true, data: [session] })
      .mockResolvedValueOnce({ has_more: false, data: [{ ...session, id: "cs_conflict" }] })
    await expect(reconcileCheckoutExpiration(staleOrder, stripe)).rejects.toThrow("identity conflict")
    expect(store.bindCheckout).not.toHaveBeenCalled()
    expect(store.expirePurchase).not.toHaveBeenCalled()
  })
  it("retains the pending order after a connection failure following a match", async () => {
    stripeMock.checkout.sessions.list.mockResolvedValueOnce({ has_more: true, data: [session] }).mockRejectedValueOnce(new Error("connection lost"))
    await expect(reconcileCheckoutExpiration(staleOrder, stripe)).rejects.toThrow("connection lost")
    expect(store.bindCheckout).not.toHaveBeenCalled()
    expect(store.expirePurchase).not.toHaveBeenCalled()
  })
  it.each([
    { id: "cs_wrong" }, { mode: "subscription" }, { livemode: true }, { client_reference_id: "another-order" },
    { metadata: { ...session.metadata, organization_id: "another-org" } },
    { metadata: { ...session.metadata, order_id: "another-order" } }, { amount_total: 1 }, { currency: "eur" },
  ])("refuses changed provider identity between listing and retrieval: %j", async patch => {
    stripeMock.checkout.sessions.list.mockResolvedValue({ has_more: false, data: [session] })
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({ ...session, ...patch })
    await expect(reconcileCheckoutExpiration(staleOrder, stripe)).rejects.toThrow("identity conflict")
    expect(store.bindCheckout).not.toHaveBeenCalled()
    expect(store.expirePurchase).not.toHaveBeenCalled()
  })
  it("refuses a candidate with only one matching order reference", async () => {
    stripeMock.checkout.sessions.list.mockResolvedValue({ has_more: false, data: [{ ...session, client_reference_id: "another-order" }] })
    await expect(reconcileCheckoutExpiration(staleOrder, stripe)).rejects.toThrow("identity conflict")
    expect(stripeMock.checkout.sessions.retrieve).not.toHaveBeenCalled()
    expect(store.bindCheckout).not.toHaveBeenCalled()
  })
  it.each([
    { has_more: true, data: [] },
    { has_more: false, data: [{ quantity: 1, price: { id: "price_other" }, amount_total: 1000 }] },
    { has_more: false, data: [{ quantity: 2, price: { id: order.price_id }, amount_total: 1000 }] },
  ])("verifies the immutable product before binding: %j", async items => {
    stripeMock.checkout.sessions.list.mockResolvedValue({ has_more: false, data: [session] })
    stripeMock.checkout.sessions.listLineItems.mockResolvedValue(items)
    await expect(reconcileCheckoutExpiration(staleOrder, stripe)).rejects.toThrow("product mismatch")
    expect(store.bindCheckout).not.toHaveBeenCalled()
    expect(store.expirePurchase).not.toHaveBeenCalled()
  })
  it("retries the same discovered session after binding fails", async () => {
    stripeMock.checkout.sessions.list.mockResolvedValue({ has_more: false, data: [session] })
    store.bindCheckout.mockRejectedValueOnce(new Error("Checkout identity conflict"))
    await expect(createCreditCheckout(staleOrder, stripe)).rejects.toThrow("identity conflict")
    await createCreditCheckout(staleOrder, stripe)
    expect(store.bindCheckout.mock.calls).toEqual([[order.id, session.id], [order.id, session.id]])
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled()
  })
  it.each([{ data: [] }, { data: [session] }])("refuses empty or repeating pagination without accepting a partial match", async ({ data }) => {
    stripeMock.checkout.sessions.list.mockResolvedValue({ has_more: true, data })
    await expect(createCreditCheckout(staleOrder, stripe)).rejects.toThrow("recovery")
    expect(store.bindCheckout).not.toHaveBeenCalled()
    expect(stripeMock.checkout.sessions.create).not.toHaveBeenCalled()
  })
})
describe("verified credit payment fulfillment", () => {
  it("ignores unrelated checkout and unpaid sessions", async () => {
    expect(await processAiCreditPurchase({ ...event, data: { object: { ...session, metadata: { kind: "coaching_booking" } } } } as unknown as Stripe.Event, stripe, "test")).toBe(false)
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({ ...session, payment_status: "unpaid" })
    expect(await processAiCreditPurchase(event, stripe, "test")).toBe(true)
    expect(store.fulfillPurchase).not.toHaveBeenCalled()
  })
  it("credits only after current payment and exact line item verification, including delayed success", async () => {
    expect(await processAiCreditPurchase({ ...event, type: "checkout.session.async_payment_succeeded" } as Stripe.Event, stripe, "test")).toBe(true)
    expect(store.fulfillPurchase).toHaveBeenCalledWith(order, "cs_fixture", "pi_fixture")
    expect(stripeMock.checkout.sessions.listLineItems.mock.invocationCallOrder[0]).toBeLessThan(store.fulfillPurchase.mock.invocationCallOrder[0])
    expect(restrictions.syncCreditPaymentRestrictions.mock.invocationCallOrder[0]).toBeLessThan(store.fulfillPurchase.mock.invocationCallOrder[0])
  })
  it("does not grant credits if reversal reconciliation cannot finish", async () => {
    restrictions.syncCreditPaymentRestrictions.mockRejectedValueOnce(new Error("Payment review pending"))
    await expect(processAiCreditPurchase(event, stripe, "test")).rejects.toThrow("review pending")
    expect(store.fulfillPurchase).not.toHaveBeenCalled()
  })
  it.each([
    { client_reference_id: "other" }, { livemode: true }, { amount_total: 1 }, { currency: "eur" },
    { payment_intent: { ...payment, status: "processing" } }, { payment_intent: { ...payment, amount_received: 1 } },
    { metadata: { ...session.metadata, organization_id: "other" } },
  ])("rejects mismatched provider facts: %j", async patch => {
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({ ...session, ...patch })
    await expect(processAiCreditPurchase(event, stripe, "test")).rejects.toThrow()
    expect(store.fulfillPurchase).not.toHaveBeenCalled()
  })
  it("rejects a different product even if its price is identical", async () => {
    stripeMock.checkout.sessions.listLineItems.mockResolvedValue({ has_more: false, data: [{ quantity: 1, price: { id: "price_other" }, amount_total: 1000 }] })
    await expect(processAiCreditPurchase(event, stripe, "test")).rejects.toThrow("product mismatch")
    expect(store.fulfillPurchase).not.toHaveBeenCalled()
  })
  it("propagates ledger failures so the signed webhook retries instead of acknowledging a lost grant", async () => {
    store.fulfillPurchase.mockRejectedValueOnce(new Error("database offline"))
    await expect(processAiCreditPurchase(event, stripe, "test")).rejects.toThrow("database offline")
  })
  it("reverifies duplicate and reordered events against the same immutable grant identity", async () => {
    await processAiCreditPurchase(event, stripe, "test")
    store.readPurchase.mockResolvedValue({ ...order, checkout_session_id: session.id, payment_intent_id: payment.id, paid_at: order.created_at })
    await processAiCreditPurchase({ ...event, id: "evt_delayed", type: "checkout.session.async_payment_succeeded" } as Stripe.Event, stripe, "test")
    await processAiCreditPurchase(event, stripe, "test")
    expect(stripeMock.checkout.sessions.retrieve).toHaveBeenCalledTimes(3)
    expect(restrictions.syncCreditPaymentRestrictions).toHaveBeenCalledTimes(3)
    for (const [, sessionId, paymentId] of store.fulfillPurchase.mock.calls) {
      expect([sessionId, paymentId]).toEqual([session.id, payment.id])
    }
    // Atomic duplicate suppression remains the existing database writer's job.
    expect(store.fulfillPurchase).toHaveBeenCalledTimes(3)
  })
  it("rejects a webhook delivered to the wrong payment-mode endpoint", async () => {
    await expect(processAiCreditPurchase({ ...event, livemode: true } as Stripe.Event, stripe, "test")).rejects.toThrow("mode mismatch")
    expect(store.readPurchase).not.toHaveBeenCalled()
    expect(store.fulfillPurchase).not.toHaveBeenCalled()
  })
  it("records confirmed unpaid expiration, including replay, without granting credits", async () => {
    stripeMock.checkout.sessions.retrieve.mockResolvedValue({ ...session, status: "expired", payment_status: "unpaid", url: null })
    const expired = { ...event, type: "checkout.session.expired" } as Stripe.Event
    expect(await processAiCreditPurchase(expired, stripe, "test")).toBe(true)
    expect(await processAiCreditPurchase(expired, stripe, "test")).toBe(true)
    expect(store.expirePurchase).toHaveBeenCalledTimes(2)
    expect(store.expirePurchase).toHaveBeenCalledWith(order, session.id)
    expect(store.fulfillPurchase).not.toHaveBeenCalled()
  })
  it("uses current paid state over an old expiration event", async () => {
    const expired = { ...event, type: "checkout.session.expired", data: { object: { ...session, status: "expired", payment_status: "unpaid" } } } as unknown as Stripe.Event
    expect(await processAiCreditPurchase(expired, stripe, "test")).toBe(true)
    expect(store.expirePurchase).not.toHaveBeenCalled()
    expect(store.fulfillPurchase).toHaveBeenCalledWith(order, session.id, payment.id)
  })
  it("propagates uncertain expiration persistence so webhook delivery retries", async () => {
    stripeMock.checkout.sessions.retrieve.mockResolvedValueOnce({ ...session, status: "expired", payment_status: "unpaid" })
    store.expirePurchase.mockRejectedValueOnce(new Error("database unavailable"))
    await expect(processAiCreditPurchase({ ...event, type: "checkout.session.expired" } as Stripe.Event, stripe, "test")).rejects.toThrow("database unavailable")
    expect(store.fulfillPurchase).not.toHaveBeenCalled()
  })
})
