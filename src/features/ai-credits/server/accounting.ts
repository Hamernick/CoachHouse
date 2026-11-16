import "server-only"
import { z } from "zod"
import { reservationError } from "./admission-error"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import type { Json } from "@/lib/supabase"
import { priceAiUsage } from "../lib"
import type { AiCreditAccount, AiRateCard, AiUsage } from "../types"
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
