import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { createManagedConversationPort, loadManagedConversationStopPort, loadManagedQuestionConversationPort, prepareManagedNativeContext } from "@/features/workspace-ai/server/managed-conversation"
import type { ResearchContext } from "@/features/workspace-ai/server/research-context"
import type { ResearchRequest } from "@/features/workspace-ai/research-types"
import type { ManagedConversationConfiguration, ManagedQuestionPort } from "@/features/workspace-ai/managed-conversation-types"

const f = vi.hoisted(() => ({ rpc: vi.fn(), canvas: vi.fn(), reserve: vi.fn(), claim: vi.fn(), bind: vi.fn(), result: vi.fn(), cancel: vi.fn() }))
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: () => ({ rpc: f.rpc }) }))
vi.mock("@/features/workspace-ai/server/research-canvas-access", () => ({ assertResearchCanvasAccess: f.canvas }))
vi.mock("@/features/ai-credits/accounting", () => ({ reserveManagedChatTurn: f.reserve, claimManagedChatTurn: f.claim,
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
const nativeConfiguration: ManagedConversationConfiguration = { ...configuration, generationEnabled: true,
  nativeContextProfileHash: configuration.configurationHash,
  staging: { policyId: parentId, environment: "staging", providerProjectId: "proj_native_fixture" } }
const nativeSection = { id: "native-guide", title: "Useful guide", slug: "useful-guide", content: "<p>PRIVATE_NATIVE_BODY</p>", lastUpdated: null, documentSource: "editor" }
const nativeSnapshot = (changes: Record<string, unknown> = {}) => ({ state: "native_source", runId, organizationId, actorId, canvasId: null,
  configurationHash: configuration.configurationHash, policyId: parentId, sourceId: "document:native-guide",
  sourceVersion: "d".repeat(64), snapshotVersion: "e".repeat(64), section: nativeSection, ...changes })
const prepareNative = (overrides: Partial<Parameters<typeof prepareManagedNativeContext>[0]> = {}) => prepareManagedNativeContext({
  context: nativeContext, runId, reference: { id: "document:native-guide", revision: null }, configuration: nativeConfiguration, ...overrides })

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
})

describe("server-owned managed conversation authority", () => {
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
