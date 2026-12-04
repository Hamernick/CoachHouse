import { withManagedWorksheetResult } from "./managed-worksheet-history"
import { boundedMemoryRevisionsSchema } from "../lib/personal-memory"
import { worksheetProfileAdmitted } from "./managed-worksheet-tool"
import { worksheetGrantReady, prepareManagedWorksheetTool } from "./managed-worksheet-request"
import { recoverOwnedChatStop } from "./managed-chat-recovery"
import { managedChatRequestDeployment, managedChatRequestFits } from "./managed-chat-session"
import type { ManagedNormalChatResult } from "../managed-types"
import { managedQuestionResponseRequestSchema, type ManagedQuestionResponseRequest } from "../research-types"
import { createManagedConversationPort, loadManagedQuestionConversationPort } from "./managed-conversation"
import { loadManagedNormalChatClient, runManagedNormalChatTurn, runManagedQuestionResponse } from "./managed-session"
import { assertResearchCanvasAccess } from "./research-canvas-access"
import "server-only"
import { managedWidgetAuthoringEnabled } from "./managed-widget-authoring"
import { isResearchReply } from "../lib/research-response"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { researchConversationLinkSchema } from "../lib/research-conversation"
import { prepareResearchConversation } from "./research-conversation"
import { prepareComposerContext } from "./composer-context"
import { fitSelectedDocumentContext } from "./composer-context-budget"
import { prepareManagedNativeComposerContext, fitManagedNativeComposerContext } from "./composer-context"
import type { ManagedNativeContextPrepared } from "../managed-conversation-types"
import { createHash } from "node:crypto"
import { z } from "zod"
import { AiAdmissionDenied, reserveAiRun,claimAiRun,settleAiRun,correlateAiResearchResponse,reconcileAiRun,readAiRun } from "@/features/ai-credits"
import { researchRequestSchema, researchResultSchema, existingResearchTargetSchema, newObjectiveTargetSchema, type ResearchTarget, type ResearchResult } from "../research-types"
import { loadResearchContext } from "./research-context"
import { configuredDocumentEmbedding, resolveDocumentEmbeddingConfig } from "./document-embedding-config"
import { scopedWorkspaceAiEnabled } from "./config"
import { researchConfig } from "./research-config"
import { runResearchProvider } from "./research-provider"
import { memoryInstruction } from "../lib/conversational-memory"
import { communicationDraftsEnabled } from "./managed-chat-output"
import { requestsGrantEmail, requestsSavedGrantPlan, requestsGrantWidget, requestsGrantCanvasPlan } from "@/lib/workspace/managed-grant-plan"
import { requestsManagedCanvasPlan } from "@/lib/workspace/managed-canvas-plan"
import { bindManagedCanvasPlan, canvasPlanActorAllowed, claimManagedCanvasPlanTrial } from "./managed-canvas-plan"
import { researchContextFingerprint } from "./research-dependencies"
import { prepareManagedGrantPlan } from "./managed-grant-plan"
import { withManagedPublicGrantSources } from "./managed-public-grants-history"
import { readAiRequestBody } from "./request-body"
import { assertResearchProvenance, assertResearchSourcesAccessible } from "./research-result-access"
import { assertInitialResearchRequestFits, initialResearchRequestFits } from "./research-provider-request"
import { ResearchRecoveryError, researchRecoveryResponse } from "./research-recovery"
import { researchChatStream } from "./research-chat-stream"
import { readUploadedBudgetReply, type UploadedBudgetSource } from "./private-chat-attachment"
import { researchProgressStream } from "./research-progress-stream"
import type { ResearchPhase } from "../lib/research-progress"
import { researchSnapshotSchema } from "../lib/research-snapshot"
import { savedResearchProcessing } from "../lib/research-processing"
import type { ResearchItemPreview } from "../lib/research-item-preview"
import { researchFormResultSchema, researchFormTargetSchema, type ResearchFormTarget, type ResearchFormResult } from "../research-types"
import { researchFormRunTargetSchema } from "./conversation-target"
import { researchFormSnapshotSchema } from "../lib/research-snapshot"
import { assertResearchFormProvenance } from "./research-result-access"
import { accessResearchFormOutputDraft } from "./research-output-draft"
import type { ResearchFormDraftCheckpoint } from "../lib/research-draft-checkpoint"
import { runFormSource } from "@/features/organization-forms/server"
import type { FormSource } from "@/features/organization-forms"
import type { ResearchContext } from "./research-context"
import { assertManagedFundingReplyAccess, runManagedFundingOperation, type AddChatFundingToWork } from "./managed-funding-operation"
import { parseManagedFundingReply } from "../lib/managed-funding-reply"
import { boundedResponsesSelected } from "./bounded-responses-chat"
import { handleBoundedResponsesChat } from "./bounded-responses-route"

const runIdentity = { kind:z.literal("particle_research"), userId:z.uuid().optional(), conversation:researchConversationLinkSchema.optional() }
export const researchRunSchema=z.object({id:z.uuid(),status:researchSnapshotSchema.shape.status,target:z.union([
  existingResearchTargetSchema.extend({...runIdentity,canvasId:z.string().nullable().optional()}),
  newObjectiveTargetSchema.extend({...runIdentity,userId:z.uuid(),runtime:z.enum(["managed_chat", "bounded_responses_chat"]).optional(), boundedMemoryRevisions: boundedMemoryRevisionsSchema.optional()}),
]),prompt:z.string().optional(),proposal:z.string().nullable(),conversation_messages:z.unknown().optional(),chatkit_interrupted_reply:z.string().max(1500).nullish(),charged_credits:z.number().nullable(),cancel_requested_at:z.string().nullable(),tariff:z.unknown().optional(),max_credits:z.unknown().optional()})
export const researchFormRunSchema = researchRunSchema.extend({ target: researchFormRunTargetSchema })

/** A second check before disclosure/application closes the context-load window.
 * SQL must also lock/check deletion when pinning the draft and authorizing runs. */
export async function assertResearchFormChatAccess(context: ResearchContext, run: z.infer<typeof researchFormRunSchema>) {
  await assertResearchCanvasAccess(context)
  const { data, error } = await createSupabaseAdminClient({ actorId: context.user.id, requestTimeoutMs: 10000 }).rpc("manage_workspace_research_conversation", {
    p_org_id: context.target.organizationId, p_actor_id: context.user.id, p_canvas_id: context.canvasId,
    p_root_id: run.target.conversation.id, p_operation: "read",
  })
  if (error || !data || data.deleted !== false) throw new ResearchRecoveryError("verification_unavailable")
}

/** Read only: never reserve, settle, retry a source write, or infer application
 * from a preview/attempt. Existing SQL derives receipts from the exact saved draft. */
export async function readResearchFormRunRecord(id: string, input: ResearchFormTarget) {
  z.uuid().parse(id)
  const target = researchFormTargetSchema.parse(input)
  const context = await loadResearchContext(target, false)
  const run = researchFormRunSchema.parse(await readAiRun(id, target.organizationId, context.user.id))
  const { kind: _kind, userId: _userId, conversation: _conversation, ...stored } = run.target
  if (run.id !== id || run.target.userId !== context.user.id || run.target.canvasId !== context.canvasId ||
      JSON.stringify(researchFormTargetSchema.parse(stored)) !== JSON.stringify(target))
    throw new ResearchRecoveryError("scope_mismatch")
  await assertResearchFormChatAccess(context, run)
  let result: ResearchFormResult | null = null
  let checkpoint: ResearchFormDraftCheckpoint | null = null
  let source: FormSource | null = null
  if (run.status === "succeeded") {
    try { result = researchFormResultSchema.parse(JSON.parse(run.proposal ?? "null")) }
    catch { throw new ResearchRecoveryError("invalid_result") }
    assertResearchFormProvenance(result, id, target)
    if (result.responseKind === "proposal") {
      // This RPC checks created-source authority before returning an applied-create
      // draft. Old SQL lacks this shape and fails closed rather than guessing.
      checkpoint = await accessResearchFormOutputDraft(result, context.user.id)
      if (checkpoint.application) source = await runFormSource(context.user.id, {
        action: "read_form_source", organizationId: target.organizationId, formId: checkpoint.application.formId,
      })
    }
    await assertResearchSourcesAccessible(context, result, "history")
  }
  await assertResearchFormChatAccess(context, run)
  return { context, run, result, checkpoint, source }
}

export async function readResearchFormRun(id: string, target: ResearchFormTarget) {
  const { run, result, checkpoint, source } = await readResearchFormRunRecord(id, target)
  const processing = savedResearchProcessing(run.tariff, run.max_credits)
  const applied = Boolean(checkpoint?.application && source)
  return researchFormSnapshotSchema.parse({ version: 2, id: run.id, status: run.status, credits: run.charged_credits,
    ...(processing ? { processing } : {}), result: applied ? null : result,
    ...(applied && source ? { appliedSource: { source: { schemaVersion: 1, kind: "workspace_form", organizationId: target.organizationId, id: source.formId }, sourceRevision: source.revision } } : {}),
    resultRevision: result ? 1 : null,
    applicability: applied ? "already_applied" : result ? result.responseKind === "proposal" ? "review_required" : "read_only" : "unavailable" })
}
export async function readResearchRun(id:string,target:ResearchTarget, options?: { requireManagedChat?: true | "worksheet"; standaloneTablePlacement?: true; exportWorksheetReport?: true; recoverStopped?: boolean }): Promise<z.infer<typeof researchSnapshotSchema>> {
  z.uuid().parse(id)
  const deployment = await managedChatRequestDeployment()
  if (deployment.localRequested && !deployment.localRequestAllowed) throw new ResearchRecoveryError("verification_unavailable")
  // Placement uses the saved reply's dependencies; it never offers unrelated views for authoring.
  const context = options?.standaloneTablePlacement
    ? await loadResearchContext(target, false, { includeDataViewSources: false })
    : await loadResearchContext(target, false)
  const run=researchRunSchema.parse(await readAiRun(id,target.organizationId,context.user.id))
  if (options?.requireManagedChat && (run.target.mode !== "new_objective" || (run.target.runtime !== "managed_chat" && !(options.requireManagedChat === "worksheet" && run.target.runtime === "bounded_responses_chat")) || !run.target.conversation))
    throw new ResearchRecoveryError("scope_mismatch")
  if (run.target.conversation) {
    const { data, error } = await createSupabaseAdminClient({ actorId: context.user.id, requestTimeoutMs: 10000 }).rpc("manage_workspace_research_conversation", {
      p_org_id: target.organizationId, p_actor_id: context.user.id, p_canvas_id: context.canvasId,
      p_root_id: run.target.conversation.id, p_operation: "read",
    })
    if (error || !data || data.deleted !== false) throw new ResearchRecoveryError("verification_unavailable")
  }
  const savedProcessing = savedResearchProcessing(run.tariff, run.max_credits)
  const processing = savedProcessing ? { processing: savedProcessing } : {}
  if(run.id!==id || run.target.mode!==target.mode || (target.mode==="new_objective" && run.target.canvasId!==target.canvasId) || run.target.objectiveId!==target.objectiveId || run.target.organizationId!==target.organizationId ||
    run.target.plan?.id!==target.plan?.id || run.target.proposalId!==target.proposalId ||
    (run.target.userId!==undefined && run.target.userId!==context.user.id) || (run.target.canvasId!==undefined && run.target.canvasId!==context.canvasId)) throw new ResearchRecoveryError("scope_mismatch")
  if (options?.recoverStopped && run.target.mode === "new_objective" && run.target.runtime === "managed_chat" && run.cancel_requested_at &&
      (run.status === "running" || run.status === "reconciling" || (run.status === "canceled" && typeof run.max_credits === "number" && run.max_credits > 0))) {
    await assertResearchCanvasAccess(context)
    if (deployment.providerProjectId && await recoverOwnedChatStop({ organizationId: target.organizationId, actorId: context.user.id }, id, deployment.providerProjectId) && run.status !== "canceled") {
      return readResearchRun(id, target, { ...options, recoverStopped: false })
    }
  }
  if ((target.mode === "new_objective" || run.target.conversation) && run.status === "succeeded") {
    const applied = context.graph.particles.find(p => p.type === "objective" &&
      [...(p.data.planning?.plans ?? []), ...(p.data.planning?.proposals ?? [])].some(plan => plan.researchRunId === run.id))
    if (applied) {
      await assertResearchCanvasAccess(context)
      return researchSnapshotSchema.parse({ version: 1, id: run.id, status: run.status, credits: run.charged_credits, ...processing, result: null, appliedObjectiveId: applied.id, resultRevision: 1, applicability: "already_applied" })
    }
  }
  let result = null
  if (run.status === "succeeded") {
    try { result = researchResultSchema.parse(JSON.parse(run.proposal ?? "null")) }
    catch { throw new ResearchRecoveryError("invalid_result") }
  }
  if (result) {
    assertResearchProvenance(result, run.id, run.target)
    await assertResearchSourcesAccessible(context, result, isResearchReply(result) ? "history" : "apply")
    await assertManagedFundingReplyAccess(context, result.summary)
    result = await withManagedPublicGrantSources(context,run.id, await withManagedWorksheetResult(context, run.id, result, run.prompt, options?.exportWorksheetReport))
  }
  await assertResearchCanvasAccess(context)
  let pendingQuestion: import("../managed-conversation-types").ManagedQuestionProjection | undefined
  if (deployment.selected && target.mode === "new_objective" && run.status !== "succeeded") {
    const loaded = await loadManagedQuestionConversationPort({ runId: id, organizationId: target.organizationId, actorId: context.user.id,
      configurationHash: deployment.configuration.configurationHash,
      questionsEnabled: deployment.configuration.generationEnabled && deployment.questionsEnabled })
    if (loaded.state === "managed") {
      const question = await loaded.conversation.questions.read()
      if (question.state === "ready" && question.runId === id && question.question) pendingQuestion = question.question
    }
  }
  return researchSnapshotSchema.parse({version:1,id:run.id,status:run.status,credits:run.charged_credits,...processing,result,
    ...(pendingQuestion ? { pendingQuestion } : {}), resultRevision:result?1:null,applicability:result?(isResearchReply(result)?"read_only":"review_required"):"unavailable"})
}
async function managedChatResponse(result: ManagedNormalChatResult, id: string, target: ResearchTarget, context?: ResearchContext) {
  const headers = { "Cache-Control": "no-store" }
  if (result.state === "recorded") {
    const snapshot = researchSnapshotSchema.parse(result.snapshot)
    if (snapshot.id !== id || (snapshot.result && JSON.stringify(snapshot.result.target) !== JSON.stringify(target))) throw new Error("Managed result changed")
    if (context && snapshot.result) await assertManagedFundingReplyAccess(context, snapshot.result.summary)
    return Response.json({ run: snapshot }, { headers })
  }
  if (result.state === "waiting" || result.state === "existing") {
    const snapshot = await readResearchRun(id, target)
    if (result.state === "waiting" && (!snapshot.pendingQuestion || snapshot.pendingQuestion.id !== result.question.id)) throw new Error("Question recovery required")
    return Response.json({ run: snapshot }, { headers })
  }
  if (result.state === "unknown") return Response.json({ ...researchRecoveryResponse(new ResearchRecoveryError(result.failure)), reserved: true }, { status: 409, headers })
  return Response.json({ error: "Chat is unavailable.", failure: { code: result.reason }, reserved: result.reserved }, { status: 409, headers })
}

/** The existing transport and saved-run protocol also present managed plain replies.
 * Selecting managed chat never falls back to the legacy generation path. */
async function handleManagedWorkspaceChat(request: Request, input: import("../research-types").ResearchRequest,
  deployment: Awaited<ReturnType<typeof managedChatRequestDeployment>>, reportPhase?: (phase: ResearchPhase) => void,
  onAnswerDelta?: (delta: string) => void, addFundingToWork?: AddChatFundingToWork, uploadedBudget?: UploadedBudgetSource, onActivity?: (text: string) => void) {
  const headers = { "Cache-Control": "no-store" }
  if (Boolean(input.worksheetSelection) !== Boolean(deployment.worksheet) ||
      (input.worksheetSelection && (uploadedBudget || deployment.fundingEnabled || deployment.questionsEnabled || deployment.nativeContextEnabled ||
        !worksheetProfileAdmitted(deployment.configuration, deployment.providerProjectId))))
    return Response.json({ ...researchRecoveryResponse(new ResearchRecoveryError("sources_changed")), reserved: false }, { status: 409, headers })
  if (!deployment.configuration.generationEnabled || (deployment.fundingEnabled && !addFundingToWork) || (requestsGrantWidget(input.prompt) && !managedWidgetAuthoringEnabled()) || (requestsGrantEmail(input.prompt) && !communicationDraftsEnabled())) return Response.json({ error: "Chat is unavailable.", failure: { code: "ai_disabled" }, reserved: false }, { status: 409, headers })
  if ((deployment.stagingRequested && !deployment.configuration.staging)
    || Boolean(deployment.configuration.staging) !== (input.billingMode === "staging_allowance"))
    return Response.json({ error: "Chat is unavailable.", failure: { code: "staging_not_authorized" }, reserved: false }, { status: 409, headers })
  if (deployment.questionsEnabled && !deployment.configuration.staging)
    return Response.json({ error: "Chat is unavailable.", failure: { code: "staging_not_authorized" }, reserved: false }, { status: 409, headers })
  if ((input.context?.length && !deployment.nativeContextEnabled) || (deployment.nativeContextEnabled && !deployment.configuration.staging))
    return Response.json({ error: "Selected context is unavailable. Remove it or start a new chat.", failure: { code: "staging_not_authorized" }, reserved: false }, { status: 409, headers })
  if (input.maximumCredits !== deployment.configuration.maxCredits || input.tariffVersion !== deployment.configuration.tariff.version)
    return Response.json({ ...researchRecoveryResponse(new ResearchRecoveryError("pricing_changed")), reserved: false }, { status: 409, headers })
  let port: Awaited<ReturnType<typeof createManagedConversationPort>>
  let native: ManagedNativeContextPrepared | undefined
  try {
    const context = await loadResearchContext(input.target, false, input.worksheetSelection ? { includeDataViewSources: false } : undefined)
    if (input.worksheetSelection && !await worksheetGrantReady(context,deployment.configuration)) throw new ResearchRecoveryError("sources_changed")
    const worksheet = input.worksheetSelection ? await prepareManagedWorksheetTool(context, input.worksheetSelection, input.id, input.prompt) : undefined
    const budgetReply = uploadedBudget ? await readUploadedBudgetReply(uploadedBudget, context, input.id, input.prompt)
      .catch(() => { throw new ResearchRecoveryError("sources_changed") }) : null
    const canvasPlanRequested = requestsManagedCanvasPlan(input.prompt)
    if (canvasPlanRequested && (!canvasPlanActorAllowed(input.target.organizationId, context.user.id, context.canvasId) || !deployment.configuration.staging || deployment.configuration.memberBillingEnabled
      || deployment.configuration.configurationHash !== process.env.WORKSPACE_AI_MANAGED_CANVAS_PLAN_APPROVED_HASH || input.parentRunId || input.context?.length || uploadedBudget || input.target.mode !== "new_objective"))
      throw new ResearchRecoveryError("sources_changed")
    const planTarget = input.target
    const bindPlan = canvasPlanRequested && planTarget.mode === "new_objective"
      ? (draft: unknown) => bindManagedCanvasPlan(draft, input.prompt, input.id, planTarget, researchContextFingerprint(context, planTarget)) : undefined
    const requestedGrantPlan=requestsSavedGrantPlan(input.prompt)
    if (requestedGrantPlan && (!input.parentRunId || !deployment.fundingEnabled || !addFundingToWork
      || process.env.WORKSPACE_AI_MANAGED_PUBLIC_GRANTS_ENABLED !== "1" || input.context?.length || uploadedBudget))
      throw new ResearchRecoveryError("sources_changed")
    const publicGrantPlan=requestedGrantPlan && input.parentRunId ? await prepareManagedGrantPlan(context,input.parentRunId) : undefined
    const funding = deployment.fundingEnabled && addFundingToWork ? async (
      args: import("../managed-types").ManagedFundingToolArguments, signal: AbortSignal,
    ) => {
      if (publicGrantPlan) {
        if (requestsGrantEmail(input.prompt)) return "The application is preparing the requested fundraising email draft."
        if (requestsGrantWidget(input.prompt)) return "The application is preparing the requested grant comparison card."
        if (requestsGrantCanvasPlan(input.prompt)) return "The application is preparing the requested grant canvas plan."
        return "The application is preparing the requested grant planning document."
      }
      let previous
      if (input.parentRunId) {
        const parent = researchRunSchema.parse(await readAiRun(input.parentRunId, input.target.organizationId, context.user.id))
        if (parent.status === "succeeded" && parent.target.mode === "new_objective" && parent.target.runtime === "managed_chat"
          && parent.target.userId === context.user.id && parent.target.canvasId === context.canvasId && parent.proposal) {
          const reply = researchResultSchema.parse(JSON.parse(parent.proposal))
          await assertManagedFundingReplyAccess(context, reply.summary)
          previous = parseManagedFundingReply(reply.summary)
        }
      }
      let evidence: import("@/lib/workspace/managed-public-grants").PublicGrantsEvidence | undefined
      const summary = await runManagedFundingOperation({ context, prompt: input.prompt, args, previous, addToWork: addFundingToWork, signal, observed: value => { evidence=value } })
      return evidence ? { summary,evidence } : summary
    } : undefined
    if (deployment.nativeContextEnabled) {
      const prepared = await prepareManagedNativeComposerContext({ context, runId: input.id, configuration: deployment.configuration, references: input.context })
      if (prepared.state === "denied" || prepared.state === "unknown")
        throw new ResearchRecoveryError(prepared.state === "denied" && (prepared.reason === "source_changed" || prepared.reason === "access_denied") ? "sources_changed" : "verification_unavailable")
      if (prepared.state === "prepared") native = fitManagedNativeComposerContext(prepared, records => managedChatRequestFits({ runId: input.id, prompt: input.prompt,
        questionsEnabled: deployment.questionsEnabled, nativeContextEnabled: true, continuation: Boolean(input.parentRunId), disclosure: records[0] as ManagedNativeContextPrepared["disclosure"] }))
    }
    port = await createManagedConversationPort({ context, request: input, configurationHash: deployment.configuration.configurationHash, questionsEnabled: deployment.questionsEnabled,
      ...(worksheet ? { worksheetSelection: input.worksheetSelection } : {}),
      ...(deployment.nativeContextEnabled ? { nativeContextEnabled: true } : {}), ...(native ? { nativeContext: native.binding } : {}) })
    if (request.signal.aborted) return Response.json({ error: "Chat is unavailable.", failure: { code: "admission_closed" }, reserved: false }, { status: 409, headers })
    if (bindPlan && !await claimManagedCanvasPlanTrial(input.id, input.target.organizationId, context.user.id, context.canvasId, deployment.configuration.configurationHash))
      return Response.json({ error: "Canvas plan trial is unavailable.", failure: { code: "staging_not_authorized" }, reserved: false }, { status: 409, headers })
    // Reserve before opening the stream so admission denials retain their JSON
    // contract. Only this internal, one-use receipt crosses into the SDK driver.
    let admission: Awaited<ReturnType<typeof port.reserve>>
    try { admission = await port.reserve(deployment.configuration) }
    catch (error) {
      if (error instanceof ResearchRecoveryError && (error.code === "sources_changed" || error.code === "conversation_changed")) throw error
      return Response.json({ ...researchRecoveryResponse(new ResearchRecoveryError("reservation_uncertain")), reserved: true }, { status: 409, headers })
    }
    if (admission.runId !== input.id || admission.state === "unknown")
      return Response.json({ ...researchRecoveryResponse(new ResearchRecoveryError("reservation_uncertain")), reserved: true }, { status: 409, headers })
    if (admission.state === "denied") return Response.json({ error: "Chat is unavailable.", failure: { code: admission.reason }, reserved: false }, { status: 409, headers })
    let consumed = false
    const admittedPort: typeof port = { ...port, reserve: async configuration => {
      if (consumed || configuration !== deployment.configuration) return { state: "unknown", runId: input.id, reason: "accounting_unavailable" }
      consumed = true
      return admission
    } }
    const execute = async () => {
      try {
      const result = await runManagedNormalChatTurn({ port: admittedPort, onAnswerDelta, onActivity, bindPlan, ...(publicGrantPlan ? {publicGrantPlan} : {}),
        ...(budgetReply ? { budgetReply } : {}), configuration: deployment.configuration, providerProjectId: deployment.providerProjectId,
        loadClient: () => loadManagedNormalChatClient(deployment.providerProjectId),
        questionsEnabled: deployment.questionsEnabled, localSurface: deployment.localSurface, ...(worksheet ? { worksheet } : {}),
        ...(native ? { nativeDisclosure: native.disclosure } : {}), ...(funding ? { funding } : {}) })
        return await managedChatResponse(result, input.id, input.target, context)
      } catch {
        return Response.json({ ...researchRecoveryResponse(new ResearchRecoveryError("run_interrupted")), reserved: true }, { status: 409, headers })
      }
    }
    if (admission.state === "reserved" && process.env.WORKSPACE_AI_PROGRESS_STREAM === "1" && request.headers.get("x-coach-house-chat") === "1")
      return researchChatStream({ runId: input.id, requestId: input.id, target: input.target,
        scope: { organizationId: input.target.organizationId, canvasId: context.canvasId, userId: context.user.id } }, async phase => {
          // Keep the existing transport below its idle timeout during a bounded
          // managed turn. Browser disconnects do not replay or cancel admission.
          const heartbeat = setInterval(() => phase("planning"), 10_000)
          try { return await execute() } finally { clearInterval(heartbeat) }
        })
    if (admission.state === "reserved") {
      if (onActivity) {
        if (budgetReply) onActivity("Read the attached spreadsheet")
        else if (native) onActivity(native.disclosure.title ? `Read “${native.disclosure.title}”` : "Read the selected document")
      } else reportPhase?.("planning")
    }
    return execute()
  } catch (error) {
    if (error instanceof Error && "reason" in error && error.reason === "profile_changed")
      return Response.json({ error: "Start a new chat to use the updated AI capabilities. Your previous chat is saved.",
        failure: { code: "managed_profile_changed" }, reserved: false }, { status: 409, headers })
    return Response.json({ ...researchRecoveryResponse(error, "verification_unavailable"), reserved: false }, { status: 409, headers })
  }
}

/** A response owns the existing run and answer claim, never a new reservation. */
async function handleManagedQuestionResponse(request: Request, input: ManagedQuestionResponseRequest,
  deployment: Awaited<ReturnType<typeof managedChatRequestDeployment>>) {
  const headers = { "Cache-Control": "no-store" }
  const unavailable = (code: string) => Response.json({ error: "Question is unavailable. Check status.", failure: { code }, reserved: true }, { status: 409, headers })
  if (!deployment.selected || !deployment.configuration.generationEnabled || !deployment.questionsEnabled
    || !deployment.configuration.staging || deployment.configuration.questionProfileHash !== deployment.configuration.configurationHash) return unavailable("admission_closed")
  try {
    const context = await loadResearchContext(input.target, false)
    const loaded = await loadManagedQuestionConversationPort({ runId: input.id, organizationId: input.target.organizationId, actorId: context.user.id,
      configurationHash: deployment.configuration.configurationHash, questionsEnabled: true })
    if (loaded.state !== "managed") return unavailable(loaded.state === "denied" ? loaded.reason : "run_interrupted")
    const port = loaded.conversation, questions = port.questions
    const authority = await port.readAuthority()
    if (authority.state !== "authorized" || authority.identity.runId !== input.id || authority.identity.organizationId !== input.target.organizationId
      || authority.identity.actorId !== context.user.id || authority.canvasId !== input.target.canvasId) return unavailable("access_denied")
    const claim = await questions.claimResponse({ questionId: input.questionId, revision: input.revision,
      draftRevision: input.draftRevision, operationId: input.operationId, kind: input.mode })
    if (claim.runId !== input.id || claim.state === "unknown") return unavailable("run_interrupted")
    if (claim.state === "denied") return unavailable(claim.reason)
    if (claim.state === "existing") return await managedChatResponse({ state: "existing", runId: input.id, reserved: true }, input.id, input.target)
    let consumed = false
    const admitted: typeof port = { ...port, questions: { ...questions, claimResponse: async revision => {
      if (consumed || revision.questionId !== input.questionId || revision.revision !== input.revision || revision.draftRevision !== input.draftRevision
        || revision.operationId !== input.operationId || revision.kind !== input.mode)
        return { state: "unknown", runId: input.id, questionId: input.questionId, operationId: input.operationId, reason: "question_unavailable", dispatch: false }
      consumed = true
      return claim
    } } }
    const execute = async () => {
      try {
        const result = await runManagedQuestionResponse({ port: admitted, request: input, configuration: deployment.configuration,
          providerProjectId: deployment.providerProjectId, questionsEnabled: true, localSurface: deployment.localSurface, loadClient: () => loadManagedNormalChatClient(deployment.providerProjectId) })
        return await managedChatResponse(result, input.id, input.target)
      } catch { return unavailable("run_interrupted") }
    }
    if (process.env.WORKSPACE_AI_PROGRESS_STREAM === "1" && request.headers.get("x-coach-house-chat") === "1")
      return researchChatStream({ runId: input.id, requestId: input.id, target: input.target,
        scope: { organizationId: input.target.organizationId, canvasId: context.canvasId, userId: context.user.id } }, async phase => {
          const heartbeat = setInterval(() => phase("planning"), 10000)
          try { return await execute() } finally { clearInterval(heartbeat) }
        })
    return execute()
  } catch { return unavailable("run_interrupted") }
}

export function handleWorkspaceResearch(request: Request, addFundingToWork?: AddChatFundingToWork) {
  return executeWorkspaceResearch(request, undefined, undefined, addFundingToWork)
}

export async function executeWorkspaceResearch(request: Request, reportPhase?: (phase: ResearchPhase) => void,
  onAnswerDelta?: (delta: string) => void, addFundingToWork?: AddChatFundingToWork, uploadedBudget?: UploadedBudgetSource, onActivity?: (text: string) => void) {
  const headers={"Cache-Control":"no-store"}
  if(request.headers.get("origin")!==new URL(request.url).origin) return Response.json({error:"Request origin not allowed."},{status:403,headers})
  let reserved:string|null=null, reservationAttempt:string|null=null, responseId:string|null=null
  try {
    const body = await (async () => { try { return await readAiRequestBody(request) } catch { throw new ResearchRecoveryError("invalid_request") } })()
    // Memory instructions belong to the authenticated member-message gateway.
    // Other research entry points can contain composed or generated prompts.
    if (body && typeof body === "object" && "prompt" in body && typeof body.prompt === "string" && memoryInstruction(body.prompt))
      return Response.json({ error: "Send this Memory instruction directly in workspace chat.", reserved: false }, { status: 409, headers })
    const planRequest = Boolean(body && typeof body === "object" && "prompt" in body && typeof body.prompt === "string" && requestsManagedCanvasPlan(body.prompt))
    if (boundedResponsesSelected()) {
      if (planRequest) return Response.json({ error: "Whole-plan generation is unavailable in this chat.", reserved:false }, { status:409, headers })
      const bounded = researchRequestSchema.safeParse(body)
      if (!bounded.success || bounded.data.worksheetSelection)
        return Response.json({ ...researchRecoveryResponse(new ResearchRecoveryError("invalid_request")), reserved: false }, { status: 409, headers })
      return handleBoundedResponsesChat(request, bounded.data, readResearchRun, reportPhase)
    }
    const managed = await managedChatRequestDeployment(request, planRequest, Boolean(body && typeof body === "object" && "worksheetSelection" in body))
    if (request.headers.get("x-managed-only") === "1" && !managed.selected)
      return Response.json({ error: "Managed chat is unavailable.", failure: { code: "ai_disabled" }, reserved: false }, { status: 409, headers })
    if (managed.localRequested && (!managed.localRequestAllowed || !managed.selected || !managed.configuration.generationEnabled))
      return Response.json({ error: "Chat is unavailable.", failure: { code: "ai_disabled" }, reserved: Boolean(body && typeof body === "object" && "kind" in body && body.kind === "managed_question_response") }, { status: 409, headers })
    if (body && typeof body === "object" && "kind" in body && body.kind === "managed_question_response") {
      const response = managedQuestionResponseRequestSchema.safeParse(body)
      if (!response.success) return Response.json({ ...researchRecoveryResponse(new ResearchRecoveryError("invalid_request")), reserved: true }, { status: 409, headers })
      return handleManagedQuestionResponse(request, response.data, managed)
    }
    const input = (() => {
      try { return researchRequestSchema.parse(body) }
      catch { throw new ResearchRecoveryError("invalid_request") }
    })()
    const fundedResearch = request.headers.get("x-managed-only") !== "1" && input.target.mode !== "new_objective"
      && !input.billingMode && scopedWorkspaceAiEnabled(input.target.organizationId)
    if (managed.selected && !fundedResearch) return handleManagedWorkspaceChat(request, input, managed, reportPhase, onAnswerDelta, addFundingToWork, uploadedBudget, onActivity)
    if (input.billingMode === "staging_allowance") return Response.json({ error: "Chat is unavailable.", failure: { code: "staging_not_authorized" }, reserved: false }, { status: 409, headers })
    const context=await loadResearchContext(input.target), {config,documentEmbedding}=resolveDocumentEmbeddingConfig(researchConfig(input.publicResearch, input.target.organizationId),configuredDocumentEmbedding())
    if(input.tariffVersion!==config.tariff.version || input.maximumCredits!==config.maxCredits
      || (config.embedding ? input.embeddingApproval!==config.tariff.version : input.embeddingApproval!==undefined)) throw new ResearchRecoveryError("pricing_changed")
    const selectedContext = await prepareComposerContext(context,input.context,request.signal)
    const conversation = await prepareResearchConversation(context,input,selectedContext)
    const preparedContext = fitSelectedDocumentContext(conversation.prepared, records => initialResearchRequestFits(context,input,config,records))
    request.signal.throwIfAborted()
    assertInitialResearchRequestFits(context,input,config,preparedContext.records)
    const target={...input.target,kind:"particle_research",userId:context.user.id,canvasId:context.canvasId,...(conversation.link ? {conversation:conversation.link} : {})}
    const hash=createHash("sha256").update(JSON.stringify({target,prompt:input.prompt,skill:input.skill,...(input.context?.length ? {context:input.context} : {}),...(input.publicResearch ? {publicResearch:input.publicResearch} : {}),tariff:config.tariff})).digest("hex")
    // A rejected transport promise cannot prove that the reservation did not commit.
    reservationAttempt=input.id
    const reservation=await reserveAiRun({id:input.id,organizationId:input.target.organizationId,actorId:context.user.id,hash,target,task:"research",prompt:input.prompt,tariff:config.tariff,maxCredits:config.maxCredits,maxCost:config.maxCost})
    if(!reservation.created) {
      try { return Response.json({run:await readResearchRun(input.id,input.target)},{headers}) }
      catch(error) { return Response.json({...researchRecoveryResponse(error),reserved:true},{status:409,headers}) }
    }
    reserved=input.id
    if(!await claimAiRun(input.id,context.user.id)) {
      await settleAiRun({id:input.id,status:"canceled",usage:{input:0,cachedInput:0,output:0},tariff:config.tariff,maxCredits:config.maxCredits,proposal:null,responseId:null})
      return Response.json({run:await readResearchRun(input.id,input.target)},{headers})
    }
    const execute = async (onPhase?: (phase: ResearchPhase) => void, onPreview?: (result: ResearchResult) => void, onPartial?: (item: ResearchItemPreview | null) => void) => {
    try {
    const outcome=await runResearchProvider({request:input,context,config,preparedContext,...(documentEmbedding ? {documentEmbedding} : {}),onPhase,onPartial,
      onResponse:async id=>{responseId=id;await correlateAiResearchResponse(input.id,id)},
      isCanceled:async()=>{
        // The ledger read checks current membership in SQL without reloading the board.
        const run=researchRunSchema.parse(await readAiRun(input.id,input.target.organizationId,context.user.id))
        return Boolean(run.cancel_requested_at)||run.status!=="running"
      },
    })
    if (onPreview && outcome.result && !isResearchReply(outcome.result) && !outcome.canceled) {
      // A private preview is a new disclosure. Recheck current access and all
      // observed inputs before sending it, just as durable readback does.
      // Optional presentation failure must never interrupt usage settlement.
      try {
        const current = await loadResearchContext(input.target, false)
        const candidate = researchResultSchema.parse(outcome.result)
        if (current.user.id !== context.user.id) throw new ResearchRecoveryError("scope_mismatch")
        assertResearchProvenance(candidate, input.id, input.target)
        await assertResearchSourcesAccessible(current, candidate)
        const run = researchRunSchema.parse(await readAiRun(input.id, input.target.organizationId, context.user.id))
        if (run.id === input.id && run.status === "running" && !run.cancel_requested_at) onPreview(candidate)
      } catch { /* Withhold preview; normal settlement and authorized readback continue. */ }
    }
    onPhase?.("saving")
    await settleAiRun({id:input.id,status:outcome.canceled?"canceled":outcome.result?"succeeded":"failed",usage:outcome.usage,tariff:config.tariff,maxCredits:config.maxCredits,proposal:outcome.result?JSON.stringify(outcome.result):null,responseId:outcome.responseId})
    return Response.json({run:await readResearchRun(input.id,input.target)},{headers})
    } catch {
      await reconcileAiRun(input.id,responseId).catch(()=>undefined)
      return Response.json({...researchRecoveryResponse(new ResearchRecoveryError("run_interrupted")),reserved:true},{status:400,headers})
    }
    }
    if (process.env.WORKSPACE_AI_PROGRESS_STREAM === "1" && conversation.link && request.headers.get("x-coach-house-chat") === "1")
      return researchChatStream({ runId: input.id, requestId: input.id, target: input.target, scope: { organizationId: input.target.organizationId, canvasId: context.canvasId, userId: context.user.id } }, execute)
    // Opt-in qualification gate; JSON remains the default until full-app/hosted
    // transport acceptance. No new provider, ledger or autonomous execution.
    if (process.env.WORKSPACE_AI_PROGRESS_STREAM === "1" && request.headers.get("accept")?.includes("text/event-stream"))
      return researchProgressStream({runId:input.id,requestId:input.id,target:input.target,scope:{organizationId:input.target.organizationId,canvasId:context.canvasId,userId:context.user.id}},execute)
    return execute(reportPhase)
  } catch(error) {
    if(reservationAttempt && !reserved && error instanceof AiAdmissionDenied) {
      return Response.json({...researchRecoveryResponse(new ResearchRecoveryError(error.reason)),reserved:false},{status:409,headers})
    }
    if(reserved) await reconcileAiRun(reserved,responseId).catch(()=>undefined)
    const failure=reservationAttempt
      ? researchRecoveryResponse(new ResearchRecoveryError(reserved?"run_interrupted":"reservation_uncertain"))
      : researchRecoveryResponse(error,"admission_unavailable")
    return Response.json({...failure,reserved:Boolean(reservationAttempt)},{status:400,headers})
  }
}
