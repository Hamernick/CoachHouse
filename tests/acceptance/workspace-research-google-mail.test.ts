import { beforeEach, afterEach, describe, expect, it, vi } from "vitest"
const mocks = vi.hoisted(() => ({ identity: vi.fn(), search: vi.fn(), read: vi.fn(), create: vi.fn(), execute: vi.fn(), revalidate: vi.fn(), dependencies: vi.fn(), sources: new Map() }))
vi.mock("@/features/google-mail/server", () => ({ getMailIdentity: mocks.identity, searchMail: mocks.search, readMail: mocks.read }))
vi.mock("openai", () => ({ default: class { responses = { create: mocks.create } } }))
vi.mock("@/lib/env", async importOriginal => {
  const actual = await importOriginal<typeof import("@/lib/env")>()
  return { ...actual, env: { ...actual.env, GOOGLE_MAIL_ENABLED: "true" } }
})
vi.mock("@/features/workspace-ai/server/knowledge-tools", () => ({ createKnowledgeTools: () => ({ execute: mocks.execute, revalidate: mocks.revalidate, dependencies: mocks.dependencies, sources: mocks.sources, evidence: () => [] }) }))
import { assertResearchSourcesAccessible } from "@/features/workspace-ai/server/research-result-access"
import { createHash } from "node:crypto"
import { createResearchGoogleMailTools, assertResearchGoogleMailCurrent, assertResearchGoogleMailResult } from "@/features/workspace-ai/server/research-google-mail"
import { mergeResearchGoogleMailDependencies } from "@/features/workspace-ai/lib/research-google-mail-contract"
import { mergeConversationDependencies } from "@/features/workspace-ai/lib/research-conversation"
import { researchResultSchema } from "@/features/workspace-ai/research-types"
import { researchProviderRequest } from "@/features/workspace-ai/server/research-provider-request"
import { runResearchProvider } from "@/features/workspace-ai/server/research-provider"
import type { ResearchContext } from "@/features/workspace-ai/server/research-context"
import { ID, WORKSPACE, graph } from "./fixtures/particle-fixtures"

const target = { mode: "new_objective" as const, organizationId: WORKSPACE, canvasId: null, revision: 0 }
const context = { user: { id: ID(90) }, target, graph: graph(), canvasId: null } as ResearchContext
const actor = { actorId: context.user.id, orgId: WORKSPACE }
const identity = { ...actor, subject: "google-subject", email: "owner@example.test", connectionRevision: "r1" }
const fingerprint = createHash("sha256").update("raw-private-message").digest("hex")
const dependencies = { version: 1 as const, contextFingerprint: "a".repeat(64), records: [] }
const reply = { responseKind: "answer" as const, unfulfilled: [], title: "Mail answer", summary: "The meeting starts at noon.", questions: [], decisions: [], removeReferences: [], items: [], answerEvidenceIds: ["gmail:a1"] }
const config = { tariff: { version: "test", model: "fixture", inputMicrodollarsPerMillion: 1, cachedMicrodollarsPerMillion: 0, outputMicrodollarsPerMillion: 1, microdollarsPerCredit: 2000 }, maxSearchCalls: 0, maxRounds: 3, maxOutputTokens: 1500, maxInputBytes: 40000, maxCredits: 20, maxCost: 40000 }
const request = { id: ID(9), target, prompt: "Find the meeting time in my Gmail", skill: "research" as const, tariffVersion: "test", maximumCredits: 20 }
const message = (id = "a1", text = "The meeting starts at noon.") => ({ message: { id, threadId: "b1", raw: "raw-private-message", labelIds: [] }, display: { subject: "Meeting", from: ["sender@example.test"], to: [identity.email], text, html: "<script>private-html</script>", attachments: [{ data: "private-attachment" }] } })
function stream(output: unknown[]) {
  return (async function* () {
    yield { type: "response.created", response: { id: "response-id" } }
    yield { type: "response.completed", response: { id: "response-id", status: "completed", output, usage: { input_tokens: 100, output_tokens: 20, input_tokens_details: { cached_tokens: 0 } } } }
  })()
}
const call = (name = "search_gmail") => ({ type: "function_call", name, call_id: "call-1", arguments: JSON.stringify({ query: "meeting" }) })
const answer = (value: unknown = reply) => ({ type: "message", id: "msg", role: "assistant", status: "completed", content: [{ type: "output_text", text: JSON.stringify(value), annotations: [] }] })
const run = () => runResearchProvider({ request, context, config, onResponse: vi.fn(), isCanceled: async () => false })

beforeEach(() => {
  vi.clearAllMocks(); mocks.sources.clear()
  mocks.identity.mockResolvedValue(identity)
  mocks.search.mockResolvedValue({ messages: [{ id: "a1", threadId: "b1" }] })
  mocks.read.mockImplementation(async (_actor, id: string) => message(id))
  mocks.revalidate.mockResolvedValue(true); mocks.dependencies.mockReturnValue(dependencies)
})
afterEach(() => vi.unstubAllGlobals())

describe("private Gmail research integration", () => {
  it("registers only read tools for conversations, with no send/approval/upgrade capability", () => {
    const params = researchProviderRequest(config, [], 0, false, true)
    const names = params.tools?.flatMap(tool => tool.type === "function" ? [tool.name] : [])
    expect(names).toEqual(["search_workspace", "read_workspace", "search_gmail", "read_gmail"])
    expect(researchProviderRequest(config, [], 0, false, false).tools).toHaveLength(2)
    expect(researchProviderRequest(config, [], 2, false, true).tools).toHaveLength(0)
    expect(researchProviderRequest(config, [], 0, true, true).tools).toHaveLength(0)
  })

  it("bounds private search excerpts, marks omitted results, and excludes raw/HTML/attachment content", async () => {
    mocks.search.mockResolvedValue({ messages: ["a1", "a2", "a3", "a4"].map(id => ({ id, threadId: "b1" })), nextPageToken: "private-page-token" })
    mocks.read.mockImplementation(async (_actor, id: string) => message(id, "文".repeat(4000)))
    const tools = createResearchGoogleMailTools(context, new AbortController().signal)
    const output = await tools.execute("search_gmail", { query: "meeting" })
    expect(output.results).toHaveLength(3); expect(output.partial).toBe(true)
    expect(output.disclosure.sensitivity).toBe("actor_private")
    expect(output.results.every(item => Buffer.byteLength(item.content) <= 2000 && item.textTruncated)).toBe(true)
    expect(JSON.stringify(output)).not.toMatch(/raw-private-message|private-html|private-attachment|private-page-token|google-subject/)
    expect(tools.dependency()?.messages).toHaveLength(3)
    expect(mocks.search).toHaveBeenCalledWith(actor, "meeting", undefined, expect.any(AbortSignal))
  })

  it("rejects forged identity fields and unavailable operation names before reading", async () => {
    const tools = createResearchGoogleMailTools(context, new AbortController().signal)
    await expect(tools.execute("read_gmail", { id: "a1", actorId: ID(2) })).rejects.toThrow()
    await expect(tools.execute("send_gmail", { id: "a1" })).rejects.toThrow()
    expect(mocks.read).not.toHaveBeenCalled(); expect(mocks.identity).not.toHaveBeenCalled()
  })

  it("does not disclose a message after account replacement during the read", async () => {
    mocks.identity.mockResolvedValueOnce(identity).mockResolvedValue({ ...identity, subject: "replacement" })
    const tools = createResearchGoogleMailTools(context, new AbortController().signal)
    await expect(tools.execute("read_gmail", { id: "a1" })).rejects.toMatchObject({ code: "sources_changed" })
    expect(tools.sources.size).toBe(0)
  })

  it("fences a canceled read before publishing content or sources", async () => {
    const controller = new AbortController()
    mocks.read.mockImplementation(async () => { controller.abort(); return message() })
    const tools = createResearchGoogleMailTools(context, controller.signal)
    await expect(tools.execute("read_gmail", { id: "a1" })).rejects.toThrow()
    expect(tools.sources.size).toBe(0)
  })

  it("withholds retained prose after revocation, changed bytes, or a different actor", async () => {
    const tools = createResearchGoogleMailTools(context, new AbortController().signal)
    await tools.execute("read_gmail", { id: "a1" })
    const saved = tools.dependency()!
    mocks.identity.mockRejectedValueOnce(new Error("private provider failure"))
    await expect(assertResearchGoogleMailCurrent(context, saved)).rejects.toThrow()
    mocks.read.mockResolvedValue({ ...message(), message: { ...message().message, raw: "changed" } })
    await expect(assertResearchGoogleMailCurrent(context, saved)).rejects.toMatchObject({ code: "sources_changed" })
    await expect(assertResearchGoogleMailCurrent({ ...context, user: { ...context.user, id: ID(3) } }, saved)).rejects.toMatchObject({ code: "sources_changed" })
  })

  it("retains uncited observations across continuation and refuses changed accounts or fingerprints", async () => {
    const tools = createResearchGoogleMailTools(context, new AbortController().signal)
    await tools.execute("read_gmail", { id: "a1" })
    const saved = tools.dependency()!
    expect(mergeConversationDependencies([dependencies, { ...dependencies, googleMail: saved }]).googleMail).toEqual(saved)
    expect(() => mergeResearchGoogleMailDependencies([saved, { ...saved, accountFingerprint: "b".repeat(64) }])).toThrow()
    expect(() => mergeResearchGoogleMailDependencies([saved, { ...saved, messages: [{ id: "a1", fingerprint: "b".repeat(64) }] }])).toThrow()
  })

  it("refuses shared artifacts even when the model omits every private citation", async () => {
    const tools = createResearchGoogleMailTools(context, new AbortController().signal)
    await tools.execute("read_gmail", { id: "a1" })
    const result = researchResultSchema.parse({ ...reply, answerEvidenceIds: [], responseKind: "proposal", runId: request.id, target, sources: [], dependencies: { ...dependencies, googleMail: tools.dependency() } })
    expect(() => assertResearchGoogleMailResult(result)).toThrow()
  })

  it("requires server-authored dependencies for Gmail citations", () => {
    const source = { id: "gmail:a1", kind: "gmail", title: "Meeting", href: "/workspace?drawer=tools", revision: fingerprint, checkedAt: new Date().toISOString() }
    const result = researchResultSchema.parse({ ...reply, runId: request.id, target, sources: [source], dependencies })
    expect(() => assertResearchGoogleMailResult(result)).toThrow()
  })

  it("completes the actual provider loop with a private cited answer and retained access dependencies", async () => {
    mocks.create.mockResolvedValueOnce(stream([call()])).mockResolvedValueOnce(stream([answer()]))
    const value = await run()
    expect(value.result?.responseKind).toBe("answer")
    expect(value.result?.sources[0].kind).toBe("gmail")
    expect(value.result?.dependencies?.googleMail?.messages).toEqual([{ id: "a1", fingerprint }])
    expect(mocks.execute).not.toHaveBeenCalled()
    expect(mocks.create).toHaveBeenCalledTimes(2)
    const output = mocks.create.mock.calls[1][0].input.find((item: { type?: string }) => item.type === "function_call_output")
    expect(JSON.parse(output.output).disclosure.sensitivity).toBe("actor_private")
    await assertResearchGoogleMailCurrent(context, value.result!.dependencies!.googleMail)
  })

  it("rechecks Gmail through the saved-history entry point and withholds revoked history", async () => {
    mocks.create.mockResolvedValueOnce(stream([call()])).mockResolvedValueOnce(stream([answer()]))
    const value = await run()
    await expect(assertResearchSourcesAccessible(context, value.result!, "history")).resolves.toBeUndefined()
    mocks.identity.mockRejectedValue(new Error("revoked-private-provider-detail"))
    await expect(assertResearchSourcesAccessible(context, value.result!, "history")).rejects.toMatchObject({ code: "verification_unavailable" })
  })

  it("keeps inherited private evidence private even when the next turn makes no Gmail call", async () => {
    const tools = createResearchGoogleMailTools(context, new AbortController().signal)
    await tools.execute("read_gmail", { id: "a1" })
    const googleMail = tools.dependency()!
    const retained = { ...dependencies, googleMail }
    mocks.create.mockResolvedValueOnce(stream([answer({ ...reply, answerEvidenceIds: [] })]))
    const onPartial = vi.fn()
    const value = await runResearchProvider({ request: { ...request, parentRunId: ID(8) }, context, config, onResponse: vi.fn(), onPartial,
      isCanceled: async () => false, preparedContext: { googleMail, records: [], tools: {
        execute: mocks.execute, revalidate: mocks.revalidate, dependencies: () => retained,
        sources: mocks.sources, evidence: () => [], attachDocumentRetrieval: vi.fn(),
      } } })
    expect(value.result?.dependencies?.googleMail).toEqual(googleMail)
    expect(value.result?.responseKind).toBe("answer")
    expect(onPartial).not.toHaveBeenCalled()
  })

  it("does not publish source citations from a partially failed search batch", async () => {
    mocks.search.mockResolvedValue({ messages: [{ id: "a1" }, { id: "a2" }] })
    mocks.read.mockImplementation(async (_actor, id: string) => {
      if (id === "a2") throw new Error("private failure")
      return message(id)
    })
    const tools = createResearchGoogleMailTools(context, new AbortController().signal)
    await expect(tools.execute("search_gmail", { query: "meeting" })).rejects.toThrow()
    expect(tools.sources.size).toBe(0)
    expect(tools.dependency()?.messages).toHaveLength(1)
  })

  it("does not return a shared proposal after Gmail even if no private source is cited", async () => {
    mocks.create.mockResolvedValueOnce(stream([call()])).mockResolvedValueOnce(stream([answer({ ...reply, responseKind: "proposal", answerEvidenceIds: [] })]))
    expect((await run()).result).toBeNull()
  })

  it("does not dispatch unadvertised sending tools or continue after caller cancellation", async () => {
    mocks.create.mockResolvedValueOnce(stream([call("send_gmail")]))
    expect((await run()).result).toBeNull(); expect(mocks.identity).not.toHaveBeenCalled()
    mocks.create.mockClear().mockResolvedValueOnce(stream([call()]))
    let canceled = false
    mocks.read.mockImplementation(async () => { canceled = true; return message() })
    const value = await runResearchProvider({ request, context, config, onResponse: vi.fn(), isCanceled: async () => canceled })
    expect(value.canceled).toBe(true); expect(value.result).toBeNull(); expect(mocks.create).toHaveBeenCalledTimes(1)
  })
})
