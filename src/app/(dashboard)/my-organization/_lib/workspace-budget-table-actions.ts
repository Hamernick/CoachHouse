"use server"

import { createHash } from "node:crypto"
import { z } from "zod"
import { managedBudgetTablePlacementInputSchema, readAuthorizedManagedBudgetTable } from "@/features/workspace-ai/server"
import type { ManagedBudgetTablePlacementResult } from "@/features/workspace-ai/client"
import { dataViewCreateReceiptSchema, type DataViewCommand } from "@/features/workspace-data-views"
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

function budgetIdentity(kind: "particle" | "view" | "create" | "place", organizationId: string, runId: string) {
  const hash = createHash("sha256").update(JSON.stringify(["chat-budget-table-v1", kind, organizationId, runId])).digest("hex")
  return [hash.slice(0, 8), hash.slice(8, 12), "8" + hash.slice(13, 16), "a" + hash.slice(17, 20), hash.slice(20, 32)].join("-")
}

export async function placeManagedBudgetTable(input: unknown): Promise<ManagedBudgetTablePlacementResult> {
  const command = managedBudgetTablePlacementInputSchema.safeParse(input)
  if (!command.success) return { ok: false, code: "invalid", error: "Check the table and its amounts before adding it." }
  const { organizationId, canvasId, runId, draft, position, positionMode, audienceConfirmed } = command.data
  const workspaceCanvasId = canvasId ?? undefined
  const unavailable = { ok: false as const, code: "unavailable" as const, error: "Unable to confirm this table. Retry to recover the same placement." }
  try {
    const { activeOrg, user, supabase } = await resolveAuthenticatedAppContext()
    if (activeOrg.orgId !== organizationId || !canEditOrganization(activeOrg.role))
      return { ok: false, code: "scope", error: "Workspace editing access is required." }
    await readAuthorizedManagedBudgetTable(organizationId, canvasId, runId)

    const board = await readWorkspaceBoardForProjection(supabase, organizationId, user.id)
    if (board.error) return unavailable
    const state = selectWorkspaceState(board.data?.state, workspaceCanvasId)
    const current = readParticleGraph(state.particleGraph, organizationId)
    if (!current.ok) return current

    const particleId = budgetIdentity("particle", organizationId, runId)
    const viewId = budgetIdentity("view", organizationId, runId)
    const existing = current.value.particles.find(particle => particle.id === particleId)
    if (existing && (existing.type !== "activity" || existing.data.widget?.kind !== "data_view" || existing.data.widget.viewId !== viewId))
      return { ok: false, code: "conflict", error: "The saved table placement changed." }

    // The native create receipt binds the same view, actor and edited rows.
    // If board placement fails after creation, a retry cannot fork the view.
    const create: DataViewCommand = {
      action: "create_view", organizationId, viewId, name: draft.title,
      requestId: budgetIdentity("create", organizationId, runId),
      source: {
        kind: "new_table", audienceConfirmed,
        columns: [
          { key: "category", label: "Category", type: "text", options: [], writable: true },
          { key: "amount", label: "Amount (USD)", type: "number", options: [], writable: true },
        ],
        rows: draft.rows.map(row => ({ category: row.category, amount: Number(row.amount) })),
        provenance: { kind: "new", filename: null, rowCount: draft.rows.length },
      },
    }
    const saved = await runDataViewCommand(create)
    if (!saved.ok) return { ok: false, code: saved.code === "denied" ? "scope" : saved.code, error: saved.error }
    const receipt = dataViewCreateReceiptSchema.safeParse(saved.data)
    if (!receipt.success || receipt.data.viewId !== viewId) return unavailable

    if (existing) {
      // Recover the current native placement, including edits made since the
      // first Add. A replay cannot move it or replace its accepted cells.
      const saved = await runDataViewCommand({ action: "read", organizationId, viewId })
      const table = saved.ok ? savedTableSchema.safeParse(saved.data) : null
      if (!table?.success || table.data.view.id !== viewId) return unavailable
      const graph = await projectParticleGraphAudience(current.value, user.id)
      if (!graph.particles.some(particle => particle.id === particleId)) return unavailable
      await assertWorkspaceCanvasAccess({ supabase, orgId: organizationId, userId: user.id, workspaceCanvasId })
      return { ok: true, value: { graph, particleId, inverse: [], replayed: true } }
    }

    const base = createParticle("activity", {
      id: particleId, workspaceId: organizationId, now: new Date().toISOString(), title: draft.title,
    })
    if (base.type !== "activity") return unavailable
    const commit = await writeWorkspaceParticleBatch({
      id: budgetIdentity("place", organizationId, runId),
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
