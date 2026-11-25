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
}))

vi.mock("@/features/workspace-ai/conversation-actions", () => ({
  getWorkspaceConversation: mocks.history,
  prepareWorkspaceConversationTurn: mocks.nextTurn,
}))
vi.mock("@/features/workspace-ai/server/research-context", () => ({ loadResearchContext: mocks.context }))
vi.mock("@/features/workspace-ai/server/research-run", () => ({ executeWorkspaceResearch: mocks.execute }))
vi.mock("@/features/workspace-ai/server/composer-context", () => ({ resolveComposerContextLabels: mocks.contextLabels }))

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
