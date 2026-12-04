import { boardCanvasPreset } from "@/lib/workspace-canvas/particle-presets"
import { assertParticleSourceReferenceAccess, assertParticleAudienceMutation } from "@/features/workspace-particles/server"
import "server-only"
import { formParticleBatchSchema, noteParticleBatchSchema } from "@/features/workspace-particles"
import { runNotePlacement, NoteSourceError } from "@/features/workspace-particles/server"
import { runFormSource, FormIntakeError } from "@/features/organization-forms/server"
import { readWorkspaceBoardForProjection } from "@/lib/organization/particle-board-read"
import { selectWorkspaceState } from "@/features/workspace-management"
import { projectParticleGraphAudience } from "@/features/workspace-particles/server"
import { assertWorkspaceCanvasAccess } from "@/lib/organization/workspace-canvas-access"

import { workspaceIdSchema } from "@/features/workspace-management"

import {
  readParticleGraph,
  particleCalendarChanged,
  type ParticleGraph,
  type ParticleCommit,
  type ParticleResult,
} from "@/features/workspace-particles"
import {
  ParticleMutationError,
  prepareAuthorizedParticleMutation,
} from "@/features/workspace-particles"
import { createSupabaseAdminClient } from "@/lib/supabase/admin"
import { resolveCalendarAccess } from "@/actions/roadmap-calendar-helpers"
import { buildDefaultBoardState } from "../_components/workspace-board/workspace-board-layout"
import {
  canEditWorkspaceLayout,
  resolveActor,
} from "./workspace-actions-support"
import { persistWorkspaceBoardState } from "./workspace-board-state-write"
import { applyParticleBoardMoves, readParticleBoardPlacements } from "./workspace-particle-board-moves"

export async function writeWorkspaceParticleBatch(
  input: unknown,
  workspaceCanvasId?: string,
  authorizedResearch?: { runId: string; objectiveId: string; grantCanvasPlan?: boolean }
): Promise<ParticleResult<ParticleCommit>> {
  if (workspaceCanvasId !== undefined && !workspaceIdSchema.safeParse(workspaceCanvasId).success) return { ok: false, code: "invalid", error: "Invalid workspace." }
  const actor = await resolveActor()
  if ("error" in actor) return { ok: false, code: "scope", error: actor.error }
  const canEdit = await canEditWorkspaceLayout({
    activeOrgRole: actor.activeOrg.role,
    supabase: actor.supabase,
    userId: actor.user.id,
  })
  if (input && typeof input === "object" && "notePlacement" in input) {
    if (!canEdit) return { ok: false, code: "scope", error: "Workspace editing access required." }
    return writeNotePlacement(input, actor, workspaceCanvasId)
  }
  if (input && typeof input === "object" && "formPlacement" in input) {
    if (!canEdit) return { ok: false, code: "scope", error: "Workspace editing access required." }
    return writeFormPlacement(input, actor, workspaceCanvasId)
  }
  const mutation = await prepareAuthorizedParticleMutation({
    input,
    workspaceId: actor.activeOrg.orgId,
    canEdit,
    now: new Date().toISOString(),
    authorizedResearch,
    allowBoardMoves: !authorizedResearch,
    planningActor: { userId: actor.user.id, isOrganizationOwner: actor.activeOrg.role === "owner" },
  })
  if (!mutation.ok) return mutation
  let supabase = actor.supabase
  try {
    supabase = createSupabaseAdminClient({ actorId: actor.user.id, requestTimeoutMs: 10000 })
  } catch {
    /* Local environments can omit service-role credentials. */
  }
  try {
    let commit: ParticleCommit | undefined
    let previousGraph: ParticleGraph | undefined
    let calendarAccess: ReturnType<typeof resolveCalendarAccess> | undefined
    const result = await persistWorkspaceBoardState({
      supabase,
      orgId: actor.activeOrg.orgId,
      workspaceCanvasId,
      grantPlanRunId: authorizedResearch?.grantCanvasPlan ? authorizedResearch.runId : undefined,
      userId: actor.user.id,
      buildState: (persisted) => persisted ?? buildDefaultBoardState(),
      updateParticleGraph: async (stored, editBoardLayout) => {
        commit = mutation.value(stored)
        const previous = readParticleGraph(stored, actor.activeOrg.orgId)
        if (!previous.ok) throw new ParticleMutationError(previous.code, previous.error)
        previousGraph = previous.value
        await assertParticleAudienceMutation(previous.value, commit.graph, actor.user.id)
        if (!commit.replayed) await assertParticleSourceReferenceAccess({
          supabase: actor.supabase,
          assigneeClient: supabase,
          previous: previous.value,
          next: commit.graph,
        })
        if (particleCalendarChanged(previous.value, commit.graph)) {
          calendarAccess ??= resolveCalendarAccess(actor.supabase, actor.user.id)
          const access = await calendarAccess
          if (access.orgId !== actor.activeOrg.orgId || !access.canManageCalendar)
            throw new ParticleMutationError("scope", "You do not have permission to manage this calendar.")
        }
        if (mutation.boardMoves && !commit.replayed) {
          const moves = mutation.boardMoves
          const revision = commit.graph.revision
          const changedParticles = commit.graph.particles
            .filter(particle => particle.revision === revision).map(particle => particle.id)
          editBoardLayout(boardState => applyParticleBoardMoves(boardState, moves, Date.now(), changedParticles))
        }
        return commit.graph
      },
    })
    if ("error" in result)
      return { ok: false, code: "unavailable", error: result.error }
    if (!commit || !previousGraph)
      return {
        ok: false,
        code: "unavailable",
        error: "Unable to save Particles. Try again.",
      }
    // Recheck disclosure after persistence, including old values in undo.
    // A lost response remains recoverable through the existing batch receipt.
    let current = readParticleGraph(result.boardState.particleGraph, actor.activeOrg.orgId)
    if (!current.ok) throw new ParticleMutationError(current.code, current.error)
    await assertParticleAudienceMutation(previousGraph, commit.graph, actor.user.id)
    // Canonical source ACLs are enforced by SQL, independently of file audiences.
    if (current.value.particles.some(item => item.type === "activity" &&
      ((item.data.widget?.kind === "form" && item.data.widget.source) ||
        (item.data.widget?.kind === "notes" && item.data.widget.source.kind === "organization_note")))) {
      const projection = await readWorkspaceBoardForProjection(actor.supabase, actor.activeOrg.orgId, actor.user.id)
      if (projection.error || !projection.data) throw new ParticleMutationError("unavailable", "Unable to verify the saved workspace.")
      const state = selectWorkspaceState(projection.data.state, workspaceCanvasId)
      current = readParticleGraph(state && typeof state === "object" && !Array.isArray(state) ? state.particleGraph : undefined, actor.activeOrg.orgId)
      if (!current.ok) throw new ParticleMutationError(current.code, current.error)
    }
    const graph = await projectParticleGraphAudience(current.value, actor.user.id)
    // Source/undo checks above may await other services. Recheck the canvas at
    // the final disclosure boundary too, even for an idempotent batch replay.
    await assertWorkspaceCanvasAccess({ supabase, orgId: actor.activeOrg.orgId, userId: actor.user.id, workspaceCanvasId })
    // The caller installs this confirmed graph directly. Invalidating the page
    // would rerun the entire workspace render on every canvas edit.
    const moves = mutation.boardMoves
    if (!moves) return { ok: true, value: { ...commit, graph } }
    const boardPlacements = readParticleBoardPlacements(result.boardState, moves)
    const undoable = !commit.replayed && graph.revision === commit.graph.revision &&
      boardPlacements.length === moves.length && boardPlacements.every(({ id, position, widgetSize, toolSize }, index) => {
        const move = moves[index]
        return id === move.id && position.x === move.to.x && position.y === move.to.y &&
          (!move.widgetSize || (toolSize ? boardCanvasPreset(id, toolSize) : widgetSize?.value) === move.widgetSize.to)
      })
    return { ok: true, value: {
      ...commit, graph, boardPlacements,
      ...(undoable
        ? { boardMoveInverse: moves.map(move => ({
            ...move, from: move.to, to: move.from, resizeReturn: undefined, expectedResizeReturn: undefined,
            ...(move.widgetSize && { widgetSize: { from: move.widgetSize.to, to: move.widgetSize.from } }),
          })) }
        : { inverse: [] }),
    } }
  } catch (error) {
    if (error instanceof ParticleMutationError)
      return { ok: false, code: error.code, error: error.message }
    return {
      ok: false,
      code: "unavailable",
      error: "Unable to save Particles. Try again.",
    }
  }
}

/** Replayed receipts confirm the original operation, not a historical graph. */
async function writeNotePlacement(input: unknown, actor: Exclude<Awaited<ReturnType<typeof resolveActor>>, { error: string }>, workspaceCanvasId?: string): Promise<ParticleResult<ParticleCommit>> {
  const parsed = noteParticleBatchSchema.safeParse(input)
  if (!parsed.success) return { ok: false, code: "invalid", error: "Invalid note placement operation." }
  if (parsed.data.workspaceId !== actor.activeOrg.orgId) return { ok: false, code: "scope", error: "Workspace changed." }
  try {
    await runNotePlacement(actor.user.id, { ...parsed.data.notePlacement, schemaVersion: 1,
      organizationId: actor.activeOrg.orgId, canvasId: workspaceCanvasId ?? null })
    const projection = await readWorkspaceBoardForProjection(actor.supabase, actor.activeOrg.orgId, actor.user.id)
    if (projection.error || !projection.data) throw new Error("Unconfirmed projection")
    const state = selectWorkspaceState(projection.data.state, workspaceCanvasId)
    const current = readParticleGraph(state && typeof state === "object" && !Array.isArray(state) ? state.particleGraph : undefined, actor.activeOrg.orgId)
    if (!current.ok) throw new Error("Unconfirmed graph")
    const graph = await projectParticleGraphAudience(current.value, actor.user.id)
    // Fail closed after awaited projection work if either authority was revoked.
    await runNotePlacement(actor.user.id, { ...parsed.data.notePlacement, schemaVersion: 1,
      organizationId: actor.activeOrg.orgId, canvasId: workspaceCanvasId ?? null })
    await assertWorkspaceCanvasAccess({ supabase: actor.supabase, orgId: actor.activeOrg.orgId, userId: actor.user.id, workspaceCanvasId })
    return { ok: true, value: { graph, inverse: [], replayed: false } }
  } catch (error) {
    if (error instanceof NoteSourceError) return { ok: false, code: error.code, error: error.message }
    return { ok: false, code: "unavailable", error: "Unable to confirm this placement. Retry the same request." }
  }
}

/** Source/layout authority and durable replay belong to the form writer. No
 * inferred graph inverse can safely restore a deleted canonical placement. */
async function writeFormPlacement(input: unknown, actor: Exclude<Awaited<ReturnType<typeof resolveActor>>, { error: string }>, workspaceCanvasId?: string): Promise<ParticleResult<ParticleCommit>> {
  const parsed = formParticleBatchSchema.safeParse(input)
  if (!parsed.success) return { ok: false, code: "invalid", error: "Invalid form placement operation." }
  if (parsed.data.workspaceId !== actor.activeOrg.orgId) return { ok: false, code: "scope", error: "Workspace changed." }
  try {
    await runFormSource(actor.user.id, { ...parsed.data.formPlacement, schemaVersion: 1,
      organizationId: actor.activeOrg.orgId, canvasId: workspaceCanvasId ?? null })
    const projection = await readWorkspaceBoardForProjection(actor.supabase, actor.activeOrg.orgId, actor.user.id)
    if (projection.error || !projection.data) throw new Error("Unconfirmed projection")
    const state = selectWorkspaceState(projection.data.state, workspaceCanvasId)
    const current = readParticleGraph(state && typeof state === "object" && !Array.isArray(state) ? state.particleGraph : undefined, actor.activeOrg.orgId)
    if (!current.ok) throw new Error("Unconfirmed graph")
    const graph = await projectParticleGraphAudience(current.value, actor.user.id)
    await assertWorkspaceCanvasAccess({ supabase: actor.supabase, orgId: actor.activeOrg.orgId, userId: actor.user.id, workspaceCanvasId })
    return { ok: true, value: { graph, inverse: [], replayed: false } }
  } catch (error) {
    if (error instanceof FormIntakeError) return { ok: false,
      code: error.status === 401 || error.status === 403 ? "scope" : error.status === 409 ? "conflict" : error.status === 400 ? "invalid" : "unavailable", error: error.message }
    return { ok: false, code: "unavailable", error: "Unable to confirm the placement. Retry the same request." }
  }
}
