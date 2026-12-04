import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { createManagedConversationPort, loadManagedConversationStopPort, loadManagedQuestionConversationPort, prepareManagedNativeContext } from "@/features/workspace-ai/server/managed-conversation"
import type { ResearchContext } from "@/features/workspace-ai/server/research-context"
import type { ResearchRequest } from "@/features/workspace-ai/research-types"
import type { ManagedConversationConfiguration, ManagedQuestionPort } from "@/features/workspace-ai/managed-conversation-types"

const f = vi.hoisted(() => ({ rpc: vi.fn(), prior: vi.fn(), canvas: vi.fn(), reserve: vi.fn(), claim: vi.fn(), bind: vi.fn(), result: vi.fn(), cancel: vi.fn() }))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ rpc: f.rpc }) }))
vi.mock("@/features/workspace-ai/server/research-canvas-access", () => ({ assertResearchCanvasAccess: f.canvas }))
vi.mock("@/features/ai-credits/accounting", async original => ({
  managedChatNativeContextSchema: (await original<typeof import("@/features/ai-credits/accounting")>()).managedChatNativeContextSchema,
  readAiRun: f.prior, reserveManagedChatTurn: f.reserve, claimManagedChatTurn: f.claim,
  correlateManagedChatTurn: f.bind, recordManagedChatResult: f.result, cancelManagedChatTurn: f.cancel }))

const runId = "11111111-1111-4111-8111-111111111111", organizationId = "22222222-2222-4222-8222-222222222222"
const actorId = "33333333-3333-4333-8333-333333333333", parentId = "44444444-4444-4444-8444-444444444444"
const target = { mode: "new_objective" as const, organizationId, canvasId: null, revision: 0 }
const context = { user: { id: actorId }, target, canvasId: null } as ResearchContext
const request: ResearchRequest = { id: runId, target, prompt: "A plain question", tariffVersion: "fixture", maximumCredits: 10, skill: "research" }
const configuration: ManagedConversationConfiguration = { configurationHash: "a".repeat(64), generationEnabled: false,
  maximumProviderExposureMicrodollars: null, boundEvidence: null, maxCredits: 10, memberBillingEnabled: false,
  tariff: { version: "fixture", model: "fixture", inputMicrodollarsPerMillion: 1, cachedMicrodollarsPerMillion: 0, outputMicrodollarsPerMillion: 2, microdollarsPerCredit: 10 } }
const unknown = { state: "unknown", runId, reason: "accounting_unavailable" }
const success = { outcome: "succeeded" as const, replyKind: "answer" as const, summary: "A bounded answer", usage: null,
  observationSequence: 1, providerSessionId: "session", rootTurnId: "root" }
const make = (change: Partial<ResearchRequest> = {}) => createManagedConversationPort({ context, request: { ...request, ...change }, configurationHash: configuration.configurationHash })
const current = (identity: Awaited<ReturnType<typeof make>>["identity"]) => ({ state: "authorized", identity, canvasId: null,
  providerSessionId: null, rootTurnId: null, previousRootTurnId: null, knownRootTurnIds: [] })
const response = (data: unknown) => ({ data, error: null })
const snapshot = () => ({ version: 1, id: runId, status: "succeeded", credits: 0, resultRevision: 1, applicability: "read_only",
  result: { responseKind: "answer", title: "Answer", summary: success.summary, items: [], questions: [], decisions: [], removeReferences: [], sources: [], target, runId } })
beforeEach(() => { Object.values(f).forEach(fn => fn.mockReset()); f.canvas.mockResolvedValue(undefined) })

const nativeContext = { ...context, graph: { particles: [], links: [] } } as unknown as ResearchContext
const nativeConfiguration: ManagedConversationConfiguration = { ...configuration, generationEnabled: true, maxCredits: 0,
  tariff: { ...configuration.tariff, model: "gpt-6.1-sol" },
  nativeContextProfileHash: configuration.configurationHash,
  staging: { policyId: parentId, environment: "staging", providerProjectId: "proj_native_fixture" } }
const nativeSection = { id: "native-guide", title: "Useful guide", slug: "useful-guide", content: "<p>PRIVATE_NATIVE_BODY</p>", lastUpdated: null, documentSource: "editor" }
const nativeSnapshot = (changes: Record<string, unknown> = {}) => ({ state: "native_source", runId, organizationId, actorId, canvasId: null,
  configurationHash: configuration.configurationHash, policyId: parentId, sourceId: "document:native-guide",
  sourceVersion: "d".repeat(64), snapshotVersion: "e".repeat(64), section: nativeSection, ...changes })
const prepareNative = (overrides: Partial<Parameters<typeof prepareManagedNativeContext>[0]> = {}) => prepareManagedNativeContext({
  context: nativeContext, runId, reference: { id: "document:native-guide", revision: null }, configuration: nativeConfiguration, ...overrides })
const nativeRequest = (overrides: Partial<ResearchRequest> = {}): ResearchRequest => ({ ...request, billingMode: "staging_allowance", maximumCredits: 0, ...overrides })
async function nativeBinding() {
  f.rpc.mockResolvedValueOnce(response(nativeSnapshot()))
  const prepared = await prepareNative()
  if (prepared.state !== "prepared") throw new Error("Expected native preparation")
  return prepared.binding
}
async function nativeParent(binding?: Awaited<ReturnType<typeof nativeBinding>>) {
  const initial = await make()
  return { ...current({ ...initial.identity, runId: parentId, conversationId: parentId }),
    status: "succeeded", targetRevision: 0, nativeContextProfileHash: configuration.configurationHash,
    ...(binding ? { nativeContext: binding } : {}) }
}

describe("managed native conversation boundary", () => {
  it("authorizes an empty native capability before reserving without inventing a source", async () => {
    const port = await createManagedConversationPort({ context, request: nativeRequest(), configurationHash: configuration.configurationHash })
    f.rpc.mockResolvedValueOnce(response({ state: "native_ready", runId, nativeContextProfileHash: configuration.configurationHash }))
    f.reserve.mockResolvedValueOnce({ state: "reserved", runId, created: true, dispatch: false })
    expect((await port.reserve(nativeConfiguration)).state).toBe("reserved")
    expect(port.nativeContextProfileHash).toBe(configuration.configurationHash)
    expect(port.nativeContext).toBeUndefined()
    expect(f.reserve.mock.calls[0][0]).not.toHaveProperty("nativeContext")
    expect(f.reserve.mock.calls[0][0]).not.toHaveProperty("nativeContextProfileHash")
    f.rpc.mockResolvedValueOnce(response({ ...current(port.identity), nativeContextProfileHash: configuration.configurationHash }))
    expect((await port.readAuthority()).state).toBe("authorized")
  })
  it("withholds finance and SDK admission when the forward gate is missing or generation is OFF", async () => {
    const port = await createManagedConversationPort({ context, request: nativeRequest(), configurationHash: configuration.configurationHash })
    f.rpc.mockRejectedValueOnce(new Error("Missing native forward contract"))
    expect((await port.reserve(nativeConfiguration)).state).toBe("unknown")
    expect(f.reserve).not.toHaveBeenCalled()
    f.rpc.mockClear()
    expect(await port.reserve({ ...nativeConfiguration, generationEnabled: false })).toMatchObject({ state: "denied", reason: "ai_disabled" })
    expect(f.rpc).not.toHaveBeenCalled()
  })
  it("requires exact native provenance on every private authority read", async () => {
    const binding = await nativeBinding()
    const port = await createManagedConversationPort({ context, request: nativeRequest({ context: [{ id: binding.sourceId, revision: null }] }),
      configurationHash: configuration.configurationHash, nativeContext: binding })
    f.rpc.mockResolvedValueOnce(response({ ...current(port.identity), nativeContextProfileHash: configuration.configurationHash, nativeContext: binding }))
    expect((await port.readAuthority()).state).toBe("authorized")
    const copy = port.nativeContext!
    copy.sources[0].title = "Caller changed its copy"
    expect(port.nativeContext!.sources[0].title).toBe(binding.sources[0].title)
    f.rpc.mockResolvedValueOnce(response({ ...current(port.identity), nativeContextProfileHash: configuration.configurationHash }))
    expect(await port.readAuthority()).toMatchObject({ state: "unavailable", reason: "sources_changed" })
  })
  it("retains and refreshes inherited provenance after deselection without new disclosure", async () => {
    const binding = await nativeBinding()
    f.rpc.mockResolvedValueOnce(response(await nativeParent(binding)))
    const port = await createManagedConversationPort({ context, request: nativeRequest({ parentRunId: parentId }), configurationHash: configuration.configurationHash })
    expect(port.nativeContext).toEqual(binding)
    const refreshed = { ...binding, snapshotVersion: "f".repeat(64) }
    f.rpc.mockResolvedValueOnce(response({ state: "native_ready", runId, nativeContextProfileHash: configuration.configurationHash, nativeContext: refreshed }))
    f.reserve.mockResolvedValueOnce({ state: "reserved", runId, created: true, dispatch: false })
    expect((await port.reserve(nativeConfiguration)).state).toBe("reserved")
    expect(port.nativeContext).toEqual(refreshed)
    expect(f.rpc.mock.calls.at(-1)?.[1].p_payload).toMatchObject({ inheritNativeContext: true })
    expect(f.reserve.mock.calls[0][0].nativeContext).toEqual(refreshed)
  })
  it("lets the first document join an already approved empty native conversation", async () => {
    const binding = await nativeBinding()
    f.rpc.mockResolvedValueOnce(response(await nativeParent()))
    const port = await createManagedConversationPort({ context, request: nativeRequest({ parentRunId: parentId, context: [{ id: binding.sourceId, revision: null }] }),
      configurationHash: configuration.configurationHash, nativeContext: binding })
    expect(port.nativeContext).toEqual(binding)
    expect(port.identity.conversationId).toBe(parentId)
  })
  it("preserves the strongest inherited disclosure when a newly fitted excerpt is smaller", async () => {
    const retained = await nativeBinding(), source = retained.sources[0], evidence = source.evidence
    const smaller = { ...retained, disclosureHash: "c".repeat(64), sources: [{ ...source, evidence: { ...evidence,
      coverage: "excerpt", characters: 10, textCoverage: { ...evidence.textCoverage, complete: false, ranges: [{ start: 0, end: 10 }] },
      location: { kind: "reader_text", start: 0, end: 10 } } }] } as typeof retained
    f.rpc.mockResolvedValueOnce(response(await nativeParent(retained)))
    const port = await createManagedConversationPort({ context, request: nativeRequest({ parentRunId: parentId, context: [{ id: retained.sourceId, revision: null }] }),
      configurationHash: configuration.configurationHash, nativeContext: smaller })
    expect(port.nativeContext!.sources).toEqual(retained.sources)
    expect(port.nativeContext!.disclosureHash).toBe(smaller.disclosureHash)
    expect(port.nativeContext!.dependencies).toEqual(retained.dependencies)
  })
  it("reports a typed profile transition while preserving old conversations", async () => {
    const parent = await nativeParent()
    f.rpc.mockResolvedValueOnce(response({ ...parent, identity: { ...parent.identity, configurationHash: "b".repeat(64) } }))
    await expect(createManagedConversationPort({ context, request: nativeRequest({ parentRunId: parentId }), configurationHash: configuration.configurationHash }))
      .rejects.toMatchObject({ reason: "profile_changed" })
    expect(f.reserve).not.toHaveBeenCalled()
  })
})

it.skipIf(!process.env.P01_NATIVE_WIRE_FIXTURE)("accepts actual native RPC snapshots and lifecycle readbacks through the real producer", async () => {
  const fixturePath = process.env.P01_NATIVE_WIRE_FIXTURE!
  if (fixturePath !== ".tmp/m1b-chat/m1c-native-wire.json") throw new Error("Only the owned native wire fixture is permitted")
  const wire = JSON.parse(readFileSync(fixturePath, "utf8")) as {
    source: unknown; configuration: ManagedConversationConfiguration; request: ResearchRequest; actorId: string
    ready: unknown; reserved: unknown; authorityUnbound: unknown; claimed: unknown; bound: unknown; authorityBound: unknown
    questionLoad: unknown; questionWork: unknown; terminal: unknown; snapshot: unknown
  }
  const nativeScope = { ...nativeContext, user: { id: wire.actorId }, target: wire.request.target } as ResearchContext
  const preparedPath = ".tmp/m1b-chat/m1c-native-wire-prepared.json"
  if (process.env.P01_NATIVE_WIRE_PHASE === "prepare") {
    f.rpc.mockResolvedValueOnce(response(wire.source))
    const prepared = await prepareManagedNativeContext({ context: nativeScope, runId: wire.request.id,
      reference: wire.request.context![0], configuration: wire.configuration })
    expect(prepared.state).toBe("prepared")
    if (prepared.state !== "prepared") throw new Error("Native RPC snapshot was rejected")
    const port = await createManagedConversationPort({ context: nativeScope, request: wire.request,
      configurationHash: wire.configuration.configurationHash, questionsEnabled: true, nativeContext: prepared.binding })
    writeFileSync(preparedPath, JSON.stringify({ ...prepared, identity: port.identity }, null, 2) + "\n", { flag: "wx", mode: 0o600 })
    expect(f.reserve).not.toHaveBeenCalled(); expect(f.claim).not.toHaveBeenCalled()
    return
  }
  const prepared = JSON.parse(readFileSync(preparedPath, "utf8")) as Extract<Awaited<ReturnType<typeof prepareManagedNativeContext>>, { state: "prepared" }>
  const port = await createManagedConversationPort({ context: nativeScope, request: wire.request,
    configurationHash: wire.configuration.configurationHash, questionsEnabled: true, nativeContext: prepared.binding })
  f.rpc.mockResolvedValueOnce(response(wire.ready)); f.reserve.mockResolvedValueOnce(wire.reserved)
  expect(await port.reserve(wire.configuration)).toEqual(wire.reserved)
  f.rpc.mockResolvedValueOnce(response(wire.authorityUnbound))
  expect(await port.readAuthority()).toEqual(wire.authorityUnbound)
  f.rpc.mockResolvedValueOnce(response(wire.authorityUnbound)); f.claim.mockResolvedValueOnce(wire.claimed)
  expect(await port.claim({ kind: "start" })).toEqual(wire.claimed)
  f.bind.mockResolvedValueOnce(wire.bound)
  expect(await port.bind({ providerSessionId: "native-wire-session", rootTurnId: "native-wire-root", providerRequestId: null, transport: "accepted" })).toEqual(wire.bound)
  f.rpc.mockResolvedValueOnce(response(wire.questionLoad))
  const recovered = await loadManagedQuestionConversationPort({ runId: wire.request.id, organizationId: wire.request.target.organizationId,
    actorId: wire.actorId, configurationHash: wire.configuration.configurationHash, questionsEnabled: true })
  if (recovered.state !== "managed") throw new Error("Native question reload was rejected")
  expect(recovered.conversation.nativeContext).toEqual(prepared.binding)
  f.rpc.mockResolvedValueOnce(response(wire.questionWork))
  expect(await recovered.conversation.questions.readWork()).toEqual(wire.questionWork)
  f.rpc.mockResolvedValueOnce(response(wire.authorityBound)); f.result.mockResolvedValueOnce(wire.terminal)
  f.rpc.mockResolvedValueOnce(response(wire.snapshot))
  expect(await port.complete({ ...success, providerSessionId: "native-wire-session", rootTurnId: "native-wire-root", summary: "Synthetic native wire answer" }))
    .toMatchObject({ state: "recorded", snapshot: wire.snapshot })
})

describe("managed native snapshot producer ABI", () => {
  it("derives bounded disclosure and existing provenance from one authoritative snapshot", async () => {
    f.rpc.mockResolvedValueOnce(response(nativeSnapshot()))
    const prepared = await prepareNative()
    expect(prepared.state).toBe("prepared")
    if (prepared.state !== "prepared") throw new Error("Expected native snapshot")
    expect(prepared.disclosure).toMatchObject({ id: "document:native-guide", content: "PRIVATE_NATIVE_BODY", revision: null,
      evidence: { coverage: "complete", characters: 19 } })
    expect(prepared.binding).toMatchObject({ profileHash: configuration.configurationHash, sourceVersion: "d".repeat(64),
      snapshotVersion: "e".repeat(64), dependencies: { version: 1, records: [{ id: "document:native-guide", kind: "document" }] } })
    expect(prepared.binding.disclosureHash).toBe(createHash("sha256").update(JSON.stringify(prepared.disclosure)).digest("hex"))
    expect(prepared.binding.dependencies.records[0].fingerprint).not.toBe(prepared.binding.sourceVersion)
    expect(JSON.stringify(prepared.binding)).not.toContain("PRIVATE_NATIVE_BODY")
    expect(f.rpc.mock.calls[0][1].p_payload).toMatchObject({ sourceId: "document:native-guide", nativeContextProfileHash: configuration.configurationHash,
      policyId: parentId, providerProjectId: "proj_native_fixture", environment: "staging" })
    expect(f.reserve).not.toHaveBeenCalled(); expect(f.claim).not.toHaveBeenCalled()
  })
  it("closes the data gate before any private read when the native profile is absent", async () => {
    expect(await prepareNative({ configuration })).toMatchObject({ state: "denied", reason: "admission_closed", dispatch: false })
    expect(f.rpc).not.toHaveBeenCalled()
  })
  it("rejects uploaded references and native IDs backed by Drive", async () => {
    expect(await prepareNative({ reference: { id: `file:${runId}`, revision: null } })).toMatchObject({ state: "denied", reason: "unsupported_source" })
    expect(f.rpc).not.toHaveBeenCalled()
    f.rpc.mockResolvedValueOnce(response(nativeSnapshot({ section: { ...nativeSection, documentSource: "google_drive" } })))
    expect(await prepareNative()).toMatchObject({ state: "denied", reason: "source_changed" })
  })
  it.each(["organizationId", "actorId", "runId", "policyId"])("rejects a foreign snapshot %s", async field => {
    f.rpc.mockResolvedValueOnce(response(nativeSnapshot({ [field]: "55555555-5555-4555-8555-555555555555" })))
    expect(await prepareNative()).toMatchObject({ state: "denied", reason: "access_denied", dispatch: false })
  })
  it("uses the exact selected display revision without treating null as a version proof", async () => {
    f.rpc.mockResolvedValueOnce(response(nativeSnapshot({ section: { ...nativeSection, lastUpdated: "new-label" } })))
    expect(await prepareNative()).toMatchObject({ state: "denied", reason: "source_changed" })
    f.rpc.mockResolvedValueOnce(response(nativeSnapshot({ sourceVersion: null })))
    expect(await prepareNative()).toMatchObject({ state: "unknown", reason: "native_context_unavailable", dispatch: false })
  })
  it("keeps native surrogate boundaries and fingerprints content beyond the disclosed excerpt", async () => {
    const content = "a".repeat(5999) + "😀 PRIVATE_TAIL"
    f.rpc.mockResolvedValueOnce(response(nativeSnapshot({ section: { ...nativeSection, content } })))
    const first = await prepareNative()
    f.rpc.mockResolvedValueOnce(response(nativeSnapshot({ section: { ...nativeSection, content: content + " changed" } })))
    const second = await prepareNative()
    if (first.state !== "prepared" || second.state !== "prepared") throw new Error("Expected bounded native read")
    expect(first.disclosure.content).toHaveLength(5999)
    expect(first.disclosure.evidence).toMatchObject({ coverage: "excerpt", characters: 5999, textCoverage: { complete: false, ranges: [{ start: 0, end: 5999 }] } })
    expect(first.binding.dependencies.records[0].fingerprint).not.toBe(second.binding.dependencies.records[0].fingerprint)
  })
  it("withholds the snapshot on a missing or failed forward RPC", async () => {
    f.rpc.mockRejectedValueOnce(new Error("Missing native source contract"))
    expect(await prepareNative()).toMatchObject({ state: "unknown", dispatch: false })
  })
  it.each([["40001", "source_changed"], ["42501", "access_denied"]])("returns definite source admission denial for SQLSTATE %s", async (code, reason) => {
    f.rpc.mockResolvedValueOnce({ data: null, error: { code, message: "Private database detail" } })
    expect(await prepareNative()).toEqual({ state: "denied", runId, reason, dispatch: false })
    expect(f.reserve).not.toHaveBeenCalled()
  })
})

describe("server-owned managed conversation authority", () => {
  it("preserves a parent RPC failure without applying native recovery to ordinary managed chat", async () => {
    const error = { code: "42501", message: "Private database detail" }
    f.rpc.mockResolvedValueOnce({ data: null, error })
    await expect(make({ parentRunId: parentId })).rejects.toEqual(error)
    expect(f.reserve).not.toHaveBeenCalled()
  })
  it("derives private identity and prompt hash from verified context", async () => {
    const port = await make(), repeated = await make(), changed = await make({ prompt: "A different question" })
    expect(port.identity).toMatchObject({ runId, organizationId, actorId, conversationId: runId, parentRunId: null, turn: 1, draftRevision: 0 })
    expect(repeated.identity.inputHash).toBe(port.identity.inputHash)
    expect(changed.identity.inputHash).not.toBe(port.identity.inputHash)
    expect(f.rpc).not.toHaveBeenCalled()
    await port.reserve(configuration)
    expect(f.reserve).toHaveBeenCalledWith({ ...port.identity, ...configuration, conversation: { prompt: request.prompt, canvasId: null, targetRevision: 0 } })
  })
  it("never accepts client runtime or actor overrides", async () => {
    await expect(make({ runtime: "managed_chat" } as Partial<ResearchRequest>)).rejects.toThrow()
    await expect(createManagedConversationPort({ context: { ...context, canvasId: parentId }, request, configurationHash: configuration.configurationHash })).rejects.toThrow()
    expect(f.reserve).not.toHaveBeenCalled()
  })
  it("rejects pricing/configuration mismatches before admission", async () => {
    const port = await make()
    expect(await port.reserve({ ...configuration, configurationHash: "b".repeat(64) })).toEqual(unknown)
    expect(await port.reserve({ ...configuration, maxCredits: 11 })).toEqual(unknown)
    expect(f.reserve).not.toHaveBeenCalled()
  })
  it("pins a follow-up to a durable managed parent rather than browser history", async () => {
    const root = await make()
    f.rpc.mockResolvedValueOnce(response({ ...current({ ...root.identity, runId: parentId, conversationId: parentId }), status: "succeeded", targetRevision: 0 }))
    const next = await make({ parentRunId: parentId })
    expect(next.identity).toMatchObject({ conversationId: parentId, parentRunId: parentId, turn: 2 })
    expect(f.rpc.mock.calls[0][1]).toMatchObject({ p_action: "parent", p_id: parentId, p_actor_id: actorId })
  })
  it.each(["runId", "organizationId", "actorId"] as const)("rejects a parent receipt with a different %s", async field => {
    const root = await make()
    const identity = { ...root.identity, runId: parentId, conversationId: parentId, [field]: runId }
    f.rpc.mockResolvedValueOnce(response({ ...current(identity), status: "succeeded", targetRevision: 0 }))

    await expect(make({ parentRunId: parentId })).rejects.toMatchObject({ reason: "conversation_changed" })
    expect(f.reserve).not.toHaveBeenCalled()
    expect(f.claim).not.toHaveBeenCalled()
  })
  it("checks the entire immutable prompt chain before indicating that history is file-free", async () => {
    const leafId = "66666666-6666-4666-8666-666666666666"
    const root = await make()
    f.rpc.mockResolvedValueOnce(response({ ...current({ ...root.identity, runId: leafId, conversationId: parentId, parentRunId: parentId, turn: 2 }), status: "succeeded", targetRevision: 0 }))
    const currentTurn = await make({ parentRunId: leafId })
    const past = (id: string, turn: number, parent: string | null, prompt: string) => ({ id, prompt,
      target: { ...target, runtime: "managed_chat", userId: actorId, conversation: { id: parentId, parentId: parent, turn } } })
    const leaf = past(leafId, 2, parentId, "A later message")
    const first = past(parentId, 1, null, "Hello")
    f.prior.mockResolvedValueOnce(leaf).mockResolvedValueOnce(first)
    expect(await currentTurn.verifyFileFreeHistory?.()).toBe(true)
    expect(f.prior.mock.calls).toEqual([[leafId, organizationId, actorId], [parentId, organizationId, actorId]])
    for (const bad of [{ ...first, prompt: '{"attachedText":{"name":"private"}}' }, { ...first, id: leafId },
      { ...first, target: { ...first.target, canvasId: leafId } }, null]) {
      f.prior.mockResolvedValueOnce(leaf).mockResolvedValueOnce(bad)
      expect(await currentTurn.verifyFileFreeHistory?.()).toBe(false)
    }
  })
  it("qualifies budget ancestry using scoped immutable receipts and rejects files, funding, stale chains and inaccessible history", async () => {
    const leafId = "66666666-6666-4666-8666-666666666666"
    const root = await make()
    f.rpc.mockResolvedValueOnce(response({ ...current({ ...root.identity, runId: leafId, conversationId: parentId, parentRunId: parentId, turn: 2 }), status: "succeeded", targetRevision: 0 }))
    const currentTurn = await make({ parentRunId: leafId })
    const dependencies = { version: 1, contextFingerprint: "f".repeat(64), records: [] }
    const table = { kind: "budget_table", title: "School budget", rows: [{ category: "Paper", amount: "100" }] }
    const revised = { ...table, rows: [{ category: "Paper", amount: "125" }] }
    const revision = { kind: "budget_table_revision", sourceRunId: parentId, previousRunId: parentId, table: revised }
    const past = (id: string, turn: number, parent: string | null, summary: unknown) => ({ id, prompt: "Make a school budget.", status: "succeeded",
      proposal: JSON.stringify({ runId: id, target, responseKind: "answer", summary: JSON.stringify(summary), sources: [], dependencies }),
      target: { ...target, runtime: "managed_chat", userId: actorId, conversation: { id: parentId, parentId: parent, turn } } })
    const first = past(parentId, 1, null, table)
    const leaf = past(leafId, 2, parentId, revision)
    f.prior.mockResolvedValueOnce(leaf).mockResolvedValueOnce(first)
    expect(await currentTurn.readBudgetHistory?.()).toEqual([{ sourceRunId: parentId, runId: leafId, table: revised }])
    for (const firstBad of [
      { ...first, prompt: '{"attachedText":{"name":"private"}}' },
      { ...first, status: "failed" },
      { ...first, proposal: null },
      { ...first, proposal: JSON.stringify({ ...JSON.parse(first.proposal), dependencies: { ...dependencies, nativeFileIds: [parentId] } }) },
      { ...first, proposal: JSON.stringify({ ...JSON.parse(first.proposal), sources: [{ id: "gated document" }] }) },
      { ...first, target: { ...first.target, canvasId: leafId } },
      past(parentId, 1, null, { kind: "funding_reply", resourceId: null, references: [], text: "Scoped funding" }),
    ]) {
      f.prior.mockResolvedValueOnce(leaf).mockResolvedValueOnce(firstBad)
      expect(await currentTurn.readBudgetHistory?.()).toBeNull()
    }
    f.prior.mockResolvedValueOnce(past(leafId, 2, parentId, { ...revision, previousRunId: leafId })).mockResolvedValueOnce(first)
    expect(await currentTurn.readBudgetHistory?.()).toBeNull()
  })
  it("rejects a running, legacy or changed parent", async () => {
    f.rpc.mockResolvedValue(response({ state: "not_managed" }))
    await expect(make({ parentRunId: parentId })).rejects.toThrow()
    expect(f.reserve).not.toHaveBeenCalled()
  })
  it("rechecks canvas authorization before every disclosure", async () => {
    const port = await make(); f.rpc.mockResolvedValue(response(current(port.identity)))
    expect((await port.readAuthority()).state).toBe("authorized")
    f.canvas.mockRejectedValueOnce(new Error("Revoked"))
    expect(await port.readAuthority()).toMatchObject({ state: "unavailable", runId, reason: "access_denied" })
    expect(f.rpc).toHaveBeenCalledTimes(1)
  })
  it.each(["actorId", "inputHash", "configurationHash", "conversationId"])("rejects changed stored %s", async field => {
    const port = await make()
    f.rpc.mockResolvedValue(response(current({ ...port.identity, [field]: field.endsWith("Hash") ? "b".repeat(64) : parentId })))
    expect((await port.readAuthority()).state).toBe("unavailable")
  })
})

describe("atomic managed reply publication", () => {
  it("returns terminal UI state only after the accounting/publication receipt", async () => {
    const port = await make(); f.rpc.mockResolvedValueOnce(response(current(port.identity))).mockResolvedValueOnce(response(snapshot()))
    f.result.mockResolvedValueOnce({ state: "recorded", runId, memberBilling: "disabled", providerCostState: "unconfirmed" })
    expect(await port.complete(success)).toMatchObject({ state: "recorded", runId, snapshot: { resultRevision: 1, result: { summary: success.summary } } })
    expect(f.result).toHaveBeenCalledWith({ ...port.identity, outcome: success.outcome, replyKind: success.replyKind, replyText: success.summary,
      usage: null, observationSequence: 1, providerSessionId: "session", rootTurnId: "root" })
    expect(f.rpc.mock.calls[1][1].p_action).toBe("snapshot")
  })
  it.each([unknown, { state: "existing", runId, dispatch: false }])("does not fabricate a terminal snapshot for %j", async receipt => {
    const port = await make(); f.rpc.mockResolvedValueOnce(response(current(port.identity))); f.result.mockResolvedValueOnce(receipt)
    expect(await port.complete(success)).toEqual(receipt)
    expect(f.rpc).toHaveBeenCalledTimes(1)
  })
  it("does not truncate oversized answers or publish after revocation", async () => {
    const port = await make(); f.rpc.mockResolvedValue(response(current(port.identity)))
    expect(await port.complete({ ...success, summary: "x".repeat(1501) })).toEqual(unknown)
    f.canvas.mockRejectedValueOnce(new Error("Revoked"))
    expect(await port.complete(success)).toEqual(unknown)
    expect(f.result).not.toHaveBeenCalled()
  })
  it("retains the application UUID if durable snapshot readback is unavailable", async () => {
    const port = await make(); f.rpc.mockResolvedValueOnce(response(current(port.identity))).mockRejectedValueOnce(new Error("Lost readback"))
    f.result.mockResolvedValueOnce({ state: "recorded", runId, memberBilling: "disabled", providerCostState: "unconfirmed" })
    expect(await port.complete(success)).toEqual(unknown)
    expect(f.result).toHaveBeenCalledTimes(1)
    expect(f.claim).not.toHaveBeenCalled()
  })
})

describe("ownership-only managed stop after reload", () => {
  const scope = { runId, organizationId, actorId }
  const observation = { providerProjectId: "proj_saved", providerSessionId: "session", rootTurnId: "root",
    providerStatus: "completed" as const, providerRequestId: "req_stop", observedAt: "2026-11-17T07:30:00.000Z",
    providerCompletedAt: 1794898923, usage: { inputTokens: 8064, cachedInputTokens: 7929, outputTokens: 41 } }
  const recovery = async () => {
    f.rpc.mockResolvedValueOnce(response({ state: "managed", runId }))
    const stop = await loadManagedConversationStopPort(scope)
    if (stop.state !== "managed" || !stop.recovery) throw new Error("Missing owned recovery fixture")
    return stop.recovery
  }
  it("uses no prompt/history/canvas authorization for a managed expense stop", async () => {
    f.rpc.mockResolvedValueOnce(response({ state: "managed", runId }))
    const stop = await loadManagedConversationStopPort(scope)
    expect(stop.state).toBe("managed"); expect(f.canvas).not.toHaveBeenCalled()
    if (stop.state !== "managed") throw new Error("Fixture not managed")
    f.cancel.mockResolvedValueOnce({ state: "claimed", runId, dispatch: true, providerSessionId: "session" })
    await stop.cancel({ operationId: parentId })
    expect(f.cancel).toHaveBeenCalledWith({ ...scope, operationId: parentId })
    f.rpc.mockResolvedValueOnce(response({ state: "recorded", runId }))
    expect(await stop.bindStopReceipt({ operationId: parentId, providerSessionId: "session", providerRequestId: "req_stop", transport: "accepted" })).toEqual({ state: "recorded", runId })
    expect(f.rpc.mock.calls[1][1].p_action).toBe("bind_stop")
  })
  it("reads only persisted private Stop bindings without source or deployment configuration", async () => {
    const port = await recovery()
    expect(f.rpc).toHaveBeenCalledTimes(1)
    const pending = { state: "pending", runId, providerProjectId: "proj_saved", providerSessionId: "session", rootTurnId: "root",
      stopRequestedAt: "2026-11-17T07:02:07.115374+00:00" }
    f.rpc.mockResolvedValueOnce(response(pending))
    expect(await port.read()).toEqual(pending)
    expect(f.rpc.mock.calls[1]).toEqual(["manage_workspace_ai_managed_stop", {
      p_action: "read", p_id: runId, p_org_id: organizationId, p_actor_id: actorId, p_payload: {},
    }])
    expect(f.canvas).not.toHaveBeenCalled()
    expect(f.reserve).not.toHaveBeenCalled()
  })
  it("accepts redacted settled and no-Stop snapshots without introducing recovery into automatic cancellation", async () => {
    const port = await recovery()
    f.rpc.mockResolvedValueOnce(response({ state: "not_requested", runId }))
    expect(await port.read()).toEqual({ state: "not_requested", runId })
    const settled = { state: "settled", runId, status: "canceled", memberChargedCredits: 0 }
    f.rpc.mockResolvedValueOnce(response(settled))
    expect(await port.read()).toEqual(settled)
    const normal = await make()
    expect(normal).not.toHaveProperty("recovery")
    expect(f.cancel).not.toHaveBeenCalled()
  })
  it("finalizes the actual provider terminal fact separately from application cancellation", async () => {
    const port = await recovery()
    const settled = { state: "settled", runId, status: "canceled", memberChargedCredits: 0 }
    f.rpc.mockResolvedValueOnce(response(settled))
    expect(await port.finalize(observation)).toEqual(settled)
    expect(f.rpc.mock.calls[1]).toEqual(["manage_workspace_ai_managed_stop", {
      p_action: "finalize", p_id: runId, p_org_id: organizationId, p_actor_id: actorId, p_payload: observation,
    }])
    expect(f.result).not.toHaveBeenCalled()
  })
  it("fails closed on malformed terminal evidence, cross-run receipts and uncertain transport", async () => {
    const port = await recovery()
    expect(await port.finalize({ ...observation, usage: { inputTokens: 1, cachedInputTokens: 2, outputTokens: 0 } })).toEqual(unknown)
    expect(f.rpc).toHaveBeenCalledTimes(1)
    f.rpc.mockResolvedValueOnce(response({ state: "settled", runId: parentId, status: "canceled", memberChargedCredits: 0 }))
    expect(await port.finalize(observation)).toEqual(unknown)
    f.rpc.mockResolvedValueOnce({ data: null, error: new Error("Uncertain read") })
    expect(await port.read()).toEqual(unknown)
    f.rpc.mockResolvedValueOnce(response({ state: "pending", runId, providerProjectId: "proj_saved", providerSessionId: "session",
      rootTurnId: null, stopRequestedAt: observation.observedAt }))
    expect(await port.read()).toEqual(unknown)
  })
  it("allows legacy fallback only for an explicit not_managed receipt", async () => {
    f.rpc.mockResolvedValueOnce(response({ state: "not_managed" }))
    expect(await loadManagedConversationStopPort(scope)).toEqual({ state: "not_managed" })
    f.rpc.mockRejectedValueOnce(new Error("Actor denied"))
    expect(await loadManagedConversationStopPort(scope)).toEqual(unknown)
  })
  it("rejects a stop classification for a different application run", async () => {
    f.rpc.mockResolvedValueOnce(response({ state: "managed", runId: parentId }))
    expect(await loadManagedConversationStopPort(scope)).toEqual(unknown)
    expect(f.cancel).not.toHaveBeenCalled()
  })
})

const operationId = "55555555-5555-4555-8555-555555555555", segmentId = "66666666-6666-4666-8666-666666666666"
const questionnaire = { title: "Choose a direction", items: [{ name: "direction", prompt: "Which direction?", description: null,
  required: true, multiple: true, choices: [{ value: "first", label: "First", description: null }, { value: "second", label: "Second", description: null }],
  input: { label: "Another direction", placeholder: "Optional details" } }] }
const question = { id: parentId, revision: 1, draftRevision: 0, state: "pending", questionnaire,
  draft: [{ name: "direction", values: ["first"], text: null, skipped: false }], canSubmit: true,
  lastDraftOperationId: null, receipt: null, cancellation: null }
const work = { segmentId, remainingMilliseconds: 119000, deadlineAt: "2030-01-01T00:02:00Z", humanDeadlineAt: "2030-01-02T00:00:00Z" }
const sha = (text: string) => createHash("sha256").update(text).digest("hex")
const binding = { providerSessionId: "session-private", rootTurnId: "root-private", callId: "call-private",
  argumentsHash: sha(JSON.stringify(questionnaire)), replyPrefix: "A private draft prefix" }
const revision = { questionId: parentId, revision: 1, draftRevision: 0, operationId }
async function recoveredQuestions(questionsEnabled = true) {
  const original = await make()
  f.rpc.mockImplementation(async (_rpc, args) => response(args.p_action === "load"
    ? { state: "loaded", runId, identity: original.identity, canvasId: null, prompt: request.prompt }
    : { state: "ready", runId, question }))
  const loaded = await loadManagedQuestionConversationPort({ runId, organizationId, actorId,
    configurationHash: configuration.configurationHash, questionsEnabled })
  if (loaded.state !== "managed") throw new Error("Expected recovered question port")
  return loaded.conversation
}

describe("managed question server producer", () => {
  it("keeps recovered owner scope outside the strict question command payload", async () => {
    const port = await recoveredQuestions()
    expect(await port.questions.read()).toEqual({ state: "ready", runId, question })
    expect(f.rpc.mock.calls.at(-1)).toEqual(["manage_workspace_ai_managed_question", {
      p_action: "read", p_id: runId, p_org_id: organizationId, p_actor_id: actorId,
      p_payload: { configurationHash: configuration.configurationHash, questionsEnabled: true },
    }])
    f.rpc.mockResolvedValueOnce(response({ state: "canceled", runId, questionId: parentId, operationId, dispatch: false }))
    expect((await port.questions.cancelQuestion(revision)).state).toBe("canceled")
    expect(f.rpc.mock.calls.at(-1)).toEqual(["manage_workspace_ai_managed_question", {
      p_action: "cancel", p_id: runId, p_org_id: organizationId, p_actor_id: actorId,
      p_payload: { configurationHash: configuration.configurationHash, questionsEnabled: true, ...revision },
    }])
    expect(f.reserve).not.toHaveBeenCalled(); expect(f.claim).not.toHaveBeenCalled()
  })
  it.skipIf(!process.env.P01_QUESTION_NATIVE_FIXTURE)("accepts saved real-role database responses through the actual port parsers", async () => {
    const wire = JSON.parse(readFileSync(process.env.P01_QUESTION_NATIVE_FIXTURE!, "utf8")) as {
      scope: Parameters<typeof loadManagedQuestionConversationPort>[0]
      load: unknown; readBefore: unknown; readSaved: unknown; workWaiting: unknown; workActive: unknown; workUnknown: unknown
      draftSaved: unknown; claim: unknown; claimReplay: unknown; bindUnknown: unknown; cancel: unknown
      saveInput: Parameters<ManagedQuestionPort["saveDraft"]>[0]
      claimInput: Parameters<ManagedQuestionPort["claimResponse"]>[0]
      bindInput: Parameters<ManagedQuestionPort["bindResponse"]>[0]
      cancelInput: Parameters<ManagedQuestionPort["cancelQuestion"]>[0]
    }
    f.rpc.mockResolvedValueOnce(response(wire.load))
    const loaded = await loadManagedQuestionConversationPort(wire.scope)
    expect(loaded.state).toBe("managed")
    if (loaded.state !== "managed") throw new Error("Native identity was rejected")
    const port = loaded.conversation.questions
    f.rpc.mockResolvedValueOnce(response(wire.readBefore))
    expect(await port.read()).toEqual(wire.readBefore)
    f.rpc.mockResolvedValueOnce(response(wire.workWaiting))
    expect(await port.readWork()).toEqual(wire.workWaiting)
    f.rpc.mockResolvedValueOnce(response(wire.readBefore)).mockResolvedValueOnce(response(wire.draftSaved))
    expect(await port.saveDraft(wire.saveInput)).toEqual(wire.draftSaved)
    f.rpc.mockResolvedValueOnce(response(wire.readSaved)).mockResolvedValueOnce(response(wire.claim))
    expect(await port.claimResponse(wire.claimInput)).toEqual(wire.claim)
    f.rpc.mockResolvedValueOnce(response(wire.workActive))
    expect(await port.readWork()).toEqual(wire.workActive)
    f.rpc.mockResolvedValueOnce(response(wire.readSaved)).mockResolvedValueOnce(response(wire.claimReplay))
    expect(await port.claimResponse(wire.claimInput)).toEqual(wire.claimReplay)
    f.rpc.mockResolvedValueOnce(response(wire.bindUnknown))
    expect(await port.bindResponse(wire.bindInput)).toEqual(wire.bindUnknown)
    f.rpc.mockResolvedValueOnce(response(wire.workUnknown))
    expect(await port.readWork()).toEqual(wire.workUnknown)
    f.rpc.mockResolvedValueOnce(response(wire.cancel))
    expect(await port.cancelQuestion(wire.cancelInput)).toEqual(wire.cancel)
    expect(f.reserve).not.toHaveBeenCalled(); expect(f.claim).not.toHaveBeenCalled(); expect(f.result).not.toHaveBeenCalled()
  })
  it("recovers stored identity and prompt without reserving or restarting a run", async () => {
    const port = await recoveredQuestions()
    expect(port.prompt).toBe(request.prompt)
    expect(await port.reserve(configuration)).toEqual({ state: "existing", runId, dispatch: false })
    expect(await port.claim({ kind: "start" })).toEqual({ state: "existing", runId, dispatch: false })
    expect(f.reserve).not.toHaveBeenCalled(); expect(f.claim).not.toHaveBeenCalled()
    expect(f.rpc.mock.calls[0][0]).toBe("manage_workspace_ai_managed_question")
    f.rpc.mockResolvedValueOnce(response(current(port.identity)))
    expect((await port.readAuthority()).state).toBe("authorized")
    f.result.mockResolvedValueOnce({ state: "recorded", runId, memberBilling: "disabled", providerCostState: "unconfirmed" })
    f.rpc.mockResolvedValueOnce(response(current(port.identity))).mockResolvedValueOnce(response(snapshot()))
    expect(await port.complete(success)).toMatchObject({ state: "recorded", snapshot: { id: runId } })
  })
  it("canonicalizes drafts against the saved definition and keeps private fields off the projection", async () => {
    const port = await recoveredQuestions()
    f.rpc.mockResolvedValueOnce(response({ state: "ready", runId, question })).mockResolvedValueOnce(response({ state: "saved", runId, question: { ...question, draftRevision: 1, lastDraftOperationId: operationId }, dispatch: false }))
    const result = await port.questions.saveDraft({ ...revision, draft: [{ name: "direction", values: ["second", "first"], text: "My wording", skipped: false }] })
    expect(result.state).toBe("saved")
    const payload = f.rpc.mock.calls.at(-1)?.[1].p_payload
    expect(JSON.parse(payload.draftText)).toEqual([{ name: "direction", values: ["first", "second"], text: "My wording", skipped: false }])
    expect(payload.draftHash).toBe(sha(payload.draftText))
    expect(JSON.stringify(result)).not.toContain("session-private")
    expect(f.result).not.toHaveBeenCalled()
  })
  it("rejects forged choices and implicit skips without a write or SDK claim", async () => {
    const port = await recoveredQuestions()
    const before = f.rpc.mock.calls.length
    expect(await port.questions.saveDraft({ ...revision, draft: [{ name: "direction", values: ["foreign"], text: null, skipped: false }] })).toMatchObject({ state: "denied", reason: "invalid_answer", dispatch: false })
    expect(f.rpc.mock.calls.slice(before).map(call => call[1].p_action)).toEqual(["read"])
    expect(await port.questions.claimResponse({ ...revision, kind: "skip" })).toMatchObject({ state: "denied", reason: "invalid_answer", dispatch: false })
    expect(f.rpc.mock.calls.filter(call => call[1].p_action === "claim")).toHaveLength(0)
  })
  it("builds the frozen tool response only from saved validated input", async () => {
    const port = await recoveredQuestions(), responseText = JSON.stringify({ status: "answered", answers: question.draft })
    f.rpc.mockResolvedValueOnce(response({ state: "ready", runId, question })).mockResolvedValueOnce(response({ state: "claimed", runId,
      ...revision, dispatch: true, binding, responseText, responseHash: sha(responseText), work }))
    expect(await port.questions.claimResponse({ ...revision, kind: "answer" })).toMatchObject({ state: "claimed", responseText, responseHash: sha(responseText), dispatch: true })
    expect(f.rpc.mock.calls.at(-1)?.[1].p_payload).toMatchObject({ responseText, responseHash: sha(responseText), ...revision })
    expect(f.reserve).not.toHaveBeenCalled(); expect(f.result).not.toHaveBeenCalled()
  })
  it.each(["questionId", "operationId", "revision", "draftRevision", "responseText", "argumentsHash"])("withholds a claimed response whose %s differs from the local operation", async field => {
    const port = await recoveredQuestions(), responseText = JSON.stringify({ status: "answered", answers: question.draft })
    const claimed = { state: "claimed", runId, ...revision, dispatch: true, binding, responseText, responseHash: sha(responseText), work }
    const corrupt = field === "responseText" ? { ...claimed, responseText: "a different but self-hashed response", responseHash: sha("a different but self-hashed response") }
      : field === "argumentsHash" ? { ...claimed, binding: { ...binding, argumentsHash: "b".repeat(64) } }
      : { ...claimed, [field]: field === "revision" || field === "draftRevision" ? 2 : actorId }
    f.rpc.mockResolvedValueOnce(response({ state: "ready", runId, question })).mockResolvedValueOnce(response(corrupt))
    expect(await port.questions.claimResponse({ ...revision, kind: "answer" })).toMatchObject({ state: "unknown", runId, questionId: parentId, operationId, dispatch: false })
    expect(f.result).not.toHaveBeenCalled()
  })
  it("rejects a cancellation receipt for another operation", async () => {
    const port = await recoveredQuestions()
    f.rpc.mockResolvedValueOnce(response({ state: "canceled", runId, questionId: parentId, operationId: actorId, dispatch: false }))
    expect(await port.questions.cancelQuestion(revision)).toMatchObject({ state: "unknown", questionId: parentId, operationId, dispatch: false })
  })
  it("recovers private frozen receipt evidence without granting dispatch", async () => {
    const port = await recoveredQuestions(), responseText = JSON.stringify({ status: "answered", answers: question.draft })
    const pendingResponse = { ...revision, kind: "answer", responseText, responseHash: sha(responseText) }
    f.rpc.mockResolvedValueOnce(response({ state: "known", runId, phase: "active", work, replyPrefix: binding.replyPrefix, pendingBinding: binding, pendingResponse }))
    const recovered = await port.questions.readWork()
    expect(recovered).toMatchObject({ state: "known", pendingResponse })
    expect(recovered).not.toHaveProperty("dispatch")
    f.rpc.mockResolvedValueOnce(response({ state: "known", runId, phase: "active", work, replyPrefix: binding.replyPrefix, pendingBinding: binding,
      pendingResponse: { ...pendingResponse, responseHash: "b".repeat(64) } }))
    expect((await port.questions.readWork()).state).toBe("unknown")
  })
  it("retains the question and operation UUID after a lost claim response", async () => {
    const port = await recoveredQuestions()
    f.rpc.mockResolvedValueOnce(response({ state: "ready", runId, question })).mockRejectedValueOnce(new Error("Lost claim"))
    expect(await port.questions.claimResponse({ ...revision, kind: "answer" })).toEqual({ state: "unknown", runId, questionId: parentId,
      operationId, reason: "question_unavailable", dispatch: false })
    expect(f.rpc.mock.calls.filter(call => call[1].p_action === "claim")).toHaveLength(1)
  })
  it("persists a verified pending call and prefix without trusting a changed argument hash", async () => {
    const port = await recoveredQuestions()
    const before = f.rpc.mock.calls.length
    expect(await port.questions.capture({ ...binding, argumentsHash: "b".repeat(64), segmentId, questionnaire })).toMatchObject({ state: "denied", dispatch: false })
    expect(f.rpc).toHaveBeenCalledTimes(before)
    expect((await port.questions.capture({ ...binding, segmentId, questionnaire })).state).toBe("ready")
    expect(f.rpc.mock.calls.at(-1)?.[1].p_payload).toMatchObject({ replyPrefix: binding.replyPrefix, argumentsText: JSON.stringify(questionnaire), segmentId })
    f.rpc.mockResolvedValueOnce(response({ state: "ready", runId, question, providerSessionId: "must-not-leak" }))
    expect((await port.questions.read()).state).toBe("unknown")
  })
  it("allows read recovery with the feature off but never begins work or claims a response", async () => {
    const port = await recoveredQuestions(false), before = f.rpc.mock.calls.length
    expect(await port.questions.beginWork()).toMatchObject({ state: "denied", reason: "admission_closed", dispatch: false })
    expect(await port.questions.claimResponse({ ...revision, kind: "answer" })).toMatchObject({ state: "denied", reason: "admission_closed", dispatch: false })
    expect(f.rpc).toHaveBeenCalledTimes(before)
    expect((await port.questions.read()).state).toBe("ready")
  })
  it("records cancellation separately and never aliases the existing owned Stop", async () => {
    const port = await recoveredQuestions()
    f.rpc.mockResolvedValueOnce(response({ state: "canceled", runId, questionId: parentId, operationId, dispatch: false }))
    expect(await port.questions.cancelQuestion(revision)).toEqual({ state: "canceled", runId, questionId: parentId, operationId, dispatch: false })
    expect(f.cancel).not.toHaveBeenCalled(); expect(f.result).not.toHaveBeenCalled()
  })
  it("fails closed if a reload returns another actor's identity", async () => {
    const original = await make()
    f.rpc.mockResolvedValueOnce(response({ state: "loaded", runId, identity: { ...original.identity, actorId: parentId }, canvasId: null, prompt: request.prompt }))
    expect((await loadManagedQuestionConversationPort({ runId, organizationId, actorId, configurationHash: configuration.configurationHash, questionsEnabled: true })).state).toBe("unknown")
  })
})
