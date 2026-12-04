"use server"

import { z } from "zod"
import { budgetIdentity, createBudgetViewCommand, managedBudgetTablePlacementInputSchema, readAuthorizedManagedBudgetTable } from "@/features/workspace-ai/server"
import type { ManagedBudgetTablePlacementResult } from "@/features/workspace-ai/client"
import { dataViewCreateReceiptSchema } from "@/features/workspace-data-views"
import { runDataViewCommand } from "@/features/workspace-data-views/server"
import { selectWorkspaceState } from "@/features/workspace-management"
import { createParticle, readParticleGraph } from "@/features/workspace-particles"
import { projectParticleGraphAudience } from "@/features/workspace-particles/server"
import { resolveAuthenticatedAppContext } from "@/lib/auth/request-context"
import { canEditOrganization } from "@/lib/organization/active-org"
import { readWorkspaceBoardForProjection } from "@/lib/organization/particle-board-read"
import { assertWorkspaceCanvasAccess } from "@/lib/organization/workspace-canvas-access"
import { writeWorkspaceParticleBatch } from "./workspace-particle-write"

const savedTableSchema = z.object({ view: z.object({ id: z.uuid(), source: z.literal("table"), tableId: z.uuid() }) })

export async function placeManagedBudgetTable(input: unknown): Promise<ManagedBudgetTablePlacementResult> {
  const command = managedBudgetTablePlacementInputSchema.safeParse(input)
  if (!command.success) return { ok: false, code: "invalid", draftEditable: true, error: command.error.issues[0]?.message ?? "Check the table before adding it." }
  const { organizationId, canvasId, runId, draft, position, positionMode } = command.data
  const workspaceCanvasId = canvasId ?? undefined
  const tableScope = { organizationId, canvasId: canvasId ?? "default" }
  const unavailable = { ok: false as const, code: "unavailable" as const, error: "Unable to confirm this table. Retry to recover the same placement." }
  try {
    const { activeOrg, user, supabase } = await resolveAuthenticatedAppContext()
    if (activeOrg.orgId !== organizationId || !canEditOrganization(activeOrg.role))
      return { ok: false, code: "scope", error: "Workspace editing access is required." }
    // Every reply contributing rows or headers must be eligible for the workspace audience.
    if (draft.kind === "worksheet") {
      try {
        for (const id of new Set(draft.sourceRunIds))
          await readAuthorizedManagedBudgetTable(organizationId, canvasId, id, "worksheet", draft.block)
      } catch {
        return { ok: false, code: "scope", error: "This worksheet needs an accessible chat and sources approved for the workspace audience." }
      }
    } else if (draft.kind === "budget_table") await readAuthorizedManagedBudgetTable(organizationId, canvasId, runId)

    const board = await readWorkspaceBoardForProjection(supabase, organizationId, user.id)
    if (board.error) return unavailable
    const state = selectWorkspaceState(board.data?.state, workspaceCanvasId)
    const current = readParticleGraph(state.particleGraph, organizationId)
    if (!current.ok) return current

    const blockStart = draft.kind === "worksheet" ? draft.block?.start : undefined
    const particleId = await budgetIdentity("particle", organizationId, runId, blockStart)
    const viewId = draft.kind === "imported_sheet" ? runId : await budgetIdentity("view", organizationId, runId, blockStart)
    const existing = current.value.particles.find(particle => particle.id === particleId)
    if (existing && (existing.type !== "activity" || existing.data.widget?.kind !== "data_view" || existing.data.widget.viewId !== viewId))
      return { ok: false, code: "conflict", error: "The saved table placement changed." }

    // The native create receipt binds the same view, actor and edited rows.
    // If board placement fails after creation, a retry cannot fork the view.
    let title: string
    if (draft.kind === "imported_sheet") {
      const read = await runDataViewCommand({ action: "read", ...tableScope, viewId, budgetGrid: true })
      const imported = z.object({ view: z.object({ id: z.literal(viewId), source: z.literal("table"), name: z.string() }),
        canEdit: z.literal(true), provenance: z.object({ kind: z.enum(["csv_copy", "xlsx_copy"]) }) }).safeParse(read.ok ? read.data : null)
      if (!imported.success) return { ok: false, code: "scope", error: "Reopen the imported workspace sheet before adding it." }
      title = imported.data.view.name
    } else {
      title = draft.title
      const create = createBudgetViewCommand(draft, organizationId, viewId, await budgetIdentity("create", organizationId, runId, blockStart))
      const saved = await runDataViewCommand(create)
      if (!saved.ok) return {
        ok: false, code: saved.code === "denied" ? "scope" : saved.code, error: saved.error,
        ...(saved.code === "invalid" ? { draftEditable: true as const } : {}),
      }
      const receipt = dataViewCreateReceiptSchema.safeParse(saved.data)
      if (!receipt.success || receipt.data.viewId !== viewId) return unavailable
    }

    if (existing) {
      // Recover the current native placement, including edits made since the
      // first Add. A replay cannot move it or replace its accepted cells.
      const saved = await runDataViewCommand({ action: "read", ...tableScope, viewId })
      const table = saved.ok ? savedTableSchema.safeParse(saved.data) : null
      if (!table?.success || table.data.view.id !== viewId) return unavailable
      const graph = await projectParticleGraphAudience(current.value, user.id)
      if (!graph.particles.some(particle => particle.id === particleId)) return unavailable
      await assertWorkspaceCanvasAccess({ supabase, orgId: organizationId, userId: user.id, workspaceCanvasId })
      return { ok: true, value: { graph, particleId, inverse: [], replayed: true } }
    }

    const base = createParticle("activity", {
      id: particleId, workspaceId: organizationId, now: new Date().toISOString(), title,
    })
    if (base.type !== "activity") return unavailable
    const commit = await writeWorkspaceParticleBatch({
      id: await budgetIdentity("place", organizationId, runId, blockStart),
      workspaceId: organizationId,
      baseRevision: current.value.revision,
      operations: [{
        kind: "put_particle", expectedRevision: null,
        particle: {
          ...base, size: "large", position, positionMode,
          data: { ...base.data, widget: { kind: "data_view", viewId } },
        },
      }],
    }, workspaceCanvasId)
    if (!commit.ok) return commit
    if (!commit.value.graph.particles.some(particle => particle.id === particleId)) return unavailable
    return { ok: true, value: { ...commit.value, particleId } }
  } catch {
    return unavailable
  }
}
