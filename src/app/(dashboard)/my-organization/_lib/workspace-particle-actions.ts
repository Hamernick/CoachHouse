"use server"

import { createHash } from "node:crypto"
import { z } from "zod"
import { formSourceContentSchema, type FormSourceResult } from "@/features/organization-forms"
import { runFormSource, FormIntakeError } from "@/features/organization-forms/server"
import { readWorkspaceBoardForProjection } from "@/lib/organization/particle-board-read"
import { selectWorkspaceState, workspaceIdSchema } from "@/features/workspace-management"
import { readParticleGraph, type ParticleCommit, type ParticleGraph, type ParticleResult } from "@/features/workspace-particles"
import { resolveActor } from "./workspace-actions-support"
import { writeWorkspaceParticleBatch } from "./workspace-particle-write"
import { projectParticleGraphAudience } from "@/features/workspace-particles/server"

export async function loadWorkspaceParticleGraphAction(workspaceCanvasId?: string): Promise<
  ParticleResult<ParticleGraph>
> {
  if (workspaceCanvasId !== undefined && !workspaceIdSchema.safeParse(workspaceCanvasId).success) return { ok: false, code: "invalid", error: "Invalid workspace." }
  const actor = await resolveActor()
  if ("error" in actor) return { ok: false, code: "scope", error: actor.error }
  const { data, error } = await readWorkspaceBoardForProjection(actor.supabase, actor.activeOrg.orgId, actor.user.id)
  if (error)
    return {
      ok: false,
      code: error.code === "42501" ? "scope" : "unavailable",
      error: error.code === "42501" ? "Workspace access is unavailable." : "Unable to load Particles. Try again.",
    }
  let state
  try { state = selectWorkspaceState(data?.state, workspaceCanvasId) }
  catch { return { ok: false, code: "scope", error: "Workspace not found." } }
  const graph = readParticleGraph(
    state && typeof state === "object" && !Array.isArray(state)
      ? state.particleGraph
      : undefined,
    actor.activeOrg.orgId
  )
  if (!graph.ok) return graph
  try { return { ok: true, value: await projectParticleGraphAudience(graph.value, actor.user.id) } }
  catch { return { ok: false, code: "unavailable", error: "Unable to load Particles. Try again." } }
}

export async function applyWorkspaceParticleBatchAction(input: unknown, workspaceCanvasId?: string): Promise<ParticleResult<ParticleCommit>> {
  return writeWorkspaceParticleBatch(input, workspaceCanvasId)
}

const createFormInput = z.strictObject({
  organizationId: z.uuid(), operationId: z.uuid(), content: formSourceContentSchema,
  originCanvasId: z.uuid().nullable().optional(),
})

/** A browser supplies content and one stable operation, never a source ID.
 * Expected organization only fences an active-workspace switch; actor/org come
 * from the session. The existing durable domain receipt owns replay/payload CAS. */
export async function createWorkspaceFormSourceAction(input: unknown): Promise<ParticleResult<FormSourceResult<"create_form_source">>> {
  const parsed = createFormInput.safeParse(input)
  if (!parsed.success) return { ok: false, code: "invalid", error: "Check the form and try again." }
  const actor = await resolveActor()
  if ("error" in actor) return { ok: false, code: "scope", error: actor.error }
  if (parsed.data.organizationId !== actor.activeOrg.orgId)
    return { ok: false, code: "scope", error: "Workspace changed. Reopen the form in its organization." }
  // A deterministic UUIDv8 binds create identity before dispatch. A lost reply
  // or process restart cannot allocate another form for the same actor/operation.
  const hash = createHash("sha256").update(JSON.stringify([
    "coach-house-form-source-v1", actor.activeOrg.orgId, actor.user.id, parsed.data.operationId,
  ])).digest("hex")
  const formId = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-8${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`
  try {
    const value = await runFormSource(actor.user.id, {
      schemaVersion: 1, action: "create_form_source", organizationId: actor.activeOrg.orgId,
      formId, operationId: parsed.data.operationId, content: parsed.data.content,
      ...(parsed.data.originCanvasId !== undefined ? { originCanvasId: parsed.data.originCanvasId } : {}),
    })
    return { ok: true, value }
  } catch (error) {
    if (error instanceof FormIntakeError) return { ok: false,
      code: error.status === 401 || error.status === 403 ? "scope" : error.status === 409 ? "conflict" : error.status === 400 ? "invalid" : "unavailable",
      error: error.message,
    }
    return { ok: false, code: "unavailable", error: "Unable to confirm. Retry the same request." }
  }
}
