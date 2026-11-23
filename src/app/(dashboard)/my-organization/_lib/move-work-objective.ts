"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { mergeWorkspaceState, selectWorkspaceState } from "@/features/workspace-management"
import { ParticleMutationError, prepareAuthorizedParticleMutation, readParticleGraph, type ParticleOperation } from "@/features/workspace-particles"
import { assertParticleAudienceMutation, assertParticleSourceReferenceAccess } from "@/features/workspace-particles/server"
import { readWorkspaceBoardForProjection } from "@/lib/organization/particle-board-read"
import type { Json } from "@/lib/supabase"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { resolveActor, canEditWorkspaceLayout } from "./workspace-actions-support"
import { workspaceBoardWriteError } from "./workspace-board-state-write"

const request = z.object({
  org: z.uuid(), from: z.uuid().nullable(), to: z.uuid().nullable(),
  id: z.uuid(), revision: z.number().int().nonnegative(),
})

export async function moveWorkObjective(input: z.infer<typeof request>) {
  const parsed = request.safeParse(input)
  if (!parsed.success || parsed.data.from === parsed.data.to) return { error: "Choose another workspace." }
  const { org, from, to, id, revision } = parsed.data
  const actor = await resolveActor()
  if ("error" in actor || actor.activeOrg.orgId !== org) return { error: "Your workspace changed. Refresh and try again." }
  const { activeOrg, supabase } = actor
  const userId = actor.user.id
  const canEdit = await canEditWorkspaceLayout({ activeOrgRole: activeOrg.role, supabase, userId })
  if (!canEdit) return { error: "Workspace editing access required." }
  try {
    const admin = createSupabaseAdminClient({ actorId: userId, requestTimeoutMs: 10000 })
    const [raw, visible] = await Promise.all([
      admin.from("organization_workspace_boards").select("state, updated_at").eq("org_id", org).single(),
      readWorkspaceBoardForProjection(admin, org, userId),
    ])
    if (raw.error || !visible.data) return { error: "Unable to load these workspaces." }
    const projection = visible.data.state
    const read = (scope: string | null) => {
      const canvas: Record<string, unknown> = selectWorkspaceState(projection, scope)
      const stored = canvas.particleGraph as Json | undefined
      const graph = readParticleGraph(stored, org)
      if (!graph.ok) throw new ParticleMutationError(graph.code, graph.error)
      return { stored, graph: graph.value }
    }
    const source = read(from), destination = read(to)
    const item = source.graph.particles.find(candidate => candidate.id === id)
    if (item?.type !== "objective" || item.revision !== revision)
      return { error: "This objective changed. Refresh before moving it." }
    const data = { ...item.data }
    delete data.planning
    delete data.listOrder
    delete data.outcomeConfirmation
    const now = new Date().toISOString()
    async function compile(snapshot: typeof source, operation: ParticleOperation) {
      const mutation = await prepareAuthorizedParticleMutation({
        workspaceId: org, now, canEdit, planningActor: { userId, isOrganizationOwner: activeOrg.role === "owner" },
        input: { workspaceId: org, id: crypto.randomUUID(), baseRevision: snapshot.graph.revision, operations: [operation] },
      })
      if (!mutation.ok) throw new ParticleMutationError(mutation.code, mutation.error)
      const { graph } = mutation.value(snapshot.stored)
      await assertParticleAudienceMutation(snapshot.graph, graph, userId)
      await assertParticleSourceReferenceAccess({ supabase, assigneeClient: admin, previous: snapshot.graph, next: graph })
      return graph
    }
    const removed = await compile(source, { kind: "remove_particle", id, expectedRevision: revision })
    const added = await compile(destination, { kind: "put_particle", expectedRevision: null, particle: {
      ...item, data, positionMode: "managed", position: { x: 0, y: 0 },
    } })
    let state = raw.data.state
    for (const [scope, graph] of [[from, removed], [to, added]] as const) {
      state = mergeWorkspaceState(state, { ...selectWorkspaceState(state, scope), particleGraph: graph, updatedAt: now }, scope)
    }
    // Both canvases share one board row. The writer checks canvas edit access and
    // compares storage and projection under lock before applying either change.
    const saved = await admin.rpc("commit_workspace_board", {
      p_org_id: org, p_actor_id: userId, p_expected_revision: raw.data.updated_at,
      p_expected_state: raw.data.state, p_expected_projection: visible.data.state, p_state: state,
    }).setHeader("x-coach-house-board-write", "particle-compiler-v1")
    if (saved.error) return { error: workspaceBoardWriteError(saved.error) }
    if (saved.data !== true) return { error: "A workspace changed. Refresh and try again." }
    revalidatePath("/workspace")
    return { ok: true as const }
  } catch (error) {
    return { error: error instanceof ParticleMutationError ? error.message : "Unable to confirm the move. Refresh your workspace." }
  }
}
