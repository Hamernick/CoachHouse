"use server"

import { createHash } from "node:crypto"
import { z } from "zod"
import { resolveAuthenticatedAppContext } from "@/lib/auth/request-context"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { runFormSource } from "@/features/organization-forms/server"
import { formPlacementLayoutSchema } from "@/features/organization-forms"
import { researchFormOutputsEnabled } from "./server/research-output-config"
import { assertVisiblePlanFormStep } from "./server/managed-plan-form-access"
import { readResearchRun } from "./server/research-run"
import { managedPlanFormConfigSchema, parseManagedPlanFormPreview } from "./lib/managed-plan-form-preview"
import { planFormScopeSchema, planFormStepSchema, planFormRouteSchema, planFormAnswerSchema, planFormReadSchema, planFormExecutionSchema, planFormBindingSchema } from "./lib/managed-plan-form-step"
import type { PlanFormExecution } from "./lib/managed-plan-form-step"

function stableId(parts: string[]) {
  const hex = createHash("sha256").update(JSON.stringify(parts)).digest("hex")
  return [hex.slice(0,8), hex.slice(8,12), "8"+hex.slice(13,16), "a"+hex.slice(17,20), hex.slice(20,32)].join("-")
}

const attachSchema = planFormScopeSchema.extend(planFormStepSchema.shape).extend({
  runId: z.uuid(), operationId: z.uuid(), config: managedPlanFormConfigSchema, routes: z.array(planFormRouteSchema).min(2).max(6), layout: formPlacementLayoutSchema,
})

export async function attachManagedPlanForm(input: unknown): Promise<{ placementId: string; formId: string } | { error: string }> {
  try {
    if (!researchFormOutputsEnabled()) return { error: "Generated forms are unavailable." }
    const { runId, operationId, config, layout, routes, ...scope } = attachSchema.parse(input)
    const actor = await resolveAuthenticatedAppContext()
    const { user, activeOrg } = actor
    if (activeOrg.orgId !== scope.organizationId || activeOrg.role !== "owner") return { error: "The organization owner can attach a form to this plan." }
    await assertVisiblePlanFormStep(actor, scope)
    const snapshot = await readResearchRun(runId, { mode: "new_objective", revision: 0, organizationId: scope.organizationId, canvasId: scope.canvasId }, { requireManagedChat: true })
    if (snapshot.status !== "succeeded" || snapshot.result?.responseKind !== "answer" || !parseManagedPlanFormPreview(snapshot.result.summary))
      return { error: "Reopen the completed form draft before adding it." }
    const identity = [scope.organizationId, user.id, runId]
    const formId = stableId(["plan-form", ...identity])
    const content = { title: config.title, description: "", definition: { questions: [{ id: stableId(["question", ...identity]),
      type: "single_choice" as const, required: true, label: config.question, options: config.options }] } }
    // A retry can reuse an independently edited native source if it matches what
    // the user reviewed. Otherwise only the original create request can succeed.
    let saved
    try {
      saved = await runFormSource(user.id, { action: "read_form_source", organizationId: scope.organizationId, formId })
    } catch (error) {
      if (!(error instanceof Error && "status" in error && error.status === 403)) throw error
    }
    if (!saved) {
      await runFormSource(user.id, { action: "create_form_source", schemaVersion: 1, organizationId: scope.organizationId, formId,
        operationId: stableId(["create", ...identity]), originCanvasId: scope.canvasId, content })
      saved = await runFormSource(user.id, { action: "read_form_source", organizationId: scope.organizationId, formId })
    }
    const question = saved.definition.questions[0]
    if (saved.title !== config.title || saved.definition.questions.length !== 1 || question?.type !== "single_choice" || question.label !== config.question ||
      question.id !== content.definition.questions[0].id || JSON.stringify(question.options) !== JSON.stringify(config.options))
      return { error: "The saved form changed. Reopen its current source before adding it." }
    const placementId = stableId(["placement", formId, operationId])
    const command = planFormBindingSchema.parse({ ...scope, action: "bind", formId, placementId, operationId, expectedSourceRevision: saved.revision, routes, layout })
    const admin = createSupabaseAdminClient({ actorId: user.id, requestTimeoutMs: 10000 })
    const { data, error } = await admin.rpc("workspace_plan_form_step", { p_actor_id: user.id, p_command: command })
    if (error || z.strictObject({ placementId: z.uuid() }).parse(data).placementId !== placementId)
      return { error: "Form saved. Check the selected step and retry placement." }
    return { placementId, formId }
  } catch {
    return { error: "Unable to confirm this form. Keep the draft and retry." }
  }
}

export async function accessManagedPlanFormStep(input: unknown): Promise<{ execution: PlanFormExecution } | { error: string }> {
  try {
    const command = z.discriminatedUnion("action", [planFormReadSchema, planFormAnswerSchema]).parse(input)
    const actor = await resolveAuthenticatedAppContext()
    const { user } = actor
    await assertVisiblePlanFormStep(actor, command, command.placementId)
    const { data, error } = await createSupabaseAdminClient({ actorId: user.id, requestTimeoutMs: 10000 })
      .rpc("workspace_plan_form_step", { p_actor_id: user.id, p_command: command })
    if (error) return { error: error.code === "PT409" ? "This form, route or answer changed. Reload before saving." : "Plan form unavailable. Check your access and retry." }
    const execution = planFormExecutionSchema.parse(data)
    if (execution.formId !== command.formId || execution.placementId !== command.placementId) throw new Error("Unconfirmed plan form")
    return { execution }
  } catch {
    return { error: "The form could not be confirmed. Reopen the plan." }
  }
}
