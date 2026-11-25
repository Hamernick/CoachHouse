"use server"

import { z } from "zod"
import { formPlacementLayoutSchema } from "@/features/organization-forms"
import { runFormSource } from "@/features/organization-forms/server"
import { resolveAuthenticatedAppContext } from "@/lib/auth/request-context"
import { managedPlanFormConfigSchema } from "./lib/managed-plan-form-preview"
import { planFormScopeSchema } from "./lib/managed-plan-form-step"
import { authorizedManagedForm, ensureManagedForm, ManagedFormError, stableId } from "./server/managed-plan-form-source"

const placementSchema = planFormScopeSchema.extend({
  runId: z.uuid(),
  operationId: z.uuid(),
  config: managedPlanFormConfigSchema,
  layout: formPlacementLayoutSchema,
})

export async function placeManagedForm(input: z.infer<typeof placementSchema>): Promise<
  { formId: string; placementId: string } | { error: string }
> {
  const parsed = placementSchema.safeParse(input)
  if (!parsed.success) return { error: "Check the form before adding it." }
  const { operationId, layout, config, ...scope } = parsed.data
  try {
    const actor = await resolveAuthenticatedAppContext()
    const identity = await authorizedManagedForm(scope, actor)
    const source = await ensureManagedForm(identity, config)
    const placementId = stableId(["chat-form-placement", source.formId, operationId])
    const address = { schemaVersion: 1 as const, organizationId: scope.organizationId, canvasId: scope.canvasId, formId: source.formId, placementId }
    await runFormSource(actor.user.id, {
      ...address, action: "place_form_source", operationId, layout, expectedSourceRevision: source.revision,
    })
    // A historical receipt can outlive an intentional removal. Confirm current placement.
    await runFormSource(actor.user.id, { ...address, action: "read_form_placement" })
    return { formId: source.formId, placementId }
  } catch (error) {
    if (error instanceof ManagedFormError) return { error: error.message }
    return { error: "Unable to confirm placement. Reopen the saved form and try again." }
  }
}
