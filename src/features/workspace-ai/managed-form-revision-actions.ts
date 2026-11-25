"use server"

import { z } from "zod"
import { readAiRun } from "@/features/ai-credits"
import { formSourceRevisionSchema } from "@/features/organization-forms"
import { resolveAuthenticatedAppContext } from "@/lib/auth/request-context"
import { isManagedFormQuestionEdit, parseManagedPlanFormPreview } from "./lib/managed-plan-form-preview"
import { authorizedManagedForm, managedFormAddressSchema, readSavedManagedForm, saveManagedForm } from "./server/managed-plan-form-source"
import { readResearchRun, researchRunSchema } from "./server/research-run"

async function loadRevision(address: z.infer<typeof managedFormAddressSchema>) {
  const actor = await resolveAuthenticatedAppContext()
  const { runId, organizationId, canvasId } = address
  if (actor.activeOrg.orgId !== organizationId) throw new Error("Organization changed")
  const target = { mode: "new_objective" as const, organizationId, canvasId, revision: 0 }
  const reply = await readResearchRun(runId, target, { requireManagedChat: true })
  const turn = researchRunSchema.parse(await readAiRun(runId, organizationId, actor.user.id))
  const parentId = turn.target.conversation?.parentId
  const proposal = reply.status === "succeeded" && reply.result?.responseKind === "answer" && parseManagedPlanFormPreview(reply.result.summary)
  if (!proposal || turn.id !== runId || !parentId || !isManagedFormQuestionEdit(turn.prompt ?? ""))
    throw new Error("Unavailable form revision")
  const identity = await authorizedManagedForm({ organizationId, canvasId, runId: parentId }, actor)
  const saved = await readSavedManagedForm(identity)
  if (!saved) throw new Error("Original form unavailable")
  return { identity, saved, question: proposal.question }
}

export async function inspectManagedFormRevision(input: unknown) {
  try {
    const { saved, question } = await loadRevision(managedFormAddressSchema.parse(input))
    return { title: saved.config.title, current: saved.config.question, revision: saved.revision, question }
  } catch { return { error: "Reopen the original saved form to revise it." } }
}

export async function applyManagedFormRevision(input: unknown) {
  try {
    const { expectedRevision, ...address } = managedFormAddressSchema.extend({ expectedRevision: formSourceRevisionSchema }).parse(input)
    const { identity, saved, question } = await loadRevision(address)
    if (saved.config.question === question) return { applied: true as const }
    if (expectedRevision !== saved.revision) return { error: "The form changed. Reopen it before applying this revision." }
    await saveManagedForm(identity, { ...saved.config, question }, expectedRevision)
    return { applied: true as const }
  } catch { return { error: "The revision could not be confirmed. Reopen the saved form." } }
}
