"use server"
import { loadManagedConversationStopPort } from "./server/managed-conversation"
import { managedNormalChatStopOperationId, managedNormalChatDeployment, loadManagedNormalChatClient, stopManagedNormalChatTurn } from "./server/managed-session"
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

export async function quoteWorkspaceResearch(target:ResearchTarget, publicBrief?: ResearchPublicBrief) {
  try {
    const managed = managedNormalChatDeployment()
    if (managed.selected) {
      await loadResearchContext(target, false)
      return { error: "Chat is unavailable.", failure: { code: managed.configuration.generationEnabled ? "provider_exposure_unbounded" : "ai_disabled" } }
    }
    const approved = publicBrief === undefined ? undefined : researchPublicBriefSchema.parse(publicBrief)
    const context=await loadResearchContext(target),{config}=resolveDocumentEmbeddingConfig(researchConfig(approved),configuredDocumentEmbedding())
    assertInitialResearchRequestFits(context,{target,prompt:"",skill:"planning"},config)
    const account=await readAiAccount(target.organizationId,context.user.id)
    if(!account.enabled || account.paymentReview) throw new Error("Research is not enabled for this organization.")
    const processing=savedResearchProcessing(config.tariff,config.maxCredits)
    return {...(processing?.embedding ? {embedding:processing.embedding} : {}),maximumCredits:config.maxCredits,tariffVersion:config.tariff.version,provider:"OpenAI" as const,model:config.tariff.model,availableCredits:aiCreditBalance(account).available,...(config.publicResearchAvailable ? {publicResearchAvailable:true} : {})}
  } catch(error) {return researchRecoveryResponse(error,"admission_unavailable")}
}
export async function getWorkspaceResearch(id:string,target:ResearchTarget) {
  try {return {run:await readResearchRun(id,target)}} catch(error) {return researchRecoveryResponse(error)}
}
export async function listWorkspaceResearch(target: ResearchTarget) {
  try {
    const context = await loadResearchContext(target, false)
    const runs = researchHistorySchema.parse(await listAiResearchRuns({
      organizationId: context.activeOrg.orgId, actorId: context.user.id,
      objectiveId: context.objective?.id ?? null, canvasId: context.canvasId, planId: target.plan?.id ?? null,
    }))
    await assertResearchCanvasAccess(context)
    return { runs }
  } catch { return { error: "Previous research could not be loaded. Try again." } }
}
export async function stopWorkspaceResearch(id:string,target:ResearchTarget) {
  try {
    z.uuid().parse(id)
    z.uuid().parse(target.organizationId)
    const actor = await resolveAuthenticatedAppContext()
    const stop = await loadManagedConversationStopPort({ runId: id, organizationId: target.organizationId, actorId: actor.user.id })
    if (stop.state === "unknown") return { error: "Research could not be stopped. Check status." }
    if (stop.state === "managed") {
      const managed = managedNormalChatDeployment()
      const result = await stopManagedNormalChatTurn({ port: stop, operationId: managedNormalChatStopOperationId(id), providerProjectId: managed.providerProjectId,
        loadClient: () => loadManagedNormalChatClient(managed.providerProjectId) })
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
