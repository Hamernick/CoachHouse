import "server-only"
import {grantCanvasPlanPlaceholder} from "@/lib/workspace/managed-grant-plan"
import {withManagedGrantPlan} from "./managed-grant-plan"
import { withResearchEditableForms } from "./research-form-edit-context"
import { isResearchReply } from "../lib/research-response"
import { researchPlacementSchema } from "../lib/research-placement"
import { randomUUID } from "node:crypto"
import { z } from "zod"
import { readAiRun } from "@/features/ai-credits"
import { researchPlanOperations, type ParticleBatch } from "@/features/workspace-particles"
import { researchResultSchema, newObjectiveTargetSchema } from "../research-types"
import { loadResearchContext } from "./research-context"
import { researchRunSchema } from "./research-run"
import { assertResearchProvenance, assertResearchSourcesAccessible } from "./research-result-access"

import { applyResearchDraft, researchDraftSchema } from "../lib/research-draft"
import { assertResearchCapabilities } from "../lib/research-capabilities"
import { assertResearchOutputAvailability } from "./research-output-config"
import { assertManagedCanvasPlanAccess } from "./managed-canvas-plan"
import { requireResearchOutputDraft } from "./research-output-draft"
import { inspectResearchDataViewEffects } from "./research-data-view-effects"
import { researchFormTargetSchema } from "../research-types"
import { researchFormDraftSchema, applyResearchFormDraft } from "../lib/research-draft"
import { sameResearchDraft } from "../lib/research-draft-checkpoint"
import { researchFormCommand } from "../lib/research-contract"
import { accessResearchFormOutputDraft } from "./research-output-draft"
import { readResearchFormRunRecord, readResearchFormRun, assertResearchFormChatAccess } from "./research-run"
import { runFormSource } from "@/features/organization-forms/server"

/** Explicit Apply pins the exact reviewed payload in the existing CAS store.
 * Transport uncertainty keeps that attempt intact; only an explicit later retry
 * may issue its identical canonical operation again. No source write on reload. */
export async function applyResearchForm(input: unknown) {
  const request = z.strictObject({ runId: z.uuid(), target: researchFormTargetSchema,
    revision: z.number().int().nonnegative(), editId: z.uuid(), draft: researchFormDraftSchema }).parse(input)
  const { context, run, result, checkpoint } = await readResearchFormRunRecord(request.runId, request.target)
  if (!result || result.responseKind !== "proposal" || !checkpoint) throw new Error("Form proposal unavailable")
  const reviewed = applyResearchFormDraft(result, request.draft)
  const command = researchFormCommand(reviewed)
  if (checkpoint.attempted && !sameResearchDraft(checkpoint.draft, request.draft))
    throw new Error("Keep the exact saved form draft to recover its request")
  if (checkpoint.application) return readResearchFormRun(run.id, request.target)
  await assertResearchSourcesAccessible(context, result, "apply")
  const pinned = await accessResearchFormOutputDraft(result, context.user.id, {
    revision: request.revision, editId: request.editId, draft: request.draft, attempted: true,
  })
  if (!pinned.attempted || !sameResearchDraft(pinned.draft, request.draft)) throw new Error("Form draft changed")
  if (!pinned.application) {
    await assertResearchFormChatAccess(context, run)
    await assertResearchSourcesAccessible(context, result, "apply")
    const receipt = await runFormSource(context.user.id, command)
    // Independent ledger/draft readback, not the write response, establishes Apply.
    const confirmed = await accessResearchFormOutputDraft(result, context.user.id)
    if (!confirmed.application || JSON.stringify(confirmed.application) !== JSON.stringify(receipt))
      throw new Error("Form application is unconfirmed. Keep this draft and check status")
  }
  return readResearchFormRun(run.id, request.target)
}

/** The ledger owns evidence/target; typed preview edits cannot supply canonical IDs or authority. */
export async function loadResearchApplication(input: unknown) {
  const request = z.union([
    z.strictObject({ runId: z.uuid(), draft: researchDraftSchema.optional(), objectiveId: z.uuid(), organizationId: z.uuid(), target: z.never().optional() }),
    z.strictObject({ runId: z.uuid(), draft: researchDraftSchema.optional(), organizationId: z.uuid(), objectiveId: z.never().optional(), target: newObjectiveTargetSchema, placement: researchPlacementSchema.optional() }),
  ]).parse(input)
  if (request.target && request.target.organizationId !== request.organizationId) throw new Error("Workspace unavailable.")
  const context = await loadResearchContext(request.target ?? { revision: 0, organizationId: request.organizationId, objectiveId: request.objectiveId! }, false)
  const run = researchRunSchema.parse(await readAiRun(request.runId, request.organizationId, context.user.id))
  if (run.id !== request.runId || run.status !== "succeeded" || !run.proposal ||
      run.target.organizationId !== request.organizationId || run.target.mode !== request.target?.mode || run.target.objectiveId !== request.objectiveId ||
      run.target.userId !== context.user.id || run.target.canvasId !== context.canvasId)
    throw new Error("This research is unavailable for this objective.")
  const stored = researchResultSchema.parse(JSON.parse(run.proposal))
  const fromGrantNotices = run.target.mode === "new_objective" && run.target.runtime === "managed_chat" && stored.summary === grantCanvasPlanPlaceholder
  const result = fromGrantNotices ? researchResultSchema.parse(await withManagedGrantPlan(context,run.id,stored)) : stored
  if (isResearchReply(result)) throw new Error("Chat replies cannot be added to the board.")
  if (run.target.mode === "new_objective" && run.target.runtime === "managed_chat")
    await assertManagedCanvasPlanAccess(run.id, request.organizationId, context.user.id, context.canvasId)
  assertResearchProvenance(result, run.id, run.target)
  return { request, context, run, result, fromGrantNotices }
}

export async function prepareResearchApplication(input: unknown, { prepareSources = false } = {}) {
  const { request, context, run, result, fromGrantNotices } = await loadResearchApplication(input)
  const edited = applyResearchDraft(result, request.draft)
  const operations = researchPlanOperations(context.graph, edited, context.user.id, new Date().toISOString(), randomUUID, "placement" in request ? request.placement : undefined)
  const objectiveId = operations.flatMap(operation => operation.kind === "put_particle" && operation.particle.type === "objective" ? [operation.particle.id] : [])[0]
    ?? context.graph.particles.find(p => p.type === "objective" && [...(p.data.planning?.plans ?? []), ...(p.data.planning?.proposals ?? [])].some(plan => plan.researchRunId === run.id))?.id
  if (!objectiveId) throw new Error("Research objective unavailable.")
  if (!operations.length) return { context, batch: null, runId: run.id, objectiveId, sourceResult: edited }
  if (run.target.conversation) await requireResearchOutputDraft(result, context.user.id, request.draft)
  const dataViews = edited.items.some(item => item.kind === "data_view")
  assertResearchCapabilities(undefined, edited.items.some(item => item.kind === "form"), dataViews, edited.items.some(item=>item.kind==="data_view"&&item.dataView?.kind!=="projects"))
  assertResearchOutputAvailability(edited.items, Boolean(edited.formEdits?.length))
  const stagedFormEdits = operations.flatMap(operation => operation.kind === "put_particle" && operation.particle.type === "objective" ? operation.particle.data.planning?.proposals.filter(proposal => proposal.status === "pending" && proposal.researchRunId === run.id).flatMap(proposal => proposal.formEdits ?? []) ?? [] : [])
  if (stagedFormEdits.length) {
    const eligible = await withResearchEditableForms({ ...context, target: result.target })
    if (stagedFormEdits.some(edit => eligible.editableForms?.get(`particle:${edit.particleId}`)?.expectedRevision !== edit.expectedRevision))
      throw new Error("This form is unavailable for AI edits. Reopen its current editor.")
  }
  // The grant receipt binds public-only inputs. The native graph compiler checks the exact target revision.
  await assertResearchSourcesAccessible(context, result, fromGrantNotices ? "history" : "apply")
  if (dataViews) {
    await requireResearchOutputDraft(result, context.user.id, request.draft)
    if (!prepareSources && (await inspectResearchDataViewEffects(edited, context.canvasId)).some(effect => effect.status !== "created"))
      throw new Error("Some source effects are not confirmed. Recover the saved views before adding this plan.")
  }
  const batch: ParticleBatch = { id: randomUUID(), workspaceId: request.organizationId, baseRevision: context.graph.revision, requireExactRevision: true, operations }
  return { context, batch, runId: run.id, objectiveId, sourceResult: edited, fromGrantNotices }
}
