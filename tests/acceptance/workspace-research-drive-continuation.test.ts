import { afterEach, beforeEach, expect, it, vi } from "vitest"
import type { ResearchRequest, ResearchResult } from "@/features/workspace-ai/research-types"
import type { ResearchContext } from "@/features/workspace-ai/server/research-context"
import type { PersonalMemory, OrganizationMemory } from "@/features/workspace-ai/lib/personal-memory"
import { ID, WORKSPACE, graph } from "./fixtures/particle-fixtures"

const mocks = vi.hoisted(() => ({
  provider: vi.fn(), context: vi.fn(), profile: vi.fn(), audience: vi.fn(), access: vi.fn(),
  diagnostic: vi.fn(), reserve: vi.fn(), claim: vi.fn(), settle: vi.fn(), read: vi.fn(), rpc: vi.fn(), reconcile: vi.fn(),
  connection: vi.fn(), decrypt: vi.fn(), fetch: vi.fn(),
}))
vi.mock("@/lib/logger", () => ({ logger: { warn: mocks.diagnostic, error: mocks.diagnostic } }))
vi.mock("openai", () => ({ default: class { responses = { create: (params: unknown) => mocks.provider(structuredClone(params)) } } }))
vi.mock("@/features/workspace-ai/server/research-context", () => ({ loadResearchContext: mocks.context }))
vi.mock("@/lib/organization/profile-read", () => ({ readOrganizationProfileForProjection: mocks.profile }))
vi.mock("@/lib/organization/document-ai-copies", () => ({ filterAiDocumentCopies: mocks.audience }))
vi.mock("@/lib/organization/document-storage-access", () => ({ resolveOrganizationDocumentStorageAccess: mocks.access }))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => {
  const query = { select: () => query, update: () => query, eq: () => query, abortSignal: () => query, maybeSingle: mocks.connection }
  return { rpc: mocks.rpc, from: () => query }
} }))
vi.mock("@/features/google-drive/server/token-crypto", () => ({ decryptGoogleDriveSecret: mocks.decrypt, encryptGoogleDriveSecret: vi.fn() }))
vi.mock("@/features/google-drive/server/config", () => ({
  getGoogleDriveConfig: () => ({ clientId: "fixture-client", clientSecret: "fixture-secret" }), getGoogleDrivePickerConfig: vi.fn(),
  GOOGLE_DRIVE_SCOPES: ["https://www.googleapis.com/auth/drive.file"], GOOGLE_DRIVE_SCOPE: "https://www.googleapis.com/auth/drive.file",
}))
vi.mock("@/features/ai-credits", async () => ({
  priceAiUsage: (await import("@/features/ai-credits/lib")).priceAiUsage,
  AiAdmissionDenied: (await import("@/features/ai-credits/server/admission-error")).AiAdmissionDenied,
  reserveAiRun: mocks.reserve, claimAiRun: mocks.claim, settleAiRun: mocks.settle, readAiRun: mocks.read,
  correlateAiResearchResponse: async () => {}, reconcileAiRun: mocks.reconcile,
}))
vi.mock("@/features/workspace-ai/server/research-config", () => ({ researchConfig: () => ({
  tariff: { version: "fixture", model: "fixture", inputMicrodollarsPerMillion: 1, cachedMicrodollarsPerMillion: 0,
    outputMicrodollarsPerMillion: 1, microdollarsPerCredit: 2000 },
  maxSearchCalls: 0, maxRounds: 3, maxOutputTokens: 1500, maxInputBytes: 20000, maxCredits: 20, maxCost: 60000,
}) }))
vi.mock("@/features/workspace-ai/server/document-embedding-config", async original => ({
  ...await original<typeof import("@/features/workspace-ai/server/document-embedding-config")>(), configuredDocumentEmbedding: () => undefined,
}))

import { handleWorkspaceResearch, readResearchRun, researchRunSchema } from "@/features/workspace-ai/server/research-run"
import { getWorkspaceConversation } from "@/features/workspace-ai/conversation-actions"
import { readPersonalMemory, readOrganizationMemory } from "@/features/workspace-ai/server/personal-memory"
import { knowledgeReadResultSchema } from "@/features/workspace-ai/lib/knowledge-tool-contract"

const target = { mode: "new_objective" as const, organizationId: WORKSPACE, canvasId: null, revision: 0 }
const sourceId = "document:board-governance", revision = "2026-11-12T12:00:00Z"
const context = { user: { id: ID(90) }, activeOrg: { orgId: WORKSPACE, role: "member" }, target, canvasId: null,
  graph: graph([]), supabase: { rpc: mocks.rpc } } as unknown as ResearchContext
const ledger = new Map<string, ReturnType<typeof researchRunSchema.parse>>()
const connection = { id: "viewer-connection", google_subject: "private-viewer-subject", google_email: "private-viewer@example.org", connected_at: revision,
  granted_scopes: ["https://www.googleapis.com/auth/drive.file"], refresh_token_ciphertext: "private-viewer-cipher", refresh_token_iv: "iv", refresh_token_auth_tag: "tag", key_version: 1 }
const sectionFixture = () => ({ id: "board-governance", title: "Board governance", slug: "board-governance", content: "OBSOLETE EDITOR BODY", lastUpdated: revision,
  documentSource: "google_drive", driveSource: { provider: "google_drive", fileId: "private-drive-file-id", name: "Governance", webViewLink: "https://docs.google.com/document/d/private-drive-file-id/edit" } })
let section: ReturnType<typeof sectionFixture>, body: string, providerVersion: string, denied: boolean, afterBody: (() => void) | undefined
let personal: PersonalMemory, shared: OrganizationMemory

beforeEach(() => {
  vi.resetAllMocks(); vi.unstubAllEnvs(); ledger.clear()
  vi.stubGlobal("fetch", mocks.fetch)
  vi.stubEnv("OPENAI_API_KEY", "fixture-no-network")
  vi.stubEnv("WORKSPACE_AI_PERSONAL_MEMORY_ENABLED", "0")
  vi.stubEnv("WORKSPACE_AI_ORGANIZATION_MEMORY_ENABLED", "0")
  vi.stubEnv("WORKSPACE_AI_PROGRESS_STREAM", "0")
  section = sectionFixture(); providerVersion = "41"; denied = false; afterBody = undefined
  body = "Expansion is proposed, not approved.\n".padEnd(7000, "x") + "Quorum requires three members." + "y".repeat(203000)
  personal = { version: 1, organizationId: WORKSPACE, userId: ID(90), enabled: true, revision: 2, updatedAt: revision,
    basis: "user_authored", retention: "until_deleted", entries: [{ id: ID(80), value: "Use concise plain language", revision: 1, createdAt: revision, updatedAt: revision }] }
  shared = { version: 1, organizationId: WORKSPACE, actorId: ID(90), enabled: true, revision: 3, updatedAt: revision, canManage: false,
    scope: "organization", basis: "organization_authored", retention: "until_deleted", entries: [{ id: ID(81), value: "Distinguish proposals from board decisions", revision: 1, createdAt: revision, updatedAt: revision, createdBy: WORKSPACE, updatedBy: WORKSPACE }] }
  mocks.context.mockResolvedValue(context); mocks.audience.mockImplementation(async rows => rows)
  mocks.profile.mockImplementation(async () => ({ data: { profile: { roadmap: { sections: [section] } }, updated_at: revision }, error: null }))
  mocks.access.mockResolvedValue({ hasStorageAccess: true }); mocks.reconcile.mockResolvedValue(undefined)
  mocks.connection.mockResolvedValue({ data: connection, error: null }); mocks.decrypt.mockReturnValue("private-viewer-refresh")
  mocks.fetch.mockImplementation(async (url: URL | string) => {
    const address = String(url)
    if (address === "https://oauth2.googleapis.com/token") return Response.json({ access_token: "private-viewer-access" })
    if (!address.startsWith("https://www.googleapis.com/drive/v3/files/")) throw Error("Unexpected network destination")
    if (denied) return new Response("private provider error", { status: 403 })
    if (address.includes("fields=")) return Response.json({ id: section.driveSource.fileId, name: "Governance", mimeType: "application/vnd.google-apps.document",
      capabilities: { canDownload: true }, version: providerVersion, modifiedTime: revision, webViewLink: section.driveSource.webViewLink })
    expect(address).toContain("/export?mimeType=text%2Fplain")
    afterBody?.()
    return new Response(body, { headers: { "content-type": "text/plain" } })
  })
  mocks.read.mockImplementation(async (id: string, organizationId: string, actorId: string) => {
    expect(organizationId).toBe(WORKSPACE); expect(actorId).toBe(ID(90))
    return structuredClone(ledger.get(id))
  })
  mocks.reserve.mockImplementation(async input => {
    if (ledger.has(input.id)) return { created: false }
    ledger.set(input.id, { id: input.id, status: "reserved", target: input.target, prompt: input.prompt, proposal: null, charged_credits: null, cancel_requested_at: null,
      conversation_messages: [{ id: `${input.id}:user`, role: "user", parts: [{ type: "text", text: input.prompt }] }] })
    return { created: true }
  })
  mocks.claim.mockImplementation(async id => { ledger.get(id)!.status = "running"; return true })
  mocks.settle.mockImplementation(async input => {
    const run = ledger.get(input.id)!
    run.status = input.status; run.proposal = input.proposal; run.charged_credits = 1
    if (input.proposal) {
      const result: ResearchResult = JSON.parse(input.proposal)
      run.conversation_messages = [{ id: `${run.id}:user`, role: "user", parts: [{ type: "text", text: run.prompt }] },
        { id: `${run.id}:assistant`, role: "assistant", parts: [{ type: "text", text: result.summary }, { type: "data-reply", data: { runId: run.id, title: result.title, kind: "answer" } }] }]
    }
  })
  mocks.rpc.mockImplementation(async (name: string, args: { p_root_id?: string; p_before_turn?: number; p_action?: string; p_revision?: number; p_entry_id?: string; p_value?: string }) => {
    if (name === "read_workspace_canvas_projection") return { data: { state: {} }, error: null }
    if (name === "manage_workspace_research_conversation") return { data: { deleted: false }, error: null }
    if (name === "page_workspace_research_conversation" || name === "list_workspace_research_conversation") return { data: [...ledger.values()]
      .filter(run => run.target.conversation && run.target.conversation.id === args.p_root_id && (!args.p_before_turn || run.target.conversation.turn < args.p_before_turn))
      .map(run => ({ id: run.id, rootId: run.target.conversation!.id, turn: run.target.conversation!.turn, createdAt: revision, status: run.status, responseKind: "answer" })), error: null }
    if (name === "manage_personal_workspace_memory" || name === "manage_organization_workspace_memory") return { data: structuredClone(name === "manage_personal_workspace_memory" ? personal : shared), error: null }
    throw Error(`Unexpected fixture RPC: ${name}`)
  })
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

const stream = (output: unknown[]) => (async function* () {
  yield { type: "response.completed", response: { id: "fixture-response", status: "completed", output,
    usage: { input_tokens: 100, output_tokens: 20, input_tokens_details: { cached_tokens: 0 } } } }
})()
const answer = (evidenceIds = [sourceId]) => stream([{ type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: JSON.stringify({
  responseKind: "answer", answerEvidenceIds: evidenceIds, title: "Board readiness", summary: "Expansion is proposed, not approved. Only cited ranges were read; later text remains unread.",
  questions: [], unfulfilled: ["Unread document text"], decisions: [], removeReferences: [], items: [],
}) }] }])
type ProviderParams = { input: Array<{ type?: string; output?: string; content?: string }> }
function request(id: number, parent?: number) {
  const input: ResearchRequest = { id: ID(id), target, prompt: parent ? "Continue with the later quorum passage." : "Check board approval in the selected Drive document.",
    skill: "planning", tariffVersion: "fixture", maximumCredits: 20,
    ...(parent ? { parentRunId: ID(parent) } : { context: [{ id: sourceId, revision }] }) }
  return new Request("http://localhost/api/workspace-ai/research", { method: "POST", headers: { origin: "http://localhost", "Content-Type": "application/json" }, body: JSON.stringify(input) })
}
async function savedOpening() {
  mocks.provider.mockImplementationOnce((params: ProviderParams) => {
    expect(params.input[0].content).toContain("Expansion is proposed, not approved.")
    return answer()
  })
  const result = await (await handleWorkspaceResearch(request(1))).json()
  expect(result, JSON.stringify(mocks.diagnostic.mock.calls)).toMatchObject({ run: { status: "succeeded", result: { sources: [{ id: sourceId, evidence: { coverage: "excerpt" } }] } } })
  return result.run.result as ResearchResult
}
function assertSafePayloads() {
  for (const [params] of mocks.provider.mock.calls) {
    const serialized = JSON.stringify(params)
    expect(Buffer.byteLength(serialized)).toBeLessThanOrEqual(20000)
    for (const privateValue of ["private-drive-file-id", "private-viewer", "OBSOLETE EDITOR BODY", "detailFingerprint", "bindingFingerprint", "executionIdentity", "contentHash"])
      expect(serialized).not.toContain(privateValue)
  }
}

it("selects, saves, reloads and continues a bounded Drive source through the real reader and research handler", async () => {
  const first = await savedOpening()
  expect(first.dependencies?.records).toContainEqual(expect.objectContaining({ id: sourceId, detailFingerprint: expect.stringMatching(/^[a-f0-9]{64}$/) }))
  expect(first.sources[0].evidence?.textCoverage).toMatchObject({ totalCharacters: body.length, availableCharacters: 200000, complete: false, ranges: [{ start: 0, end: expect.any(Number) }] })
  const firstEnd = first.sources[0].evidence!.textCoverage!.ranges[0].end
  expect(firstEnd).toBeGreaterThan(0); expect(firstEnd).toBeLessThan(6000)
  const disclosed = JSON.parse(mocks.provider.mock.calls[0][0].input[0].content).selectedContext[0]
  expect(disclosed.content.length).toBe(firstEnd)
  expect(disclosed.evidence).toEqual(first.sources[0].evidence)
  expect((await getWorkspaceConversation(target, ID(1))).turns?.[0]).toMatchObject({ unavailable: false, sources: [{ id: sourceId }] })
  mocks.provider.mockImplementationOnce((params: ProviderParams) => {
    expect(params.input[0].content).toContain('"sources":[{"id":"document:board-governance"')
    expect(params.input[0].content).toContain(`"start":0,"end":${firstEnd}`)
    return stream([{ type: "function_call", id: "late-read", call_id: "late-read", name: "read_workspace", arguments: JSON.stringify({ ids: [sourceId], documentRanges: [{ id: sourceId, start: 7000, end: 7030 }] }) }])
  })
  mocks.provider.mockImplementationOnce((params: ProviderParams) => {
    const read = knowledgeReadResultSchema.parse(JSON.parse(params.input.find(item => item.type === "function_call_output")!.output!))
    expect(read.results[0]).toMatchObject({ content: "Quorum requires three members.", evidence: { coverage: "excerpt", location: { start: 7000, end: 7030 } } })
    return answer()
  })
  expect(await (await handleWorkspaceResearch(request(2, 1))).json()).toMatchObject({ run: { status: "succeeded" } })
  const reloaded = (await readResearchRun(ID(2), target)).result!
  expect(reloaded.sources[0].evidence?.textCoverage).toMatchObject({ complete: false, ranges: [{ start: 0, end: firstEnd }, { start: 7000, end: 7030 }] })
  expect(reloaded.dependencies?.records.filter(record => record.id === sourceId && record.detailFingerprint)).toHaveLength(1)
  const history = await getWorkspaceConversation(target, ID(1))
  expect(history.turns).toHaveLength(2); expect(history.turns?.every(turn => !turn.unavailable)).toBe(true)
  expect(mocks.reserve).toHaveBeenCalledTimes(2); expect(mocks.settle).toHaveBeenCalledTimes(2); expect(mocks.provider).toHaveBeenCalledTimes(3)
  expect(mocks.fetch.mock.calls.some(([url]) => String(url).includes("/export?"))).toBe(true)
  assertSafePayloads()
})

it.each(["bytes", "provider-version", "account", "binding", "audience", "storage", "provider-denied", "revision", "actor", "organization", "canvas"])("withholds saved Drive history and refuses child admission after %s changes", async change => {
  await savedOpening()
  if (change === "bytes") body += " " // Normalized text unchanged; exact original bytes still invalidate it.
  if (change === "provider-version") providerVersion = "42"
  if (change === "account") mocks.connection.mockResolvedValue({ data: { ...connection, google_subject: "replacement-subject" }, error: null })
  if (change === "binding") section.driveSource.fileId = "replacement-file"
  if (change === "audience") mocks.audience.mockResolvedValue([])
  if (change === "storage") mocks.access.mockResolvedValue({ hasStorageAccess: false })
  if (change === "provider-denied") denied = true
  if (change === "revision") section.lastUpdated = "2026-11-12T13:00:00Z"
  if (change === "actor") mocks.context.mockResolvedValue({ ...context, user: { id: ID(99) } })
  if (change === "organization") mocks.context.mockRejectedValue(Error("Organization changed"))
  if (change === "canvas") mocks.context.mockResolvedValue({ ...context, canvasId: ID(99) })
  const child = await (await handleWorkspaceResearch(request(2, 1))).json()
  expect(child).toMatchObject({ reserved: false }); expect(child.run).toBeUndefined()
  await expect(readResearchRun(ID(1), target)).rejects.toThrow()
  expect((await getWorkspaceConversation(target, ID(1))).turns?.some(turn => !turn.unavailable)).not.toBe(true)
  expect(mocks.reserve).toHaveBeenCalledTimes(1); expect(mocks.provider).toHaveBeenCalledTimes(1); expect(ledger.has(ID(2))).toBe(false)
  assertSafePayloads()
})

it.each(["personal-edit", "personal-delete", "personal-off", "shared-edit", "shared-delete", "shared-off"])("refuses stale Drive-derived continuation after %s and admits a fresh chat with current guidance", async change => {
  vi.stubEnv("WORKSPACE_AI_PERSONAL_MEMORY_ENABLED", "1"); vi.stubEnv("WORKSPACE_AI_ORGANIZATION_MEMORY_ENABLED", "1")
  const first = await savedOpening()
  expect(first.dependencies).toMatchObject({ personalMemory: { revision: 2 }, organizationMemory: { revision: 3 } })
  expect(mocks.provider.mock.calls[0][0].input[0].content).toContain(personal.entries[0].value)
  expect(mocks.provider.mock.calls[0][0].input[0].content).toContain(shared.entries[0].value)
  const memory = change.startsWith("personal") ? personal : shared
  memory.revision++
  if (change.endsWith("edit")) memory.entries[0].value = "Use short numbered sentences"
  if (change.endsWith("delete")) memory.entries = []
  if (change.endsWith("off")) memory.enabled = false
  expect(await (await handleWorkspaceResearch(request(2, 1))).json()).toMatchObject({ reserved: false })
  await expect(readResearchRun(ID(1), target)).rejects.toThrow()
  expect((await getWorkspaceConversation(target, ID(1))).turns?.some(turn => !turn.unavailable)).not.toBe(true)
  expect(mocks.reserve).toHaveBeenCalledTimes(1); expect(mocks.provider).toHaveBeenCalledTimes(1)
  mocks.provider.mockImplementationOnce((params: ProviderParams) => {
    const prompt = params.input[0].content!
    expect(prompt).not.toContain(change.startsWith("personal") ? "Use concise plain language" : "Distinguish proposals from board decisions")
    if (change.endsWith("edit")) expect(prompt).toContain("Use short numbered sentences")
    return answer()
  })
  expect(await (await handleWorkspaceResearch(request(3))).json()).toMatchObject({ run: { status: "succeeded" } })
  expect(ledger.has(ID(2))).toBe(false); expect(mocks.reserve).toHaveBeenCalledTimes(2)
  // Real guidance readers retain scope isolation; mutations/SQL proof are reused from existing suites.
  expect((await readPersonalMemory(context, WORKSPACE)).revision).toBe(personal.revision)
  expect((await readOrganizationMemory(context, WORKSPACE)).revision).toBe(shared.revision)
  assertSafePayloads()
})

it("cancels a child read without dispatching another model call or storing a partial answer", async () => {
  await savedOpening()
  mocks.provider.mockImplementationOnce(() => {
    afterBody = () => { ledger.get(ID(2))!.cancel_requested_at = revision }
    return stream([{ type: "function_call", id: "late-read", call_id: "late-read", name: "read_workspace", arguments: JSON.stringify({ ids: [sourceId], documentRanges: [{ id: sourceId, start: 7000, end: 7030 }] }) }])
  })
  expect(await (await handleWorkspaceResearch(request(2, 1))).json()).toMatchObject({ run: { status: "canceled", result: null } })
  expect(ledger.get(ID(2))!.proposal).toBeNull(); expect(mocks.provider).toHaveBeenCalledTimes(2)
  expect(mocks.settle).toHaveBeenLastCalledWith(expect.objectContaining({ id: ID(2), status: "canceled", proposal: null }))
})

it("fits actual UTF8 request bytes without splitting a UTF16 surrogate pair", async () => {
  body = "Expansion is proposed, not approved.\n" + "\uD83D\uDE00".repeat(45000)
  const first = await savedOpening()
  const record = JSON.parse(mocks.provider.mock.calls[0][0].input[0].content).selectedContext[0]
  const end = first.sources[0].evidence!.textCoverage!.ranges[0].end
  expect(record.content).toBe(body.slice(0, end))
  expect(/[\uD800-\uDBFF]$/.test(record.content)).toBe(false)
  expect(first.sources[0].evidence?.textCoverage).toMatchObject({ totalCharacters: body.length, complete: false })
  assertSafePayloads()
})

it("refuses oversized required guidance without trimming it or reserving another run", async () => {
  vi.stubEnv("WORKSPACE_AI_PERSONAL_MEMORY_ENABLED", "1"); vi.stubEnv("WORKSPACE_AI_ORGANIZATION_MEMORY_ENABLED", "1")
  personal.entries = Array.from({ length: 20 }, (_, index) => ({ ...personal.entries[0], id: ID(100 + index), value: "x".repeat(500) }))
  shared.entries = Array.from({ length: 20 }, (_, index) => ({ ...shared.entries[0], id: ID(200 + index), value: "y".repeat(500) }))
  expect(await (await handleWorkspaceResearch(request(1))).json()).toMatchObject({ reserved: false, failure: { code: "context_too_large" } })
  expect(mocks.reserve).not.toHaveBeenCalled(); expect(mocks.provider).not.toHaveBeenCalled()
  expect(personal.entries).toHaveLength(20); expect(shared.entries).toHaveLength(20)
})

it("fits native document excerpts through the same handler without invoking Drive", async () => {
  section.documentSource = "editor"
  section.content = "Expansion is proposed, not approved.\n" + "n".repeat(50000)
  const first = await savedOpening()
  expect(first.sources[0].evidence?.textCoverage).toMatchObject({ complete: false, totalCharacters: section.content.length })
  expect(first.sources[0].evidence!.characters).toBeLessThan(6000)
  expect((await readResearchRun(ID(1), target)).result?.sources[0].evidence).toEqual(first.sources[0].evidence)
  expect(mocks.fetch).not.toHaveBeenCalled()
  assertSafePayloads()
})

it("fits multiple selected sources and retains each exact disclosed range after save and reload", async () => {
  const native = { ...sectionFixture(), id: "board-policy", title: "Board policy", slug: "board-policy", documentSource: "editor", content: "Policy remains proposed. " + "n".repeat(30000) }
  mocks.profile.mockImplementation(async () => ({ data: { profile: { roadmap: { sections: [section, native] } }, updated_at: revision }, error: null }))
  const input = await request(1).json()
  input.context.push({ id: "document:board-policy", revision })
  mocks.provider.mockImplementationOnce(() => answer([sourceId, "document:board-policy"]))
  const response = await handleWorkspaceResearch(new Request("http://localhost/api/workspace-ai/research", { method: "POST", headers: { origin: "http://localhost", "Content-Type": "application/json" }, body: JSON.stringify(input) }))
  expect(await response.json()).toMatchObject({ run: { status: "succeeded" } })
  const records = JSON.parse(mocks.provider.mock.calls[0][0].input[0].content).selectedContext
  const saved = (await readResearchRun(ID(1), target)).result!
  expect(records).toHaveLength(2); expect(saved.sources).toHaveLength(2)
  for (const record of records) {
    expect(record.content.length).toBeGreaterThan(0); expect(record.content.length).toBeLessThan(3000)
    expect(record.evidence.textCoverage).toMatchObject({ complete: false, ranges: [{ start: 0, end: record.content.length }] })
    expect(saved.sources.find(source => source.id === record.id)?.evidence).toEqual(record.evidence)
    expect(saved.dependencies?.records).toContainEqual(expect.objectContaining({ id: record.id, detailFingerprint: expect.any(String) }))
  }
  expect((await getWorkspaceConversation(target, ID(1))).turns?.[0]).toMatchObject({ unavailable: false, sources: saved.sources })
  assertSafePayloads()
})
