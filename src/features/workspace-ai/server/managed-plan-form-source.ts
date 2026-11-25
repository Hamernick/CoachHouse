import "server-only"

import { createHash } from "node:crypto"
import { z } from "zod"
import type { AuthenticatedAppRequestContext } from "@/lib/auth/request-context"
import type { FormSource } from "@/features/organization-forms"
import { runFormSource } from "@/features/organization-forms/server"
import { managedPlanFormConfigSchema, parseManagedPlanFormPreview, type ManagedPlanFormConfig } from "../lib/managed-plan-form-preview"
import { planFormScopeSchema } from "../lib/managed-plan-form-step"
import { researchFormOutputsEnabled } from "./research-output-config"
import { readResearchRun } from "./research-run"

export const managedFormAddressSchema = planFormScopeSchema.extend({ runId: z.uuid() })
type Address = z.infer<typeof managedFormAddressSchema>
type Identity = Address & { actorId: string; formId: string; questionId: string; createOperationId: string }
export type SavedManagedForm = { formId: string; revision: string; config: ManagedPlanFormConfig }

export class ManagedFormError extends Error {}

export function stableId(parts: string[]) {
  const hex = createHash("sha256").update(JSON.stringify(parts)).digest("hex")
  return [hex.slice(0, 8), hex.slice(8, 12), "8" + hex.slice(13, 16), "a" + hex.slice(17, 20), hex.slice(20, 32)].join("-")
}

export async function authorizedManagedForm(address: Address, actor: AuthenticatedAppRequestContext): Promise<Identity> {
  if (!researchFormOutputsEnabled() || actor.activeOrg.orgId !== address.organizationId)
    throw new ManagedFormError("Generated form unavailable.")
  const { organizationId, canvasId, runId } = address
  const snapshot = await readResearchRun(runId, { mode: "new_objective", revision: 0, organizationId, canvasId }, { requireManagedChat: true })
  if (snapshot.status !== "succeeded" || snapshot.result?.responseKind !== "answer" || !parseManagedPlanFormPreview(snapshot.result.summary))
    throw new ManagedFormError("Reopen the completed form draft.")
  // Retain the identity used by earlier plan bindings and independent native edits.
  const parts = [organizationId, actor.user.id, runId]
  return { ...address, actorId: actor.user.id, formId: stableId(["plan-form", ...parts]),
    questionId: stableId(["question", ...parts]), createOperationId: stableId(["create", ...parts]) }
}

async function readNative({ actorId, organizationId, formId }: Identity) {
  return runFormSource(actorId, { action: "read_form_source", organizationId, formId })
}

function readChoiceQuestion(identity: Identity, source: FormSource) {
  const [question] = source.definition.questions
  if (source.definition.questions.length !== 1 || question?.id !== identity.questionId || question.type !== "single_choice")
    throw new ManagedFormError("This form has changed. Open the saved form in its native editor.")
  return question
}

function projectSource(identity: Identity, source: FormSource): SavedManagedForm {
  const question = readChoiceQuestion(identity, source)
  const result = managedPlanFormConfigSchema.safeParse({ kind: "plan_form", title: source.title, question: question.label, options: question.options })
  if (!result.success) throw new ManagedFormError("Open the saved form in its native editor to see all fields.")
  return { formId: source.formId, revision: source.revision, config: result.data }
}

export async function readSavedManagedForm(identity: Identity) {
  try {
    return projectSource(identity, await readNative(identity))
  } catch (error) {
    // The native reader deliberately hides the difference between absent and inaccessible.
    if (error instanceof Error && "status" in error && error.status === 403) return null
    throw error
  }
}

export async function saveManagedForm(identity: Identity, config: ManagedPlanFormConfig, expectedRevision: string | null): Promise<SavedManagedForm> {
  const { actorId, organizationId, canvasId, formId, questionId, createOperationId } = identity
  let written
  if (expectedRevision === null) {
    written = await runFormSource(actorId, {
      action: "create_form_source", schemaVersion: 1, organizationId, formId, operationId: createOperationId, originCanvasId: canvasId,
      content: { title: config.title, description: "", definition: { questions: [{
        type: "single_choice", id: questionId, label: config.question, options: config.options, required: true,
      }] } },
    })
  } else {
    const current = await readNative(identity)
    const question = readChoiceQuestion(identity, current)
    written = await runFormSource(actorId, {
      action: "save_form_source", organizationId, formId, expectedRevision,
      operationId: stableId(["save-plan-form", formId, expectedRevision, JSON.stringify(config)]),
      content: { title: config.title, description: current.description, definition: { questions: [
        { ...question, label: config.question, options: config.options },
      ] } },
    })
  }
  const saved = projectSource(identity, await readNative(identity))
  if (saved.revision !== written.revision) throw new ManagedFormError("The saved form changed. Reopen it to see the current edits.")
  return saved
}

export async function ensureManagedForm(identity: Identity, config: ManagedPlanFormConfig): Promise<SavedManagedForm> {
  const saved = await readSavedManagedForm(identity) ?? await saveManagedForm(identity, config, null)
  if (JSON.stringify(saved.config) !== JSON.stringify(config))
    throw new ManagedFormError("The saved form changed. Reopen its current source before adding it.")
  return saved
}
