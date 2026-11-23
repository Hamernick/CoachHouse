import { createHash, randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import Stripe from "stripe"
import { createServer } from "vite"
import { closeCommercialDatabase, startCommercialDatabase } from "./workspace-ai.test.mjs"

const ownerId = "71b00000-0000-4000-8000-000000000001"
const provider = { version: "browser-fixture-v1", model: "gpt-6.1-sol", inputMicrodollarsPerMillion: 1_000_000,
  cachedMicrodollarsPerMillion: 100_000, outputMicrodollarsPerMillion: 2_000_000, microdollarsPerCredit: 1000 }
const profile = { configurationHash: "b".repeat(64), boundEvidence: "browser fixture, intercepted transport",
  maximumProviderExposureMicrodollars: 10_000, sessionSpendLimitCents: 1, tariff: provider }
const claims = `set request.jwt.claim.role='service_role'; set request.headers='{"x-coach-house-actor-id":"${ownerId}"}'; set role service_role;`
const read = path => readFileSync(path, "utf8")

export function installChatCanvasDependencies(sql) {
  const definition = (path, pattern) => {
    const match = read("supabase/migrations/" + path).match(pattern)
    if (!match) throw new Error("Missing native fixture dependency in " + path)
    return match[0]
  }
  sql("alter table public.organization_memberships add column created_at timestamptz not null default now()")
  sql(definition("20260721121500_add_platform_staff_access.sql", /create table if not exists public\.platform_staff_members \([\s\S]*?\n\);/))
  const audience = "20261107120000_workspace_source_audiences.sql"
  sql(definition(audience, /create table public\.workspace_source_audiences \([\s\S]*?\n\);/))
  sql(definition(audience, /create table public\.workspace_source_audience_members \([\s\S]*?\n\);/))
  sql("alter table public.workspace_source_audiences add column canvas_private boolean not null default false")
  sql(definition("20261106130000_workspace_particle_origin_readers.sql", /create function public\.can_read_workspace_particle_origins\([\s\S]*?\$\$;/))
  sql(definition("20261107180000_workspace_canvas_isolation.sql", /create function public\.workspace_canvas_actor_can\([\s\S]*?\$\$;/))
}

function seedExhaustedWallet(sql) {
  sql(`
    insert into public.profiles(id) values(:'owner');
    insert into auth.users(id) values(:'owner');
    insert into public.organizations(user_id) values(:'owner');
    update public.ai_credit_policy set enabled=true,daily_provider_microdollars=1000000,org_daily_provider_microdollars=1000000,
      managed_commercial_profile=:'profile'::jsonb;
    insert into public.ai_credit_packs(key,mode,price_id,credits,amount,currency,enabled)
      values('commercial-test','test','price_fixture',1000,1000,'usd',true);
    insert into public.ai_credit_allowance_rules(key,mode,price_id,label,credits,amount,currency,enabled)
      values('browser-month','test','price_fixture_month','Verified monthly plan',1000,2000,'usd',true);
    insert into public.subscriptions(user_id,stripe_subscription_id,stripe_customer_id,status,metadata)
      values(:'owner','sub_browser','cus_browser','active','{"stripe_mode":"test"}');
    select public.bind_ai_credit_subscription(:'owner',:'owner','test','sub_browser','cus_browser',gen_random_uuid());
    select public.grant_ai_credit_allowance('test','sub_browser','cus_browser','browser-month','in_browser',now()-interval '14 days',now()+interval '16 days');
    with spent as (
      insert into public.workspace_ai_runs(id,org_id,actor_id,request_hash,task,target,prompt,tariff,max_credits,max_provider_microdollars,
        status,charged_credits,provider_microdollars,provider_cost_state,created_at,settled_at,proposal)
      select gen_random_uuid(),:'owner',:'owner',repeat('a',64),'document','{}','Previous usage','{}',125,1,
        'succeeded',125,1,'measured',now()-n*interval '1 day',now()-n*interval '1 day','Previous result'
        from generate_series(2,9) n returning id
    )
    insert into public.ai_credit_entries(run_id,lot_id,credits)
      select spent.id,grant_row.lot_id,125 from spent cross join public.ai_credit_allowance_grants grant_row where invoice_id='in_browser';`,
    { owner: ownerId, profile: JSON.stringify({ ...profile, mode: "test" }) })
}

/** Only Stripe's transport is simulated. The SDK signs/verifies a local event;
 * the actual checkout, webhook, order store, reservation and conversation
 * functions read/write a single disposable Postgres database. */
export async function startCommercialBrowserFixture() {
  const key = "commercialFixture_" + randomUUID()
  let vite
  try {
    const sql = startCommercialDatabase()
    installChatCanvasDependencies(sql)
    sql(read("supabase/migrations/20261115180000_workspace_ai_managed_conversation.sql"))
    seedExhaustedWallet(sql)
    const allowed = new Set(["read_workspace_ai_account", "read_ai_credit_purchases", "prepare_ai_credit_purchase", "bind_ai_credit_checkout",
      "read_ai_credit_purchase_order", "fulfill_ai_credit_purchase", "record_ai_credit_payment_restriction", "manage_workspace_ai_conversation"])
    function rpc(name, args) {
      if (!allowed.has(name) || Object.keys(args).some(field => !/^p_[a-z_]+$/.test(field))) throw new Error("Unexpected fixture RPC")
      const parameters = Object.keys(args).map(field => field + " => :'"+field+"'").join(",")
      const values = Object.fromEntries(Object.entries(args).map(([field,value]) => [field, typeof value === "object" ? JSON.stringify(value) : value]))
      const raw = sql(claims + "select to_jsonb(public." + name + "(" + parameters + "));", values)
      return raw ? JSON.parse(raw) : null
    }
    globalThis[key] = (name, args) => ({ data: rpc(name,args), error: null })
    vite = await createServer({ configFile: false, logLevel: "error", appType: "custom", server: { middlewareMode: true, hmr: false, watch: null },
      optimizeDeps: { noDiscovery: true, include: [], entries: [] },
      resolve: { alias: [{ find: "server-only", replacement: resolve("node_modules/server-only/empty.js") }, { find: "@", replacement: resolve("src") }] },
      plugins: [{ name: "commercial-test-postgres", enforce: "pre",
        resolveId(id) {
          if (id === "server-only") return "\0commercial-server-only"
          if (id === "@/lib/supabase/admin" || id === resolve("src/lib/supabase/admin")) return "\0commercial-admin"
        },
        load(id) {
          if (id === "\0commercial-server-only") return "export {}"
          if (id === "\0commercial-admin") return "export const createSupabaseAdminClient = () => ({rpc:globalThis[" + JSON.stringify(key) + "]})"
        },
      }],
    })
    const { createCreditCheckout } = await vite.ssrLoadModule("/src/features/ai-credits/server/purchase-checkout.ts")
    const { processAiCreditPurchase } = await vite.ssrLoadModule("/src/features/ai-credits/server/purchase-webhook.ts")
    const { preparePurchase, readPurchase } = await vite.ssrLoadModule("/src/features/ai-credits/server/purchase-store.ts")
    const stripe = new Stripe("sk_test_offline", { maxNetworkRetries: 0, httpClient: { makeRequest() { throw new Error("External Stripe request in fixture") } } })
    const webhookSecret = "whsec_local_" + randomUUID()
    const who = { p_org_id: ownerId, p_actor_id: ownerId }
    const conversation = (action, id, payload) => rpc("manage_workspace_ai_conversation", { ...who, p_id: id, p_action: action, p_payload: payload })
    const identity = (id, prompt) => ({ conversationId: id, parentRunId: null, draftRevision: 0, turn: 1, configurationHash: profile.configurationHash,
      inputHash: createHash("sha256").update(prompt).digest("hex"), accessRevision: "c".repeat(64) })
    const session = (order, paid) => ({ id: "cs_" + order.id, mode: "payment", status: paid ? "complete" : "open",
      payment_status: paid ? "paid" : "unpaid", livemode: false, client_reference_id: order.id, amount_total: order.amount, currency: order.currency,
      metadata: { kind: "ai_credit_pack", order_id: order.id, organization_id: ownerId }, url: "https://checkout.stripe.com/c/pay/fixture",
      payment_intent: paid ? { id: "pi_" + order.id, amount_received: order.amount, currency: order.currency, livemode: false,
        status: "succeeded", metadata: { kind: "ai_credit_pack", order_id: order.id } } : null })
    function sdk(order,paid) {
      const empty = async () => ({ data: [], has_more: false })
      return { prices: { retrieve: async () => ({ active: true, type: "one_time", unit_amount: order.amount, currency: order.currency, livemode: false }) },
        checkout: { sessions: { create: async () => session(order,paid), retrieve: async () => session(order,paid),
          listLineItems: async () => ({ has_more: false, data: [{ quantity: 1, price: { id: order.price_id }, amount_total: order.amount }] }) } },
        disputes: { list: empty }, refunds: { list: empty } }
    }
    return {
      ownerId, organizationId: ownerId,
      readAccount: () => rpc("read_workspace_ai_account",who),
      readPurchases: () => rpc("read_ai_credit_purchases",{ ...who,p_mode:"test" }),
      async startPurchase(id, pack = "commercial-test") {
        const order = await preparePurchase({ id, orgId: ownerId, actorId: ownerId, pack, mode:"test", returnUrl:"http://localhost/workspace" })
        return createCreditCheckout(order,sdk(order,false))
      },
      async confirmPurchase(id, type = "checkout.session.completed") {
        const order = await readPurchase(id)
        const event = {
          id: `evt_${id}_${type}`,
          created: Math.floor(Date.parse(order.created_at) / 1000),
          type,
          livemode: false,
          data: { object: session(order, true) },
        }
        const payload = JSON.stringify(event)
        const signature = stripe.webhooks.generateTestHeaderString({payload,secret:webhookSecret})
        return processAiCreditPurchase(stripe.webhooks.constructEvent(payload,signature,webhookSecret),sdk(order,true),"test")
      },
      reserve(prompt, id) {
        const auth = identity(id,prompt)
        const received = conversation("reserve",id,{ ...auth,...profile, generationEnabled:true,memberBillingEnabled:true,maxCredits:10,
          conversation:{prompt,canvasId:null,targetRevision:0} })
        if (received.state === "reserved") {
          const claim = conversation("claim",id,{...auth,kind:"start",providerSessionId:null})
          if (claim.state !== "claimed") throw new Error("Missing native dispatch claim")
        }
        return received
      },
      settle(id, replyText = "Resumed saved request.") {
        const auth = conversation("read",id,{}).identity
        const bound = { providerSessionId:"session_" + id, rootTurnId:"turn_" + id }
        conversation("bind",id,{ ...auth,...bound,providerRequestId:"req_" + id,transport:"accepted" })
        return conversation("result",id,{...auth,...bound,outcome:"succeeded",replyKind:"answer",replyText,observationSequence:1,
          usage:{inputTokens:1500,cachedInputTokens:0,outputTokens:500}})
      },
      readTurns(root) {
        // Exact synthetic owner, org and managed-run scope; the domain snapshot
        // authorizes each returned answer, including the saved canvas authority.
        const rows = JSON.parse(sql("select coalesce(jsonb_agg(jsonb_build_object('id',id,'rootId',target#>>'{conversation,id}','prompt',prompt,'turn',(target#>>'{conversation,turn}')::int,'createdAt',created_at) order by created_at),'[]') from public.workspace_ai_runs where org_id=:'owner' and actor_id=:'owner' and target->>'runtime'='managed_chat'" +
          (root ? " and target#>>'{conversation,id}'=:'root'" : "") + ";",{owner:ownerId,root:root??""}))
        return rows.map(row => {
          const saved = conversation("snapshot",row.id,{})
          return {...row,status:saved.status,summary:saved.result?.summary??null,unavailable:false}
        })
      },
      async close() { try { await vite.close() } finally { delete globalThis[key]; closeCommercialDatabase() } },
    }
  } catch (error) {
    try { await vite?.close() } finally { delete globalThis[key]; closeCommercialDatabase() }
    throw error
  }
}
