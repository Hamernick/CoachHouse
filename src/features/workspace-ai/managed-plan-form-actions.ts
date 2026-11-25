"use server"

import { z } from "zod"
import { resolveAuthenticatedAppContext } from "@/lib/auth/request-context"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { formPlacementLayoutSchema, formSourceRevisionSchema } from "@/features/organization-forms"
import { authorizedManagedForm, ensureManagedForm, managedFormAddressSchema, ManagedFormError, readSavedManagedForm, saveManagedForm, stableId } from "./server/managed-plan-form-source"
import type { SavedManagedForm } from "./server/managed-plan-form-source"
import { assertVisiblePlanFormStep } from "./server/managed-plan-form-access"
import { managedPlanFormConfigSchema } from "./lib/managed-plan-form-preview"
import { planFormScopeSchema, planFormStepSchema, planFormRouteSchema, planFormAnswerSchema, planFormReadSchema, planFormExecutionSchema, planFormBindingSchema } from "./lib/managed-plan-form-step"
import type { PlanFormExecution } from "./lib/managed-plan-form-step"

function failure(error: unknown, fallback: string) {
  if (error instanceof ManagedFormError) return { error: error.message }
  if (error instanceof Error && "status" in error && error.status === 409)
    return { error: "The saved form changed. Reopen it before saving." }
  return { error: fallback }
}

export async function readManagedPlanForm(input: unknown): Promise<{ saved: SavedManagedForm | null } | { error: string }> {
  try {
    const address = managedFormAddressSchema.parse(input)
    const identity = await authorizedManagedForm(address, await resolveAuthenticatedAppContext())
    return { saved: await readSavedManagedForm(identity) }
  } catch (error) {
    return failure(error, "Unable to load the saved form.")
  }
}

const saveSchema = managedFormAddressSchema.extend({ config: managedPlanFormConfigSchema, expectedRevision: formSourceRevisionSchema.nullable() })

export async function saveManagedPlanForm(input: unknown): Promise<{ saved: SavedManagedForm } | { error: string }> {
  try {
    const { config, expectedRevision, ...address } = saveSchema.parse(input)
    const identity = await authorizedManagedForm(address, await resolveAuthenticatedAppContext())
    return { saved: await saveManagedForm(identity, config, expectedRevision) }
  } catch (error) {
    return failure(error, "Unable to confirm the save. Your draft is preserved.")
  }
}

const attachSchema = planFormScopeSchema.extend(planFormStepSchema.shape).extend({
  runId: z.uuid(), operationId: z.uuid(), config: managedPlanFormConfigSchema, routes: z.array(planFormRouteSchema).min(2).max(6), layout: formPlacementLayoutSchema,
})

export async function attachManagedPlanForm(input: unknown): Promise<{ placementId: string; formId: string } | { error: string }> {
  try {
    const { runId, operationId, config, layout, routes, ...scope } = attachSchema.parse(input)
    const actor = await resolveAuthenticatedAppContext()
    const { user, activeOrg } = actor
    if (activeOrg.orgId !== scope.organizationId || activeOrg.role !== "owner") return { error: "The organization owner can attach a form to this plan." }
    await assertVisiblePlanFormStep(actor, scope)
    const identity = await authorizedManagedForm({ organizationId: scope.organizationId, canvasId: scope.canvasId, runId }, actor)
    const saved = await ensureManagedForm(identity, config)
    const formId = saved.formId
    const placementId = stableId(["placement", formId, operationId])
    const command = planFormBindingSchema.parse({ ...scope, action: "bind", formId, placementId, operationId, expectedSourceRevision: saved.revision, routes, layout })
    const admin = createSupabaseAdminClient({ actorId: user.id, requestTimeoutMs: 10000 })
    const { data, error } = await admin.rpc("workspace_plan_form_step", { p_actor_id: user.id, p_command: command })
    if (error || z.strictObject({ placementId: z.uuid() }).parse(data).placementId !== placementId)
      return { error: "Form saved. Check the selected step and retry placement." }
    return { placementId, formId }
  } catch (error) {
    return failure(error, "Unable to confirm this form. Keep the draft and retry.")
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
