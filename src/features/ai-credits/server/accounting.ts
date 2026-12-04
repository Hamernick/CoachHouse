import "server-only"
import { grantPlanBindingSchema } from "@/lib/workspace/managed-grant-plan"
import { publicGrantReceiptSchema } from "@/lib/workspace/managed-public-grants"
import { z } from "zod"
import { reservationError, managedChatAdmissionDenial } from "./admission-error"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import type { Json } from "@/lib/supabase"
import { managedWorksheetSelectionSchema } from "@/lib/workspace/managed-worksheet-selection"
import { managedWorksheetEvidenceSchema } from "@/lib/workspace/managed-worksheet-evidence"
import { priceAiUsage } from "../lib"
import type { ManagedChatStagingReadinessInput, ManagedChatStagingReadiness, ManagedChatAccountingPorts, ManagedChatAccountingUnknown, ManagedChatScope, AiCreditAccount, AiRateCard, AiUsage } from "../types"
import { stagingSubmissionLimit } from "../types"
import type { ManagedAccountingCommand } from "../managed-types"

/** Internal server port. The database owns authorization, locking and tickets.
 * A lost claim response MUST NOT be retried as inference: replay dispatch=false.
 * No production caller or evaluation authorization is installed by this helper.
 */
export async function managedAiAccounting(command: ManagedAccountingCommand) {
  const { operationId, organizationId, actorId, action, ...payload } = command
  if (action === "observe" && "observation" in payload) {
    if (payload.observation.operationId !== operationId || payload.observation.sessionId !== payload.sessionId
      || payload.observation.turnId !== payload.turnId) throw new Error("Managed observation identity conflict")
  }
  const { data, error } = await createSupabaseAdminClient({ actorId, requestTimeoutMs: 10000 }).rpc("managed_workspace_ai_accounting", {
    p_action: action, p_id: operationId, p_org_id: organizationId, p_actor_id: actorId, p_payload: payload,
  })
  if (error) throw new Error(error.message)
  return z.object({
    created: z.boolean().optional(), dispatch: z.boolean().optional(), retrieve: z.boolean().optional(),
    sequence: z.number().int().positive().optional(), changed: z.boolean().optional(),
    estimateDeltaMicrodollars: z.number().nullable().optional(), reviewRequired: z.boolean().optional(),
    retainExposure: z.boolean().optional(), run: z.record(z.string(), z.unknown()).optional(),
    admissionOpen: z.boolean().optional(),
    authorization: z.object({
      mode: z.enum(["proven_bound", "synthetic_one_test_exception", "synthetic_documented_create_once", "synthetic_documented_qualification_once", "synthetic_cancellation_requalification_once"]), id: z.string().min(1),
      approvalReference: z.string().min(1).max(200).nullable(), providerProjectId: z.string().min(1).max(200).nullable(),
      deadlineAt: z.string().refine(value => Number.isFinite(Date.parse(value))),
      sessionSpendThresholdCents: z.null().optional(),
      absentSessionThresholdAccepted: z.literal(true).optional(),
      retainedPair: z.object({
        original: z.object({ runId: z.string().min(1).max(200), authorizationId: z.string().min(1).max(200), configurationHash: z.string().min(1).max(200) }).strict(),
        diagnostic: z.object({ runId: z.string().min(1).max(200), authorizationId: z.string().min(1).max(200), configurationHash: z.string().min(1).max(200) }).strict(),
        acceptedAggregateUnknownExposure: z.literal(true),
      }).strict().optional(),
      retainedRuns: z.union([z.object({
        original: z.object({ runId: z.string().min(1).max(200), authorizationId: z.string().min(1).max(200), configurationHash: z.string().min(1).max(200) }).strict(),
        diagnostic: z.object({ runId: z.string().min(1).max(200), authorizationId: z.string().min(1).max(200), configurationHash: z.string().min(1).max(200) }).strict(),
        documentedCreate: z.object({ runId: z.string().min(1).max(200), authorizationId: z.string().min(1).max(200), configurationHash: z.string().min(1).max(200), providerSessionId: z.string().min(1).max(200) }).strict(),
        acceptedAggregateUnknownExposure: z.literal(true), acceptedPotentialConcurrentExpense: z.literal(true),
      }).strict(), z.object({ original: z.object({ runId: z.string().min(1).max(200), authorizationId: z.string().min(1).max(200), configurationHash: z.string().min(1).max(200), wholeRowSha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict(), diagnostic: z.object({ runId: z.string().min(1).max(200), authorizationId: z.string().min(1).max(200), configurationHash: z.string().min(1).max(200), wholeRowSha256: z.string().regex(/^[a-f0-9]{64}$/) }).strict(), documentedCreate: z.object({ runId: z.string().min(1).max(200), authorizationId: z.string().min(1).max(200), configurationHash: z.string().min(1).max(200), wholeRowSha256: z.string().regex(/^[a-f0-9]{64}$/), providerSessionId: z.string().min(1).max(200) }).strict(), fullQualification: z.object({ runId: z.string().min(1).max(200), authorizationId: z.string().min(1).max(200), configurationHash: z.string().min(1).max(200), wholeRowSha256: z.string().regex(/^[a-f0-9]{64}$/), providerSessionId: z.string().min(1).max(200) }).strict(), acceptedAggregateUnknownExposure: z.literal(true), acceptedPotentialConcurrentExpense: z.literal(true) }).strict()]).optional(),
      limits: z.union([z.object({ maximumCreates: z.literal(1), maximumUserInputs: z.literal(2), maximumFunctionOutputs: z.literal(1), maximumCancels: z.literal(1),
        maximumEventStreams: z.literal(4), maximumRootLists: z.literal(3), maximumSessionGets: z.literal(6), maximumHistoryGets: z.literal(5),
        maximumUsageGetsPerTurn: z.literal(6), maximumHttpRequests: z.literal(41), maximumAdmittedTurns: z.literal(3), maximumDeletes: z.literal(0), maximumPaginationRequests: z.literal(0),
        requestTimeoutMs: z.literal(15000), turnDeadlineMs: z.literal(120000), evaluationDeadlineMs: z.literal(360000), retries: z.literal(0),
      }).strict(), z.object({ maximumCreates: z.literal(1), maximumUserInputs: z.literal(0), maximumFunctionOutputs: z.literal(0), maximumCancels: z.literal(1),
        maximumEventStreams: z.literal(1), maximumRootLists: z.literal(1), maximumSessionGets: z.literal(0), maximumHistoryGets: z.literal(0),
        maximumUsageGetsPerTurn: z.literal(6), maximumHttpRequests: z.literal(10), maximumAdmittedTurns: z.literal(1), maximumDeletes: z.literal(0), maximumPaginationRequests: z.literal(0),
        requestTimeoutMs: z.literal(15000), turnDeadlineMs: z.literal(120000), evaluationDeadlineMs: z.literal(180000), retries: z.literal(0),
      }).strict()]).optional(),
      diagnostic: z.object({ purpose: z.literal("create_only"), retainedRunId: z.string().min(1).max(200),
        retainedAuthorizationId: z.string().min(1).max(200), retainedConfigurationHash: z.string().min(1).max(200),
        acceptedConcurrentUnknownExposure: z.literal(true) }).strict().optional(),
    }).refine(value => value.mode === "proven_bound" || (value.approvalReference !== null && value.providerProjectId !== null))
      .refine(value => {
        if (value.mode === "synthetic_cancellation_requalification_once") {
          const runs = value.retainedRuns
          if (!runs || !("fullQualification" in runs) || value.limits?.maximumHttpRequests !== 10
            || value.sessionSpendThresholdCents !== null || value.absentSessionThresholdAccepted !== true
            || value.retainedPair !== undefined || value.diagnostic !== undefined) return false
          const refs = [runs.original, runs.diagnostic, runs.documentedCreate, runs.fullQualification]
          return new Set(refs.map(ref => ref.runId)).size === 4 && new Set(refs.map(ref => ref.authorizationId)).size === 4
            && refs.every(ref => ref.authorizationId !== value.id)
        }
        if (value.mode === "synthetic_documented_qualification_once") {
          const runs = value.retainedRuns
          if (value.sessionSpendThresholdCents !== null || value.absentSessionThresholdAccepted !== true
            || !runs || "fullQualification" in runs || value.limits?.maximumHttpRequests !== 41 || value.retainedPair !== undefined || value.diagnostic !== undefined) return false
          const refs = [runs.original, runs.diagnostic, runs.documentedCreate]
          return new Set(refs.map(ref => ref.runId)).size === 3 && new Set(refs.map(ref => ref.authorizationId)).size === 3
            && refs.every(ref => ref.authorizationId !== value.id)
        }
        if (value.retainedRuns !== undefined || value.limits !== undefined) return false
        return value.mode === "synthetic_documented_create_once"
          ? value.sessionSpendThresholdCents === null && value.absentSessionThresholdAccepted === true
            && value.retainedPair !== undefined && value.diagnostic === undefined
            && value.retainedPair.original.runId !== value.retainedPair.diagnostic.runId
            && value.retainedPair.original.authorizationId !== value.retainedPair.diagnostic.authorizationId
            && value.retainedPair.original.authorizationId !== value.id && value.retainedPair.diagnostic.authorizationId !== value.id
          : value.retainedPair === undefined && value.absentSessionThresholdAccepted === undefined
            && value.sessionSpendThresholdCents === undefined
      }).optional(),
    attempts: z.array(z.object({
      attemptId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/), kind: z.enum(["start", "continue"]),
      payloadHash: z.string().regex(/^[a-f0-9]{64}$/),
      // Old receipts have no clock. Preserve null; never fabricate resumed time.
      startedAt: z.string().refine(value => Number.isFinite(Date.parse(value))).nullable(),
      turnId: z.string().min(1).max(200).nullable(), outcome: z.enum(["running", "succeeded", "failed", "canceled"]),
    })).max(3).optional(),
    output: z.string().optional(), binding: z.object({
      runId: z.string(), actorId: z.string(), organizationId: z.string(), conversationId: z.string(),
      configurationVersion: z.string(), accessRevision: z.string(), configurationHash: z.string(), sessionId: z.string().nullable(),
    }).optional(),
  }).parse(data)
}

// actorId is always supplied by a server-verified session. SQL independently
// checks organization membership; these helpers are not public server actions.
export async function reserveAiRun(input: {
  id: string; organizationId: string; actorId: string; hash: string; task?: "plan" | "research";
  target: Json; prompt: string; tariff: AiRateCard; maxCredits: number; maxCost: number
}) {
  const { data, error } = await createSupabaseAdminClient({ actorId: input.actorId }).rpc(input.task === "research" ? "reserve_workspace_ai_research_run" : input.task === "plan" ? "reserve_workspace_ai_plan_run" : "reserve_workspace_ai_run", {
    p_id: input.id, p_org_id: input.organizationId, p_actor_id: input.actorId, p_hash: input.hash,
    p_target: input.target, p_prompt: input.prompt, p_tariff: input.tariff,
    p_max_credits: input.maxCredits, p_max_cost: input.maxCost,
  })
  if (error) throw reservationError(error)
  return z.object({ created: z.boolean(), run: z.record(z.string(),z.unknown()) }).parse(data)
}
export async function claimAiRun(id: string, actorId: string) {
  const { data, error } = await createSupabaseAdminClient({ actorId }).rpc("claim_workspace_ai_run", { p_id: id, p_actor_id: actorId })
  if (error) throw new Error(error.message)
  return data
}
export async function settleAiRun(input: {
  id: string; status: "succeeded" | "failed" | "canceled"; usage: AiUsage;
  tariff: AiRateCard; maxCredits: number; proposal: string | null; responseId: string | null
}) {
  const price = priceAiUsage(input.usage, input.tariff)
  const { error } = await createSupabaseAdminClient({ requestTimeoutMs: 10000 }).rpc("record_workspace_ai_result", {
    p_id: input.id, p_status: input.status, p_cost: price.microdollars,
    p_credits: input.status === "succeeded" ? Math.min(price.credits, input.maxCredits) : 0,
    p_proposal: input.proposal, p_usage: input.usage, p_response_id: input.responseId,
  })
  if (error) throw new Error(error.message)
  const settlement = await createSupabaseAdminClient({ requestTimeoutMs: 10000 }).rpc("settle_recorded_workspace_ai_run", { p_id: input.id })
  if (settlement.error) throw new Error(settlement.error.message)
  return settlement.data
}
export async function correlateAiResponse(id: string, responseId: string) {
  const { error } = await createSupabaseAdminClient({ requestTimeoutMs: 10000 }).rpc("correlate_workspace_ai_response", { p_id: id, p_response_id: responseId })
  if (error) throw new Error("Unable to record provider correlation.")
}
export async function reconcileAiRun(id: string, responseId: string | null) {
  const { error } = await createSupabaseAdminClient().rpc("reconcile_workspace_ai_run", { p_id: id, p_response_id: responseId })
  if (error) throw new Error(error.message)
}
export async function cancelAiRun(id: string, organizationId: string, actorId: string) {
  const { data,error } = await createSupabaseAdminClient({ actorId }).rpc("cancel_workspace_ai_run", {
    p_id: id, p_org_id: organizationId, p_actor_id: actorId,
  })
  if (error) throw new Error("Unable to stop this request. Check its status.")
  return data
}
export async function readAiRun(id: string, organizationId: string, actorId: string) {
  const { data, error } = await createSupabaseAdminClient({ actorId }).rpc("read_workspace_ai_run", { p_id: id, p_org_id: organizationId, p_actor_id: actorId })
  if (error) throw new Error(error.message)
  return data
}
export async function listAiResearchRuns(scope: { organizationId: string; actorId: string; objectiveId: string | null; canvasId: string | null; planId: string | null }) {
  const { data, error } = await createSupabaseAdminClient({ actorId: scope.actorId, requestTimeoutMs: 10000 }).rpc("list_workspace_research_runs", {
    p_org_id: scope.organizationId, p_actor_id: scope.actorId, p_objective_id: scope.objectiveId,
    p_canvas_id: scope.canvasId, p_plan_id: scope.planId,
  })
  if (error) throw new Error("Previous research could not be loaded. Try again.")
  return data
}
export async function readAiAccount(organizationId: string, actorId: string): Promise<AiCreditAccount> {
  const { data, error } = await createSupabaseAdminClient({ actorId }).rpc("read_workspace_ai_account", { p_org_id: organizationId, p_actor_id: actorId })
  if (error) throw new Error("AI usage is unavailable.")
  return z.object({ enabled: z.boolean(), paymentReview: z.boolean().default(false), lots: z.array(z.object({
    kind: z.enum(["included", "purchased", "adjustment"]), expiresAt: z.string().nullable(),
    credits: z.number(), spent: z.number(), reserved: z.number(), expired: z.boolean().default(false), restricted: z.boolean().default(false),
  })), history: z.array(z.object({ id: z.uuid(), status: z.string(), created_at: z.string(),
    charged_credits: z.number().nullable(), max_credits: z.number(), settled_at: z.string().nullable(),
  })) }).parse(data)
}

export async function correlateAiResearchResponse(id: string, responseId: string) {
  const { error } = await createSupabaseAdminClient({ requestTimeoutMs: 10000 }).rpc("correlate_workspace_ai_research_response", { p_id: id, p_response_id: responseId })
  if (error) throw new Error("Unable to record research response.")
}

// Production chat uses P01's single authorized conversation transaction. These
// ports never enter the synthetic evaluation RPC or load provider credentials.
const chatText = z.string().min(1).max(200)
const chatHash = z.string().regex(/^[a-f0-9]{64}$/)
const chatScope = z.object({ runId: z.uuid(), organizationId: z.uuid(), actorId: z.uuid() })
const chatIdentity = chatScope.extend({ conversationId: z.uuid(), parentRunId: z.uuid().nullable(),
  draftRevision: z.number().int().nonnegative(), turn: z.number().int().positive(),
  configurationHash: chatHash, accessRevision: chatText, inputHash: chatHash })
const chatUnknown = z.object({ state: z.literal("unknown"), runId: z.uuid(), reason: z.literal("accounting_unavailable") }).strict()
const chatExisting = z.object({ state: z.literal("existing"), runId: z.uuid(), dispatch: z.literal(false) }).strict()
const chatAdmission = z.union([
  z.object({ state: z.literal("denied"), runId: z.uuid(), reason: z.enum(["ai_disabled", "provider_exposure_unbounded", "provider_exposure_unknown", "credits_unavailable", "usage_limit", "capacity_busy", "staging_disabled", "staging_not_authorized", "staging_expired", "staging_quota_exhausted", "staging_capacity_busy", "staging_allowance_unapproved", "staging_allowance_observed_exhausted"]) }).strict(),
  z.object({ state: z.literal("reserved"), runId: z.uuid(), created: z.literal(true), dispatch: z.literal(false) }).strict(), chatExisting, chatUnknown,
])
const chatClaim = z.union([
  z.object({ state: z.literal("claimed"), runId: z.uuid(), dispatch: z.literal(true) }).strict(),
  z.object({ state: z.literal("denied"), runId: z.uuid(), reason: z.enum(["admission_closed", "conversation_changed"]) }).strict(), chatExisting, chatUnknown,
])
const chatRecorded = z.union([z.object({ state: z.literal("recorded"), runId: z.uuid(), createRejected: z.literal(true).optional() }).strict(), chatUnknown])
const chatMemberBilling = z.enum(["disabled", "pending_usage", "zero", "settled"])
const chatAmount = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
const chatUsage = z.object({ inputTokens: chatAmount.nullable(), cachedInputTokens: chatAmount.nullable(), outputTokens: chatAmount.nullable() }).strict()
const chatResult = z.union([
  z.object({ state: z.literal("recorded"), runId: z.uuid(), memberBilling: chatMemberBilling, providerCostState: z.literal("unconfirmed") }).strict(), chatExisting, chatUnknown,
])
const chatFinancial = z.union([
  z.object({ state: z.literal("known"), runId: z.uuid(), memberBilling: chatMemberBilling, memberChargedCredits: chatAmount.nullable(),
    providerCostState: z.enum(["unconfirmed", "measured"]), maximumProviderExposureMicrodollars: chatAmount.nullable(),
    observedHighWaterMicrodollars: chatAmount, estimatedMicrodollars: chatAmount.nullable() }).strict(), chatUnknown,
])
const chatCancel = z.union([
  z.object({ state: z.literal("claimed"), runId: z.uuid(), dispatch: z.literal(true), providerSessionId: chatText }).strict(),
  z.object({ state: z.literal("unbound"), runId: z.uuid(), dispatch: z.literal(false) }).strict(), chatExisting, chatUnknown,
])
function unknownChat(runId: string): ManagedChatAccountingUnknown {
  return { state: "unknown", runId, reason: "accounting_unavailable" }
}
async function chatAccounting<T extends { runId: string }>(action: string, input: ManagedChatScope & Record<string, unknown>, schema: z.ZodType<T>): Promise<T | ManagedChatAccountingUnknown> {
  const { runId, organizationId, actorId, ...payload } = input
  try {
    const { data, error } = await createSupabaseAdminClient({ actorId, requestTimeoutMs: 10000 }).rpc(action === "result" && input.canvasPlan ? "manage_workspace_ai_canvas_plan" : action === "result" && input.publicGrantPlan ? "manage_workspace_ai_grant_plan" : action === "result" && input.publicFunding ? "manage_workspace_ai_grants_evidence" : "manage_workspace_ai_conversation", {
      p_action: action, p_id: runId, p_org_id: organizationId, p_actor_id: actorId, p_payload: z.json().parse(payload),
    })
    if (error) {
      const reason = action === "reserve" ? managedChatAdmissionDenial(error) : null
      if (reason) return schema.parse({ state: "denied", runId, reason })
      return unknownChat(runId)
    }
    const result = schema.parse(data)
    return result.runId === runId ? result : unknownChat(runId)
  } catch { return unknownChat(runId) }
}
const chatStagingBinding = z.object({ policyId: z.uuid(), environment: z.literal("staging"), providerProjectId: z.string().regex(/^proj_[A-Za-z0-9_-]{1,190}$/) }).strict()
const chatNativeSourceId = z.string().regex(/^document:[A-Za-z0-9_-]{1,120}$/)
const chatNativeTime = z.string().datetime({ offset: true })
const chatNativeEnd = chatAmount.min(1).max(6000)
const chatNativeEvidence = z.object({
  version: z.literal(1), coverage: z.enum(["complete", "excerpt"]), scope: z.literal("record"),
  checkedAt: chatNativeTime, readAt: chatNativeTime, characters: chatNativeEnd,
  textCoverage: z.object({ availableCharacters: chatAmount.min(1).max(200000), totalCharacters: chatAmount.min(1),
    ranges: z.tuple([z.object({ start: z.literal(0), end: chatNativeEnd }).strict()]), complete: z.boolean() }).strict(),
  location: z.object({ kind: z.literal("reader_text"), start: z.literal(0), end: chatNativeEnd }).strict(),
}).strict().refine(evidence => {
  const coverage = evidence.textCoverage
  return evidence.characters === evidence.location.end && evidence.characters === coverage.ranges[0].end
    && evidence.characters <= coverage.availableCharacters && coverage.availableCharacters <= coverage.totalCharacters
    && coverage.complete === (evidence.characters === coverage.availableCharacters && coverage.availableCharacters === coverage.totalCharacters)
    && evidence.coverage === (coverage.complete ? "complete" : "excerpt") && evidence.checkedAt === evidence.readAt
})
export const managedChatNativeContextSchema = z.object({
  profileHash: chatHash, sourceId: chatNativeSourceId, sourceVersion: chatHash, snapshotVersion: chatHash, disclosureHash: chatHash,
  dependencies: z.object({ version: z.literal(1), contextFingerprint: chatHash,
    records: z.tuple([z.object({ id: chatNativeSourceId, kind: z.literal("document"), fingerprint: chatHash }).strict()]) }).strict(),
  sources: z.tuple([z.object({ id: chatNativeSourceId, kind: z.literal("workspace"), title: z.string().min(1).max(240),
    href: z.string().min(1).max(2000), revision: z.string().max(2000).nullable(), checkedAt: chatNativeTime,
    evidence: chatNativeEvidence }).strict()]),
}).strict().refine(context => context.sourceId === context.dependencies.records[0].id && context.sourceId === context.sources[0].id
  && context.sources[0].checkedAt === context.sources[0].evidence.readAt)
const chatReserveCommon = chatIdentity.extend({ worksheetSelection: managedWorksheetSelectionSchema.optional(), worksheetProfileHash: chatHash.optional(), questionProfileHash: chatHash.nullable().optional(), nativeContext: managedChatNativeContextSchema.optional(), conversation: z.object({ prompt: z.string().min(1).max(2000), canvasId: z.uuid().nullable(), targetRevision: z.number().int().nonnegative() }).strict(),
  generationEnabled: z.literal(true), memberBillingEnabled: z.boolean(),
  tariff: z.object({ version: chatText, model: chatText, inputMicrodollarsPerMillion: chatAmount,
    cachedMicrodollarsPerMillion: chatAmount, outputMicrodollarsPerMillion: chatAmount, microdollarsPerCredit: chatAmount.positive() }).strict(),
})
export const reserveManagedChatTurn: ManagedChatAccountingPorts["reserveManagedChatTurn"] = async input => {
  if (input.generationEnabled !== true || (input.memberBillingEnabled && (input.staging || !input.maximumProviderExposureMicrodollars
    || !Number.isSafeInteger(input.sessionSpendLimitCents) || (input.sessionSpendLimitCents ?? 0) <= 0
    || (input.sessionSpendLimitCents ?? 0) * 10_000 > input.maximumProviderExposureMicrodollars
    || input.maxCredits > 125 || input.maxCredits !== Math.ceil(input.maximumProviderExposureMicrodollars / input.tariff.microdollarsPerCredit))))
    return { state: "denied", runId: input.runId, reason: "ai_disabled" }
  if ((input.worksheetSelection || input.worksheetProfileHash) && (!input.worksheetSelection || input.worksheetProfileHash !== input.configurationHash || !input.staging ||
    input.nativeContext || input.questionProfileHash != null || input.parentRunId !== null || input.turn !== 1 || input.conversationId !== input.runId))
    return { state: "denied", runId: input.runId, reason: "staging_not_authorized" }
  if (input.questionProfileHash != null && (!input.staging || input.questionProfileHash !== input.configurationHash))
    return { state: "denied", runId: input.runId, reason: "staging_not_authorized" }
  if (input.nativeContext !== undefined && (!input.staging || input.nativeContext?.profileHash !== input.configurationHash))
    return { state: "denied", runId: input.runId, reason: "staging_not_authorized" }
  if (input.staging !== undefined) {
    if (!chatReserveCommon.extend({ staging: chatStagingBinding, maximumProviderExposureMicrodollars: z.null(),
      boundEvidence: z.null(), maxCredits: z.literal(0) }).strict().safeParse(input).success || input.tariff.model !== "gpt-6.1-sol")
      return { state: "denied", runId: input.runId, reason: "staging_not_authorized" }
    // A caller binding is not permission. SQL verifies the reusable policy,
    // actor/project/environment, expiry, allowance and consumed slots atomically.
    return chatAccounting("reserve", { ...input }, chatAdmission)
  }
  if (!Number.isSafeInteger(input.maximumProviderExposureMicrodollars) || (input.maximumProviderExposureMicrodollars ?? 0) <= 0
    || !input.boundEvidence?.trim()) return { state: "denied", runId: input.runId, reason: "provider_exposure_unbounded" }
  if (!chatReserveCommon.extend({ sessionSpendLimitCents: chatAmount.positive().optional(), maximumProviderExposureMicrodollars: chatAmount.positive(), boundEvidence: chatText, maxCredits: chatAmount }).strict().safeParse(input).success)
    return unknownChat(input.runId)
  return chatAccounting("reserve", { ...input }, chatAdmission)
}
export const claimManagedChatTurn: ManagedChatAccountingPorts["claimManagedChatTurn"] = async input => {
  if (!chatIdentity.extend({ kind: z.enum(["start", "continue"]), providerSessionId: chatText.nullable(), createAttemptMarker: chatHash.optional() }).strict().safeParse(input).success
    || (input.createAttemptMarker !== undefined && input.kind !== "start")
    || (input.kind === "start" ? input.providerSessionId !== null : input.providerSessionId === null)) return unknownChat(input.runId)
  return chatAccounting("claim", { ...input }, chatClaim)
}
export const correlateManagedChatTurn: ManagedChatAccountingPorts["correlateManagedChatTurn"] = async input => {
  if (!chatIdentity.extend({ providerSessionId: chatText.nullable(), rootTurnId: chatText.nullable(), providerRequestId: chatText.nullable(),
    transport: z.enum(["accepted", "unknown"]),
    createRejection: z.strictObject({ httpStatus: z.literal(400), code: z.literal("invalid_json_schema"), providerProjectId: chatText }).optional(),
  }).strict().safeParse(input).success
    || (input.rootTurnId !== null && input.providerSessionId === null)
    || (input.createRejection && (input.parentRunId !== null || input.turn !== 1 || input.transport !== "unknown"
      || input.providerSessionId !== null || input.rootTurnId !== null || !/^req_[A-Za-z0-9_-]{1,190}$/.test(input.providerRequestId ?? "")))) return unknownChat(input.runId)
  return chatAccounting("bind", { ...input }, chatRecorded)
}
export const recordManagedChatResult: ManagedChatAccountingPorts["recordManagedChatResult"] = async input => {
  if (!chatIdentity.extend({ outcome: z.enum(["succeeded", "failed", "canceled"]), replyKind: z.enum(["answer", "clarify"]).nullable(),
    canvasPlan: z.record(z.string(), z.unknown()).optional(), publicGrantPlan: grantPlanBindingSchema.optional(), publicFunding: publicGrantReceiptSchema.optional(),
    worksheet: z.strictObject({callId:chatText,evidence:managedWorksheetEvidenceSchema}).optional(),
    replyText: z.string().min(1).max(1500).nullable(), usage: chatUsage.nullable(), observationSequence: z.number().int().positive(),
    providerSessionId: chatText, rootTurnId: chatText }).strict().safeParse(input).success
    || (input.outcome === "succeeded" ? input.replyKind === null || !input.replyText?.trim() : input.replyKind !== null || input.replyText !== null)
    || (input.usage?.inputTokens != null && input.usage.cachedInputTokens != null && input.usage.cachedInputTokens > input.usage.inputTokens))
    return unknownChat(input.runId)
  return chatAccounting("result", { ...input }, chatResult)
}
export const readManagedChatFinancialState: ManagedChatAccountingPorts["readManagedChatFinancialState"] = async input => {
  if (!chatScope.strict().safeParse(input).success) return unknownChat(input.runId)
  return chatAccounting("usage", { ...input, readOnly: true }, chatFinancial)
}
export const cancelManagedChatTurn: ManagedChatAccountingPorts["cancelManagedChatTurn"] = async input => {
  if (!chatScope.extend({ operationId: z.uuid() }).strict().safeParse(input).success) return unknownChat(input.runId)
  return chatAccounting("cancel", { ...input }, chatCancel)
}


/** Readiness is informational. It never reserves quota or permits inference. */
export async function readManagedChatStagingPolicy(input: ManagedChatStagingReadinessInput): Promise<ManagedChatStagingReadiness> {
  const unknown = { state: "unknown" as const, policyId: input.policyId, reason: "accounting_unavailable" as const, dispatch: false as const }
  if (!chatStagingBinding.extend({ organizationId: z.uuid(), actorId: z.uuid() }).strict().safeParse(input).success) return unknown
  try {
    const { data, error } = await createSupabaseAdminClient({ actorId: input.actorId, requestTimeoutMs: 10000 }).rpc("read_workspace_ai_staging_managed_policy", {
      p_org_id: input.organizationId, p_actor_id: input.actorId, p_policy_id: input.policyId, p_environment: input.environment, p_provider_project_id: input.providerProjectId,
    })
    if (error) return unknown
    const ready = z.object({
      state: z.literal("ready"), binding: chatStagingBinding, activeNewTurns: z.literal(0), memberMaxCredits: z.literal(0),
      questionProfileHash: chatHash.nullable().optional(), nativeContextProfileHash: chatHash.nullable().optional(),
      maximumProviderExposureMicrodollars: z.null(), providerExpenseState: z.literal("unknown"), dispatch: z.literal(false),
    })
    const result = z.union([
      ready.extend({ expiresAt: z.string().datetime({ offset: true }), allowanceMicrodollars: chatAmount.positive(),
        submissionsUsed: chatAmount.max(20), remainingSubmissions: chatAmount.max(20) }).strict(),
      ready.extend({ personalProfileHash: chatHash }).strict(),
      z.object({ state: z.literal("denied"), policyId: z.uuid(), reason: z.enum(["staging_disabled", "staging_not_authorized", "staging_expired", "staging_quota_exhausted",
        "staging_capacity_busy", "staging_allowance_unapproved", "staging_allowance_observed_exhausted"]), dispatch: z.literal(false) }).strict(),
      z.object({ state: z.literal("unknown"), policyId: z.uuid(), reason: z.literal("accounting_unavailable"), dispatch: z.literal(false) }).strict(),
    ]).parse(data)
    if (result.state === "ready") {
      if (result.binding.policyId !== input.policyId || result.binding.providerProjectId !== input.providerProjectId || result.binding.environment !== input.environment) return unknown
      if ("personalProfileHash" in result) {
        if (input.organizationId !== input.actorId || result.questionProfileHash || result.nativeContextProfileHash) return unknown
      } else if (result.submissionsUsed + result.remainingSubmissions !== stagingSubmissionLimit(input.policyId)
        || result.remainingSubmissions === 0 || Date.parse(result.expiresAt) <= Date.now()) return unknown
    } else if (result.policyId !== input.policyId) return unknown
    return result
  } catch { return unknown }
}
