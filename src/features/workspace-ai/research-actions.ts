"use server"
import { readResearchOutputDraft } from "./server/research-output-draft"
import { scopedWorkspaceAiEnabled } from "./server/config"
import { worksheetGrantReady } from "./server/managed-worksheet-request"
import { recoverBusyStagingChat } from "./server/managed-chat-recovery"
import { worksheetReportDeployment, managedChatRequestDeployment, managedChatStopRequestAllowed } from "./server/managed-chat-session"
import { readManagedChatStagingPolicy, MANAGED_CHAT_STAGING_LIMITS, stagingSubmissionLimit } from "@/features/ai-credits/accounting"
import { managedQuestionReadRequestSchema, managedQuestionDraftRequestSchema, managedQuestionCancelRequestSchema } from "./research-types"
import type { ManagedQuestionReadRequest, ManagedQuestionDraftRequest, ManagedQuestionCancelRequest, ManagedQuestionRead, ManagedQuestionWrite, ManagedQuestionCancelActionResult, ManagedStagingChatQuote } from "./managed-types"
import { loadManagedQuestionConversationPort, loadManagedConversationStopPort } from "./server/managed-conversation"
import { managedNormalChatStopOperationId, loadManagedNormalChatClient, stopManagedNormalChatTurn } from "./server/managed-session"
import { assertResearchCanvasAccess } from "./server/research-canvas-access"
import { z } from "zod"
import { researchPublicBriefSchema, type ResearchPublicBrief } from "./lib/research-public-brief"
import { aiCreditBalance, cancelAiRun, readAiAccount, listAiResearchRuns } from "@/features/ai-credits"
import { loadResearchContext } from "./server/research-context"
import { assertInitialResearchRequestFits } from "./server/research-provider-request"
import { configuredDocumentEmbedding, resolveDocumentEmbeddingConfig } from "./server/document-embedding-config"
import { researchConfig } from "./server/research-config"
import { readResearchRun } from "./server/research-run"
import { createKnowledgeTools } from "./server/knowledge-tools"
import { knowledgeSearchSchema, researchHistorySchema, type ResearchTarget } from "./research-types"
import { savedResearchProcessing } from "./lib/research-processing"
import { researchRecoveryResponse } from "./server/research-recovery"
import { resolveAuthenticatedAppContext } from "@/lib/auth/request-context"
import { researchFormTargetSchema } from "./research-types"
import { boundedResponsesDeployment, boundedResponsesSelected, stopBoundedResponsesChat } from "./server/bounded-responses-chat"

/** Stop-only authority belongs to the existing actor-bound SQL operation. Do not
 * disclose/read a revoked source merely to stop spending on its active request. */
export async function stopWorkspaceResearchForm(input: unknown) {
  try {
    const request = z.strictObject({ runId: z.uuid(), target: researchFormTargetSchema }).parse(input)
    const actor = await resolveAuthenticatedAppContext()
    if (actor.activeOrg.orgId !== request.target.organizationId) throw new Error("Scope changed")
    const requested = await cancelAiRun(request.runId, request.target.organizationId, actor.user.id)
    if (typeof requested !== "boolean") throw new Error("Stop could not be verified")
    return { ok: true, requested }
  } catch { return { error: "Research could not be stopped. Check status." } }
}

export async function quoteWorkspaceResearch(target:ResearchTarget, publicBrief?: ResearchPublicBrief, managedOnly = false) {
  try {
    if (boundedResponsesSelected()) {
      const deployment = boundedResponsesDeployment()
      const unavailable = (code: string) => ({ error: "Chat is unavailable.", failure: { code } })
      if (!deployment) return unavailable("ai_disabled")
      if (target.mode !== "new_objective" || publicBrief !== undefined) return unavailable("admission_unavailable")
      const context = await loadResearchContext(target, false, { includeDataViewSources: false })
      const account = await readAiAccount(target.organizationId, context.user.id)
      if (!account.enabled || account.paymentReview) return unavailable("ai_disabled")
      return { maximumCredits: deployment.maxCredits, tariffVersion: deployment.tariff.version, provider: "OpenAI" as const,
        model: deployment.tariff.model, availableCredits: aiCreditBalance(account).available }
    }
    const managed = await managedChatRequestDeployment()
    if (managedOnly && !managed.selected) return { error: "Managed chat is unavailable.", failure: { code: "ai_disabled" } }
    if (managed.localRequested && (!managed.localRequestAllowed || !managed.selected || !managed.configuration.generationEnabled))
      return { error: "Chat is unavailable.", failure: { code: "ai_disabled" } }
    const fundedResearch = !managedOnly && target.mode !== "new_objective" && scopedWorkspaceAiEnabled(target.organizationId)
    if (managed.selected && !fundedResearch) {
      const context = await loadResearchContext(target, false, { includeDataViewSources: false })
      const unavailable = (code: string) => ({ error: "Chat is unavailable.", failure: { code } })
      if (!managed.configuration.generationEnabled) return unavailable("ai_disabled")
      const binding = managed.configuration.staging
      if (managed.stagingRequested && !binding) return unavailable("staging_not_authorized")
      if (!binding) {
        const config = managed.configuration
        if (!config.memberBillingEnabled) return unavailable("provider_exposure_unbounded")
        if (target.mode !== "new_objective" || publicBrief !== undefined || context.target.organizationId !== target.organizationId)
          return unavailable("admission_unavailable")
        const account = await readAiAccount(target.organizationId, context.user.id)
        if (!account.enabled || account.paymentReview) return unavailable("ai_disabled")
        return { maximumCredits: config.maxCredits, tariffVersion: config.tariff.version, provider: "OpenAI" as const,
          model: config.tariff.model, availableCredits: aiCreditBalance(account).available }
      }
      if (managed.questionsEnabled && !managed.configuration.questionProfileHash) return unavailable("staging_not_authorized")
      if (target.mode !== "new_objective" || publicBrief !== undefined || context.target.organizationId !== target.organizationId)
        return unavailable("staging_not_authorized")
      const scope = { organizationId: context.target.organizationId, actorId: context.user.id }
      let policy = await readManagedChatStagingPolicy({ ...binding, ...scope })
      if (policy.state === "denied" && policy.reason === "staging_capacity_busy" &&
          await recoverBusyStagingChat(scope, binding.providerProjectId).catch(() => false)) {
        policy = await readManagedChatStagingPolicy({ ...binding, ...scope })
      }
      if (policy.state === "denied") return unavailable(policy.reason)
      if (policy.state !== "ready" || policy.binding.policyId !== binding.policyId || policy.binding.environment !== binding.environment
        || policy.binding.providerProjectId !== managed.providerProjectId) return unavailable("admission_unavailable")
      if (managed.questionsEnabled && policy.questionProfileHash !== managed.configuration.configurationHash) return unavailable("staging_not_authorized")
      const worksheet = worksheetReportDeployment(managed)
      if (managed.nativeContextEnabled && policy.nativeContextProfileHash !== managed.configuration.configurationHash) return unavailable("staging_not_authorized")
      if ("personalProfileHash" in policy && (!managed.localApproved || policy.personalProfileHash !== managed.configuration.configurationHash))
        return unavailable("staging_not_authorized")
      const quote: ManagedStagingChatQuote = { billingMode: "staging_allowance", maximumCredits: 0,
        tariffVersion: managed.configuration.tariff.version, provider: "OpenAI", model: MANAGED_CHAT_STAGING_LIMITS.model,
        ...(worksheet && await worksheetGrantReady(context, worksheet.configuration) ? { worksheetReport: true as const } : {}),
        ...(managed.nativeContextEnabled ? { nativeContext: { sourceKind: "native_document" as const, maximumSources: 1 as const, maximumCharacters: 6000 as const } } : {}),
        ...("remainingSubmissions" in policy ? { stagingAllowance: { maximumSubmissions: stagingSubmissionLimit(binding.policyId),
          remainingSubmissions: policy.remainingSubmissions, expiresAt: policy.expiresAt, memberBilling: "disabled" } } : {}) }
      return quote
    }
    const approved = publicBrief === undefined ? undefined : researchPublicBriefSchema.parse(publicBrief)
    const context=await loadResearchContext(target),{config}=resolveDocumentEmbeddingConfig(researchConfig(approved, target.organizationId),configuredDocumentEmbedding())
    assertInitialResearchRequestFits(context,{target,prompt:"",skill:"planning"},config)
    const account=await readAiAccount(target.organizationId,context.user.id)
    if(!account.enabled || account.paymentReview) throw new Error("Research is not enabled for this organization.")
    const processing=savedResearchProcessing(config.tariff,config.maxCredits)
    return {...(processing?.embedding ? {embedding:processing.embedding} : {}),maximumCredits:config.maxCredits,tariffVersion:config.tariff.version,provider:"OpenAI" as const,model:config.tariff.model,availableCredits:aiCreditBalance(account).available,...(config.publicResearchAvailable ? {publicResearchAvailable:true} : {})}
  } catch(error) {return researchRecoveryResponse(error,"admission_unavailable")}
}
function questionRunId(input: unknown) {
  const parsed = z.object({ id: z.uuid() }).safeParse(input)
  if (!parsed.success) throw new Error("Question is unavailable.")
  return parsed.data.id
}
function questionUnknown(runId: string, questionId: string | null = null, operationId: string | null = null) {
  return { state: "unknown" as const, runId, questionId, operationId, reason: "question_unavailable" as const, dispatch: false as const }
}
async function loadScopedQuestion(request: ManagedQuestionReadRequest) {
  const deployment = await managedChatRequestDeployment()
  if (deployment.localRequested && !deployment.localRequestAllowed) return { state: "denied" as const, runId: request.id, reason: "access_denied" as const, dispatch: false as const }
  const context = await loadResearchContext(request.target, false)
  const loaded = await loadManagedQuestionConversationPort({ runId: request.id, organizationId: context.target.organizationId, actorId: context.user.id,
    configurationHash: deployment.configuration.configurationHash,
    questionsEnabled: deployment.selected && deployment.configuration.generationEnabled && deployment.questionsEnabled })
  if (loaded.state === "managed") {
    const authority = await loaded.conversation.readAuthority()
    if (authority.state !== "authorized" || authority.identity.runId !== request.id || authority.identity.organizationId !== request.target.organizationId
      || authority.identity.actorId !== context.user.id || authority.canvasId !== request.target.canvasId)
      return { state: "denied" as const, runId: request.id, reason: "access_denied" as const, dispatch: false as const }
  }
  return loaded
}
/** Read/draft recovery never reserves quota or submits provider input. */
export async function readManagedWorkspaceQuestion(input: ManagedQuestionReadRequest): Promise<ManagedQuestionRead> {
  const runId = questionRunId(input)
  try {
    const request = managedQuestionReadRequestSchema.parse(input), loaded = await loadScopedQuestion(request)
    return loaded.state === "managed" ? await loaded.conversation.questions.read() : loaded
  } catch { return questionUnknown(runId) }
}
export async function saveManagedWorkspaceQuestionDraft(input: ManagedQuestionDraftRequest): Promise<ManagedQuestionWrite> {
  const runId = questionRunId(input)
  try {
    const request = managedQuestionDraftRequestSchema.parse(input), loaded = await loadScopedQuestion(request)
    if (loaded.state !== "managed") return loaded
    return await loaded.conversation.questions.saveDraft({ questionId: request.questionId, revision: request.revision,
      draftRevision: request.draftRevision, operationId: request.operationId, draft: request.draft })
  } catch { return questionUnknown(runId, z.uuid().safeParse(input.questionId).success ? input.questionId : null,
    z.uuid().safeParse(input.operationId).success ? input.operationId : null) }
}
export async function cancelManagedWorkspaceQuestion(input: ManagedQuestionCancelRequest): Promise<ManagedQuestionCancelActionResult> {
  const runId = questionRunId(input)
  const base = z.object({ id: z.uuid(), target: managedQuestionReadRequestSchema.shape.target }).safeParse(input)
  if (!base.success) return { error: "Question could not be stopped. Check status.", questionCanceled: false }
  let questionCanceled = false
  try {
    const request = managedQuestionCancelRequestSchema.parse(input), deployment = await managedChatRequestDeployment()
    if (deployment.localRequested && !deployment.localRequestAllowed) throw new Error("Local target unavailable")
    const actor = await resolveAuthenticatedAppContext()
    const loaded = await loadManagedQuestionConversationPort({ runId, organizationId: request.target.organizationId, actorId: actor.user.id,
      configurationHash: deployment.configuration.configurationHash,
      questionsEnabled: deployment.selected && deployment.configuration.generationEnabled && deployment.questionsEnabled })
    if (loaded.state === "managed") {
      const result = await loaded.conversation.questions.cancelQuestion({ questionId: request.questionId, revision: request.revision,
        draftRevision: request.draftRevision, operationId: request.operationId })
      questionCanceled = result.state === "canceled" && result.runId === runId && result.questionId === request.questionId && result.operationId === request.operationId
    }
  } catch { /* Independent owned Stop must survive a stale, revoked or failed question receipt. */ }
  const stopped = await stopWorkspaceResearch(runId, base.data.target)
  return "ok" in stopped && stopped.ok ? { ok: true, requested: "requested" in stopped && Boolean(stopped.requested), questionCanceled }
    : { error: "Question could not be stopped. Check status.", questionCanceled }
}

export async function getWorkspaceResearch(id: string, target: ResearchTarget, includeDraft = false) {
  try {
    const run = await readResearchRun(id, target, { recoverStopped: true })
    if (includeDraft !== true || run.applicability !== "review_required" || !run.result) return { run }
    const actor = await resolveAuthenticatedAppContext()
    if (actor.activeOrg.orgId !== target.organizationId) throw new Error("Scope changed")
    // Keep the authorized transcript available if private draft storage is down.
    // The editor can retry through its original revision-checked action.
    const checkpoint = await readResearchOutputDraft(run.result, actor.user.id).catch(() => null)
    return checkpoint ? { run, checkpoint } : { run }
  } catch (error) { return researchRecoveryResponse(error) }
}
export async function listWorkspaceResearch(target: ResearchTarget) {
  try {
    const deployment = await managedChatRequestDeployment()
    if (deployment.localRequested && !deployment.localRequestAllowed) throw new Error("Local target unavailable")
    const context = await loadResearchContext(target, false)
    const runs = researchHistorySchema.parse(await listAiResearchRuns({
      organizationId: context.activeOrg.orgId, actorId: context.user.id,
      objectiveId: context.objective?.id ?? null, canvasId: context.canvasId, planId: target.plan?.id ?? null,
    }))
    await assertResearchCanvasAccess(context)
    return { runs }
  } catch { return { error: "Previous research could not be loaded. Try again." } }
}
export async function stopWorkspaceResearch(id:string,target:ResearchTarget, partial?: { text: string; proof: string }) {
  try {
    z.uuid().parse(id)
    z.uuid().parse(target.organizationId)
    if (!await managedChatStopRequestAllowed()) return { error: "Research could not be stopped. Check status." }
    const actor = await resolveAuthenticatedAppContext()
    if (target.mode === "new_objective" && process.env.WORKSPACE_AI_CONVERSATIONAL_MEMORY_ENABLED === "1") {
      const { stopMemoryTurn } = await import("./server/conversational-memory")
      const state = await stopMemoryTurn(actor, id, target)
      if (state !== null) return { ok: true, requested: state === "canceled" }
    }
    const bounded = await stopBoundedResponsesChat({ runId: id, organizationId: target.organizationId, actorId: actor.user.id })
    if (bounded !== "not_bounded") return bounded === "unknown"
      ? { error: "Research could not be stopped. Check status." }
      : { ok: true, requested: bounded === "requested" }
    const stop = await loadManagedConversationStopPort({ runId: id, organizationId: target.organizationId, actorId: actor.user.id })
    if (stop.state === "unknown") return { error: "Research could not be stopped. Check status." }
    if (stop.state === "managed") {
      const providerProjectId = process.env.OPENAI_PROJECT_ID ?? ""
      const result = await stopManagedNormalChatTurn({ port: stop, operationId: managedNormalChatStopOperationId(id), providerProjectId,
        loadClient: () => loadManagedNormalChatClient(providerProjectId), loadRecoveryClient: loadManagedNormalChatClient })
      // Always issue Stop first. Saving transcript content requires fresh read authority.
      if (partial && target.mode === "new_objective") {
        const { saveInterruptedReply } = await import("./server/chatkit-interrupted-reply")
        if (!await saveInterruptedReply(id, actor.user.id, target, partial))
          return { error: "Check the saved chat for the Stop status. The partial reply could not be saved." }
      }
      return result.state === "unknown" ? { error: "Research could not be stopped. Check status." } : { ok: true, requested: result.state === "requested" }
    }
    await readResearchRun(id,target)
    const context=await loadResearchContext(target,false)
    await cancelAiRun(id,target.organizationId,context.user.id)
    return {ok:true}
  } catch {return {error:"Research could not be stopped. Check status."}}
}
/** Shared search action for a UI context picker, with identical access boundaries. */
export async function searchWorkspaceKnowledge(target:ResearchTarget,query:unknown) {
  const context=await loadResearchContext(target,false)
  return createKnowledgeTools(context).execute("search_workspace",knowledgeSearchSchema.parse(query))
}
