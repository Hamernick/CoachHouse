import { execFileSync } from "node:child_process"
import { statSync } from "node:fs"
import { isAbsolute, join } from "node:path"
import { createHmac } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { ResearchContext } from "@/features/workspace-ai/server/research-context"
import type { ResearchRequest } from "@/features/workspace-ai/research-types"

vi.mock("server-only", () => ({}))
vi.mock("@/features/workspace-ai/server", async () => {
  const { handleBoundedResponsesWebhook } = await import("@/features/workspace-ai/server/bounded-responses-webhook")
  return { handleBoundedResponsesWebhook }
})
const rpc = vi.hoisted(() => vi.fn())
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ rpc }) }))
vi.mock("@/features/workspace-ai/server/research-canvas-access", () => ({ assertResearchCanvasAccess: vi.fn() }))

const fixturePsql = process.env.BOUNDED_RESPONSES_FIXTURE_PSQL
const fixtureRunId = process.env.BOUNDED_RESPONSES_FIXTURE_RUN ?? "10000000-0000-4000-8000-000000000001"
const organizationId = process.env.BOUNDED_RESPONSES_FIXTURE_ACTOR ?? "10000000-0000-4000-8000-000000000002"
const actorId = process.env.BOUNDED_RESPONSES_FIXTURE_ACTOR ?? "10000000-0000-4000-8000-000000000003"
const canvasId = fixturePsql ? null : "10000000-0000-4000-8000-000000000004"
const project = process.env.BOUNDED_RESPONSES_FIXTURE_PROJECT ?? "proj_bounded_fixture"
const secretBytes = Buffer.from("local-only-synthetic-webhook-key")
const secret = `whsec_${secretBytes.toString("base64")}`
const target = { mode: "new_objective", organizationId, canvasId, revision: 0 } as const
const input: ResearchRequest = { id: fixtureRunId, target, prompt: "Say hello.", maximumCredits: 15,
  tariffVersion: "responses-plain-gpt5mini-v1", skill: "planning" }
const context = { user: { id: actorId }, target, canvasId } as ResearchContext
const conversation = { id: fixtureRunId, parentId: null, turn: 1, draftRevision: 0 }

function webhook(providerResponseId: string, valid = true) {
  const id = "wh_bounded_fixture"
  const body = JSON.stringify({ id: "evt_bounded_fixture", object: "event", created_at: 1, type: "response.completed",
    data: { id: providerResponseId } })
  const timestamp = String(Math.floor(Date.now() / 1000))
  const mac = createHmac("sha256", valid ? secretBytes : "invalid-signing-key").update(`${id}.${timestamp}.${body}`).digest("base64")
  return new Request("http://localhost:3190/api/webhooks/openai", { method: "POST", body,
    headers: { "webhook-id": id, "webhook-timestamp": timestamp, "webhook-signature": `v1,${mac}` } })
}

const literal = (value: string | null) => value === null ? "null" : "'" + value.replaceAll("'", "''") + "'"

function openDisposableLedger() {
  const socket = process.env.BOUNDED_RESPONSES_FIXTURE_SOCKET
  const port = process.env.BOUNDED_RESPONSES_FIXTURE_PORT
  if (!fixturePsql || !isAbsolute(fixturePsql) || !socket || !isAbsolute(socket) || !port || !/^\d{1,5}$/.test(port)
    || !statSync(join(socket, `.s.PGSQL.${port}`)).isSocket()) throw new Error("Disposable PostgreSQL socket required.")
  const psql = fixturePsql
  const socketPath = socket
  const databasePort = port
  function query(sql: string) {
    return execFileSync(psql, ["-h", socketPath, "-p", databasePort, "-U", "postgres", "-d", "commercial_ai",
      "-XAtq", "-v", "ON_ERROR_STOP=1"], { input: sql, encoding: "utf8", timeout: 5000 }).trim()
  }
  if (query("select current_setting('coach_house.bounded_responses_test',true);") !== "isolated-only")
    throw new Error("Disposable PostgreSQL fixture marker required.")
  return query
}

function readLedger(query: (sql: string) => string, runId: string) {
  return JSON.parse(query(`select jsonb_build_object(
    'available', 1000 - coalesce((select sum(credits) from public.ai_credit_entries where run_id=${literal(runId)}),0)
      - coalesce((select sum(h.credits) from public.ai_credit_reservations h join public.workspace_ai_runs r on r.id=h.run_id
          where r.id=${literal(runId)} and r.settled_at is null),0),
    'settlements', (select count(*) from public.workspace_ai_result_receipts where run_id=${literal(runId)}),
    'debitRows', (select count(*) from public.ai_credit_entries where run_id=${literal(runId)}),
    'run', (select jsonb_build_object('bound', max_provider_microdollars, 'tariff', tariff->>'version', 'status', status, 'cost', provider_microdollars, 'charge', charged_credits,
      'providerResponseId', provider_response_id, 'answer', conversation_messages#>>'{1,parts,0,text}')
      from public.workspace_ai_runs where id=${literal(runId)}));`))
}

beforeEach(() => {
  vi.stubEnv("WORKSPACE_AI_CHAT_BACKEND", "bounded_responses")
  vi.stubEnv("WORKSPACE_AI_BOUNDED_RESPONSES_ENABLED", "1")
  vi.stubEnv("WORKSPACE_AI_BOUNDED_RESPONSES_STRIPE_MODE", "test")
  vi.stubEnv("OPENAI_BOUNDED_RESPONSES_WEBHOOK_SECRET", secret)
  vi.stubEnv("OPENAI_PROJECT_ID", project)
  vi.stubEnv("OPENAI_API_KEY", "synthetic-only")
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  rpc.mockReset()
})

describe("bounded private chat Memory", () => {
  it.skipIf(!fixturePsql)("includes current Memory on the SDK wire and drops derived history after deletion", async () => {
    const query = openDisposableLedger()
    const owner = process.env.BOUNDED_MEMORY_FIXTURE_ACTOR!
    const privateTarget = { ...target, organizationId: owner }
    const model = "gpt-5-mini-2025-08-07"
    const memoryRow = "ac460000-0000-4000-8000-000000000001"
    const runId = (n: number) => "ab460000-0000-4000-8000-" + String(n).padStart(12, "0")
    vi.stubEnv("WORKSPACE_AI_PERSONAL_MEMORY_ENABLED", "1")
    vi.stubEnv("WORKSPACE_AI_ORGANIZATION_MEMORY_ENABLED", "1")
    query(`update public.ai_credit_policy set enabled=true, daily_provider_microdollars=1000000,
      bounded_responses_profile=public.workspace_bounded_chat_profile(${literal(project)},'test') where id;`)

    type MemoryRPC = "manage_personal_workspace_memory" | "manage_organization_workspace_memory"
    const userRPC = (name: MemoryRPC, args: Record<string, string | number | boolean | null>) => {
      if (!["manage_personal_workspace_memory", "manage_organization_workspace_memory"].includes(name)) throw Error("Unexpected Memory RPC")
      const sqlArgs = ["p_org_id", "p_action", "p_revision", "p_entry_id", "p_value", "p_enabled"]
        .map(key => literal(args[key] == null ? null : String(args[key])))
      const data = query(`begin; set local request.jwt.claim.role='authenticated'; set local request.jwt.claim.sub=${literal(owner)};
        set local role authenticated; select public.${name}(${sqlArgs.join(",")}); commit;`)
      return { data: JSON.parse(data), error: null }
    }
    const memory = (name: MemoryRPC, action: string, revision: number, value: string | null = null) => userRPC(name, {
      p_org_id: owner, p_action: action, p_revision: revision, p_entry_id: memoryRow,
      p_value: value, p_enabled: action === "enable",
    }).data
    const personal = "manage_personal_workspace_memory", shared = "manage_organization_workspace_memory"
    memory(personal, "enable", 0)
    for (const [phase, state] of [["prepare", "reserved"], ["save", "succeeded"]]) {
      const receipt = JSON.parse(query(`begin; set local request.jwt.claim.role='authenticated'; set local request.jwt.claim.sub=${literal(owner)};
        set local role authenticated; select public.conversational_memory_turn(${literal(phase)},${literal(memoryRow)},${literal(owner)},null,0,null,
        'personal','Use violet labels',repeat('4',64)); commit;`))
      expect(receipt.state).toBe(state)
    }
    memory(shared, "enable", 0)
    memory(shared, "save", 1, "Group programs by county")
    const privateContext = { ...context, target: privateTarget, user: { id: owner }, activeOrg: { orgId: owner }, supabase: { rpc: userRPC } } as unknown as ResearchContext
    let deleteAtClaim = false
    rpc.mockImplementation(async (name, args) => {
      expect(name).toBe("manage_workspace_bounded_chat")
      if (deleteAtClaim && args.p_action === "claim") memory(shared, "clear", 5)
      const headers = JSON.stringify(args.p_actor_id ? { "x-coach-house-actor-id": args.p_actor_id } : {})
      const data = query(`begin; set local request.jwt.claim.role='service_role'; set local request.headers=${literal(headers)};
        set local role service_role; select public.manage_workspace_bounded_chat(${literal(args.p_action)},${literal(args.p_id)},
        ${literal(args.p_org_id)},${literal(args.p_actor_id)},${literal(JSON.stringify(args.p_payload))}); commit;`)
      return { data: JSON.parse(data), error: null }
    })
    const wires: { input: { role: string; content: string }[]; metadata: { coach_house_run_id: string; coach_house_request_hash: string; coach_house_nonce: string } }[] = []
    vi.stubGlobal("fetch", vi.fn(async (resource: string | URL | Request, options?: RequestInit) => {
      const req = new Request(resource, options)
      expect(req.method).toBe("POST")
      expect(req.url).toBe("https://api.openai.com/v1/responses")
      const body = await req.json()
      expect(body).toMatchObject({ model, tools: [], max_output_tokens: 2048, truncation: "disabled" })
      wires.push(body)
      return Response.json({ ...body, object: "response", id: "resp_memory" + wires.length, status: "queued", output: [] })
    }))
    const chat = await import("@/features/workspace-ai/server/bounded-responses-chat")
    const send = async (turn: number, historyMemory?: { personal?: number; organization?: number }) => {
      const parentId = turn > 1 ? runId(turn - 1) : memoryRow
      return chat.startBoundedResponsesChat({ context: privateContext, input: { ...input,
        target: privateTarget, id: runId(turn), ...(parentId ? { parentRunId: parentId } : {}) },
        conversation: { id: memoryRow, parentId, turn: turn + 1, draftRevision: 0 }, historyMemory,
        history: turn > 1 ? [{ role: "user", text: "Prior question" }, { role: "assistant", text: "Prior sensitive answer" }] : [] })
    }
    const settle = async () => {
      const meta = wires.at(-1)!.metadata
      return chat.settleBoundedResponsesReceipt(project, { state: "terminal", runId: meta.coach_house_run_id, requestHash: meta.coach_house_request_hash,
        correlationNonce: meta.coach_house_nonce, responseId: "resp_memory" + wires.length, providerModel: model, providerStatus: "completed",
        replyText: "Prior sensitive answer", usage: { inputTokens: 1200, cachedInputTokens: 0, outputTokens: 20 } })
    }
    expect(await send(1)).toMatchObject({ state: "pending" })
    expect(wires[0].input.map(m => m.role)).toEqual(["user","user"])
    expect(JSON.parse(wires[0].input[0].content)).toEqual({ savedPreferences: { personal: ["Use violet labels"], organization: ["Group programs by county"] } })
    expect(wires[0].input[1].content).toBe(input.prompt)
    const original = JSON.parse(query(`select jsonb_build_object('target',target,'prompt',prompt,'usage',usage,'hold',max_credits,'bound',max_provider_microdollars) from public.workspace_ai_runs where id=${literal(runId(1))}`))
    expect(original).toMatchObject({ target: { boundedMemoryRevisions: { personal: 2, organization: 2 } }, prompt: input.prompt, hold: 15, bound: 72096 })
    expect(JSON.stringify(original)).not.toContain("Use violet labels")
    expect(await settle()).toBe("settled")
    expect(await settle()).toBe("settled")
    expect(userRPC(personal, { p_org_id: owner, p_action: "enable", p_revision: 2, p_enabled: false }).data)
      .toMatchObject({ enabled: false, entries: [{ value: "Use violet labels" }] })
    expect(await send(2, { personal: 2, organization: 2 })).toMatchObject({ state: "pending" })
    expect(wires[1].input).toEqual([{ role: "user", content: JSON.stringify({ savedPreferences: { organization: ["Group programs by county"] } }) },
      { role: "user", content: input.prompt }])
    expect(await settle()).toBe("settled")
    expect(memory(personal, "delete", 3)).toMatchObject({ enabled: false, entries: [] })
    expect(memory(personal, "enable", 4)).toMatchObject({ enabled: true, entries: [] })
    memory(shared, "clear", 2)
    expect(await send(3, { organization: 2 })).toMatchObject({ state: "pending" })
    expect(wires[2].input).toEqual([{ role: "user", content: input.prompt }])
    expect(await settle()).toBe("settled")
    memory(shared, "enable", 3)
    memory(shared, "save", 4, "Use short paragraphs")
    deleteAtClaim = true
    expect(await send(4)).toMatchObject({ state: "unknown" })
    expect(wires).toHaveLength(3)
    expect(JSON.parse(query(`select jsonb_build_object('status',status,'charge',charged_credits,'settled',settled_at is not null) from public.workspace_ai_runs where id=${literal(runId(4))}`)))
      .toEqual({ status: "canceled", charge: 0, settled: true })
  })
})

describe("bounded plain chat recovery", () => {
  it.each([
    { profileId: "responses-plain-gpt5mini-v1", model: "gpt-5-mini-2025-08-07", effort: "minimal", hold: 15, bound: 72096, cost: 422, suffix: "4" },
    { profileId: "responses-plain-gpt54mini-v1", model: "gpt-5.4-mini-2026-03-17", effort: "none", hold: 43, bound: 213216, cost: 1114, suffix: "7" },
  ])("recovers an accepted but wholly lost $model create from its original tariff after restart", async (profile) => {
    const successor = profile.suffix === "7"
    const runId = fixtureRunId.slice(0, -1) + profile.suffix
    const providerResponseId = successor ? "resp_bounded_successor" : "resp_bounded_fixture"
    const requestInput = { ...input, id: runId, tariffVersion: profile.profileId, maximumCredits: profile.hold }
    const selectedConversation = { ...conversation, id: runId }
    vi.stubEnv("WORKSPACE_AI_BOUNDED_RESPONSES_PROFILE", successor ? profile.profileId : undefined)
    const http: { method: string; url: string }[] = []
    let submitted: Record<string, unknown> | undefined, reserve: Record<string, unknown> | undefined
    let usagePresent = false, hold = 0, credits = 1000, settlements = 0
    const query = fixturePsql ? openDisposableLedger() : null
    if (query) query(`update public.ai_credit_policy set bounded_responses_profile =
      public.workspace_bounded_chat_profile(${literal(project)}, 'test', ${literal(profile.profileId)}) where id;`)
    const facts = () => query ? readLedger(query, runId) : { available: credits - hold, settlements }
    const calls: string[] = []
    vi.stubGlobal("fetch", vi.fn(async (resource: string | URL | Request, options?: RequestInit) => {
      const request = new Request(resource, options)
      http.push({ method: request.method, url: request.url })
      expect(request.headers.get("OpenAI-Project")).toBe(project)
      if (request.method === "POST" && request.url.endsWith("/responses")) {
        expect(request.headers.get("X-Client-Request-Id")).toBe(runId)
        submitted = await request.json()
        expect(submitted).toMatchObject({ model: profile.model, reasoning: { effort: profile.effort }, max_output_tokens: 2048 })
        throw new TypeError("Synthetic connection loss after provider acceptance")
      }
      if (request.method !== "GET" || !request.url.includes(`/responses/${providerResponseId}`) || !submitted) throw new Error("Unexpected fetch")
      return Response.json({ object: "response", id: providerResponseId, model: submitted.model,
        service_tier: "default", max_output_tokens: 2048, tools: [], tool_choice: "none", parallel_tool_calls: false,
        truncation: "disabled", background: true, store: true, metadata: submitted.metadata, status: "completed",
        output: [{ type: "message", id: "msg_fixture", role: "assistant", status: "completed",
          content: [{ type: "output_text", text: "Hello.", annotations: [] }] }],
        usage: usagePresent ? { input_tokens: 1000, input_tokens_details: { cached_tokens: 128 }, output_tokens: 100, total_tokens: 1100 } : null })
    }))
    // Standard Vitest runs use a controlled ledger. The dedicated disposable
    // runner executes the exact same application calls against PostgreSQL.
    rpc.mockImplementation(async (name, args) => {
      expect(name).toBe("manage_workspace_bounded_chat")
      expect(args.p_id).toBe(runId)
      calls.push(args.p_action)
      if (query) {
        const headers = JSON.stringify(args.p_actor_id ? { "x-coach-house-actor-id": args.p_actor_id } : {})
        const data = query(`begin; set local request.jwt.claim.role='service_role'; set local request.jwt.claims='{"role":"service_role"}';
          set local request.headers=${literal(headers)}; set local role service_role;
          select public.manage_workspace_bounded_chat(${literal(args.p_action)},${literal(args.p_id)},${literal(args.p_org_id)},
            ${literal(args.p_actor_id)},${literal(JSON.stringify(args.p_payload))}::jsonb); commit;`)
        return { data: JSON.parse(data), error: null }
      }
      const reply = (state: string, extra = {}) => ({ data: { state, runId, ...extra }, error: null })
      if (args.p_action === "reserve") {
        expect(args.p_org_id).toBe(organizationId)
        expect(args.p_actor_id).toBe(actorId)
        if (reserve) return reply("existing")
        expect(args.p_payload.profile).toMatchObject({ maxCredits: profile.hold, maximumProviderExposureMicrodollars: profile.bound })
        reserve = args.p_payload
        hold = profile.hold
        return reply("reserved")
      }
      if (args.p_action === "claim") return reply("claimed", { dispatch: true })
      if (args.p_action === "unknown") return reply("pending")
      expect(args.p_action).toBe("settle")
      expect(args.p_org_id).toBeNull()
      expect(args.p_actor_id).toBeNull()
      expect(args.p_payload).toMatchObject({
        providerProjectId: project, requestHash: reserve?.requestHash, correlationNonce: reserve?.correlationNonce,
        providerResponseId, providerStatus: "completed", outputText: "Hello.",
        inputTokens: usagePresent ? 1000 : null, cachedInputTokens: usagePresent ? 128 : null, outputTokens: usagePresent ? 100 : null,
      })
      if (!usagePresent) return reply("pending")
      if (settlements === 0) { settlements += 1; credits -= 1; hold = 0 }
      return reply("settled")
    })

    const chat = await import("@/features/workspace-ai/server/bounded-responses-chat")
    expect(await chat.startBoundedResponsesChat({ context, input: requestInput, conversation: selectedConversation })).toEqual({ state: "unknown", runId })
    expect(calls).toEqual(["reserve", "claim", "unknown"])
    expect(facts()).toMatchObject({ available: 1000 - profile.hold, settlements: 0 })
    if (query) expect(facts()).toMatchObject({ debitRows: 0, run: { status: "reconciling", providerResponseId: null, bound: profile.bound, tariff: profile.profileId } })
    expect(http).toHaveLength(1)

    // Simulate a fresh app instance with generation switched off. Only the
    // previously persisted ledger and provider's original request survive.
    vi.resetModules()
    vi.stubEnv("WORKSPACE_AI_BOUNDED_RESPONSES_PROFILE", successor ? "responses-plain-gpt5mini-v1" : "responses-plain-gpt54mini-v1")
    if (query) query(`update public.ai_credit_policy set bounded_responses_profile = null where id;`)
    vi.stubEnv("WORKSPACE_AI_BOUNDED_RESPONSES_ENABLED", "0")
    const { POST } = await import("@/app/api/webhooks/openai/route")
    expect((await POST(webhook(providerResponseId, false))).status).toBe(400)
    expect(http).toHaveLength(1)
    expect((await POST(webhook(providerResponseId))).status).toBe(503)
    expect(facts()).toMatchObject({ available: 1000 - profile.hold, settlements: 0 })

    usagePresent = true
    expect((await POST(webhook(providerResponseId))).status).toBe(204)
    expect((await POST(webhook(providerResponseId))).status).toBe(204)
    expect(http.map(call => call.method)).toEqual(["POST", "GET", "GET", "GET"])
    expect(http.slice(1).every(call => call.url.includes(`/responses/${providerResponseId}`))).toBe(true)
    expect(calls).toEqual(["reserve", "claim", "unknown", "settle", "settle", "settle"])
    expect(facts()).toMatchObject({ available: 999, settlements: 1 })
    if (query) {
      const actual = facts()
      expect(actual).toMatchObject({ debitRows: 1, run: { status: "succeeded", cost: profile.cost, charge: 1,
        providerResponseId, answer: "Hello." } })
      console.log("[bounded-responses] Signed restart recovery and independent SQL readback.", JSON.stringify(actual))
    } else expect(hold).toBe(0)
  })

  it("preserves existing Stop before the bounded ledger migration is available", async () => {
    const { stopBoundedResponsesChat } = await import("@/features/workspace-ai/server/bounded-responses-chat")
    const fetch = vi.fn()
    vi.stubGlobal("fetch", fetch)
    rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202" } })
      .mockResolvedValueOnce({ data: null, error: { code: "42501" } })
    expect(await stopBoundedResponsesChat({ runId: fixtureRunId, organizationId, actorId })).toBe("not_bounded")
    expect(await stopBoundedResponsesChat({ runId: fixtureRunId, organizationId, actorId })).toBe("unknown")
    expect(fetch).not.toHaveBeenCalled()
  })

  it("does not reserve when disabled and does not submit if atomic admission denies capacity", async () => {
    const { boundedResponsesDeployment, startBoundedResponsesChat } = await import("@/features/workspace-ai/server/bounded-responses-chat")
    const fetch = vi.fn()
    vi.stubGlobal("fetch", fetch)
    vi.stubEnv("WORKSPACE_AI_BOUNDED_RESPONSES_ENABLED", undefined)
    expect(boundedResponsesDeployment()).toBeNull()
    expect(await startBoundedResponsesChat({ context, input, conversation })).toEqual({ state: "denied", runId: fixtureRunId, reason: "ai_disabled" })
    expect(rpc).not.toHaveBeenCalled()
    vi.stubEnv("WORKSPACE_AI_BOUNDED_RESPONSES_ENABLED", "1")
    vi.stubEnv("WORKSPACE_AI_BOUNDED_RESPONSES_PROFILE", "typo")
    expect(boundedResponsesDeployment()).toBeNull()
    vi.stubEnv("WORKSPACE_AI_BOUNDED_RESPONSES_PROFILE", undefined)
    rpc.mockResolvedValue({ data: { state: "denied", runId: fixtureRunId, reason: "capacity_busy" }, error: null })
    expect(await startBoundedResponsesChat({ context, input, conversation })).toEqual({ state: "denied", runId: fixtureRunId, reason: "capacity_busy" })
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(fetch).not.toHaveBeenCalled()
  })
})
