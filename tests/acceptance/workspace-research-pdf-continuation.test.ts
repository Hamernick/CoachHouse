import { beforeEach, expect, it, vi } from "vitest"
import { PDFDocument, StandardFonts } from "pdf-lib"
import type { KnowledgeRecord, ResearchRequest, ResearchResult } from "@/features/workspace-ai/research-types"
import type { ResearchContext } from "@/features/workspace-ai/server/research-context"
import { ID, WORKSPACE, graph } from "./fixtures/particle-fixtures"

const mocks = vi.hoisted(() => ({
  provider: vi.fn(), context: vi.fn(), load: vi.fn(), row: vi.fn(), download: vi.fn(), audience: vi.fn(),
  diagnostic: vi.fn(), reserve: vi.fn(), claim: vi.fn(), settle: vi.fn(), read: vi.fn(), rpc: vi.fn(), reconcile: vi.fn(),
}))
vi.mock("@/lib/logger", () => ({ logger: { warn: mocks.diagnostic, error: mocks.diagnostic } }))
vi.mock("openai", () => ({ default: class { responses = { create: (params: unknown, options: unknown) => mocks.provider(structuredClone(params), options) } } }))
vi.mock("@/features/workspace-ai/server/research-context", () => ({ loadResearchContext: mocks.context }))
vi.mock("@/features/workspace-ai/server/knowledge-records", async original => ({
  ...await original<typeof import("@/features/workspace-ai/server/knowledge-records")>(), knowledgeLoader: () => mocks.load,
}))
vi.mock("@/lib/organization/document-file-audience", () => ({ filterDocumentFileAudience: mocks.audience }))
vi.mock("@/lib/organization/document-storage-access", () => ({ resolveOrganizationDocumentStorageAccess: async () => ({ hasStorageAccess: true }) }))
vi.mock("@/lib/organization/private-storage-link", () => ({ assertPrivateOrganizationReadWindow: async () => {} }))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({
  rpc: mocks.rpc,
  storage: { from: () => ({ download: () => ({ asStream: mocks.download }) }) },
}) }))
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
import { knowledgeSearchResultSchema } from "@/features/workspace-ai/lib/knowledge-tool-contract"

const target = { mode: "new_objective" as const, organizationId: WORKSPACE, canvasId: null, revision: 0 }
const sourceId = `file:${ID(10)}`
const sourceRevision = "2026-11-12T12:00:00Z"
const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(), abortSignal: vi.fn().mockReturnThis(), single: mocks.row }
const context = { user: { id: ID(90) }, target, canvasId: null, graph: graph([]), supabase: { from: () => query } } as unknown as ResearchContext
const ledger = new Map<string, ReturnType<typeof researchRunSchema.parse>>()
let bytes: Buffer, source: KnowledgeRecord

function entry(run: ReturnType<typeof researchRunSchema.parse>) {
  return { id: run.id, rootId: run.target.conversation!.id, turn: run.target.conversation!.turn,
    createdAt: "2026-11-12T12:00:00Z", status: run.status, responseKind: "answer" }
}

beforeEach(async () => {
  vi.resetAllMocks(); vi.unstubAllEnvs(); ledger.clear()
  for (const [name, method] of Object.entries(query)) if (name !== "single") method.mockReturnThis()
  mocks.reconcile.mockResolvedValue(undefined)
  vi.stubEnv("OPENAI_API_KEY", "fixture-no-network")
  vi.stubEnv("WORKSPACE_AI_PERSONAL_MEMORY_ENABLED", "0")
  vi.stubEnv("WORKSPACE_AI_PROGRESS_STREAM", "0")
  const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.Helvetica)
  for (let index = 1; index <= 85; index++) {
    const page = pdf.addPage([600, 800])
    const text = index === 1 ? "Governance: expansion is proposed; no vote recorded."
      : index === 42 ? "Governance: quorum is three; approval remains pending."
      : index === 82 ? "Governance: final vote postponed until actuals arrive."
      : index === 2 || index === 43 || index === 83 ? "" : "Appendix remains unreviewed."
    if (text) page.drawText(text, { x: 20, y: 760, size: 10, font })
  }
  bytes = Buffer.from(await pdf.save({ useObjectStreams: false }))
  source = { id: sourceId, kind: "document", title: "Board packet", content: "File metadata only", href: "/workspace",
    revision: sourceRevision, contentAvailable: false, file: { size: bytes.length, format: "pdf" } }
  mocks.context.mockResolvedValue(context)
  mocks.load.mockImplementation(async (kind: string) => kind === "document" ? [source] : [])
  mocks.audience.mockImplementation(async rows => rows)
  mocks.row.mockImplementation(async () => ({ data: { id: ID(10), name: source.title, mime_type: "application/pdf", size_bytes: bytes.length,
    storage_path: `${WORKSPACE}/library/packet.pdf`, updated_at: sourceRevision }, error: null }))
  mocks.download.mockImplementation(async () => ({ data: new Blob([new Uint8Array(bytes)]).stream(), error: null }))
  mocks.read.mockImplementation(async (id: string, organizationId: string, actorId: string) => {
    expect(organizationId).toBe(WORKSPACE); expect(actorId).toBe(ID(90))
    return structuredClone(ledger.get(id))
  })
  mocks.reserve.mockImplementation(async input => {
    if (ledger.has(input.id)) return { created: false }
    ledger.set(input.id, { id: input.id, status: "reserved", target: input.target, prompt: input.prompt,
      proposal: null, charged_credits: null, cancel_requested_at: null,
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
        { id: `${run.id}:assistant`, role: "assistant", parts: [{ type: "text", text: result.summary },
          { type: "data-reply", data: { runId: run.id, title: result.title, kind: "answer" } }] }]
    }
  })
  mocks.rpc.mockImplementation(async (name: string, args: { p_root_id?: string; p_before_turn?: number; p_file_ids?: string[] }) => {
    if (name === "read_workspace_canvas_projection") return { data: { state: {} }, error: null }
    if (name === "manage_workspace_research_conversation") return { data: { deleted: false }, error: null }
    if (name === "page_workspace_research_conversation" || name === "list_workspace_research_conversation") return {
      data: [...ledger.values()].filter(run => run.target.conversation && run.target.conversation.id === args.p_root_id &&
        (!args.p_before_turn || run.target.conversation.turn < args.p_before_turn)).map(entry), error: null,
    }
    return { data: { fileIds: args.p_file_ids ?? [], sectionIds: [] }, error: null }
  })
})

const stream = (output: unknown[]) => (async function* () {
  yield { type: "response.completed", response: { id: "fixture-response", status: "completed", output,
    usage: { input_tokens: 100, output_tokens: 20, input_tokens_details: { cached_tokens: 0 } } } }
})()
const tool = (name: string, args: unknown) => stream([{ type: "function_call", id: name, call_id: name, name, arguments: JSON.stringify(args) }])
type ProviderParams = { input: Array<{ type?: string; output?: string; content?: string }> }

function queueWindow(startPage: number, priorPage?: number, onSearch?: () => void) {
  mocks.provider.mockImplementationOnce((params: ProviderParams) => {
    if (priorPage) {
      const prompt = params.input[0].content!
      expect(prompt).toContain(sourceId)
      expect(prompt).toContain(`"startPage":${priorPage}`)
      expect(prompt).toContain('"complete":false')
      expect(prompt).not.toContain("detailFingerprint")
      expect(prompt).not.toContain("storage_path")
    }
    onSearch?.()
    return tool("search_workspace", { query: "governance", kinds: ["document"], documentMode: "keyword", uploadCursor: null,
      pdfWindow: { id: sourceId, startPage } })
  })
  mocks.provider.mockImplementationOnce((params: ProviderParams) => {
    const found = knowledgeSearchResultSchema.parse(JSON.parse(params.input.find(item => item.type === "function_call_output")!.output!))
    const hit = found.results[0], location = hit.evidence.location!
    expect(hit.evidence.pdf?.startPage).toBe(startPage)
    return tool("read_workspace", { ids: [sourceId], personFields: null, tableAnalysis: null,
      documentRanges: [{ id: sourceId, start: location.start, end: location.end, pdfStartPage: startPage }] })
  })
  mocks.provider.mockImplementationOnce(() => stream([{ type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: JSON.stringify({
    responseKind: "answer", answerEvidenceIds: [sourceId], title: "Board readiness",
    summary: "Expansion remains unapproved. Read only the cited windows; image-only pages, other text and actuals remain unverified.",
    questions: [], unfulfilled: ["Unread pages", "Actuals"], decisions: [], removeReferences: [], items: [],
  }) }] }]))
}

function request(id: number, parent?: number, signal?: AbortSignal) {
  const input: ResearchRequest = { id: ID(id), target, prompt: parent ? "Continue in the next forty-page PDF window; check governance." : "Check governance in the opening PDF window.",
    skill: "planning", tariffVersion: "fixture", maximumCredits: 20, ...(parent ? { parentRunId: ID(parent) } : {}) }
  return new Request("http://localhost/api/workspace-ai/research", { method: "POST", headers: { origin: "http://localhost", "Content-Type": "application/json" }, body: JSON.stringify(input), signal })
}
async function savedOpening() {
  queueWindow(1)
  const response = await handleWorkspaceResearch(request(1))
  const value = await response.json()
  expect(value, JSON.stringify({ diagnostics: mocks.diagnostic.mock.calls, calls: mocks.provider.mock.calls.length, sizes: mocks.provider.mock.calls.map(([params]) => Buffer.byteLength(JSON.stringify(params))) })).toMatchObject({ run: { status: "succeeded", result: { sources: [{ id: sourceId, evidence: { pdf: { startPage: 1, pages: [1], unreadPages: [2] } } }] } } })
  return value.run.result as ResearchResult
}

// Three complete admitted runs repeatedly exercise the real isolated PDF parser.
it("saves, reloads and continues two later PDF windows with separate offsets and retained gaps", { timeout: 30000 }, async () => {
  await savedOpening()
  const first = await getWorkspaceConversation(target, ID(1))
  expect(first.turns?.[0]).toMatchObject({ unavailable: false, sources: [{ id: sourceId, evidence: { pdf: { startPage: 1 } } }] })
  for (const [id, startPage, priorPage] of [[2, 41, 1], [3, 81, 41]]) {
    queueWindow(startPage, priorPage)
    const response = await (await handleWorkspaceResearch(request(id, id - 1))).json()
    expect(response.run?.status, JSON.stringify({ id, diagnostics: mocks.diagnostic.mock.calls })).toBe("succeeded")
    const reloaded = await readResearchRun(ID(id), target)
    const result = reloaded.result!
    expect(result.sources[0].evidence).toMatchObject({ coverage: "excerpt", pdf: { startPage, unreadPages: [startPage + 2] }, textCoverage: { complete: false } })
    expect(result.sources[0].evidence?.pdf?.priorWindows?.map(window => window.startPage)).toEqual(id === 2 ? [1] : [1, 41])
    expect(result.dependencies?.records.filter(record => record.detailFingerprint).map(record => record.pdfStartPage).sort((a, b) => a! - b!)).toEqual(id === 2 ? [1, 41] : [1, 41, 81])
  }
  expect(mocks.reserve).toHaveBeenCalledTimes(3); expect(mocks.settle).toHaveBeenCalledTimes(3)
  expect(mocks.provider).toHaveBeenCalledTimes(9)
  for (const [params] of mocks.provider.mock.calls) expect(Buffer.byteLength(JSON.stringify(params))).toBeLessThanOrEqual(20000)
  const final = await getWorkspaceConversation(target, ID(1))
  expect(final.turns).toHaveLength(3)
  expect(final.turns?.every(turn => !turn.unavailable)).toBe(true)
})

it.each(["bytes", "revision", "audience", "actor", "organization", "canvas"])("refuses saved PDF continuation after %s changes before another reservation or dispatch", async change => {
  await savedOpening()
  if (change === "bytes") { bytes = Buffer.from(bytes); bytes[bytes.indexOf(Buffer.from("Helvetica")) + 1] = 97 }
  if (change === "revision") source = { ...source, revision: "2026-11-12T13:00:00Z" }
  if (change === "audience") mocks.audience.mockResolvedValue([])
  if (change === "actor") mocks.context.mockResolvedValue({ ...context, user: { id: ID(99) } })
  if (change === "organization") mocks.context.mockResolvedValue({ ...context, target: { ...target, organizationId: ID(99) } })
  if (change === "canvas") mocks.context.mockResolvedValue({ ...context, canvasId: ID(99) })
  const result = await (await handleWorkspaceResearch(request(2, 1))).json()
  expect(result.reserved).toBe(false); expect(result.run).toBeUndefined()
  expect(mocks.reserve).toHaveBeenCalledTimes(1); expect(mocks.provider).toHaveBeenCalledTimes(3)
  const history = await getWorkspaceConversation(target, ID(1))
  expect(history.turns?.some(turn => !turn.unavailable)).not.toBe(true)
})

it("cancels a later-window read without another dispatch or a persisted partial answer", async () => {
  await savedOpening()
  queueWindow(41, 1, () => {
    mocks.download.mockImplementationOnce(async () => {
      ledger.get(ID(2))!.cancel_requested_at = "2026-11-12T13:00:00Z"
      return { data: new Blob([new Uint8Array(bytes)]).stream(), error: null }
    })
  })
  const value = await (await handleWorkspaceResearch(request(2, 1))).json()
  expect(value).toMatchObject({ run: { status: "canceled", result: null } })
  expect(mocks.provider).toHaveBeenCalledTimes(4)
  expect(ledger.get(ID(2))?.proposal).toBeNull()
  expect((await readResearchRun(ID(1), target)).result?.sources[0].evidence?.pdf?.startPage).toBe(1)
})

it("does not reserve a canceled request after restoring saved PDF context", async () => {
  await savedOpening()
  const controller = new AbortController(); controller.abort()
  const value = await (await handleWorkspaceResearch(request(2, 1, controller.signal))).json()
  expect(value.reserved).toBe(false)
  expect(mocks.reserve).toHaveBeenCalledTimes(1); expect(mocks.provider).toHaveBeenCalledTimes(3)
})
