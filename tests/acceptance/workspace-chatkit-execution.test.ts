import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { bridgeHeaders } from "@/features/workspace-ai/server/chatkit-bridge"
import { executeChatKitTurn } from "@/features/workspace-ai/server/chatkit-execution"
import { handleWorkspaceChatKit } from "@/features/workspace-ai/server/chatkit"
import { ID, WORKSPACE } from "./fixtures/particle-fixtures"

const mocks = vi.hoisted(() => ({
  history: vi.fn(),
  nextTurn: vi.fn(),
  context: vi.fn(),
  execute: vi.fn(),
  contextLabels: vi.fn(),
  attachment: vi.fn(),
}))

vi.mock("@/features/workspace-ai/conversation-actions", () => ({
  getWorkspaceConversation: mocks.history,
  prepareWorkspaceConversationTurn: mocks.nextTurn,
}))
vi.mock("@/features/workspace-ai/server/research-context", () => ({ loadResearchContext: mocks.context }))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ rpc: mocks.attachment }) }))
vi.mock("@/features/workspace-ai/server/research-run", () => ({ executeWorkspaceResearch: mocks.execute }))
vi.mock("@/features/workspace-ai/server/composer-context", () => ({ resolveComposerContextLabels: mocks.contextLabels }))
vi.mock("@/features/workspace-ai/server/bounded-responses-chat", () => ({
  boundedResponsesSelected: () => process.env.WORKSPACE_AI_CHAT_BACKEND === "bounded_responses",
  boundedResponsesDeployment: () => ({ maxCredits: 15, tariff: { version: "responses-plain-gpt5mini-v1" } }),
}))

const actor = ID(90)
const scope = { mode: "new_objective", organizationId: WORKSPACE, canvasId: ID(91), revision: 0 }

async function request(root: string | null = null) {
  const body = JSON.stringify({
    actor, scope, root, run: ID(92), managedOnly: true,
    prompt: "Which room hosts the board workshop?",
    quote: { maximumCredits: 1, tariffVersion: "managed-native-chat-staging-v1", billingMode: "staging_allowance" },
    context: [{ id: "document:native-guide", revision: "2026-11-23T10:00:00.000Z" }],
  })
  return new Request("http://localhost:3190/api/internal/workspace-chatkit/execute", {
    method: "POST", body, headers: await bridgeHeaders("execute", body, ""),
  })
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv("WORKSPACE_CHATKIT_BRIDGE_KEY", "f".repeat(64))
  mocks.context.mockResolvedValue({ user: { id: actor } })
})
afterEach(() => vi.unstubAllEnvs())

describe("native source recovery through the custom chat transport", () => {
  it("rejects a stale picker revision before forwarding the chat turn", async () => {
    mocks.contextLabels.mockResolvedValue([])
    const origin = "http://localhost:3190"
    const reply = await handleWorkspaceChatKit(new Request(origin + "/api/workspace-ai/chatkit", {
      method: "POST",
      headers: { origin, "x-chat-scope": JSON.stringify(scope), "x-chat-client": "managed", "x-chat-run": ID(92) },
      body: JSON.stringify({ type: "threads.create", params: { input: {
        content: [{ type: "input_text", text: "Which room hosts the board workshop?" },
          { type: "input_tag", id: "document:native-guide", data: { revision: "2026-11-23T10:00:00.000Z" } }],
        attachments: [],
      } } }),
    }))
    expect(reply.status).toBe(409)
    expect(await reply.json()).toMatchObject({ failure: { code: "sources_changed" } })
    expect(mocks.contextLabels).toHaveBeenCalledWith(
      { user: { id: actor } }, [{ id: "document:native-guide", revision: "2026-11-23T10:00:00.000Z" }],
    )
  })

  it("passes a confirmed stale source rejection to chat without a saved turn", async () => {
    mocks.execute.mockResolvedValue(Response.json({ reserved: false, failure: { code: "sources_changed" } }, { status: 409 }))
    const reply = await executeChatKitTurn(await request())
    expect(reply.headers.get("content-type")).toContain("application/x-ndjson")
    expect(await reply.text()).toBe('{"admissionDenied":"sources_changed"}\n')
  })

  it("keeps a possibly reserved turn in recovery", async () => {
    mocks.execute.mockResolvedValue(Response.json({ reserved: true, failure: { code: "sources_changed" } }, { status: 409 }))
    const reply = await executeChatKitTurn(await request())
    expect(await reply.text()).toBe('{"error":true}\n')
  })

  it("continues a managed chat at its saved revision after an unrelated canvas change", async () => {
    const root = ID(93), saved = { ...scope, revision: 24 }
    mocks.history.mockResolvedValue({ turns: [{ id: root, rootId: root, target: saved, unavailable: false, managedChat: true }] })
    const result = { target: saved, runId: ID(92), responseKind: "answer", title: "Budget", summary: "Your budget is ready.",
      questions: [], decisions: [], items: [], sources: [], dependencies: { version: 1, contextFingerprint: "a".repeat(64), records: [] } }
    mocks.execute.mockResolvedValue(Response.json({ run: { version: 1, id: ID(92), status: "succeeded", credits: 0,
      result, resultRevision: 1, applicability: "read_only" } }))
    const reply = await executeChatKitTurn(await request(root))
    expect(JSON.parse(await reply.text())).toMatchObject({ answer: result.summary })
    expect(mocks.context).toHaveBeenCalledWith(scope, false)
    expect(mocks.nextTurn).not.toHaveBeenCalled()
    expect(mocks.execute).toHaveBeenCalledTimes(1)
    const forwarded: Request = mocks.execute.mock.calls[0][0]
    expect(await forwarded.json()).toMatchObject({ target: saved, parentRunId: root, id: ID(92) })
  })

  it("refuses a managed parent from a different canvas before dispatch", async () => {
    const root = ID(93)
    mocks.history.mockResolvedValue({ turns: [{ id: root, rootId: root, target: { ...scope, canvasId: ID(94) }, managedChat: true }] })
    expect(await (await executeChatKitTurn(await request(root))).text()).toBe('{"admissionDenied":"conversation_changed"}\n')
    expect(mocks.execute).not.toHaveBeenCalled()
  })

  it("reports a failed plan preflight as an unsent message", async () => {
    const root = ID(93)
    mocks.history.mockResolvedValue({ turns: [{ id: root, rootId: root, applied: true, managedChat: true }] })
    mocks.nextTurn.mockResolvedValue({ error: "Plan changed" })
    expect(await (await executeChatKitTurn(await request(root))).text()).toBe('{"admissionDenied":"conversation_changed"}\n')
    expect(mocks.execute).not.toHaveBeenCalled()
  })

  it("refuses an unavailable parent before trying to start or reserve research", async () => {
    const root = ID(93)
    mocks.history.mockResolvedValue({ turns: [{ id: root, unavailable: true }] })
    const reply = await executeChatKitTurn(await request(root))
    expect(await reply.text()).toBe('{"admissionDenied":"conversation_changed"}\n')
    expect(mocks.history).toHaveBeenCalledWith(scope, root)
    expect(mocks.nextTurn).not.toHaveBeenCalled()
    expect(mocks.execute).not.toHaveBeenCalled()
  })
})

it("forwards only the authorized CSV reference through signed chat execution", async () => {
  vi.stubEnv("WORKSPACE_AI_MANAGED_CHAT_ATTACHMENTS", "1")
  vi.stubEnv("WORKSPACE_CHATKIT_SERVICE_URL", "https://service.test")
  const origin = "http://localhost:3190", run = ID(92)
  const question = "How much did we spend on Outreach?"
  const reference = { id: ID(96), revision: ID(97) }
  const file = { name: "budget.csv", content: "Category,USD\nOutreach,0.10\nOutreach,0.20" }
  mocks.context.mockResolvedValue({ user: { id: actor }, target: scope, canvasId: scope.canvasId })
  mocks.attachment.mockResolvedValue({ data: file, error: null })
  const forward = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("ok"))
  try {
    const send = (attachments: typeof reference[], text: string) => handleWorkspaceChatKit(new Request(origin + "/api/workspace-ai/chatkit", {
      method: "POST", headers: { origin, "x-chat-client": "managed", "x-chat-upload-scope": run, "x-chat-scope": JSON.stringify(scope),
        "x-chat-run": run, "x-chat-quote": JSON.stringify({ maximumCredits: 1, tariffVersion: "fixture" }) },
      body: JSON.stringify({ type: "threads.create", params: { input: { attachments, content: [{ type: "input_text", text }] } } }),
    }))
    expect((await send([reference], question)).ok).toBe(true)
    const turn = JSON.parse(String(forward.mock.calls[0][1]?.body)).turn
    expect(turn.uploadedBudget).toEqual({ reference, question })
    expect(JSON.parse(turn.prompt)).toEqual({ message: question, attachedText: file })

    expect((await send([], turn.prompt)).ok).toBe(true)
    expect(JSON.parse(String(forward.mock.calls[1][1]?.body)).turn.uploadedBudget).toBeUndefined()

    const body = JSON.stringify(turn)
    mocks.execute.mockResolvedValue(Response.json({ reserved: false, failure: { code: "sources_changed" } }, { status: 409 }))
    const execution = await executeChatKitTurn(new Request(origin + "/api/internal/workspace-chatkit/execute", {
      method: "POST", body, headers: await bridgeHeaders("execute", body, ""),
    }))
    expect(await execution.text()).toBe('{"admissionDenied":"sources_changed"}\n')
    expect(mocks.execute.mock.calls[0][4]).toEqual({ reference, question, root: null, actorId: actor })
  } finally { forward.mockRestore() }
})

describe("bounded Responses through the same custom chat bridge", () => {
  it.each(["file", "source"])("rejects a %s at ingress before checking the attachment or source", async kind => {
    vi.stubEnv("WORKSPACE_AI_CHAT_BACKEND", "bounded_responses")
    const origin = "http://localhost:3190"
    const reply = await handleWorkspaceChatKit(new Request(origin + "/api/workspace-ai/chatkit", {
      method: "POST",
      headers: { origin, "x-chat-scope": JSON.stringify(scope), "x-chat-client": "managed", "x-chat-run": ID(92),
        "x-chat-quote": JSON.stringify({ maximumCredits: 15, tariffVersion: "responses-plain-gpt5mini-v1" }) },
      body: JSON.stringify({ type: "threads.create", params: { input: {
        content: [{ type: "input_text", text: "Hello" },
          ...(kind === "source" ? [{ type: "input_tag", id: "document:native-guide", data: {} }] : [])],
        attachments: kind === "file" ? [{ id: ID(93), revision: ID(94) }] : [],
      } } }),
    }))
    expect(reply.status).toBe(409)
    expect(await reply.json()).toMatchObject({ error: "Remove attached files and selected sources before sending this message." })
    expect(mocks.context).not.toHaveBeenCalled()
    expect(mocks.contextLabels).not.toHaveBeenCalled()
  })

  it("passes the existing credit denial from signed execution without a new send", async () => {
    vi.stubEnv("WORKSPACE_AI_CHAT_BACKEND", "bounded_responses")
    mocks.execute.mockResolvedValue(Response.json({ reserved: false, failure: { code: "credits_unavailable" } }, { status: 409 }))
    const body = JSON.stringify({
      actor, scope, root: ID(93), run: ID(92), managedOnly: true, prompt: "Hello",
      quote: { maximumCredits: 15, tariffVersion: "responses-plain-gpt5mini-v1" },
    })
    mocks.history.mockResolvedValue({ turns: [{ id: ID(95), unavailable: false }] })
    const reply = await executeChatKitTurn(new Request("http://localhost:3190/api/internal/workspace-chatkit/execute", {
      method: "POST", body, headers: await bridgeHeaders("execute", body, ""),
    }))
    expect(await reply.text()).toBe('{"admissionDenied":"credits_unavailable"}\n')
    expect(mocks.nextTurn).not.toHaveBeenCalled()
    expect(mocks.execute).toHaveBeenCalledTimes(1)
    const forwarded = mocks.execute.mock.calls[0][0] as Request
    expect(forwarded.headers.get("x-managed-only")).toBe("1")
    expect(await forwarded.json()).toMatchObject({ id: ID(92), parentRunId: ID(95), target: scope, prompt: "Hello" })
  })
})
