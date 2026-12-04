import "server-only"
import { withManagedPublicGrantSources } from "./managed-public-grants-history"
import { managedWorksheetSelectionSchema, type ManagedWorksheetSelection } from "@/lib/workspace/managed-worksheet-selection"
import { revalidateWorksheetReport } from "./managed-worksheet-request"
import { withManagedWorksheetResult, worksheetLookupPlaceholder } from "./managed-worksheet-history"
import { createHash } from "node:crypto"
import { z } from "zod"
import {
  reserveManagedChatTurn, claimManagedChatTurn, correlateManagedChatTurn,
  recordManagedChatResult, cancelManagedChatTurn,
  managedChatNativeContextSchema,
  type ManagedChatIdentity, type ManagedChatFinancialState,
} from "@/features/ai-credits/accounting"
import { readMemoryProviderRoute } from "./conversational-memory"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { researchRequestSchema, managedQuestionnaireSchema, managedQuestionDraftSchema, validateManagedQuestionDraft, type ResearchRequest } from "../research-types"
import { researchSnapshotSchema } from "../lib/research-snapshot"
import type {
  ManagedChatAuthority, ManagedChatPort, ManagedChatStopPort, ManagedChatCompletion, ManagedChatStopReceiptInput,
  ManagedChatStopRecoveryPort, ManagedChatStopRecoveryRead, ManagedChatStopRecoverySettled,
  ManagedQuestionPort, ManagedQuestionUnknown, ManagedQuestionDenied,
} from "../managed-conversation-types"
import type { ResearchContext } from "./research-context"
import { assertResearchCanvasAccess } from "./research-canvas-access"
import { composerContextReferenceSchema, type ComposerContextReference } from "@/lib/workspace/composer-context"
import { resolveRoadmapSections } from "@/lib/roadmap/sections"
import { resolveCoreDocumentSource } from "@/lib/roadmap/core-document-source"
import { nativeDocumentKnowledgeRecord } from "./knowledge-records"
import { knowledgeFingerprint } from "./research-dependencies"
import { knowledgeDisclosure } from "./knowledge-evidence"
import { managedHistoryWithoutAttachments, readManagedBudgetHistory } from "./managed-stream-history"
import { ResearchRecoveryError } from "./research-recovery"
import type { ManagedConversationConfiguration, ManagedNativeContextBinding, ManagedNativeContextPrepared, ManagedNativeContextDenied, ManagedNativeContextUnknown } from "../managed-conversation-types"

const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex")
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const providerId = z.string().min(1).max(200)
const nativeSourceId = z.string().regex(/^document:[A-Za-z0-9_-]{1,120}$/)
const rejectedNativeAuthority = (error: unknown): error is { code: "40001" | "42501" } => typeof error === "object" && error !== null && "code" in error
  && (error.code === "40001" || error.code === "42501")
const nativeSnapshotSchema = z.strictObject({
  state: z.literal("native_source"), runId: z.uuid(), organizationId: z.uuid(), actorId: z.uuid(), canvasId: z.uuid().nullable(),
  configurationHash: digest, policyId: z.uuid(), sourceId: nativeSourceId, sourceVersion: digest, snapshotVersion: digest,
  section: z.record(z.string(), z.json()),
})

/** Data preparation only. The atomic reservation must independently CAS this
 * snapshot and persist its immutable dependency binding before SDK dispatch.
 * Source access alone never enables the separately approved native profile.
 */
export async function prepareManagedNativeContext(input: {
  context: ResearchContext; runId: string; reference: ComposerContextReference; configuration: ManagedConversationConfiguration
}): Promise<ManagedNativeContextPrepared | ManagedNativeContextDenied | ManagedNativeContextUnknown> {
  const { context, runId, configuration } = input
  const deny = (reason: ManagedNativeContextDenied["reason"]): ManagedNativeContextDenied => ({ state: "denied", runId, reason, dispatch: false })
  if (configuration.generationEnabled !== true || !configuration.staging
    || configuration.nativeContextProfileHash !== configuration.configurationHash) return deny("admission_closed")
  const reference = composerContextReferenceSchema.safeParse(input.reference)
  if (!reference.success || !nativeSourceId.safeParse(reference.data.id).success) return deny("unsupported_source")
  try {
    z.uuid().parse(runId)
    await assertResearchCanvasAccess(context)
    const scope = { runId, organizationId: context.target.organizationId, actorId: context.user.id }
    const raw = await command("native_source", scope, { configurationHash: configuration.configurationHash,
      nativeContextProfileHash: configuration.nativeContextProfileHash, ...configuration.staging,
      canvasId: context.canvasId, sourceId: reference.data.id })
    const denied = z.strictObject({ state: z.literal("denied"), runId: z.uuid(), reason: z.enum(["access_denied", "source_changed", "unsupported_source", "admission_closed"]), dispatch: z.literal(false) }).safeParse(raw)
    if (denied.success) return denied.data.runId === runId ? denied.data : deny("access_denied")
    const snapshot = nativeSnapshotSchema.parse(raw)
    if (snapshot.runId !== runId || snapshot.organizationId !== scope.organizationId || snapshot.actorId !== scope.actorId
      || snapshot.canvasId !== context.canvasId || snapshot.sourceId !== reference.data.id
      || snapshot.configurationHash !== configuration.configurationHash || snapshot.policyId !== configuration.staging.policyId)
      return deny("access_denied")
    if (Buffer.byteLength(JSON.stringify(snapshot.section), "utf8") > 1048576) return deny("unsupported_source")
    const sectionId = snapshot.sourceId.slice(9)
    const section = resolveRoadmapSections({ roadmap: { sections: [snapshot.section] } }).find(value => value.id === sectionId)
    if (!section || snapshot.section.id !== sectionId || resolveCoreDocumentSource(section) !== "editor"
      || section.lastUpdated !== reference.data.revision) return deny("source_changed")
    if (section.slug !== snapshot.section.slug) return deny("unsupported_source")
    const record = nativeDocumentKnowledgeRecord(section)
    if (!record.content.trim()) return deny("unsupported_source")
    // Keep the canonical reader's UTF-16 offsets without splitting a native surrogate pair.
    const limit = /[\uD800-\uDBFF]/.test(record.content[5999] ?? "") ? 5999 : 6000
    const disclosure = knowledgeDisclosure(record, "read", limit)
    if (!disclosure.contentAvailable || !disclosure.evidence.characters) return deny("unsupported_source")
    const evidence = disclosure.evidence, coverage = evidence.textCoverage
    if (!coverage || coverage.totalCharacters === null || evidence.readAt === null
      || coverage.ranges.length !== 1 || coverage.ranges[0].start !== 0) return deny("unsupported_source")
    const binding: ManagedNativeContextBinding = {
      profileHash: configuration.configurationHash, sourceId: record.id, sourceVersion: snapshot.sourceVersion,
      snapshotVersion: snapshot.snapshotVersion, disclosureHash: hash(disclosure),
      dependencies: { version: 1, contextFingerprint: hash({ runtime: "managed_native_document_v1", organizationId: scope.organizationId,
        actorId: scope.actorId, canvasId: context.canvasId, configurationHash: configuration.configurationHash }),
        records: [{ id: record.id, kind: "document", fingerprint: knowledgeFingerprint(record) }] },
      sources: [{ id: record.id, kind: "workspace", title: record.title, href: record.href, revision: record.revision,
        checkedAt: evidence.checkedAt, evidence: { version: 1, coverage: coverage.complete ? "complete" : "excerpt", scope: "record",
          checkedAt: evidence.checkedAt, readAt: evidence.readAt, characters: evidence.characters,
          textCoverage: { availableCharacters: coverage.availableCharacters, totalCharacters: coverage.totalCharacters,
            ranges: [{ start: 0, end: coverage.ranges[0].end }], complete: coverage.complete },
          location: { kind: "reader_text", start: 0, end: coverage.ranges[0].end } } }],
    }
    return { state: "prepared", runId, binding: managedChatNativeContextSchema.parse(binding), disclosure }
  } catch (error) {
    if (rejectedNativeAuthority(error)) return deny(error.code === "40001" ? "source_changed" : "access_denied")
    return { state: "unknown", runId, reason: "native_context_unavailable", dispatch: false }
  }
}
const identitySchema = z.strictObject({
  runId: z.uuid(), organizationId: z.uuid(), actorId: z.uuid(), conversationId: z.uuid(),
  parentRunId: z.uuid().nullable(), draftRevision: z.number().int().nonnegative(), turn: z.number().int().min(1).max(12),
  configurationHash: digest, accessRevision: digest, inputHash: digest,
})
const authorizedSchema = z.strictObject({
  state: z.literal("authorized"), identity: identitySchema, canvasId: z.uuid().nullable(),
  providerSessionId: providerId.nullable(), rootTurnId: providerId.nullable(),
  startsProviderSessionAfterMemory: z.literal(true).optional(),
  previousRootTurnId: providerId.nullable(), knownRootTurnIds: z.array(providerId).max(12),
  nativeContext: managedChatNativeContextSchema.optional(),
  nativeContextProfileHash: digest.optional(),
})
const authoritySchema = z.union([authorizedSchema, z.strictObject({ state: z.literal("unavailable"), runId: z.uuid(),
  reason: z.enum(["access_denied", "conversation_changed", "sources_changed"]) }),
z.strictObject({ state: z.literal("unknown"), runId: z.uuid(), reason: z.literal("accounting_unavailable") })])
const financialSchema = z.strictObject({
  state: z.literal("known"), runId: z.uuid(), memberBilling: z.enum(["disabled", "pending_usage", "zero", "settled"]),
  memberChargedCredits: z.number().nonnegative().nullable(), providerCostState: z.enum(["unconfirmed", "measured"]),
  maximumProviderExposureMicrodollars: z.number().nonnegative().nullable(), observedHighWaterMicrodollars: z.number().nonnegative(),
  estimatedMicrodollars: z.number().nonnegative().nullable(),
})
const unknown = (runId: string) => ({ state: "unknown" as const, runId, reason: "accounting_unavailable" as const })

export class ManagedConversationUnavailable extends Error {
  constructor(readonly reason: "unsupported_scope" | "profile_changed" | "conversation_changed" | "verification_unavailable") {
    super("Managed chat is unavailable. Reopen the chat and retry.")
  }
}

async function command(action: string, scope: Pick<ManagedChatIdentity, "runId" | "organizationId" | "actorId">, payload: unknown, plan = false) {
  const { data, error } = await createSupabaseAdminClient({ actorId: scope.actorId, requestTimeoutMs: 10000 }).rpc(plan ? "manage_workspace_ai_canvas_plan" : "manage_workspace_ai_conversation", {
    p_action: action, p_id: scope.runId, p_org_id: scope.organizationId, p_actor_id: scope.actorId, p_payload: z.json().parse(payload),
  })
  if (error) throw error
  return data
}

async function bindStopReceipt(scope: Pick<ManagedChatIdentity, "runId" | "organizationId" | "actorId">, receipt: ManagedChatStopReceiptInput) {
  try {
    const saved = z.strictObject({ state: z.literal("recorded"), runId: z.uuid() }).parse(await command("bind_stop", scope, receipt))
    return saved.runId === scope.runId ? saved : unknown(scope.runId)
  } catch { return unknown(scope.runId) }
}

function conversationPort({ identity, prompt, previousResponseCanceled, canvasId, authorize, reserve, claimInput, questions, nativeContext, nativeContextProfileHash, worksheetSelection }: {
  worksheetSelection?: ManagedWorksheetSelection
  previousResponseCanceled?: true
  identity: Readonly<ManagedChatIdentity>; prompt: string; canvasId: string | null
  authorize?: () => Promise<void>; reserve: ManagedChatPort["reserve"]; claimInput: boolean; questions?: ManagedQuestionPort
  nativeContext?: () => ManagedNativeContextBinding | undefined
  nativeContextProfileHash?: () => string | undefined
}): ManagedChatPort {
  const scope = { runId: identity.runId, organizationId: identity.organizationId, actorId: identity.actorId }
  async function readAuthority(): Promise<ManagedChatAuthority> {
    try {
      // SQL always rechecks current owner, canvas, closure and history authority.
      await authorize?.()
      const authority = authoritySchema.parse(await command("read", scope, { ...identity }))
      if (authority.state === "authorized" && (JSON.stringify(authority.identity) !== JSON.stringify(identity) || authority.canvasId !== canvasId))
        return { state: "unavailable", runId: scope.runId, reason: "conversation_changed" }
      if (authority.state === "authorized" && JSON.stringify(authority.nativeContext) !== JSON.stringify(nativeContext?.()))
        return { state: "unavailable", runId: scope.runId, reason: "sources_changed" }
      if (authority.state === "authorized" && authority.nativeContextProfileHash !== nativeContextProfileHash?.())
        return { state: "unavailable", runId: scope.runId, reason: "conversation_changed" }
      return authority
    } catch { return { state: "unavailable", runId: scope.runId, reason: "access_denied" } }
  }
  async function authorized() {
    const authority = await readAuthority()
    if (authority.state !== "authorized") throw new ManagedConversationUnavailable("verification_unavailable")
    return authority
  }
  const port: ManagedChatPort = {
    identity, prompt, ...(previousResponseCanceled ? { previousResponseCanceled } : {}), ...(questions ? { questions } : {}),
    reserve,
    readAuthority,
    verifyFileFreeHistory: () => managedHistoryWithoutAttachments(identity, canvasId),
    mayRestoreSavedReply: async () => (await ownedStopRecovery(scope).read()).state === "not_requested",
    readBudgetHistory: () => readManagedBudgetHistory(identity, canvasId),
    async claim({ kind, createAttemptMarker }) {
      if (!claimInput) return { state: "existing", runId: scope.runId, dispatch: false }
      try {
        const current = await authorized()
        return await claimManagedChatTurn({ ...identity, kind, providerSessionId: current.providerSessionId,
          ...(createAttemptMarker ? { createAttemptMarker } : {}) })
      } catch { return unknown(scope.runId) }
    },
    bind: receipt => correlateManagedChatTurn({ ...identity, ...receipt }),
    async complete(result): Promise<ManagedChatCompletion> {
      try {
        if (result.outcome === "succeeded") {
          await authorized()
          z.string().trim().min(1).max(1500).parse(result.summary)
          if (worksheetSelection || result.worksheet) {
            if (!worksheetSelection || !result.worksheet || result.replyKind !== "answer" || result.summary !== worksheetLookupPlaceholder
              || JSON.stringify(worksheetSelection) !== JSON.stringify(result.worksheet.evidence.selection)) return unknown(scope.runId)
            const current = await revalidateWorksheetReport({user:{id:scope.actorId},target:{organizationId:scope.organizationId},canvasId},result.worksheet.evidence,prompt)
            if (!current) return unknown(scope.runId)
          }
        }
        const { summary, ...terminal } = result
        const receipt = await recordManagedChatResult({ ...identity, ...terminal, replyText: summary })
        if (receipt.state !== "recorded") return receipt
        const raw = await command("snapshot", scope, {}, result.outcome === "succeeded" && Boolean(result.canvasPlan))
        const snapshot = researchSnapshotSchema.parse(raw)
        if (snapshot.id !== scope.runId) return unknown(scope.runId)
        if (result.outcome === "succeeded" && result.worksheet && snapshot.result) {
          const current = await withManagedWorksheetResult({user:{id:scope.actorId},target:{organizationId:scope.organizationId},canvasId},
            scope.runId,snapshot.result,prompt)
          return { ...receipt, snapshot: { ...snapshot, result:current } }
        }
        if (result.outcome === "succeeded" && (result.publicFunding || result.publicGrantPlan) && snapshot.result) {
          const current = await withManagedPublicGrantSources({user:{id:scope.actorId},target:{organizationId:scope.organizationId},canvasId},
            scope.runId,snapshot.result)
          return { ...receipt, snapshot:{...snapshot,result:current,applicability:current.responseKind === "proposal" ? "review_required" : snapshot.applicability} }
        }
        return { ...receipt, snapshot }
      } catch { return unknown(scope.runId) }
    },
    cancel: ({ operationId }) => cancelManagedChatTurn({ ...scope, operationId }),
    bindStopReceipt: receipt => bindStopReceipt(scope, receipt),
    async observeUsage(observation): Promise<ManagedChatFinancialState> {
      try {
        const financial = financialSchema.parse(await command("usage", scope, { ...identity, ...observation }))
        return financial.runId === scope.runId ? financial : unknown(scope.runId)
      } catch { return unknown(scope.runId) }
    },
  }
  if (nativeContext) Object.defineProperty(port, "nativeContext", { get: () => {
    const value = nativeContext()
    return value ? managedChatNativeContextSchema.parse(value) : undefined
  }, enumerable: true })
  if (nativeContextProfileHash) Object.defineProperty(port, "nativeContextProfileHash", { get: nativeContextProfileHash, enumerable: true })
  return port
}

/** Restore an existing private root without granting a new reservation or claim. */
export function savedManagedChatPort(context: ResearchContext, saved: ManagedChatIdentity, prompt: string) {
  const identity = identitySchema.parse(saved)
  if (identity.actorId !== context.user.id || identity.organizationId !== context.target.organizationId ||
    identity.turn !== 1 || identity.parentRunId || identity.conversationId !== identity.runId)
    throw new ManagedConversationUnavailable("unsupported_scope")
  return conversationPort({ identity, prompt, canvasId: context.canvasId, claimInput: false,
    authorize: () => assertResearchCanvasAccess(context), reserve: async () => unknown(identity.runId) })
}

/** Only new plain-chat roots and their managed descendants enter this port.
 * The provider receives this prompt and its own authorized session history;
 * selected sources, implicit canvas content and legacy sessions are excluded.
 */
export async function createManagedConversationPort(input: {
  context: ResearchContext; request: ResearchRequest; configurationHash: string; questionsEnabled?: boolean;
  worksheetSelection?: ManagedWorksheetSelection
  nativeContextEnabled?: boolean; nativeContext?: ManagedNativeContextBinding
}): Promise<ManagedChatPort> {
  const request = researchRequestSchema.parse(input.request), configurationHash = digest.parse(input.configurationHash)
  const { context } = input
  if (request.target.mode !== "new_objective" || request.publicResearch || request.embeddingApproval
    || request.target.organizationId !== context.target.organizationId || request.target.canvasId !== context.canvasId
    || context.target.mode !== "new_objective") throw new ManagedConversationUnavailable("unsupported_scope")
  await assertResearchCanvasAccess(context)
  const scope = { runId: request.id, organizationId: request.target.organizationId, actorId: context.user.id }
  const worksheetSelection=input.worksheetSelection && managedWorksheetSelectionSchema.parse(input.worksheetSelection)
  if (worksheetSelection && (input.nativeContextEnabled || input.questionsEnabled || request.context?.length))
    throw new ManagedConversationUnavailable("unsupported_scope")
  const explicitNative = input.nativeContext !== undefined
  let nativeContext = explicitNative ? managedChatNativeContextSchema.parse(input.nativeContext) : undefined
  let nativeProfileHash = nativeContext?.profileHash
  const references = request.context ?? []
  if (references.length > 1 || (references.length && (!nativeContext || references[0].id !== nativeContext.sourceId
    || references[0].revision !== nativeContext.sources[0].revision)) || (explicitNative && references.length !== 1))
    throw new ManagedConversationUnavailable("unsupported_scope")
  let previousResponseCanceled: true | undefined
  let rootId = request.id, turn = 1
  if (request.parentRunId) {
    const memory = await readMemoryProviderRoute(request.parentRunId, scope.organizationId, scope.actorId, context.canvasId, "managed_chat")
    if (memory && memory.revision !== request.target.revision) throw new ManagedConversationUnavailable("conversation_changed")
    if (memory) { rootId = memory.rootId; turn = memory.turn + 1 }
    const providerParentId = memory ? memory.providerParentId : request.parentRunId
    if (providerParentId) {
      const rawParent = await command("parent", { ...scope, runId: providerParentId }, { canvasId: context.canvasId }).catch(error => {
        if (input.nativeContextEnabled && rejectedNativeAuthority(error)) throw new ResearchRecoveryError("conversation_changed")
        throw error
      })
      const parent = authorizedSchema.extend({ status: z.enum(["succeeded", "failed", "canceled"]), targetRevision: z.number().int().nonnegative() }).safeParse(rawParent)
      if (!parent.success) throw new ManagedConversationUnavailable("conversation_changed")
      const parentIdentity = parent.data.identity
      if (parentIdentity.runId !== providerParentId || (memory && parentIdentity.conversationId !== memory.rootId) || parentIdentity.organizationId !== scope.organizationId
        || parentIdentity.actorId !== scope.actorId) throw new ManagedConversationUnavailable("conversation_changed")
      if (parentIdentity.configurationHash !== configurationHash) throw new ManagedConversationUnavailable("profile_changed")
      if (parent.data.canvasId !== context.canvasId || parent.data.targetRevision !== request.target.revision)
        throw new ManagedConversationUnavailable("conversation_changed")
      if (parent.data.status === "canceled" && !input.questionsEnabled && !parent.data.nativeContextProfileHash) previousResponseCanceled = true
      if (!memory) { rootId = parentIdentity.conversationId; turn = parentIdentity.turn + 1 }
      if (parent.data.nativeContextProfileHash) {
        if (parent.data.nativeContextProfileHash !== configurationHash) throw new ManagedConversationUnavailable("profile_changed")
        nativeProfileHash = parent.data.nativeContextProfileHash
      } else if (nativeContext) throw new ManagedConversationUnavailable("conversation_changed")
      if (parent.data.nativeContext) {
        const retained = parent.data.nativeContext
        if (nativeContext) {
          if (retained.sourceId !== nativeContext.sourceId || retained.sourceVersion !== nativeContext.sourceVersion
            || retained.profileHash !== nativeContext.profileHash || JSON.stringify(retained.dependencies) !== JSON.stringify(nativeContext.dependencies))
            throw new ManagedConversationUnavailable("conversation_changed")
          if (retained.sources[0].evidence.characters >= nativeContext.sources[0].evidence.characters)
            nativeContext = { ...nativeContext, sources: retained.sources }
        } else nativeContext = retained
      }
    }
  }
  const identity = Object.freeze(identitySchema.parse({ ...scope, conversationId: rootId, parentRunId: request.parentRunId ?? null,
    turn, draftRevision: 0, configurationHash,
    accessRevision: hash({ runtime: "managed_chat", organizationId: scope.organizationId, actorId: scope.actorId, canvasId: context.canvasId, rootId }),
    inputHash: hash({ request, actorId: scope.actorId, canvasId: context.canvasId, rootId, turn, draftRevision: 0, configurationHash,
      ...(previousResponseCanceled ? { previousResponseCanceled } : {}),
      ...(worksheetSelection ? {worksheetSelection} : {}),
      ...(nativeContext ? { nativeContext: { sourceId: nativeContext.sourceId, sourceVersion: nativeContext.sourceVersion,
        fingerprint: nativeContext.dependencies.records[0].fingerprint, disclosureHash: explicitNative ? nativeContext.disclosureHash : null } } : {}) }),
  }))
  const questions = input.questionsEnabled ? questionPort(scope, { configurationHash, questionsEnabled: true }) : undefined
  return conversationPort({ identity, previousResponseCanceled, prompt: request.prompt, canvasId: context.canvasId,
    authorize: () => assertResearchCanvasAccess(context), claimInput: true, questions, worksheetSelection,
    nativeContext: () => nativeContext, nativeContextProfileHash: () => nativeProfileHash,
    async reserve(configuration) {
      if (configuration.configurationHash !== identity.configurationHash || configuration.tariff.version !== request.tariffVersion
        || configuration.maxCredits !== request.maximumCredits
        || (worksheetSelection ? configuration.worksheetProfileHash !== configurationHash || !configuration.staging : configuration.worksheetProfileHash !== undefined)
        || (input.questionsEnabled ? configuration.questionProfileHash !== configurationHash : configuration.questionProfileHash != null)
        || (configuration.nativeContextProfileHash != null && configuration.nativeContextProfileHash !== configurationHash)
        || ((nativeContext || nativeProfileHash) && configuration.nativeContextProfileHash !== configurationHash)) return unknown(scope.runId)
      const conversation = { prompt: request.prompt, canvasId: context.canvasId, targetRevision: request.target.revision }
      if (configuration.nativeContextProfileHash) {
        if (configuration.generationEnabled !== true) return { state: "denied", runId: scope.runId, reason: "ai_disabled" }
        try {
          const ready = z.strictObject({ state: z.literal("native_ready"), runId: z.uuid(), nativeContextProfileHash: digest, nativeContext: managedChatNativeContextSchema.optional() })
            .parse(await command("native_ready", scope, { ...identity, conversation, ...(configuration.staging ? { staging: configuration.staging } : {}),
              ...(nativeContext ? { nativeContext } : {}), inheritNativeContext: !explicitNative }))
          if (ready.runId !== scope.runId || ready.nativeContextProfileHash !== configurationHash
            || Boolean(ready.nativeContext) !== Boolean(nativeContext)
            || (nativeContext && JSON.stringify({ ...ready.nativeContext, snapshotVersion: nativeContext.snapshotVersion }) !== JSON.stringify(nativeContext))) return unknown(scope.runId)
          nativeContext = ready.nativeContext
          nativeProfileHash = ready.nativeContextProfileHash
        } catch (error) {
          // native_ready checks authority before the separate financial reserve.
          if (nativeContext && rejectedNativeAuthority(error)) throw new ResearchRecoveryError(explicitNative ? "sources_changed" : "conversation_changed")
          return unknown(scope.runId)
        }
      }
      // The data profile is private adapter configuration, not a finance DTO field.
      const { nativeContextProfileHash: _nativeProfile, ...financial } = configuration
      return reserveManagedChatTurn({ ...identity, ...financial, ...(nativeContext ? { nativeContext } : {}), ...(worksheetSelection ? {worksheetSelection} : {}), conversation })
    },
  })
}

const stopSettledSchema = z.strictObject({ state: z.literal("settled"), runId: z.uuid(),
  status: z.enum(["succeeded", "failed", "canceled"]), memberChargedCredits: z.number().int().nonnegative().nullable() })
const stopUnknownSchema = z.strictObject({ state: z.literal("unknown"), runId: z.uuid(), reason: z.literal("accounting_unavailable") })
const stopRoot = { runId: z.uuid(), providerSessionId: providerId, rootTurnId: providerId, stopRequestedAt: z.string().datetime({ offset: true }) }
const stopReadSchema = z.union([stopSettledSchema, stopUnknownSchema,
  z.strictObject({ state: z.literal("not_requested"), runId: z.uuid() }),
  z.strictObject({ ...stopRoot, state: z.literal("pending"), providerProjectId: z.string().regex(/^proj_[A-Za-z0-9_-]{1,190}$/) }),
  z.strictObject({ ...stopRoot, state: z.literal("commercial_pending"), configurationHash: digest, usageCheckId: z.uuid().optional() }),
])
const stopUsageSchema = z.strictObject({ inputTokens: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable(),
  cachedInputTokens: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable(),
  outputTokens: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable(),
}).refine(usage => usage.inputTokens === null || usage.cachedInputTokens === null || usage.cachedInputTokens <= usage.inputTokens)
const stopObservationSchema = z.strictObject({ providerProjectId: z.string().regex(/^proj_[A-Za-z0-9_-]{1,190}$/),
  providerSessionId: providerId, rootTurnId: providerId, providerStatus: z.enum(["completed", "failed", "cancelled"]),
  providerRequestId: z.string().min(1).max(200).regex(/^[A-Za-z0-9_-]+$/).nullable(), observedAt: z.string().datetime({ offset: true }),
  providerCompletedAt: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable(), usage: stopUsageSchema.nullable(),
  commercialConfigurationHash: digest.optional(), usageCheckId: z.uuid().optional(),
})

function ownedStopRecovery(scope: { runId: string; organizationId: string; actorId: string }): ManagedChatStopRecoveryPort {
  async function call<T extends { runId: string }>(action: "read" | "finalize", payload: unknown, schema: z.ZodType<T>) {
    try {
      const { data, error } = await createSupabaseAdminClient({ actorId: scope.actorId, requestTimeoutMs: 10000 }).rpc("manage_workspace_ai_managed_stop", {
        p_action: action, p_id: scope.runId, p_org_id: scope.organizationId, p_actor_id: scope.actorId, p_payload: z.json().parse(payload),
      })
      if (error) return unknown(scope.runId)
      const parsed = schema.parse(data)
      return parsed.runId === scope.runId ? parsed : unknown(scope.runId)
    } catch { return unknown(scope.runId) }
  }
  return {
    read: (): Promise<ManagedChatStopRecoveryRead> => call("read", {}, stopReadSchema),
    async finalize(observation): Promise<ManagedChatStopRecoverySettled | ReturnType<typeof unknown>> {
      const parsed = stopObservationSchema.safeParse(observation)
      if (!parsed.success) return unknown(scope.runId)
      return call("finalize", parsed.data, z.union([stopSettledSchema, stopUnknownSchema]))
    },
  }
}

/** Reconstruct a stop capability after reload without loading private prose. */
export async function loadManagedConversationStopPort(scope: {
  runId: string; organizationId: string; actorId: string
}): Promise<ManagedChatStopPort> {
  try {
    z.strictObject({ runId: z.uuid(), organizationId: z.uuid(), actorId: z.uuid() }).parse(scope)
    const raw = await command("read_stop", scope, {})
    const legacy = z.strictObject({ state: z.literal("not_managed") }).safeParse(raw)
    if (legacy.success) return legacy.data
    const managed = z.strictObject({ state: z.literal("managed"), runId: z.uuid() }).parse(raw)
    if (managed.runId !== scope.runId) return unknown(scope.runId)
    return { state: "managed", runId: scope.runId,
      cancel: ({ operationId }) => cancelManagedChatTurn({ ...scope, operationId }),
      bindStopReceipt: receipt => bindStopReceipt(scope, receipt),
      recovery: ownedStopRecovery(scope),
    }
  } catch { return unknown(scope.runId) }
}

const textHash = (text: string) => createHash("sha256").update(text, "utf8").digest("hex")
const questionDeniedSchema = z.strictObject({ state: z.literal("denied"), runId: z.uuid(), dispatch: z.literal(false),
  reason: z.enum(["access_denied", "question_changed", "invalid_answer", "admission_closed", "work_exhausted"]) })
const questionUnknownSchema = z.strictObject({ state: z.literal("unknown"), runId: z.uuid(), questionId: z.uuid().nullable(),
  operationId: z.uuid().nullable(), reason: z.literal("question_unavailable"), dispatch: z.literal(false) })
const questionProjectionSchema = z.strictObject({ id: z.uuid(), revision: z.number().int().positive(),
  draftRevision: z.number().int().nonnegative(), state: z.enum(["pending", "submitting", "unknown", "answered", "skipped", "canceled"]),
  questionnaire: managedQuestionnaireSchema, draft: managedQuestionDraftSchema, canSubmit: z.boolean(), lastDraftOperationId: z.uuid().nullable(),
  receipt: z.strictObject({ operationId: z.uuid(), kind: z.enum(["answer", "skip"]), state: z.enum(["claimed", "accepted", "unknown"]) }).nullable(),
  cancellation: z.strictObject({ operationId: z.uuid(), state: z.literal("recorded") }).nullable(),
})
const questionReadSchema = z.union([z.strictObject({ state: z.literal("ready"), runId: z.uuid(), question: questionProjectionSchema.nullable() }), questionDeniedSchema, questionUnknownSchema])
const questionWriteSchema = z.union([z.strictObject({ state: z.enum(["saved", "conflict", "existing"]), runId: z.uuid(), question: questionProjectionSchema, dispatch: z.literal(false) }), questionDeniedSchema, questionUnknownSchema])
const questionRevisionSchema = z.strictObject({ questionId: z.uuid(), revision: z.number().int().positive(), draftRevision: z.number().int().nonnegative(), operationId: z.uuid() })
const questionBindingSchema = z.strictObject({ providerSessionId: providerId, rootTurnId: providerId, callId: providerId, argumentsHash: digest, replyPrefix: z.string().max(1500) })
const questionWorkSchema = z.strictObject({ segmentId: z.uuid(), remainingMilliseconds: z.number().int().min(0).max(120000), deadlineAt: z.iso.datetime({ offset: true }), humanDeadlineAt: z.iso.datetime({ offset: true }) })
const questionWorkStartSchema = z.union([z.strictObject({ state: z.literal("working"), runId: z.uuid(), dispatch: z.literal(true), work: questionWorkSchema }).refine(value => value.work.remainingMilliseconds > 0),
  z.strictObject({ state: z.literal("existing"), runId: z.uuid(), dispatch: z.literal(false) }), questionDeniedSchema, questionUnknownSchema])
const questionWorkReadSchema = z.union([z.strictObject({ state: z.literal("known"), runId: z.uuid(), phase: z.enum(["active", "waiting", "closed"]),
  work: questionWorkSchema.nullable(), replyPrefix: z.string().max(1500), pendingBinding: questionBindingSchema.nullable(),
  pendingResponse: z.strictObject({ questionId: z.uuid(), revision: z.number().int().positive(), draftRevision: z.number().int().nonnegative(),
    operationId: z.uuid(), kind: z.enum(["answer", "skip"]), responseText: z.string().min(1).max(16000), responseHash: digest }).nullable(),
}).refine(value => !value.pendingResponse || textHash(value.pendingResponse.responseText) === value.pendingResponse.responseHash), questionDeniedSchema, questionUnknownSchema])
const questionClaimSchema = z.union([z.strictObject({ state: z.literal("claimed"), runId: z.uuid(), questionId: z.uuid(), revision: z.number().int().positive(),
  draftRevision: z.number().int().nonnegative(), operationId: z.uuid(), dispatch: z.literal(true), binding: questionBindingSchema,
  responseText: z.string().min(1).max(16000), responseHash: digest, work: questionWorkSchema,
}).refine(value => value.work.remainingMilliseconds > 0 && textHash(value.responseText) === value.responseHash),
  z.strictObject({ state: z.literal("existing"), runId: z.uuid(), question: questionProjectionSchema, dispatch: z.literal(false) }), questionDeniedSchema, questionUnknownSchema])
type QuestionScope = { runId: string; organizationId: string; actorId: string }
type QuestionConfiguration = { configurationHash: string; questionsEnabled: boolean }
const questionUnknown = (runId: string, questionId: string | null = null, operationId: string | null = null): ManagedQuestionUnknown =>
  ({ state: "unknown", runId, questionId, operationId, reason: "question_unavailable", dispatch: false })
const invalidAnswer = (runId: string): ManagedQuestionDenied => ({ state: "denied", runId, reason: "invalid_answer", dispatch: false })

async function questionCommand(action: string, scope: QuestionScope, payload: unknown) {
  const { data, error } = await createSupabaseAdminClient({ actorId: scope.actorId, requestTimeoutMs: 10000 }).rpc("manage_workspace_ai_managed_question", {
    p_action: action, p_id: scope.runId, p_org_id: scope.organizationId, p_actor_id: scope.actorId, p_payload: z.json().parse(payload),
  })
  if (error) throw error
  return data
}

function questionPort(scope: QuestionScope, configuration: QuestionConfiguration): ManagedQuestionPort {
  async function execute<T extends { runId: string }>(action: string, payload: object, schema: z.ZodType<T>, questionId: string | null = null, operationId: string | null = null): Promise<T | ManagedQuestionUnknown> {
    try {
      const result = schema.parse(await questionCommand(action, scope, { ...configuration, ...payload }))
      if (result.runId !== scope.runId) return questionUnknown(scope.runId, questionId, operationId)
      if ((questionId && "questionId" in result && result.questionId !== questionId)
        || (operationId && "operationId" in result && result.operationId !== operationId)) return questionUnknown(scope.runId, questionId, operationId)
      if (questionId && "question" in result && result.question) {
        const question = z.object({ id: z.uuid() }).safeParse(result.question)
        if (!question.success || question.data.id !== questionId) return questionUnknown(scope.runId, questionId, operationId)
      }
      return result
    } catch { return questionUnknown(scope.runId, questionId, operationId) }
  }
  const read = (questionId?: string) => execute("read", questionId ? { questionId } : {}, questionReadSchema, questionId)
  return {
    runId: scope.runId,
    beginWork: () => configuration.questionsEnabled ? execute("begin_work", {}, questionWorkStartSchema)
      : Promise.resolve({ state: "denied", runId: scope.runId, reason: "admission_closed", dispatch: false }),
    readWork: () => execute("read_work", {}, questionWorkReadSchema),
    async capture(input) {
      if (!configuration.questionsEnabled) return { state: "denied", runId: scope.runId, reason: "admission_closed", dispatch: false }
      try {
        const parsed = questionBindingSchema.extend({ segmentId: z.uuid(), questionnaire: managedQuestionnaireSchema }).parse(input)
        const argumentsText = JSON.stringify(parsed.questionnaire)
        if (textHash(argumentsText) !== parsed.argumentsHash) return invalidAnswer(scope.runId)
        return execute("capture", { ...parsed, argumentsText }, questionReadSchema)
      } catch { return invalidAnswer(scope.runId) }
    },
    read: () => read(),
    async saveDraft(input) {
      const parsed = questionRevisionSchema.extend({ draft: managedQuestionDraftSchema }).safeParse(input)
      if (!parsed.success) return invalidAnswer(scope.runId)
      const current = await read(parsed.data.questionId)
      if (current.state !== "ready") return { ...current, ...(current.state === "unknown" ? { operationId: input.operationId } : {}) }
      if (!current.question) return { state: "denied", runId: scope.runId, reason: "question_changed", dispatch: false }
      try {
        const draft = validateManagedQuestionDraft(current.question.questionnaire, parsed.data.draft)
        const { draft: _draft, ...revision } = parsed.data
        const draftText = JSON.stringify(draft)
        return execute("draft", { ...revision, draftText, draftHash: textHash(draftText) }, questionWriteSchema, input.questionId, input.operationId)
      } catch { return invalidAnswer(scope.runId) }
    },
    async claimResponse(input) {
      if (!configuration.questionsEnabled) return { state: "denied", runId: scope.runId, reason: "admission_closed", dispatch: false }
      const parsed = questionRevisionSchema.extend({ kind: z.enum(["answer", "skip"]) }).safeParse(input)
      if (!parsed.success) return invalidAnswer(scope.runId)
      const current = await read(parsed.data.questionId)
      if (current.state !== "ready") return { ...current, ...(current.state === "unknown" ? { operationId: input.operationId } : {}) }
      if (!current.question) return { state: "denied", runId: scope.runId, reason: "question_changed", dispatch: false }
      try {
        if (input.kind === "skip" && current.question.questionnaire.items.some(item => item.required)) return invalidAnswer(scope.runId)
        const answers = input.kind === "skip"
          ? current.question.questionnaire.items.map(item => ({ name: item.name, values: [], text: null, skipped: true }))
          : validateManagedQuestionDraft(current.question.questionnaire, current.question.draft, true)
        const responseText = JSON.stringify({ status: input.kind === "skip" ? "skipped" : "answered", answers })
        if (Buffer.byteLength(responseText, "utf8") > 16000) return invalidAnswer(scope.runId)
        const responseHash = textHash(responseText)
        const claimed = await execute("claim", { ...parsed.data, responseText, responseHash }, questionClaimSchema, input.questionId, input.operationId)
        if (claimed.state === "claimed" && (claimed.revision !== input.revision || claimed.draftRevision !== input.draftRevision
          || claimed.responseText !== responseText || claimed.responseHash !== responseHash
          || claimed.binding.argumentsHash !== textHash(JSON.stringify(current.question.questionnaire))))
          return questionUnknown(scope.runId, input.questionId, input.operationId)
        return claimed
      } catch { return invalidAnswer(scope.runId) }
    },
    async bindResponse(input) {
      const parsed = z.strictObject({ questionId: z.uuid(), revision: z.number().int().positive(), operationId: z.uuid(), responseHash: digest,
        providerRequestId: providerId.nullable(), transport: z.enum(["accepted", "unknown"]) }).safeParse(input)
      return parsed.success ? execute("bind", parsed.data, questionWriteSchema, input.questionId, input.operationId) : invalidAnswer(scope.runId)
    },
    async cancelQuestion(input) {
      const parsed = questionRevisionSchema.safeParse(input)
      if (!parsed.success) return invalidAnswer(scope.runId)
      const schema = z.union([z.strictObject({ state: z.literal("canceled"), runId: z.uuid(), questionId: z.uuid(), operationId: z.uuid(), dispatch: z.literal(false) }), questionDeniedSchema, questionUnknownSchema])
      return execute("cancel", parsed.data, schema, input.questionId, input.operationId)
    },
  }
}

/** Reload one server-owned turn. Recovered ports cannot reserve or claim input. */
export async function loadManagedQuestionConversationPort(input: QuestionScope & QuestionConfiguration): Promise<{
  state: "managed"; conversation: ManagedChatPort & { questions: ManagedQuestionPort }
} | ManagedQuestionDenied | ManagedQuestionUnknown> {
  const { runId, organizationId, actorId } = input, scope = { runId, organizationId, actorId }
  try {
    z.strictObject({ runId: z.uuid(), organizationId: z.uuid(), actorId: z.uuid(), configurationHash: digest, questionsEnabled: z.boolean() }).parse(input)
    const schema = z.union([z.strictObject({ state: z.literal("loaded"), runId: z.uuid(), identity: identitySchema, canvasId: z.uuid().nullable(), prompt: z.string().min(1).max(2000), nativeContext: managedChatNativeContextSchema.optional(), nativeContextProfileHash: digest.optional() }), questionDeniedSchema, questionUnknownSchema])
    const saved = schema.parse(await questionCommand("load", scope, { configurationHash: input.configurationHash, questionsEnabled: input.questionsEnabled }))
    if (saved.state !== "loaded") return saved
    if (saved.runId !== runId || saved.identity.runId !== runId || saved.identity.organizationId !== organizationId || saved.identity.actorId !== actorId) return questionUnknown(runId)
    const questions = questionPort(scope, { configurationHash: input.configurationHash, questionsEnabled: input.questionsEnabled })
    const conversation = conversationPort({ identity: Object.freeze(saved.identity), prompt: saved.prompt, canvasId: saved.canvasId,
      claimInput: false, questions,
      ...(saved.nativeContext ? { nativeContext: () => saved.nativeContext! } : {}),
      ...(saved.nativeContextProfileHash ? { nativeContextProfileHash: () => saved.nativeContextProfileHash } : {}),
      reserve: async () => ({ state: "existing", runId, dispatch: false }),
    })
    return { state: "managed", conversation: { ...conversation, questions } }
  } catch { return questionUnknown(runId) }
}
